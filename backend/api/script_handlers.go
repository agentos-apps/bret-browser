package api

import (
	"fmt"
	"net/http"
	"time"

	"litevar/bret-browser/backend/models"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// SaveScript 保存脚本
func (h *Handler) SaveScript(c *gin.Context) {
	userID := currentUserID(c)

	var req struct {
		ID                    string                  `json:"id"` // 可选，更新时使用
		Name                  string                  `json:"name" binding:"required"`
		Description           string                  `json:"description"`
		URL                   string                  `json:"url" binding:"required"`
		Actions               []models.ScriptAction   `json:"actions" binding:"required"`
		DownloadedFiles       []models.DownloadedFile `json:"downloaded_files"` // 下载的文件列表
		Tags                  []string                `json:"tags"`
		IsMCPCommand          *bool                   `json:"is_mcp_command"`
		MCPCommandName        string                  `json:"mcp_command_name"`
		MCPCommandDescription string                  `json:"mcp_command_description"`
		MCPInputSchema        map[string]interface{}  `json:"mcp_input_schema"`
		Variables             map[string]string       `json:"variables"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	var duration int64
	if len(req.Actions) > 0 {
		duration = req.Actions[len(req.Actions)-1].Timestamp - req.Actions[0].Timestamp
	}

	id := req.ID
	if id == "" {
		id = uuid.New().String()
	}

	script := &models.Script{
		ID:              id,
		UserID:          userID,
		Name:            req.Name,
		Description:     req.Description,
		URL:             req.URL,
		Actions:         req.Actions,
		DownloadedFiles: req.DownloadedFiles,
		Tags:            req.Tags,
		Duration:        duration,
		CreatedAt:       time.Now(),
		UpdatedAt:       time.Now(),
		Variables:       req.Variables,
	}

	if req.IsMCPCommand != nil {
		script.IsMCPCommand = *req.IsMCPCommand
	}
	if req.MCPCommandName != "" {
		script.MCPCommandName = req.MCPCommandName
	}
	if req.MCPCommandDescription != "" {
		script.MCPCommandDescription = req.MCPCommandDescription
	}
	if req.MCPInputSchema != nil {
		script.MCPInputSchema = req.MCPInputSchema
	}

	if err := h.validateMCPCommandName(userID, script.ID, script.IsMCPCommand, script.MCPCommandName); err != nil {
		status := http.StatusInternalServerError
		if err.Error() == "error.mcpCommandNameEmpty" || err.Error() == "error.mcpCommandNameUsed" {
			status = http.StatusBadRequest
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}

	if err := h.db.SaveScriptForUser(userID, script); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveScriptFailed"})
		return
	}

	h.syncMCPRegistration(c, script)

	c.JSON(http.StatusOK, gin.H{
		"message": "success.scriptSaved",
		"script":  script,
	})
}

// ListScripts 列出所有脚本（支持分页和过滤）
func (h *Handler) ListScripts(c *gin.Context) {
	userID := currentUserID(c)

	page := 1
	pageSize := 20
	if p := c.Query("page"); p != "" {
		if parsed, err := fmt.Sscanf(p, "%d", &page); err != nil || parsed != 1 || page <= 0 {
			page = 1
		}
	}
	if ps := c.Query("page_size"); ps != "" {
		if parsed, err := fmt.Sscanf(ps, "%d", &pageSize); err != nil || parsed != 1 || pageSize <= 0 || pageSize > 100 {
			pageSize = 20
		}
	}

	group := c.Query("group")
	tag := c.Query("tag")

	scripts, err := h.db.ListScriptsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to get script list: " + err.Error()})
		return
	}

	filteredScripts := make([]*models.Script, 0)
	for _, script := range scripts {
		if group != "" && script.Group != group {
			continue
		}
		if tag != "" {
			hasTag := false
			for _, t := range script.Tags {
				if t == tag {
					hasTag = true
					break
				}
			}
			if !hasTag {
				continue
			}
		}
		filteredScripts = append(filteredScripts, script)
	}

	total := len(filteredScripts)
	start := (page - 1) * pageSize
	end := start + pageSize
	if start >= total {
		filteredScripts = []*models.Script{}
	} else if end > total {
		filteredScripts = filteredScripts[start:total]
	} else {
		filteredScripts = filteredScripts[start:end]
	}

	c.JSON(http.StatusOK, gin.H{
		"scripts":   filteredScripts,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

// GetScript 获取单个脚本详情
func (h *Handler) GetScript(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")
	script, err := h.db.GetScriptForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.scriptNotFound"})
		return
	}

	c.JSON(http.StatusOK, script)
}

// UpdateScript 更新脚本
func (h *Handler) UpdateScript(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	script, err := h.db.GetScriptForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.scriptNotFound"})
		return
	}

	var req struct {
		Name                  string                 `json:"name"`
		Description           string                 `json:"description"`
		URL                   string                 `json:"url"`
		Actions               []models.ScriptAction  `json:"actions"`
		Tags                  []string               `json:"tags"`
		IsMCPCommand          *bool                  `json:"is_mcp_command"`
		MCPCommandName        *string                `json:"mcp_command_name"`
		MCPCommandDescription *string                `json:"mcp_command_description"`
		MCPInputSchema        map[string]interface{} `json:"mcp_input_schema"`
		Variables             map[string]string      `json:"variables"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	if req.Name != "" {
		script.Name = req.Name
	}
	if req.Description != "" {
		script.Description = req.Description
	}
	if req.URL != "" {
		script.URL = req.URL
	}
	if req.Actions != nil {
		script.Actions = req.Actions
		if len(req.Actions) > 0 {
			script.Duration = req.Actions[len(req.Actions)-1].Timestamp - req.Actions[0].Timestamp
		}
	}
	if req.Variables != nil {
		script.Variables = req.Variables
	}
	if req.Tags != nil {
		script.Tags = req.Tags
	}
	if req.IsMCPCommand != nil {
		script.IsMCPCommand = *req.IsMCPCommand
	}
	if req.MCPCommandName != nil {
		script.MCPCommandName = *req.MCPCommandName
	}
	if req.MCPCommandDescription != nil {
		script.MCPCommandDescription = *req.MCPCommandDescription
	}
	if req.MCPInputSchema != nil {
		script.MCPInputSchema = req.MCPInputSchema
	}

	if err := h.validateMCPCommandName(userID, script.ID, script.IsMCPCommand, script.MCPCommandName); err != nil {
		status := http.StatusInternalServerError
		if err.Error() == "error.mcpCommandNameEmpty" || err.Error() == "error.mcpCommandNameUsed" {
			status = http.StatusBadRequest
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}

	if err := h.db.SaveScriptForUser(userID, script); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updateScriptFailed"})
		return
	}

	h.syncMCPRegistration(c, script)

	c.JSON(http.StatusOK, gin.H{
		"message": "success.scriptUpdated",
		"script":  script,
	})
}

// DeleteScript 删除脚本
func (h *Handler) DeleteScript(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	if err := h.db.DeleteScriptForUser(userID, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteScriptFailed"})
		return
	}

	if err := h.db.DeleteToolConfigByScriptIDForUser(userID, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteScriptFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.scriptDeleted"})
}
