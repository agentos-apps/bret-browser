package api

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/llm"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"
	"litevar/bret-browser/backend/storage"

	"github.com/gin-gonic/gin"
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

func (h *Handler) validateMCPCommandName(userID string, scriptID string, enabled bool, commandName string) error {
	if !enabled {
		return nil
	}
	if strings.TrimSpace(commandName) == "" {
		return fmt.Errorf("error.mcpCommandNameEmpty")
	}

	scripts, err := h.db.ListScriptsForUser(userID)
	if err != nil {
		return err
	}

	for _, script := range scripts {
		if script.ID == scriptID || !script.IsMCPCommand {
			continue
		}
		if script.MCPCommandName == commandName {
			return fmt.Errorf("error.mcpCommandNameUsed")
		}
	}

	return nil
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
