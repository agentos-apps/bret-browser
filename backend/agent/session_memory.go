package agent

import (
	"context"
	"strings"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
)

type SessionMemory struct {
	base interfaces.Memory
}

func NewSessionMemory(base interfaces.Memory) *SessionMemory {
	return &SessionMemory{base: base}
}

func (m *SessionMemory) AddMessage(ctx context.Context, message interfaces.Message) error {
	sanitized := message
	if message.Role == interfaces.MessageRoleUser {
		sanitized.Content = sanitizeUserMessage(message.Content)
	}
	return m.base.AddMessage(ctx, sanitized)
}

func (m *SessionMemory) GetMessages(ctx context.Context, options ...interfaces.GetMessagesOption) ([]interfaces.Message, error) {
	return m.base.GetMessages(ctx, options...)
}

func (m *SessionMemory) Clear(ctx context.Context) error {
	return m.base.Clear(ctx)
}

func sanitizeUserMessage(content string) string {
	trimmed := strings.TrimSpace(content)
	if !strings.Contains(trimmed, userRequestHeader) {
		return trimmed
	}
	idx := strings.LastIndex(trimmed, userRequestHeader)
	if idx < 0 {
		return trimmed
	}
	userRequest := strings.TrimSpace(trimmed[idx+len(userRequestHeader):])
	persistentBlocks := extractPersistentContextBlocks(trimmed[:idx])
	if userRequest == "" && len(persistentBlocks) == 0 {
		return trimmed
	}
	if len(persistentBlocks) == 0 {
		return userRequest
	}

	parts := append([]string{}, persistentBlocks...)
	if userRequest != "" {
		parts = append(parts, userRequestHeader+"\n"+userRequest)
	}
	return strings.Join(parts, "\n\n")
}

func extractPersistentContextBlocks(content string) []string {
	blocks := make([]string, 0)
	remaining := content

	for {
		start := strings.Index(remaining, persistentContextHeaderPrefix)
		if start < 0 {
			break
		}
		remaining = remaining[start:]

		end := strings.Index(remaining, contextBlockEndMarker)
		if end < 0 {
			break
		}

		block := strings.TrimSpace(remaining[:end+len(contextBlockEndMarker)])
		if block != "" {
			blocks = append(blocks, block)
		}
		remaining = remaining[end+len(contextBlockEndMarker):]
	}

	return blocks
}
