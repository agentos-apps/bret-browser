package models

import "time"

// AgentSession Agent 聊天会话
type AgentSession struct {
	ID          string    `json:"id"`
	UserID      string    `json:"user_id"`
	LLMConfigID string    `json:"llm_config_id"` // 会话使用的LLM配置ID
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// AgentMessage Agent 聊天消息
type AgentMessage struct {
	ID            string                   `json:"id"`
	UserID        string                   `json:"user_id"`
	SessionID     string                   `json:"session_id"`
	Role          string                   `json:"role"` // user, assistant, system
	Content       string                   `json:"content"`
	MemoryContent string                   `json:"memory_content,omitempty"`
	Timestamp     time.Time                `json:"timestamp"`
	ToolCalls     []map[string]interface{} `json:"tool_calls,omitempty"` // 工具调用信息
}
