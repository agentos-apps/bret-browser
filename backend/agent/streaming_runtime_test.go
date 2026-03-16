package agent

import (
	"context"
	"testing"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
)

func TestProcessAgentStreamEventTracksToolCallLifecycle(t *testing.T) {
	assistantMsg := &ChatMessage{ID: "msg-1", Role: "assistant"}
	toolCallMapByID := make(map[string]*ToolCall)
	toolCallMapByName := make(map[string]*ToolCall)
	streamChan := make(chan StreamChunk, 4)

	callEvent := interfaces.AgentStreamEvent{
		Type: interfaces.AgentEventToolCall,
		ToolCall: &interfaces.ToolCallEvent{
			ID:        "tool-1",
			Name:      "browser_snapshot",
			Status:    "starting",
			Arguments: `{"instructions":"截图","limit":1}`,
		},
	}
	if err := processAgentStreamEvent(context.Background(), callEvent, assistantMsg, toolCallMapByID, toolCallMapByName, streamChan); err != nil {
		t.Fatalf("处理 tool_call 事件失败: %v", err)
	}
	chunk := <-streamChan
	if chunk.ToolCall == nil || chunk.ToolCall.ToolName != "browser_snapshot" {
		t.Fatalf("tool_call chunk 不符合预期: %+v", chunk)
	}
	if len(assistantMsg.ToolCalls) != 1 {
		t.Fatalf("assistantMsg 应记录 1 个工具调用，实际=%d", len(assistantMsg.ToolCalls))
	}
	if chunk.ToolCall.Instructions != "截图" {
		t.Fatalf("instructions 解析失败: %+v", chunk.ToolCall)
	}

	resultEvent := interfaces.AgentStreamEvent{
		Type: interfaces.AgentEventToolResult,
		ToolCall: &interfaces.ToolCallEvent{
			ID:     "tool-1",
			Name:   "browser_snapshot",
			Status: "completed",
			Result: "ok",
		},
	}
	if err := processAgentStreamEvent(context.Background(), resultEvent, assistantMsg, toolCallMapByID, toolCallMapByName, streamChan); err != nil {
		t.Fatalf("处理 tool_result 事件失败: %v", err)
	}
	chunk = <-streamChan
	if chunk.ToolCall == nil || chunk.ToolCall.Status != "success" || chunk.ToolCall.Result != "ok" {
		t.Fatalf("tool_result chunk 状态更新失败: %+v", chunk)
	}
}

func TestProcessAgentStreamEventPropagatesErrors(t *testing.T) {
	streamChan := make(chan StreamChunk, 1)
	err := processAgentStreamEvent(context.Background(), interfaces.AgentStreamEvent{
		Type:  interfaces.AgentEventError,
		Error: context.DeadlineExceeded,
	}, &ChatMessage{}, map[string]*ToolCall{}, map[string]*ToolCall{}, streamChan)
	if err == nil || err.Error() != context.DeadlineExceeded.Error() {
		t.Fatalf("应透传 AgentEventError，实际=%v", err)
	}
}
