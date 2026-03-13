package api

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
	btools "litevar/bret-browser/backend/bridge"
)

// ToolRegistryHandler 处理 Electron 回调注册
type ToolRegistryHandler struct {
	registry *btools.CallbackRegistry
}

func NewToolRegistryHandler(registry *btools.CallbackRegistry) *ToolRegistryHandler {
	return &ToolRegistryHandler{registry: registry}
}

// RegisterTools POST /api/v1/tools/register
// body: { callback_url, token }
func (h *ToolRegistryHandler) RegisterTools(c *gin.Context) {
	if h.registry == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "tool registry not initialized"})
		return
	}

	var req struct {
		CallbackURL string `json:"callback_url" binding:"required"`
		Token       string `json:"token"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request"})
		return
	}

	req.CallbackURL = strings.TrimSpace(req.CallbackURL)
	if req.CallbackURL == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "callback_url missing"})
		return
	}
	if !isAllowedLocalCallbackURL(req.CallbackURL) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "callback_url must use local loopback http/https"})
		return
	}

	h.registry.Register(req.CallbackURL, req.Token)
	c.JSON(http.StatusOK, gin.H{"success": true})
}

func isAllowedLocalCallbackURL(raw string) bool {
	parsed, err := url.Parse(raw)
	if err != nil {
		return false
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return false
	}
	if parsed.Hostname() == "" || parsed.Port() == "" {
		return false
	}

	host := parsed.Hostname()
	return host == "localhost" || host == "127.0.0.1" || host == "::1"
}
