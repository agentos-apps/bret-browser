package agent

import (
	"fmt"
	"time"

	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/google/uuid"
)

func (am *AgentManager) loadSessionsFromDB() error {
	dbSessions, err := am.db.ListAgentSessions()
	if err != nil {
		return fmt.Errorf("failed to list agent sessions: %w", err)
	}

	logger.Info(am.ctx, "Loaded %d sessions from database", len(dbSessions))

	for _, dbSession := range dbSessions {
		dbMessages, err := am.db.ListAgentMessagesForUser(dbSession.UserID, dbSession.ID)
		if err != nil {
			logger.Warn(am.ctx, "Failed to load messages for session %s: %v", dbSession.ID, err)
			continue
		}

		messages := make([]ChatMessage, 0, len(dbMessages))
		for _, dbMsg := range dbMessages {
			toolCalls := make([]*ToolCall, 0, len(dbMsg.ToolCalls))
			for _, tc := range dbMsg.ToolCalls {
				toolCall := &ToolCall{
					ID:           getStringFromMap(tc, "id"),
					ToolName:     getStringFromMap(tc, "tool_name"),
					Status:       getStringFromMap(tc, "status"),
					Message:      getStringFromMap(tc, "message"),
					Instructions: getStringFromMap(tc, "instructions"),
					Result:       getStringFromMap(tc, "result"),
				}
				if args, ok := tc["arguments"].(map[string]interface{}); ok {
					toolCall.Arguments = args
				}
				if tsStr, ok := tc["timestamp"].(string); ok {
					if ts, err := time.Parse(time.RFC3339, tsStr); err == nil {
						toolCall.Timestamp = ts
					}
				}
				toolCalls = append(toolCalls, toolCall)
			}

			messages = append(messages, ChatMessage{
				ID:            dbMsg.ID,
				Role:          dbMsg.Role,
				Content:       dbMsg.Content,
				MemoryContent: dbMsg.MemoryContent,
				Timestamp:     dbMsg.Timestamp,
				ToolCalls:     toolCalls,
			})
		}

		session := &ChatSession{
			ID:          dbSession.ID,
			UserID:      dbSession.UserID,
			LLMConfigID: dbSession.LLMConfigID,
			Messages:    messages,
			CreatedAt:   dbSession.CreatedAt,
			UpdatedAt:   dbSession.UpdatedAt,
		}

		am.sessions[session.ID] = session
		logger.Info(am.ctx, "Loaded session %s with %d messages (LLM: %s)", session.ID, len(messages), session.LLMConfigID)
	}

	return nil
}

func (am *AgentManager) resolveSessionLLMConfigID(userID, requestedID string) string {
	if requestedID != "" {
		cfg, err := am.db.GetLLMConfigForUserOrSystem(userID, requestedID)
		if err == nil && cfg != nil && cfg.IsActive {
			return cfg.ID
		}
		logger.Warn(am.ctx, "Requested LLM config is invalid or inactive: %s", requestedID)
	}

	effective, err := am.db.GetEffectiveLLMConfigForUser(userID)
	if err == nil && effective != nil && effective.IsActive {
		return effective.ID
	}

	logger.Warn(am.ctx, "No effective LLM config found for user %s", userID)
	return ""
}

func (am *AgentManager) CreateSession(userID, llmConfigID string) *ChatSession {
	am.mu.Lock()
	defer am.mu.Unlock()

	resolvedLLMID := am.resolveSessionLLMConfigID(userID, llmConfigID)
	session := &ChatSession{
		ID:          uuid.New().String(),
		UserID:      userID,
		LLMConfigID: resolvedLLMID,
		Messages:    []ChatMessage{},
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}

	am.sessions[session.ID] = session

	dbSession := &models.AgentSession{
		ID:          session.ID,
		UserID:      session.UserID,
		LLMConfigID: resolvedLLMID,
		CreatedAt:   session.CreatedAt,
		UpdatedAt:   session.UpdatedAt,
	}
	if err := am.db.SaveAgentSession(dbSession); err != nil {
		logger.Warn(am.ctx, "Failed to save session to database: %v", err)
	}

	logger.Info(am.ctx, "✓ Created session %s (LLM: %s), Agent instances will be created on demand", session.ID, resolvedLLMID)
	return session
}

func (am *AgentManager) GetSession(userID, sessionID string) (*ChatSession, error) {
	am.mu.RLock()
	defer am.mu.RUnlock()

	session, ok := am.sessions[sessionID]
	if !ok || session.UserID != userID {
		return nil, fmt.Errorf("Session not found: %s", sessionID)
	}
	return session, nil
}

func (am *AgentManager) ListSessions(userID string) []*ChatSession {
	am.mu.RLock()
	defer am.mu.RUnlock()

	sessions := make([]*ChatSession, 0, len(am.sessions))
	for _, session := range am.sessions {
		if session.UserID == userID {
			sessions = append(sessions, session)
		}
	}

	return sessions
}

func (am *AgentManager) DeleteSession(userID, sessionID string) error {
	am.mu.Lock()
	defer am.mu.Unlock()

	session, ok := am.sessions[sessionID]
	if !ok || session.UserID != userID {
		return fmt.Errorf("Session not found: %s", sessionID)
	}

	delete(am.sessions, sessionID)
	delete(am.agents, sessionID)

	if err := am.db.DeleteAgentSessionForUser(userID, sessionID); err != nil {
		logger.Warn(am.ctx, "Failed to delete session from database: %v", err)
	}

	return nil
}
