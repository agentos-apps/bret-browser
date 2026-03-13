package api

import (
	"net/http"
	"strconv"
	"strings"

	"litevar/bret-browser/backend/models"

	"github.com/gin-gonic/gin"
)

// ListScriptExecutions 列出脚本执行记录（支持分页和搜索）
func (h *Handler) ListScriptExecutions(c *gin.Context) {
	page := 1
	pageSize := 20
	if pageStr := c.Query("page"); pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil && p > 0 {
			page = p
		}
	}
	if pageSizeStr := c.Query("page_size"); pageSizeStr != "" {
		if ps, err := strconv.Atoi(pageSizeStr); err == nil && ps > 0 && ps <= 100 {
			pageSize = ps
		}
	}

	scriptID := c.Query("script_id")
	searchQuery := c.Query("search")
	successFilter := c.Query("success")

	executions, err := h.db.ListScriptExecutions(scriptID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getExecutionRecordsFailed"})
		return
	}

	filteredExecutions := make([]*models.ScriptExecution, 0)
	for _, exec := range executions {
		if searchQuery != "" && !strings.Contains(strings.ToLower(exec.ScriptName), strings.ToLower(searchQuery)) {
			continue
		}
		if successFilter != "" {
			isSuccess := successFilter == "true"
			if exec.Success != isSuccess {
				continue
			}
		}

		if exec.VideoPath != "" {
			exec.VideoPath = "/files/" + exec.VideoPath
		}

		filteredExecutions = append(filteredExecutions, exec)
	}

	total := len(filteredExecutions)
	start := (page - 1) * pageSize
	end := start + pageSize
	if start >= total {
		filteredExecutions = []*models.ScriptExecution{}
	} else if end > total {
		filteredExecutions = filteredExecutions[start:total]
	} else {
		filteredExecutions = filteredExecutions[start:end]
	}

	c.JSON(http.StatusOK, gin.H{
		"executions": filteredExecutions,
		"total":      total,
		"page":       page,
		"page_size":  pageSize,
	})
}

// GetScriptExecution 获取单个执行记录详情
func (h *Handler) GetScriptExecution(c *gin.Context) {
	id := c.Param("id")

	execution, err := h.db.GetScriptExecution(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.executionRecordNotFound"})
		return
	}

	c.JSON(http.StatusOK, execution)
}

// DeleteScriptExecution 删除执行记录
func (h *Handler) DeleteScriptExecution(c *gin.Context) {
	id := c.Param("id")

	if err := h.db.DeleteScriptExecution(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteExecutionRecordFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.executionRecordDeleted"})
}

// BatchDeleteScriptExecutions 批量删除执行记录
func (h *Handler) BatchDeleteScriptExecutions(c *gin.Context) {
	var req struct {
		IDs []string `json:"ids" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	if len(req.IDs) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.selectExecutionRecords"})
		return
	}

	successCount := 0
	for _, id := range req.IDs {
		if err := h.db.DeleteScriptExecution(id); err == nil {
			successCount++
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "execution.messages.batchDeleteSuccess",
		"count":   successCount,
	})
}
