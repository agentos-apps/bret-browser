package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/Ingenimax/agent-sdk-go/pkg/agent"
	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
	"github.com/google/uuid"
)

func (am *AgentManager) SendMessage(ctx context.Context, userID, sessionID, userMessage string, contexts []MessageContext, streamChan chan<- StreamChunk) error {
	defer close(streamChan)

	if am.llmClient == nil {
		streamChan <- StreamChunk{Type: "error", Error: "LLM is not configured, please configure it in the LLM management page"}
		return fmt.Errorf("LLM is not configured")
	}

	session, err := am.GetSession(userID, sessionID)
	if err != nil {
		streamChan <- StreamChunk{Type: "error", Error: err.Error()}
		return err
	}

	contextBuilder := NewContextBuilder()
	builtContext := contextBuilder.Build(userMessage, contexts)
	runInput := builtContext.FinalUserMsg

	agentInstances, err := am.ensureAgentInstances(sessionID, userID, session.LLMConfigID)
	if err != nil {
		streamChan <- StreamChunk{Type: "error", Error: fmt.Sprintf("Failed to create Agent instances: %v", err)}
		return fmt.Errorf("failed to create agent instances: %w", err)
	}

	agentCtx := am.buildConversationContext(ctx, sessionID)
	if err := am.hydrateSessionMemory(agentCtx, session, agentInstances); err != nil {
		logger.Warn(ctx, "Failed to hydrate session memory for %s: %v", sessionID, err)
	}

	userMsg := ChatMessage{
		ID:            uuid.New().String(),
		Role:          "user",
		Content:       userMessage,
		MemoryContent: builtContext.MemoryUserMsg,
		Timestamp:     time.Now(),
	}
	am.appendUserMessage(session, userMsg)
	am.saveUserMessage(userID, sessionID, userMsg)

	assistantMsg := ChatMessage{
		ID:        uuid.New().String(),
		Role:      "assistant",
		Content:   "",
		Timestamp: time.Now(),
		ToolCalls: []*ToolCall{},
	}
	streamChan <- StreamChunk{Type: "message", Content: "", MessageID: assistantMsg.ID}

	complexity, err := am.evaluateTaskComplexity(ctx, sessionID, runInput)
	if err != nil {
		logger.Warn(ctx, "Failed to evaluate task complexity: %v, using direct response", err)
		complexity = defaultDirectTaskComplexity("Evaluation error, defaulting to direct response", "评估失败，直接回复")
	}

	logger.Info(ctx, "[SendMessage] Complexity evaluation: NeedTools=%v, ComplexMode=%s, Message='%s'",
		complexity.NeedTools, complexity.ComplexMode, userMessage)

	if !complexity.NeedTools {
		return am.runDirectResponsePath(ctx, agentCtx, session, userID, sessionID, runInput, builtContext.MemoryUserMsg, assistantMsg, agentInstances, complexity, streamChan)
	}

	return am.runToolAgentPath(ctx, agentCtx, session, userID, sessionID, runInput, assistantMsg, agentInstances, complexity, streamChan)
}

func (am *AgentManager) runDirectResponsePath(ctx, agentCtx context.Context, session *ChatSession, userID, sessionID, runInput, memoryUserMsg string, assistantMsg ChatMessage, agentInstances *AgentInstances, complexity *TaskComplexity, streamChan chan<- StreamChunk) error {
	logger.Info(ctx, "[SendMessage] ✓ Taking direct response path (no tools needed)")
	logger.Info(ctx, "[DirectLLM] Task doesn't need tools: %s", complexity.Reasoning)

	if complexity.DirectResponse != "" {
		assistantMsg.Content = complexity.DirectResponse
		for i := 0; i < len(complexity.DirectResponse); i += 20 {
			end := i + 20
			if end > len(complexity.DirectResponse) {
				end = len(complexity.DirectResponse)
			}
			streamChan <- StreamChunk{Type: "message", Content: complexity.DirectResponse[i:end], MessageID: assistantMsg.ID}
			time.Sleep(10 * time.Millisecond)
		}

		if agentInstances.SharedMemory != nil {
			if err := agentInstances.SharedMemory.AddMessage(agentCtx, interfaces.Message{Role: interfaces.MessageRoleUser, Content: memoryUserMsg}); err != nil {
				logger.Warn(ctx, "Failed to persist user turn into shared memory: %v", err)
			}
			if err := agentInstances.SharedMemory.AddMessage(agentCtx, interfaces.Message{Role: interfaces.MessageRoleAssistant, Content: assistantMsg.Content}); err != nil {
				logger.Warn(ctx, "Failed to persist assistant turn into shared memory: %v", err)
			}
		}
	} else {
		streamEvents, err := agentInstances.SimpleAgent.RunStream(agentCtx, runInput)
		if err != nil {
			logger.Warn(ctx, "Direct response failed: %v, falling back to agent with tools", err)
			complexity.NeedTools = true
			return am.runToolAgentPath(ctx, agentCtx, session, userID, sessionID, runInput, assistantMsg, agentInstances, complexity, streamChan)
		}

		for event := range streamEvents {
			switch event.Type {
			case interfaces.AgentEventContent:
				assistantMsg.Content += event.Content
				streamChan <- StreamChunk{Type: "message", Content: event.Content, MessageID: assistantMsg.ID}
			case interfaces.AgentEventError:
				streamChan <- StreamChunk{Type: "error", Error: event.Content}
				return fmt.Errorf("direct response error: %s", event.Content)
			}
		}
	}

	streamChan <- StreamChunk{Type: "done", MessageID: assistantMsg.ID}
	am.appendAssistantMessage(session, assistantMsg)
	am.saveAssistantMessage(userID, sessionID, assistantMsg)
	return nil
}

func (am *AgentManager) runToolAgentPath(ctx, agentCtx context.Context, session *ChatSession, userID, sessionID, runInput string, assistantMsg ChatMessage, agentInstances *AgentInstances, complexity *TaskComplexity, streamChan chan<- StreamChunk) error {
	selectedAgent := selectAgentByComplexity(agentInstances, complexity)
	if selectedAgent == nil {
		streamChan <- StreamChunk{Type: "error", Error: fmt.Sprintf("Selected agent for session %s is not initialized", sessionID)}
		return fmt.Errorf("selected agent for session %s is not initialized", sessionID)
	}

	streamEvents, err := selectedAgent.RunStream(agentCtx, runInput)
	if err != nil {
		streamChan <- StreamChunk{Type: "error", Error: err.Error()}
		return err
	}

	toolCallMapByID := make(map[string]*ToolCall)
	toolCallMapByName := make(map[string]*ToolCall)

	for {
		select {
		case <-ctx.Done():
			logger.Info(ctx, "Request cancelled by client, stopping message processing")
			return ctx.Err()
		case event, ok := <-streamEvents:
			if !ok {
				am.appendAssistantMessage(session, assistantMsg)
				am.saveAssistantMessage(userID, sessionID, assistantMsg)
				am.saveSession(sessionID, session)
				streamChan <- StreamChunk{Type: "done", MessageID: assistantMsg.ID}
				return nil
			}

			if err := processAgentStreamEvent(ctx, event, &assistantMsg, toolCallMapByID, toolCallMapByName, streamChan); err != nil {
				streamChan <- StreamChunk{Type: "error", Error: err.Error()}
				return err
			}
		}
	}
}

func selectAgentByComplexity(agentInstances *AgentInstances, complexity *TaskComplexity) *agent.Agent {
	switch complexity.ComplexMode {
	case ComplexModeComplex:
		return agentInstances.ComplexAgent
	case ComplexModeMedium:
		return agentInstances.MediumAgent
	default:
		return agentInstances.SimpleAgent
	}
}

func processAgentStreamEvent(ctx context.Context, event interfaces.AgentStreamEvent, assistantMsg *ChatMessage, toolCallMapByID, toolCallMapByName map[string]*ToolCall, streamChan chan<- StreamChunk) error {
	switch event.Type {
	case interfaces.AgentEventContent:
		assistantMsg.Content += event.Content
		streamChan <- StreamChunk{Type: "message", Content: event.Content, MessageID: assistantMsg.ID}
	case interfaces.AgentEventToolResult:
		if event.ToolCall == nil {
			logger.Error(ctx, "Tool result event missing ToolCall information")
			return nil
		}
		return handleToolResultEvent(ctx, event, toolCallMapByID, toolCallMapByName, streamChan)
	case interfaces.AgentEventToolCall:
		if event.ToolCall == nil {
			logger.Error(ctx, "Tool call event missing ToolCall information")
			return nil
		}
		handleToolCallEvent(ctx, assistantMsg, event, toolCallMapByID, toolCallMapByName, streamChan)
	case interfaces.AgentEventThinking:
		logger.Debug(ctx, "Agent thinking: %s", event.ThinkingStep)
	case interfaces.AgentEventError:
		return event.Error
	}
	return nil
}

func handleToolResultEvent(ctx context.Context, event interfaces.AgentStreamEvent, toolCallMapByID, toolCallMapByName map[string]*ToolCall, streamChan chan<- StreamChunk) error {
	tc := event.ToolCall
	var toolCall *ToolCall
	if tc.ID != "" {
		toolCall = toolCallMapByID[tc.ID]
	}
	if toolCall == nil {
		toolCall = toolCallMapByName[tc.Name]
	}
	if toolCall == nil {
		logger.Warn(ctx, "[ToolResult Event] Tool call not found in map: name=%s id=%s", tc.Name, tc.ID)
		return nil
	}

	resultData := tc.Result
	if resultData == "" && event.Content != "" {
		resultData = event.Content
	}
	if resultData == "" && event.Metadata != nil {
		if result, ok := event.Metadata["result"].(string); ok && result != "" {
			resultData = result
		}
	}

	switch tc.Status {
	case "executing":
		toolCall.Status = "calling"
		toolCall.Message = "执行中..."
	case "completed":
		toolCall.Status = "success"
		toolCall.Message = "调用成功"
		toolCall.Result = resultData
	case "error":
		toolCall.Status = "error"
		toolCall.Message = "调用失败"
		toolCall.Result = resultData
	}

	streamChan <- StreamChunk{Type: "tool_call", ToolCall: toolCall}
	return nil
}

func handleToolCallEvent(ctx context.Context, assistantMsg *ChatMessage, event interfaces.AgentStreamEvent, toolCallMapByID, toolCallMapByName map[string]*ToolCall, streamChan chan<- StreamChunk) {
	tc := event.ToolCall

	var toolCall *ToolCall
	if tc.ID != "" {
		toolCall = toolCallMapByID[tc.ID]
	}
	if toolCall == nil {
		toolCall = toolCallMapByName[tc.Name]
	}
	if toolCall == nil {
		toolCall = &ToolCall{
			ID:        tc.ID,
			ToolName:  tc.Name,
			Status:    "calling",
			Timestamp: time.Now(),
			Arguments: map[string]interface{}{},
		}

		if tc.Arguments != "" {
			var args map[string]interface{}
			if err := json.Unmarshal([]byte(tc.Arguments), &args); err == nil {
				if instructions, ok := args["instructions"].(string); ok {
					toolCall.Instructions = instructions
					delete(args, "instructions")
				}
				toolCall.Arguments = args
			} else {
				logger.Error(ctx, "[ToolCall Event] Failed to parse arguments JSON: %v", err)
			}
		}

		if tc.ID != "" {
			toolCallMapByID[tc.ID] = toolCall
		}
		toolCallMapByName[tc.Name] = toolCall
		assistantMsg.ToolCalls = append(assistantMsg.ToolCalls, toolCall)
	}

	streamChan <- StreamChunk{Type: "tool_call", ToolCall: toolCall}
}

func (am *AgentManager) appendUserMessage(session *ChatSession, userMsg ChatMessage) {
	am.mu.Lock()
	defer am.mu.Unlock()
	session.Messages = append(session.Messages, userMsg)
	session.UpdatedAt = time.Now()
}

func (am *AgentManager) appendAssistantMessage(session *ChatSession, assistantMsg ChatMessage) {
	am.mu.Lock()
	defer am.mu.Unlock()
	session.Messages = append(session.Messages, assistantMsg)
	session.UpdatedAt = time.Now()
}

func (am *AgentManager) saveUserMessage(userID, sessionID string, userMsg ChatMessage) {
	dbUserMsg := &models.AgentMessage{
		ID:            userMsg.ID,
		UserID:        userID,
		SessionID:     sessionID,
		Role:          userMsg.Role,
		Content:       userMsg.Content,
		MemoryContent: userMsg.MemoryContent,
		Timestamp:     userMsg.Timestamp,
	}
	if err := am.db.SaveAgentMessage(dbUserMsg); err != nil {
		logger.Warn(am.ctx, "Failed to save user message to database: %v", err)
	}
}

func (am *AgentManager) saveAssistantMessage(userID, sessionID string, assistantMsg ChatMessage) {
	var toolCallsData []map[string]interface{}
	for _, tc := range assistantMsg.ToolCalls {
		toolCallsData = append(toolCallsData, map[string]interface{}{
			"id":           tc.ID,
			"tool_name":    tc.ToolName,
			"status":       tc.Status,
			"message":      tc.Message,
			"instructions": tc.Instructions,
			"arguments":    tc.Arguments,
			"result":       tc.Result,
			"timestamp":    tc.Timestamp.Format(time.RFC3339),
		})
	}

	dbAssistantMsg := &models.AgentMessage{
		ID:        assistantMsg.ID,
		UserID:    userID,
		SessionID: sessionID,
		Role:      assistantMsg.Role,
		Content:   assistantMsg.Content,
		Timestamp: assistantMsg.Timestamp,
		ToolCalls: toolCallsData,
	}
	if err := am.db.SaveAgentMessage(dbAssistantMsg); err != nil {
		logger.Warn(am.ctx, "Failed to save assistant message to database: %v", err)
	}
}

func (am *AgentManager) saveSession(sessionID string, session *ChatSession) {
	dbSession := &models.AgentSession{
		ID:          sessionID,
		UserID:      session.UserID,
		LLMConfigID: session.LLMConfigID,
		CreatedAt:   session.CreatedAt,
		UpdatedAt:   session.UpdatedAt,
	}
	if err := am.db.SaveAgentSession(dbSession); err != nil {
		logger.Warn(am.ctx, "Failed to update session timestamp: %v", err)
	}
}
