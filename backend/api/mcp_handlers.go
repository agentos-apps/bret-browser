package api

import (
	"fmt"
	"net/http"

	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/llm"

	"github.com/gin-gonic/gin"
)

// GenerateMCPConfig 使用 LLM 自动生成 MCP 配置
func (h *Handler) GenerateMCPConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	script, err := h.db.GetScriptForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.scriptNotFound"})
		return
	}

	selected, err := h.db.GetEffectiveLLMConfigForUser(userID)
	if err != nil || selected == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "No LLM configuration available"})
		return
	}

	actionsJSON := fmt.Sprintf("Script Variables: %+v\nActions: %s", script.Variables, script.GetActionsWithoutSemanticInfoJSON())

	extractor, err := llm.NewExtractor(&config.LLMConfig{
		Name:     selected.Name,
		Provider: selected.Provider,
		APIKey:   selected.APIKey,
		Model:    selected.Model,
		BaseURL:  selected.BaseURL,
	}, h.db)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to get LLM extractor: " + err.Error()})
		return
	}

	resp, err := extractor.GetMCPInfo(c.Request.Context(), script.Name, script.Description, script.URL, actionsJSON)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate config: " + err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"result": resp,
	})
}

// ToggleScriptMCPCommand 设置/取消脚本为 MCP 命令
func (h *Handler) ToggleScriptMCPCommand(c *gin.Context) {
	userID := currentUserID(c)
	scriptID := c.Param("id")

	var req struct {
		IsMCPCommand          bool                   `json:"is_mcp_command"`
		MCPCommandName        string                 `json:"mcp_command_name"`
		MCPCommandDescription string                 `json:"mcp_command_description"`
		MCPInputSchema        map[string]interface{} `json:"mcp_input_schema"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(400, gin.H{"error": "error.invalidParams"})
		return
	}

	script, err := h.db.GetScriptForUser(userID, scriptID)
	if err != nil {
		c.JSON(404, gin.H{"error": "error.scriptNotFound"})
		return
	}

	if req.IsMCPCommand {
		if req.MCPCommandName == "" {
			c.JSON(400, gin.H{"error": "error.mcpCommandNameEmpty"})
			return
		}

		scripts, err := h.db.ListScriptsForUser(userID)
		if err == nil {
			for _, s := range scripts {
				if s.ID != scriptID && s.IsMCPCommand && s.MCPCommandName == req.MCPCommandName {
					c.JSON(400, gin.H{"error": "error.mcpCommandNameUsed"})
					return
				}
			}
		}
	}

	script.IsMCPCommand = req.IsMCPCommand
	script.MCPCommandName = req.MCPCommandName
	script.MCPCommandDescription = req.MCPCommandDescription
	script.MCPInputSchema = req.MCPInputSchema

	if err := h.db.SaveScriptForUser(userID, script); err != nil {
		c.JSON(500, gin.H{"error": "error.updateScriptFailed"})
		return
	}

	h.syncMCPRegistration(c, script)

	messageKey := "success.mcpCommandDisabled"
	if req.IsMCPCommand {
		messageKey = "success.mcpCommandSet"
	}

	c.JSON(200, gin.H{
		"message": messageKey,
		"script":  script,
	})
}

// GetMCPStatus 获取 MCP 服务状态
func (h *Handler) GetMCPStatus(c *gin.Context) {
	if h.mcpServer == nil {
		c.JSON(200, gin.H{
			"running":       false,
			"commands":      []interface{}{},
			"command_count": 0,
		})
		return
	}

	status := h.mcpServer.GetStatus()
	c.JSON(200, status)
}

// ListMCPCommands 列出所有 MCP 命令
func (h *Handler) ListMCPCommands(c *gin.Context) {
	userID := currentUserID(c)
	scripts, err := h.db.ListScriptsForUser(userID)
	if err != nil {
		c.JSON(500, gin.H{"error": "error.getScriptListFailed"})
		return
	}

	commands := []map[string]interface{}{}
	for _, script := range scripts {
		if script.IsMCPCommand {
			commands = append(commands, map[string]interface{}{
				"id":          script.ID,
				"name":        script.Name,
				"command":     script.MCPCommandName,
				"description": script.MCPCommandDescription,
				"created_at":  script.CreatedAt,
			})
		}
	}

	c.JSON(200, gin.H{
		"commands": commands,
		"count":    len(commands),
	})
}
