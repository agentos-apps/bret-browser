package agent

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
)

type recordingMemory struct {
	mu       sync.Mutex
	messages []interfaces.Message
	delay    time.Duration
}

func (m *recordingMemory) AddMessage(_ context.Context, message interfaces.Message) error {
	if m.delay > 0 {
		time.Sleep(m.delay)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.messages = append(m.messages, message)
	return nil
}

func (m *recordingMemory) GetMessages(_ context.Context, _ ...interfaces.GetMessagesOption) ([]interfaces.Message, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]interfaces.Message(nil), m.messages...), nil
}

func (m *recordingMemory) Clear(_ context.Context) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.messages = nil
	return nil
}

func TestHydrateSessionMemoryUsesStoredMemoryContent(t *testing.T) {
	mem := &recordingMemory{}
	am := &AgentManager{}
	session := &ChatSession{
		Messages: []ChatMessage{
			{Role: "user", Content: "原始提问", MemoryContent: "[持久上下文: memory]\n标题: 长期背景\n内容:\n记住这个偏好\n[上下文结束]\n\n[用户请求]\n原始提问"},
			{Role: "assistant", Content: "收到"},
		},
	}
	instances := &AgentInstances{SharedMemory: mem}

	if err := am.hydrateSessionMemory(context.Background(), session, instances); err != nil {
		t.Fatalf("hydrateSessionMemory returned error: %v", err)
	}

	got, err := mem.GetMessages(context.Background())
	if err != nil {
		t.Fatalf("GetMessages returned error: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("expected 2 messages, got %d", len(got))
	}
	if got[0].Content != session.Messages[0].MemoryContent {
		t.Fatalf("expected memory content to be hydrated, got %q", got[0].Content)
	}
}

func TestHydrateSessionMemorySerializesFirstHydration(t *testing.T) {
	mem := &recordingMemory{delay: 20 * time.Millisecond}
	am := &AgentManager{}
	session := &ChatSession{
		Messages: []ChatMessage{
			{Role: "user", Content: "用户问题"},
			{Role: "assistant", Content: "助手回答"},
		},
	}
	instances := &AgentInstances{SharedMemory: mem}

	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			if err := am.hydrateSessionMemory(context.Background(), session, instances); err != nil {
				t.Errorf("hydrateSessionMemory returned error: %v", err)
			}
		}()
	}

	close(start)
	wg.Wait()

	got, err := mem.GetMessages(context.Background())
	if err != nil {
		t.Fatalf("GetMessages returned error: %v", err)
	}
	if len(got) != len(session.Messages) {
		t.Fatalf("expected %d hydrated messages, got %d", len(session.Messages), len(got))
	}
}
