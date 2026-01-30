package api

import (
	"net/http"
	"strings"

	btools "litevar/bret-browser/backend/bridge"
	"github.com/gin-gonic/gin"
)

// ToolRegistryHandler 处理 Electron 回调注册
type ToolRegistryHandler struct {
	registry *btools.CallbackRegistry
}

func NewToolRegistryHandler(registry *btools.CallbackRegistry) *ToolRegistryHandler {
	return &ToolRegistryHandler{registry: registry}
}

// RegisterTools POST /api/v1/tools/register
// body: { client_id, callback_url, token }
func (h *ToolRegistryHandler) RegisterTools(c *gin.Context) {
	if h.registry == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "tool registry not initialized"})
		return
	}

	var req struct {
		ClientID    string `json:"client_id" binding:"required"`
		CallbackURL string `json:"callback_url" binding:"required"`
		Token       string `json:"token"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request"})
		return
	}

	req.CallbackURL = strings.TrimSpace(req.CallbackURL)
	if req.CallbackURL == "" || req.ClientID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "client_id or callback_url missing"})
		return
	}

	h.registry.Register(req.ClientID, req.CallbackURL, req.Token)
	c.JSON(http.StatusOK, gin.H{"success": true})
}
