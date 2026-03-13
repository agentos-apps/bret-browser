package api

import (
	"net/http"
	"time"

	"litevar/bret-browser/backend/agent"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	sdkagent "github.com/Ingenimax/agent-sdk-go/pkg/agent"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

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

	h.reloadLLM(c)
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

	h.reloadLLM(c)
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

	h.reloadLLM(c)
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

func (h *Handler) reloadLLM(c *gin.Context) {
	if h.agentManager == nil {
		return
	}

	type agentManagerInterface interface{ ReloadLLM() error }
	if am, ok := h.agentManager.(agentManagerInterface); ok {
		if err := am.ReloadLLM(); err != nil {
			logger.Warn(c.Request.Context(), "Agent failed to reload LLM: %v", err)
		}
	}
}
