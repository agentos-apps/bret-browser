package agent

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/Ingenimax/agent-sdk-go/pkg/agent"
	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
	"github.com/Ingenimax/agent-sdk-go/pkg/memory"
	"github.com/Ingenimax/agent-sdk-go/pkg/multitenancy"
)

// AgentInstances 存储不同类型的 Agent 实例
type AgentInstances struct {
	SharedMemory    interfaces.Memory
	SimpleAgent     *agent.Agent
	MediumAgent     *agent.Agent
	ComplexAgent    *agent.Agent
	EvalAgent       *agent.Agent
	LLMClient       interfaces.LLM
	MemoryHydrated  bool
	memoryHydrateMu sync.Mutex
}

func (am *AgentManager) ensureAgentInstances(sessionID, userID, llmConfigID string) (*AgentInstances, error) {
	am.mu.RLock()
	agentInstances, ok := am.agents[sessionID]
	am.mu.RUnlock()
	if ok && agentInstances != nil {
		return agentInstances, nil
	}

	logger.Info(am.ctx, "Creating Agent instances for session %s (LLM: %s)", sessionID, llmConfigID)

	llmClient, err := am.resolveSessionLLMClient(sessionID, userID, llmConfigID)
	if err != nil {
		return nil, err
	}

	sharedMemory := NewSessionMemory(memory.NewConversationBuffer())
	agentInstances, err = am.createAgentInstances(llmClient, sharedMemory)
	if err != nil {
		return nil, fmt.Errorf("failed to create agent instances: %w", err)
	}

	am.mu.Lock()
	am.agents[sessionID] = agentInstances
	am.mu.Unlock()

	registeredTools := am.toolReg.List()
	logger.Info(am.ctx, "✓ Created Agent instances for session %s on demand (simple: %d, medium: %d, complex: %d, eval: %d), tools: %d",
		sessionID, maxIterationsSimple, maxIterationsMedium, maxIterationsComplex, maxIterationsEval, len(registeredTools))

	return agentInstances, nil
}

func (am *AgentManager) resolveSessionLLMClient(sessionID, userID, llmConfigID string) (interfaces.LLM, error) {
	var llmClient interfaces.LLM

	if llmConfigID != "" {
		config, err := am.db.GetLLMConfigForUserOrSystem(userID, llmConfigID)
		if err != nil || config == nil || !config.IsActive {
			logger.Warn(am.ctx, "Failed to get active LLM config %s: %v, resolving effective default", llmConfigID, err)
			effective, effectiveErr := am.db.GetEffectiveLLMConfigForUser(userID)
			if effectiveErr == nil && effective != nil {
				llmClient, err = CreateLLMClient(effective)
				if err != nil {
					return nil, fmt.Errorf("failed to create effective default LLM client: %w", err)
				}
				logger.Info(am.ctx, "✓ Fallback to effective LLM for session %s: %s (%s)", sessionID, effective.Model, effective.Provider)
			}
		} else {
			llmClient, err = CreateLLMClient(config)
			if err != nil {
				return nil, fmt.Errorf("failed to create LLM client from config %s: %w", llmConfigID, err)
			}
			logger.Info(am.ctx, "✓ Created LLM client for session %s: %s (%s)", sessionID, config.Model, config.Provider)
		}
	} else {
		logger.Info(am.ctx, "Session %s has no LLM config, resolving effective default", sessionID)
		effective, err := am.db.GetEffectiveLLMConfigForUser(userID)
		if err == nil && effective != nil {
			created, createErr := CreateLLMClient(effective)
			if createErr != nil {
				return nil, fmt.Errorf("failed to create effective default LLM client: %w", createErr)
			}
			llmClient = created
		}
	}

	if llmClient == nil {
		am.mu.RLock()
		llmClient = am.llmClient
		am.mu.RUnlock()
	}
	if llmClient == nil {
		return nil, fmt.Errorf("LLM client is not available")
	}

	return llmClient, nil
}

func (am *AgentManager) buildConversationContext(ctx context.Context, sessionID string) context.Context {
	agentCtx := multitenancy.WithOrgID(ctx, "bret")
	return context.WithValue(agentCtx, memory.ConversationIDKey, sessionID)
}

func chatRoleToMemoryRole(role string) interfaces.MessageRole {
	switch role {
	case "assistant":
		return interfaces.MessageRoleAssistant
	case "system":
		return interfaces.MessageRoleSystem
	default:
		return interfaces.MessageRoleUser
	}
}

func (am *AgentManager) hydrateSessionMemory(ctx context.Context, session *ChatSession, agentInstances *AgentInstances) error {
	if agentInstances == nil || agentInstances.SharedMemory == nil {
		return nil
	}
	agentInstances.memoryHydrateMu.Lock()
	defer agentInstances.memoryHydrateMu.Unlock()
	if agentInstances.MemoryHydrated {
		return nil
	}

	for _, msg := range session.Messages {
		content := strings.TrimSpace(msg.Content)
		if msg.Role == "user" && strings.TrimSpace(msg.MemoryContent) != "" {
			content = strings.TrimSpace(msg.MemoryContent)
		}
		if content == "" {
			continue
		}
		if err := agentInstances.SharedMemory.AddMessage(ctx, interfaces.Message{
			Role:    chatRoleToMemoryRole(msg.Role),
			Content: content,
		}); err != nil {
			return err
		}
	}
	agentInstances.MemoryHydrated = true
	return nil
}

func (am *AgentManager) createAgentInstance(llmClient interfaces.LLM, mem interfaces.Memory, maxIter int) (*agent.Agent, error) {
	lazyMCPConfigs, err := am.GetLazyMCPConfigs()
	if err != nil {
		logger.Warn(am.ctx, "Failed to get lazy MCP configs: %v", err)
		lazyMCPConfigs = []agent.LazyMCPConfig{}
	}

	return agent.NewAgent(
		agent.WithLLM(llmClient),
		agent.WithMemory(mem),
		agent.WithTools(am.toolReg.List()...),
		agent.WithLazyMCPConfigs(lazyMCPConfigs),
		agent.WithSystemPrompt(am.GetSystemPrompt()),
		agent.WithRequirePlanApproval(false),
		agent.WithMaxIterations(maxIter),
		agent.WithLogger(NewAgentLogger()),
	)
}

func (am *AgentManager) createEvalAgent(llmClient interfaces.LLM) (*agent.Agent, error) {
	mem := memory.NewConversationBuffer()

	return agent.NewAgent(
		agent.WithLLM(llmClient),
		agent.WithMemory(mem),
		agent.WithSystemPrompt("You are a task evaluation assistant. Your ONLY job is to analyze user requests and classify them. DO NOT call any tools, DO NOT perform any actions, ONLY return the evaluation JSON."),
		agent.WithRequirePlanApproval(false),
		agent.WithMaxIterations(1),
		agent.WithLogger(NewAgentLogger()),
	)
}

func (am *AgentManager) createAgentInstances(llmClient interfaces.LLM, sharedMemory interfaces.Memory) (*AgentInstances, error) {
	simpleAgent, err := am.createAgentInstance(llmClient, sharedMemory, maxIterationsSimple)
	if err != nil {
		return nil, fmt.Errorf("failed to create simple agent: %w", err)
	}

	mediumAgent, err := am.createAgentInstance(llmClient, sharedMemory, maxIterationsMedium)
	if err != nil {
		return nil, fmt.Errorf("failed to create medium agent: %w", err)
	}

	complexAgent, err := am.createAgentInstance(llmClient, sharedMemory, maxIterationsComplex)
	if err != nil {
		return nil, fmt.Errorf("failed to create complex agent: %w", err)
	}

	evalAgent, err := am.createEvalAgent(llmClient)
	if err != nil {
		return nil, fmt.Errorf("failed to create eval agent: %w", err)
	}

	return &AgentInstances{
		SharedMemory: sharedMemory,
		SimpleAgent:  simpleAgent,
		MediumAgent:  mediumAgent,
		ComplexAgent: complexAgent,
		EvalAgent:    evalAgent,
		LLMClient:    llmClient,
	}, nil
}

func (am *AgentManager) GetLazyMCPConfigs() ([]agent.LazyMCPConfig, error) {
	services, err := am.db.ListMCPServices()
	if err != nil {
		return nil, fmt.Errorf("failed to list MCP services: %w", err)
	}

	var lazyConfigs []agent.LazyMCPConfig
	for _, service := range services {
		if !service.Enabled {
			continue
		}

		config := agent.LazyMCPConfig{
			Name: service.Name,
			Type: string(service.Type),
		}

		switch service.Type {
		case models.MCPServiceTypeStdio:
			config.Command = service.Command
			config.Args = service.Args
			if len(service.Env) > 0 {
				envSlice := make([]string, 0, len(service.Env))
				for k, v := range service.Env {
					envSlice = append(envSlice, k+"="+v)
				}
				config.Env = envSlice
			}
		case models.MCPServiceTypeSSE, models.MCPServiceTypeHTTP:
			if service.URL == "" {
				logger.Warn(am.ctx, "MCP service %s missing URL, skipping", service.Name)
				continue
			}
			config.URL = service.URL
		}

		serviceTools, err := am.db.GetMCPServiceTools(service.ID)
		if err != nil {
			logger.Warn(am.ctx, "Failed to load tools for MCP service %s: %v", service.Name, err)
			continue
		}

		var toolConfigs []agent.LazyMCPToolConfig
		for _, tool := range serviceTools {
			if !tool.Enabled {
				continue
			}
			toolConfigs = append(toolConfigs, agent.LazyMCPToolConfig{
				Name:        tool.Name,
				Description: tool.Description,
				Schema:      tool.Schema,
			})
		}
		config.Tools = toolConfigs

		if len(toolConfigs) > 0 {
			lazyConfigs = append(lazyConfigs, config)
		}
	}

	return lazyConfigs, nil
}
