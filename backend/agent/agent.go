package agent

import (
	"context"
	"fmt"
	"sync"
	"time"

	btools "litevar/bret-browser/backend/bridge"
	browsermcp "litevar/bret-browser/backend/mcp"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"
	"litevar/bret-browser/backend/storage"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
	"github.com/Ingenimax/agent-sdk-go/pkg/tools"
)

const (
	maxIterationsSimple  = 10
	maxIterationsMedium  = 20
	maxIterationsComplex = 40
	maxIterationsEval    = 1
)

func getStringFromMap(m map[string]interface{}, key string) string {
	if val, ok := m[key]; ok {
		if str, ok := val.(string); ok {
			return str
		}
	}
	return ""
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

const defSystemPrompt = `You are a helpful AI assistant with access to various tools. When users ask questions or make requests, you should:

1. Analyze if any of your available tools can help answer the question
2. Use the appropriate tools to gather information
3. Provide a comprehensive answer based on the tool results

Always prefer using tools over making up information. If you have a tool that can help, use it. Respond in the same language as the user's message.`

// ChatMessage 聊天消息
type ChatMessage struct {
	ID            string      `json:"id"`
	Role          string      `json:"role"`
	Content       string      `json:"content"`
	MemoryContent string      `json:"memory_content,omitempty"`
	Timestamp     time.Time   `json:"timestamp"`
	ToolCalls     []*ToolCall `json:"tool_calls,omitempty"`
}

// ToolCall 工具调用信息
type ToolCall struct {
	ID           string                 `json:"id,omitempty"`
	ToolName     string                 `json:"tool_name"`
	Status       string                 `json:"status"`
	Message      string                 `json:"message,omitempty"`
	Instructions string                 `json:"instructions,omitempty"`
	Arguments    map[string]interface{} `json:"arguments,omitempty"`
	Result       string                 `json:"result,omitempty"`
	Timestamp    time.Time              `json:"timestamp"`
}

// ChatSession 聊天会话
type ChatSession struct {
	ID          string        `json:"id"`
	UserID      string        `json:"user_id"`
	LLMConfigID string        `json:"llm_config_id"`
	Messages    []ChatMessage `json:"messages"`
	CreatedAt   time.Time     `json:"created_at"`
	UpdatedAt   time.Time     `json:"updated_at"`
}

// StreamChunk 流式响应数据块
type StreamChunk struct {
	Type      string    `json:"type"`
	Content   string    `json:"content,omitempty"`
	ToolCall  *ToolCall `json:"tool_call,omitempty"`
	Error     string    `json:"error,omitempty"`
	MessageID string    `json:"message_id,omitempty"`
}

// AgentManager Agent 管理器
type AgentManager struct {
	db               *storage.BoltDB
	mcpServer        browsermcp.IMCPServer
	sessions         map[string]*ChatSession
	agents           map[string]*AgentInstances
	llmClient        interfaces.LLM
	currentLLMConfig *models.LLMConfigModel
	toolReg          *tools.Registry
	callbackRegistry *btools.CallbackRegistry
	mu               sync.RWMutex
	ctx              context.Context
	cancel           context.CancelFunc
	mcpWatcher       *time.Ticker
}

func NewAgentManager(db *storage.BoltDB, mcpServer browsermcp.IMCPServer, callbackRegistry *btools.CallbackRegistry) (*AgentManager, error) {
	if callbackRegistry == nil {
		return nil, fmt.Errorf("callback registry is required")
	}

	ctx, cancel := context.WithCancel(context.Background())
	am := &AgentManager{
		db:               db,
		mcpServer:        mcpServer,
		sessions:         make(map[string]*ChatSession),
		agents:           make(map[string]*AgentInstances),
		toolReg:          tools.NewRegistry(),
		callbackRegistry: callbackRegistry,
		ctx:              ctx,
		cancel:           cancel,
	}

	if err := am.LoadLLMFromDatabase(); err != nil {
		logger.Warn(ctx, "Failed to load LLM configuration: %v (Please configure in LLM Management page)", err)
	}
	if err := am.loadSessionsFromDB(); err != nil {
		logger.Warn(ctx, "Failed to load session: %v", err)
	}
	if err := am.initPresetTools(); err != nil {
		logger.Warn(ctx, "Failed to initialize preset tools: %v", err)
	}
	if err := am.initBretBrowserTools(); err != nil {
		logger.Warn(ctx, "Failed to initialize Bret Browser tools: %v", err)
	}
	if am.mcpServer != nil {
		if err := am.initMCPTools(); err != nil {
			logger.Warn(ctx, "Failed to initialize MCP tools: %v", err)
		}
	}

	am.printRegisteredTools()
	am.startMCPWatcher()
	return am, nil
}

func (am *AgentManager) LoadLLMFromDatabase() error {
	selectedConfig, err := am.db.GetSystemLLMConfig()
	if err != nil {
		configs, listErr := am.db.ListLLMConfigs()
		if listErr != nil {
			return fmt.Errorf("failed to list LLM configs: %w", listErr)
		}
		for _, cfg := range configs {
			if cfg.IsActive {
				selectedConfig = cfg
				break
			}
		}
	}
	if selectedConfig == nil {
		return fmt.Errorf("no active LLM config found")
	}
	return am.SetLLMConfig(selectedConfig)
}

func (am *AgentManager) SetLLMConfig(config *models.LLMConfigModel) error {
	if err := ValidateLLMConfig(config); err != nil {
		return fmt.Errorf("failed to validate LLM config: %w", err)
	}

	client, err := CreateLLMClient(config)
	if err != nil {
		return fmt.Errorf("failed to create LLM client: %w", err)
	}

	am.mu.Lock()
	am.llmClient = client
	am.currentLLMConfig = config
	am.mu.Unlock()

	logger.Info(am.ctx, "✓ LLM configuration loaded successfully: %s", GetProviderInfo(config))
	if !SupportsToolCalling(config.Provider, config.Model) {
		logger.Warn(am.ctx, "⚠ Warning: Model %s (%s) may not support function calling", config.Model, config.Provider)
		logger.Warn(am.ctx, "  Recommended models that support function calling: GPT-4o, Claude-3.5-Sonnet, Gemini-1.5-Pro, Qwen-Max, etc.")
	}

	return nil
}

func (am *AgentManager) ReloadLLM() error {
	return am.LoadLLMFromDatabase()
}

func (am *AgentManager) GetSystemPrompt() string {
	dbSystemPrompt, err := am.db.GetPrompt(models.SystemPromptAIAgentID)
	if err != nil {
		logger.Warn(am.ctx, "Failed to get system prompt: %v", err)
		return defSystemPrompt
	}
	return dbSystemPrompt.Content
}

func (am *AgentManager) Stop() {
	logger.Info(am.ctx, "Agent manager stopped")
	if am.mcpWatcher != nil {
		am.mcpWatcher.Stop()
	}
	am.cancel()
}

type AgentLogger struct {
	logger logger.Logger
}

func NewAgentLogger() *AgentLogger {
	return &AgentLogger{logger: logger.GetDefaultLogger()}
}

func (al *AgentLogger) fieldsToString(fields map[string]interface{}) string {
	fieldStr := ""
	for k, v := range fields {
		fieldStr += fmt.Sprintf("%s=%v ", k, v)
	}
	return fieldStr
}

func (al *AgentLogger) Info(ctx context.Context, msg string, fields map[string]interface{}) {
	al.logger.Info(ctx, "%s %s", msg, al.fieldsToString(fields))
}

func (al *AgentLogger) Warn(ctx context.Context, msg string, fields map[string]interface{}) {
	al.logger.Warn(ctx, "%s %s", msg, al.fieldsToString(fields))
}

func (al *AgentLogger) Error(ctx context.Context, msg string, fields map[string]interface{}) {
	al.logger.Error(ctx, "%s %s", msg, al.fieldsToString(fields))
}

func (al *AgentLogger) Debug(ctx context.Context, msg string, fields map[string]interface{}) {
	al.logger.Debug(ctx, "%s %s", msg, al.fieldsToString(fields))
}
