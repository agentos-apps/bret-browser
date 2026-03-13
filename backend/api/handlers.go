package api

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"litevar/bret-browser/backend/agent"
	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/llm"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"
	"litevar/bret-browser/backend/storage"

	sdkagent "github.com/Ingenimax/agent-sdk-go/pkg/agent"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/mark3labs/mcp-go/server"
)

// 使用类型断言访问 MCP 服务器的 ServeHTTP 方法
type MCPHTTPHandler interface {
	GetStatus() map[string]interface{}
	RegisterScript(*models.Script) error
	UnregisterScript(string)
	ServeSteamableHTTP(http.ResponseWriter, *http.Request)
	GetSSEServer() *server.SSEServer
}

type Handler struct {
	db           *storage.BoltDB
	config       *config.Config
	llmManager   *llm.Manager
	mcpServer    MCPHTTPHandler // MCP 服务器（使用 interface{} 避免循环依赖）
	agentManager interface{}    // Agent 管理器（用于 LLM 配置更新后的热加载）
}

func NewHandler(
	db *storage.BoltDB,
	cfg *config.Config,
	llmMgr *llm.Manager,
) *Handler {
	return &Handler{
		db:         db,
		config:     cfg,
		llmManager: llmMgr,
		mcpServer:  nil, // 将在主程序中设置
	}
}

func currentUserID(c *gin.Context) string {
	if userID, ok := c.Get("user_id"); ok {
		if v, ok := userID.(string); ok && v != "" {
			return v
		}
	}
	// 兼容未开启认证的本地开发模式
	return "local-user"
}

// ============= LLM 配置管理相关处理器 =============

// ListLLMConfigs 列出所有 LLM 配置
func (h *Handler) ListLLMConfigs(c *gin.Context) {
	userID := currentUserID(c)
	configs, err := h.db.ListLLMConfigsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getLLMConfigsFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"configs": configs})
}

// GetLLMConfig 获取单个 LLM 配置
func (h *Handler) GetLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	config, err := h.db.GetLLMConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.llmConfigNotFound"})
		return
	}

	c.JSON(http.StatusOK, config)
}

// CreateLLMConfig 创建 LLM 配置
func (h *Handler) CreateLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	var req models.LLMConfigModel
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	if req.Name == "" || req.Provider == "" || req.Model == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.llmConfigRequiredFields"})
		return
	}

	if req.Provider == "ollama" {
		req.APIKey = "ollama"
	}

	req.ID = uuid.New().String()
	req.UserID = userID
	req.CreatedAt = time.Now()
	req.UpdatedAt = time.Now()

	if err := h.llmManager.Add(&req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.createLLMConfigFailed"})
		return
	}

	if (req.IsDefault || req.IsActive) && h.agentManager != nil {
		if am, ok := h.agentManager.(interface{ ReloadLLM() error }); ok {
			if err := am.ReloadLLM(); err != nil {
				logger.Warn(c.Request.Context(), "Agent failed to reload LLM: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, req)
}

// UpdateLLMConfig 更新 LLM 配置
func (h *Handler) UpdateLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	existing, err := h.db.GetLLMConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.llmConfigNotFound"})
		return
	}

	var req models.LLMConfigModel
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	req.ID = id
	req.UserID = userID
	req.CreatedAt = existing.CreatedAt
	req.UpdatedAt = time.Now()

	if err := h.llmManager.Update(&req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updateLLMConfigFailed"})
		return
	}

	if (req.IsDefault || req.IsActive) && h.agentManager != nil {
		if am, ok := h.agentManager.(interface{ ReloadLLM() error }); ok {
			if err := am.ReloadLLM(); err != nil {
				logger.Warn(c.Request.Context(), "Agent failed to reload LLM: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, req)
}

// DeleteLLMConfig 删除 LLM 配置
func (h *Handler) DeleteLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	existing, err := h.db.GetLLMConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.llmConfigNotFound"})
		return
	}

	if err := h.llmManager.Delete(existing.ID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteLLMConfigFailed"})
		return
	}

	if h.agentManager != nil {
		if am, ok := h.agentManager.(interface{ ReloadLLM() error }); ok {
			if err := am.ReloadLLM(); err != nil {
				logger.Warn(c.Request.Context(), "Agent failed to reload LLM after delete: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.llmConfigDeleted"})
}

// TestLLMConfig 测试 LLM 配置连接
func (h *Handler) TestLLMConfig(c *gin.Context) {
	var req models.LLMConfigModel
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": "error.invalidParams",
			"error":   err.Error(),
		})
		return
	}

	if req.Provider == "" || req.APIKey == "" || req.Model == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": "error.llmConfigRequiredFields",
		})
		return
	}

	client, err := agent.CreateLLMClient(&req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"message": "llm.messages.testError",
			"error":   err.Error(),
		})
		return
	}

	ctx := c.Request.Context()
	testPrompt := "Reply with 'OK' if you can read this message."
	ag, err := sdkagent.NewAgent(
		sdkagent.WithLLM(client),
		sdkagent.WithMaxIterations(1),
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"message": "llm.messages.testError",
			"error":   "Failed to create agent: " + err.Error(),
		})
		return
	}

	response, err := ag.Run(ctx, testPrompt)
	if err != nil {
		logger.Error(ctx, "LLM test failed: %v", err)
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": "llm.messages.testError",
			"error":   err.Error(),
		})
		return
	}

	logger.Info(ctx, "LLM test successful: %s", response)
	c.JSON(http.StatusOK, gin.H{
		"success":  true,
		"message":  "llm.messages.testSuccess",
		"response": response,
	})
}

// ============= MCP 相关 API =============

// SetMCPServer 设置 MCP 服务器实例
func (h *Handler) SetMCPServer(mcpServer MCPHTTPHandler) {
	h.mcpServer = mcpServer
}

// SetAgentManager 设置 Agent 管理器实例
func (h *Handler) SetAgentManager(agentManager interface{}) {
	h.agentManager = agentManager
}

// ============= 脚本批量操作相关 API =============

// BatchSetGroup 批量设置脚本分组
func (h *Handler) BatchSetGroup(c *gin.Context) {
	userID := currentUserID(c)
	var req struct {
		ScriptIDs []string `json:"script_ids" binding:"required"`
		Group     string   `json:"group" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	successCount := 0
	for _, id := range req.ScriptIDs {
		script, err := h.db.GetScriptForUser(userID, id)
		if err != nil {
			continue
		}
		script.Group = req.Group
		script.UpdatedAt = time.Now()
		if err := h.db.SaveScriptForUser(userID, script); err != nil {
			continue
		}
		successCount++
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "script.messages.batchGroupSuccess",
		"count":   successCount,
	})
}

// BatchAddTags 批量添加标签
func (h *Handler) BatchAddTags(c *gin.Context) {
	userID := currentUserID(c)
	var req struct {
		ScriptIDs []string `json:"script_ids" binding:"required"`
		Tags      []string `json:"tags" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	successCount := 0
	for _, id := range req.ScriptIDs {
		script, err := h.db.GetScriptForUser(userID, id)
		if err != nil {
			continue
		}

		// 合并标签，去重
		tagMap := make(map[string]bool)
		for _, tag := range script.Tags {
			tagMap[tag] = true
		}
		for _, tag := range req.Tags {
			tagMap[tag] = true
		}

		newTags := make([]string, 0, len(tagMap))
		for tag := range tagMap {
			newTags = append(newTags, tag)
		}

		script.Tags = newTags
		script.UpdatedAt = time.Now()
		if err := h.db.SaveScriptForUser(userID, script); err != nil {
			continue
		}
		successCount++
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "script.messages.batchTagsSuccess",
		"count":   successCount,
	})
}

// BatchDeleteScripts 批量删除脚本
func (h *Handler) BatchDeleteScripts(c *gin.Context) {
	userID := currentUserID(c)
	var req struct {
		ScriptIDs []string `json:"script_ids" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	successCount := 0
	for _, id := range req.ScriptIDs {
		if err := h.db.DeleteScriptForUser(userID, id); err != nil {
			continue
		}
		if err := h.db.DeleteToolConfigByScriptIDForUser(userID, id); err != nil {
			continue
		}
		successCount++
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "script.messages.batchDeleteSuccess",
		"count":   successCount,
	})
}

// ============= 辅助函数 =============

// replacePlaceholders 替换字符串中的占位符
// 支持 ${field} 格式，例如 ${keyword}, ${page}, ${category} 等
func replacePlaceholders(text string, params map[string]string) string {
	if text == "" {
		return text
	}

	// 替换所有占位符
	result := text
	for key, value := range params {
		placeholder := fmt.Sprintf("${%s}", key)
		result = strings.ReplaceAll(result, placeholder, value)
	}

	// 注意：这里不移除未替换的占位符，保留它们以便调试
	return result
}

// syncMCPRegistration 同步 MCP 命令注册状态
// 如果脚本是 MCP 命令则注册，否则取消注册
func (h *Handler) syncMCPRegistration(ctx context.Context, script *models.Script) {
	if h.mcpServer == nil {
		return
	}

	if script.IsMCPCommand {
		if err := h.mcpServer.RegisterScript(script); err != nil {
			logger.Error(ctx, "Failed to register MCP command: %v", err)
		}
	} else {
		h.mcpServer.UnregisterScript(script.ID)
	}
}

// ============= Claude Skills 相关 API =============

// ExportScriptsSkill 导出脚本为 Claude Skills 的 SKILL.md 格式
func (h *Handler) ExportScriptsSkill(c *gin.Context) {
	userID := currentUserID(c)

	var req struct {
		ScriptIDs []string `json:"script_ids"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	// 获取脚本列表
	var scripts []*models.Script
	var err error

	if len(req.ScriptIDs) == 0 {
		// 如果没有指定脚本ID，导出所有脚本
		scripts, err = h.db.ListScriptsForUser(userID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "error.listScriptsFailed"})
			return
		}
	} else {
		// 导出指定的脚本
		for _, id := range req.ScriptIDs {
			script, err := h.db.GetScriptForUser(userID, id)
			if err != nil {
				continue // 跳过不存在的脚本
			}
			scripts = append(scripts, script)
		}
	}

	if len(scripts) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.noScriptsToExport"})
		return
	}

	// 获取服务端地址
	host := c.Request.Host

	// 判断是否导出所有脚本
	isExportAll := len(req.ScriptIDs) == 0

	// 收集脚本 ID
	scriptIDs := make([]string, len(scripts))
	for i, script := range scripts {
		scriptIDs[i] = script.ID
	}

	// 生成 SKILL.md 内容
	skillContent := generateSkillMD(scripts, host, isExportAll, scriptIDs)

	fileName := fmt.Sprintf("SKILL_%s.md", time.Now().Format("20060102150405"))

	// 返回内容
	c.Header("Content-Type", "text/markdown; charset=utf-8")
	c.Header("Content-Disposition", "attachment; filename="+fileName)
	c.String(http.StatusOK, skillContent)
}

// GetScriptsSummary 获取脚本摘要信息（用于 Claude Skills）
func (h *Handler) GetScriptsSummary(c *gin.Context) {
	userID := currentUserID(c)
	// 获取脚本 ID 列表（可选）
	idsParam := c.Query("ids")
	var filterIDs []string
	if idsParam != "" {
		filterIDs = strings.Split(idsParam, ",")
	}

	// 获取所有脚本
	allScripts, err := h.db.ListScriptsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.listScriptsFailed"})
		return
	}

	// 如果有 ID 过滤，只返回指定的脚本
	var scripts []*models.Script
	if len(filterIDs) > 0 {
		idSet := make(map[string]bool)
		for _, id := range filterIDs {
			idSet[strings.TrimSpace(id)] = true
		}
		for _, script := range allScripts {
			if idSet[script.ID] {
				scripts = append(scripts, script)
			}
		}
	} else {
		scripts = allScripts
	}

	// 构建摘要信息
	type ParameterInfo struct {
		Name        string `json:"name"`
		Description string `json:"description,omitempty"`
		Type        string `json:"type,omitempty"`
		Required    bool   `json:"required,omitempty"`
		Default     string `json:"default,omitempty"`
	}

	type ScriptSummary struct {
		ID          string          `json:"id"`
		Name        string          `json:"name"`
		Description string          `json:"description"`
		Parameters  []ParameterInfo `json:"parameters,omitempty"`
		Tags        []string        `json:"tags,omitempty"`
		Group       string          `json:"group,omitempty"`
	}

	summaries := make([]ScriptSummary, 0, len(scripts))
	for _, script := range scripts {
		summary := ScriptSummary{
			ID:          script.ID,
			Name:        script.Name,
			Description: script.Description,
			Tags:        script.Tags,
			Group:       script.Group,
		}

		// 从 MCP Input Schema 提取参数信息
		if script.MCPInputSchema != nil {
			if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok {
				var required []string
				if req, ok := script.MCPInputSchema["required"].([]interface{}); ok {
					for _, r := range req {
						if rStr, ok := r.(string); ok {
							required = append(required, rStr)
						}
					}
				}
				requiredSet := make(map[string]bool)
				for _, r := range required {
					requiredSet[r] = true
				}

				for paramName, paramSchema := range properties {
					if paramMap, ok := paramSchema.(map[string]interface{}); ok {
						param := ParameterInfo{
							Name:     paramName,
							Required: requiredSet[paramName],
						}
						if desc, ok := paramMap["description"].(string); ok {
							param.Description = desc
						}
						if paramType, ok := paramMap["type"].(string); ok {
							param.Type = paramType
						}
						if defVal, ok := paramMap["default"].(string); ok {
							param.Default = defVal
						}
						summary.Parameters = append(summary.Parameters, param)
					}
				}
			}
		}

		// 如果没有 MCP Schema，从 Variables 提取
		if len(summary.Parameters) == 0 && len(script.Variables) > 0 {
			for varName, varValue := range script.Variables {
				param := ParameterInfo{
					Name:    varName,
					Default: varValue,
					Type:    "string",
				}
				summary.Parameters = append(summary.Parameters, param)
			}
		}

		summaries = append(summaries, summary)
	}

	c.JSON(http.StatusOK, gin.H{
		"scripts": summaries,
		"total":   len(summaries),
	})
}

// generateSkillMD 生成 SKILL.md 内容
func generateSkillMD(scripts []*models.Script, host string, isExportAll bool, scriptIDs []string) string {
	var sb strings.Builder

	skillDescription := "Execute browser automation scripts via HTTP API. Scripts include: "

	for i, script := range scripts {
		// 最多10个脚本描述
		if i >= 10 {
			break
		}
		description := script.Description
		if description == "" && script.Name != "" {
			description = script.Name
		}
		if description == "" && script.MCPCommandDescription != "" {
			description = script.MCPCommandDescription
		}
		if i == len(scripts)-1 || i == 9 {
			skillDescription += description
		} else {
			skillDescription += description + ","
		}
	}

	// YAML Frontmatter
	sb.WriteString("---\n")
	sb.WriteString("name: bret-scripts\n")
	sb.WriteString("description: " + skillDescription + "\n")
	sb.WriteString("---\n\n")

	// 主标题
	sb.WriteString("# Bret Automation Scripts\n\n")

	// 简介
	sb.WriteString("## Overview\n\n")
	sb.WriteString("Bret provides browser automation capabilities through HTTP APIs. You can execute pre-configured scripts to automate web tasks.\n\n")
	sb.WriteString(fmt.Sprintf("**Total Scripts Available:** %d\n\n", len(scripts)))
	sb.WriteString(fmt.Sprintf("**API Base URL:** `http://%s/api/v1`\n\n", host))

	// API 端点基础信息
	sb.WriteString("## API Endpoints\n\n")

	// 判断是否需要调用接口获取脚本列表
	needListAPI := len(scripts) >= 5

	if needListAPI {
		// 1. 获取脚本摘要列表
		sb.WriteString("### 1. Get Scripts Summary\n\n")
		sb.WriteString("Get summary information for available scripts (name, description, parameters).\n\n")
		sb.WriteString("```bash\n")
		if isExportAll {
			sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary'\n", host))
		} else {
			// 限制只能获取导出的脚本
			idsParam := strings.Join(scriptIDs, ",")
			sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary?ids=%s'\n", host, idsParam))
		}
		sb.WriteString("```\n\n")
		sb.WriteString("**Response Example:**\n")
		sb.WriteString("```json\n")
		sb.WriteString("{\n")
		sb.WriteString("  \"scripts\": [\n")
		sb.WriteString("    {\n")
		sb.WriteString("      \"id\": \"script-id\",\n")
		sb.WriteString("      \"name\": \"Script Name\",\n")
		sb.WriteString("      \"description\": \"What this script does\",\n")
		sb.WriteString("      \"url\": \"https://target-website.com\",\n")
		sb.WriteString("      \"parameters\": [\n")
		sb.WriteString("        {\n")
		sb.WriteString("          \"name\": \"username\",\n")
		sb.WriteString("          \"description\": \"User login name\",\n")
		sb.WriteString("          \"type\": \"string\",\n")
		sb.WriteString("          \"required\": true\n")
		sb.WriteString("        }\n")
		sb.WriteString("      ],\n")
		sb.WriteString("      \"tags\": [\"login\", \"authentication\"],\n")
		sb.WriteString("      \"group\": \"User Management\"\n")
		sb.WriteString("    }\n")
		sb.WriteString("  ],\n")
		sb.WriteString("  \"total\": 10\n")
		sb.WriteString("}\n")
		sb.WriteString("```\n\n")
		if !isExportAll {
			sb.WriteString("**Note:** This endpoint is restricted to only return the scripts included in this SKILL.md file.\n\n")
		}
	}

	// 执行脚本接口
	apiNumber := 1
	if needListAPI {
		apiNumber = 2
	}
	sb.WriteString(fmt.Sprintf("### %d. Execute Script\n\n", apiNumber))
	sb.WriteString("Run a script with optional parameters.\n\n")
	sb.WriteString("```bash\n")
	sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/{{script_id}}/play' \\\n", host))
	sb.WriteString("  -H 'Content-Type: application/json' \\\n")
	sb.WriteString("  -d '{\n")
	sb.WriteString("    \"params\": {\n")
	sb.WriteString("      \"parameter_name\": \"value\"\n")
	sb.WriteString("    }\n")
	sb.WriteString("  }'\n")
	sb.WriteString("```\n\n")
	sb.WriteString("**Request Body:**\n")
	sb.WriteString("- `params` (optional): Object mapping parameter names to values. Check script's parameters to see which are required.\n\n")
	sb.WriteString("**Response:**\n")
	sb.WriteString("```json\n")
	sb.WriteString("{\n")
	sb.WriteString("  \"message\": \"success.scriptPlaybackCompleted\",\n")
	sb.WriteString("  \"result\": {\n")
	sb.WriteString("    \"success\": true,\n")
	sb.WriteString("    \"extracted_data\": {\n")
	sb.WriteString("      \"variable_name\": \"extracted_value\"\n")
	sb.WriteString("    }\n")
	sb.WriteString("  }\n")
	sb.WriteString("}\n")
	sb.WriteString("```\n\n")

	// 如果脚本数量少于 5 个，直接列出所有脚本信息
	if len(scripts) < 5 {
		sb.WriteString("## Available Scripts\n\n")
		for i, script := range scripts {
			sb.WriteString(fmt.Sprintf("### %d. %s\n\n", i+1, script.Name))
			sb.WriteString(fmt.Sprintf("**ID:** `%s`\n\n", script.ID))
			if script.Description != "" {
				sb.WriteString(fmt.Sprintf("**Description:** %s\n\n", script.Description))
			}
			if script.URL != "" {
				sb.WriteString(fmt.Sprintf("**Target URL:** `%s`\n\n", script.URL))
			}

			// 显示参数（从 MCP Schema 或 Variables 提取）
			hasParams := false
			if script.MCPInputSchema != nil {
				if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok && len(properties) > 0 {
					sb.WriteString("**Parameters:**\n")
					hasParams = true

					var required []string
					if req, ok := script.MCPInputSchema["required"].([]interface{}); ok {
						for _, r := range req {
							if rStr, ok := r.(string); ok {
								required = append(required, rStr)
							}
						}
					}
					requiredSet := make(map[string]bool)
					for _, r := range required {
						requiredSet[r] = true
					}

					for paramName, paramSchema := range properties {
						if paramMap, ok := paramSchema.(map[string]interface{}); ok {
							isRequired := requiredSet[paramName]
							requiredText := ""
							if isRequired {
								requiredText = " **(required)**"
							}

							sb.WriteString(fmt.Sprintf("- `%s`%s", paramName, requiredText))

							if paramType, ok := paramMap["type"].(string); ok {
								sb.WriteString(fmt.Sprintf(" - Type: %s", paramType))
							}
							if desc, ok := paramMap["description"].(string); ok {
								sb.WriteString(fmt.Sprintf(" - %s", desc))
							}
							if defVal, ok := paramMap["default"]; ok {
								sb.WriteString(fmt.Sprintf(" - Default: `%v`", defVal))
							}
							sb.WriteString("\n")
						}
					}
					sb.WriteString("\n")
				}
			}

			if !hasParams && len(script.Variables) > 0 {
				sb.WriteString("**Parameters:**\n")
				for varName, varValue := range script.Variables {
					if varValue != "" {
						sb.WriteString(fmt.Sprintf("- `%s` - Default: `%s`\n", varName, varValue))
					} else {
						sb.WriteString(fmt.Sprintf("- `%s` **(required)**\n", varName))
					}
				}
				sb.WriteString("\n")
			}

			if len(script.Tags) > 0 {
				sb.WriteString(fmt.Sprintf("**Tags:** %s\n\n", strings.Join(script.Tags, ", ")))
			}

			// 执行示例
			sb.WriteString("**Execution Example:**\n")
			sb.WriteString("```bash\n")
			sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/%s/play'", host, script.ID))

			// 根据参数生成示例
			needParams := false
			if script.MCPInputSchema != nil {
				if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok && len(properties) > 0 {
					needParams = true
				}
			} else if len(script.Variables) > 0 {
				needParams = true
			}

			if needParams {
				sb.WriteString(" \\\n  -H 'Content-Type: application/json' \\\n  -d '{\n    \"params\": {\n")

				if script.MCPInputSchema != nil {
					if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok {
						i := 0
						propCount := len(properties)
						for paramName := range properties {
							comma := ","
							if i == propCount-1 {
								comma = ""
							}
							sb.WriteString(fmt.Sprintf("      \"%s\": \"<value>\"%s\n", paramName, comma))
							i++
						}
					}
				} else {
					i := 0
					varCount := len(script.Variables)
					for varName := range script.Variables {
						comma := ","
						if i == varCount-1 {
							comma = ""
						}
						sb.WriteString(fmt.Sprintf("      \"%s\": \"<value>\"%s\n", varName, comma))
						i++
					}
				}
				sb.WriteString("    }\n  }'")
			}
			sb.WriteString("\n```\n\n")
		}
	}

	// 使用说明
	sb.WriteString("## Instructions\n\n")
	sb.WriteString("**Step-by-step workflow:**\n\n")
	sb.WriteString("1. **Understand the request:** Identify what web automation task the user needs.\n\n")

	if needListAPI {
		sb.WriteString("2. **Fetch script list:** Call `GET /api/v1/scripts/summary` to see all available scripts with their parameters.\n\n")
		sb.WriteString("3. **Select appropriate script:** Based on script names, descriptions, parameters, and target URLs, choose the most relevant script.\n\n")
		sb.WriteString("4. **Collect parameters:** Check the script's `parameters` array. For each parameter where `required: true`, ask the user for a value or determine it from context.\n\n")
		sb.WriteString("5. **Execute script:** Call `POST /api/v1/scripts/{script_id}/play` with parameters in the request body.\n\n")
		sb.WriteString("6. **Present results:** Parse the response and show:\n")
	} else {
		sb.WriteString("2. **Select script:** Choose from the available scripts listed above based on the user's needs.\n\n")
		sb.WriteString("3. **Check parameters:** Review the script's parameter list. Ask the user for required parameter values.\n\n")
		sb.WriteString("4. **Execute script:** Call `POST /api/v1/scripts/{script_id}/play` with parameters in the request body.\n\n")
		sb.WriteString("5. **Present results:** Parse the response and show:\n")
	}

	sb.WriteString("   - Execution status (`success: true/false`)\n")
	sb.WriteString("   - Extracted data (in `extracted_data` field)\n")
	sb.WriteString("   - Any error messages\n\n")

	// 完整示例
	if len(scripts) > 0 {
		example := scripts[0]
		sb.WriteString("## Complete Example\n\n")

		if example.Description != "" {
			sb.WriteString(fmt.Sprintf("**User Request:** \"%s\"\n\n", example.Description))
		} else {
			sb.WriteString(fmt.Sprintf("**User Request:** \"Run the %s script\"\n\n", example.Name))
		}

		sb.WriteString("**Your Actions:**\n\n")

		stepNum := 1
		if needListAPI {
			sb.WriteString(fmt.Sprintf("%d. Fetch script list:\n", stepNum))
			sb.WriteString("```bash\n")
			if isExportAll {
				sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary'\n", host))
			} else {
				idsParam := strings.Join(scriptIDs, ",")
				sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary?ids=%s'\n", host, idsParam))
			}
			sb.WriteString("```\n\n")
			stepNum++

			sb.WriteString(fmt.Sprintf("%d. Found script: `%s` (ID: `%s`)\n\n", stepNum, example.Name, example.ID))
			stepNum++
		} else {
			sb.WriteString(fmt.Sprintf("%d. Select script: `%s` (ID: `%s`)\n\n", stepNum, example.Name, example.ID))
			stepNum++
		}

		// 检查是否有参数
		hasParams := false
		if example.MCPInputSchema != nil {
			if properties, ok := example.MCPInputSchema["properties"].(map[string]interface{}); ok && len(properties) > 0 {
				hasParams = true
			}
		} else if len(example.Variables) > 0 {
			hasParams = true
		}

		if hasParams {
			sb.WriteString(fmt.Sprintf("%d. Collect required parameters from user.\n\n", stepNum))
			stepNum++
		}

		sb.WriteString(fmt.Sprintf("%d. Execute the script", stepNum))
		if hasParams {
			sb.WriteString(":\n")
			sb.WriteString("```bash\n")
			sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/%s/play' \\\n", host, example.ID))
			sb.WriteString("  -H 'Content-Type: application/json' \\\n")
			sb.WriteString("  -d '{\n    \"params\": {\n")

			if example.MCPInputSchema != nil {
				if properties, ok := example.MCPInputSchema["properties"].(map[string]interface{}); ok {
					i := 0
					propCount := len(properties)
					for paramName := range properties {
						comma := ","
						if i == propCount-1 {
							comma = ""
						}
						sb.WriteString(fmt.Sprintf("      \"%s\": \"value\"%s\n", paramName, comma))
						i++
					}
				}
			} else {
				i := 0
				varCount := len(example.Variables)
				for varName := range example.Variables {
					comma := ","
					if i == varCount-1 {
						comma = ""
					}
					sb.WriteString(fmt.Sprintf("      \"%s\": \"value\"%s\n", varName, comma))
					i++
				}
			}
			sb.WriteString("    }\n  }'\n")
		} else {
			sb.WriteString(":\n")
			sb.WriteString("```bash\n")
			sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/%s/play'\n", host, example.ID))
		}
		sb.WriteString("```\n\n")
		stepNum++

		sb.WriteString(fmt.Sprintf("%d. Present the extracted data to the user.\n\n", stepNum))
	}

	// 最佳实践
	sb.WriteString("## Guidelines\n\n")
	if needListAPI {
		sb.WriteString("- **Always fetch script list first** to see available scripts and their parameters\n")
		sb.WriteString("- **Check parameter requirements** - look at the `required` field for each parameter\n")
	} else {
		sb.WriteString("- **Review script details** carefully including parameters and their requirements\n")
	}
	sb.WriteString("- **Match URLs carefully** - ensure the script's target URL matches the user's request\n")
	sb.WriteString("- **Check parameter descriptions** - they provide context about what values are expected\n")
	sb.WriteString("- **Handle errors gracefully** - if execution fails, explain the error to the user\n")
	sb.WriteString("- **Present data clearly** - format extracted data in a readable way for the user\n")
	sb.WriteString("- **Don't assume parameters** - if a required parameter is unclear, ask the user for clarification\n")
	if !isExportAll {
		sb.WriteString("- **Stay within scope** - only use the scripts provided in this SKILL.md file\n")
	}
	sb.WriteString("\n")

	// 注意事项
	sb.WriteString("## Important Notes\n\n")
	sb.WriteString("- The browser must be started before executing scripts\n")
	sb.WriteString("- Scripts run in the actual browser, so execution may take a few seconds\n")
	sb.WriteString("- Some scripts may require authentication cookies or specific browser state\n")
	sb.WriteString("- Always replace `<host>` with the actual Bret API host address\n\n")

	return sb.String()
}
