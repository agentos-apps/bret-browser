package api

import (
	"encoding/json"
	"fmt"
	"net/http"

	"litevar/bret-browser/backend/agent"
	btools "litevar/bret-browser/backend/bridge"
	"litevar/bret-browser/backend/pkg/logger"
	"github.com/gin-gonic/gin"
)

// ChatHandler 提供简化的聊天 API（携带 client_id）
type ChatHandler struct {
	manager *agent.AgentManager
}

func NewChatHandler(manager *agent.AgentManager) *ChatHandler {
	return &ChatHandler{manager: manager}
}

// CreateSession POST /api/v1/chat/session
// body: { client_id, llm_config_id? }
func (h *ChatHandler) CreateSession(c *gin.Context) {
	if h.manager == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "agent manager not initialized"})
		return
	}

	var req struct {
		ClientID    string `json:"client_id" binding:"required"`
		LLMConfigID string `json:"llm_config_id"`
	}

	if err := c.ShouldBindJSON(&req); err != nil || req.ClientID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "client_id required"})
		return
	}

	session := h.manager.CreateSessionWithClient(req.LLMConfigID, req.ClientID)
	c.JSON(http.StatusOK, gin.H{"session": session})
}

// Chat POST /api/v1/chat (SSE stream)
// body: { client_id, session_id?, llm_config_id?, message }
func (h *ChatHandler) Chat(c *gin.Context) {
	if h.manager == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "agent manager not initialized"})
		return
	}

	var req struct {
		ClientID    string `json:"client_id" binding:"required"`
		SessionID   string `json:"session_id"`
		LLMConfigID string `json:"llm_config_id"`
		Message     string `json:"message" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil || req.ClientID == "" || req.Message == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "client_id and message are required"})
		return
	}

	sessionID := req.SessionID
	if sessionID == "" {
		session := h.manager.CreateSessionWithClient(req.LLMConfigID, req.ClientID)
		sessionID = session.ID
	} else {
		h.manager.UpdateSessionClientID(sessionID, req.ClientID)
	}

	// SSE headers
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("Transfer-Encoding", "chunked")
	c.Header("X-Accel-Buffering", "no")
	c.Header("X-Session-ID", sessionID)

	streamChan := make(chan agent.StreamChunk, 10)

	w := c.Writer
	flusher, ok := w.(http.Flusher)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "streaming not supported"})
		return
	}

	ctx := btools.WithClientID(c.Request.Context(), req.ClientID)

	go func() {
		if err := h.manager.SendMessage(ctx, sessionID, req.Message, streamChan); err != nil {
			logger.Warn(ctx, "Chat handler send message failed: %v", err)
		}
	}()

	for {
		select {
		case <-ctx.Done():
			logger.Info(ctx, "Client disconnected, stopping stream")
			return
		case chunk, ok := <-streamChan:
			if !ok {
				return
			}
			data, err := json.Marshal(chunk)
			if err != nil {
				logger.Warn(ctx, "Failed to serialize data chunk: %v", err)
				continue
			}
			fmt.Fprintf(w, "data: %s\n\n", string(data))
			flusher.Flush()
		}
	}
}
