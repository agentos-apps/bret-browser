package agent

import "testing"

func TestContextBuilderBuild(t *testing.T) {
	builder := NewContextBuilder()
	result := builder.Build("请总结这个页面", []MessageContext{
		{Type: ContextTypeTab, Content: "URL: https://example.com", Priority: 70, Ephemeral: true},
		{Type: ContextTypeSelection, Content: "这是一段重点内容", Priority: 100, Ephemeral: true},
		{Type: ContextTypeMemory, Content: "用户偏好：输出简洁结论", Priority: 75, Ephemeral: false},
	})

	if result.FinalUserMsg == "" {
		t.Fatal("expected final user message")
	}
	if result.ContextBlocks[1][:len("[本轮上下文: selection]")] != "[本轮上下文: selection]" {
		t.Fatalf("expected selection block to be prioritized first, got %q", result.ContextBlocks[1])
	}
	wantMemoryMsg := "[持久上下文: memory]\n标题: 长期背景\n内容:\n用户偏好：输出简洁结论\n[上下文结束]\n\n[用户请求]\n请总结这个页面"
	if got := sanitizeUserMessage(result.FinalUserMsg); got != wantMemoryMsg {
		t.Fatalf("expected sanitized user message %q, got %q", wantMemoryMsg, got)
	}
	if result.MemoryUserMsg != wantMemoryMsg {
		t.Fatalf("expected memory user message %q, got %q", wantMemoryMsg, result.MemoryUserMsg)
	}
}
