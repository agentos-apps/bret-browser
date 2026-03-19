package agent

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	localtools "litevar/bret-browser/backend/agent/tools"
	btools "litevar/bret-browser/backend/bridge"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
	"github.com/Ingenimax/agent-sdk-go/pkg/tools"
)

func (am *AgentManager) initMCPTools() error {
	if am.mcpServer == nil {
		return fmt.Errorf("MCP server is not initialized")
	}

	toolConfigs, err := am.db.ListToolConfigs()
	if err != nil {
		logger.Warn(am.ctx, "Failed to list tool configs: %v", err)
		toolConfigs = []*models.ToolConfig{}
	}

	scriptToolConfigMap := make(map[string]*models.ToolConfig)
	for _, cfg := range toolConfigs {
		if cfg.Type == models.ToolTypeScript {
			scriptToolConfigMap[cfg.ScriptID] = cfg
		}
	}

	scripts, err := am.db.ListScripts()
	if err != nil {
		return fmt.Errorf("failed to list scripts: %w", err)
	}

	for _, script := range scripts {
		if !script.IsMCPCommand || script.MCPCommandName == "" {
			continue
		}
		if cfg, exists := scriptToolConfigMap[script.ID]; exists && !cfg.Enabled {
			continue
		}

		var tool interfaces.Tool = &MCPTool{
			name:        script.MCPCommandName,
			description: script.MCPCommandDescription,
			inputSchema: script.MCPInputSchema,
			mcpServer:   am.mcpServer,
		}

		am.toolReg.Register(localtools.WrapTool(tool))
	}

	return nil
}

func (am *AgentManager) initBretBrowserTools() error {
	if am.callbackRegistry == nil {
		return fmt.Errorf("callback registry is required")
	}

	bridgeTools := btools.NewBretBrowserTools(am.callbackRegistry)
	return bridgeTools.RegisterTools(am.toolReg)
}

func (am *AgentManager) initPresetTools() error {
	return localtools.InitPresetTools(am.ctx, am.toolReg, am.db)
}

func (am *AgentManager) startMCPWatcher() {
	am.mcpWatcher = time.NewTicker(5 * time.Second)

	go func() {
		for {
			select {
			case <-am.ctx.Done():
				am.mcpWatcher.Stop()
				return
			case <-am.mcpWatcher.C:
				if err := am.refreshMCPTools(); err != nil {
					logger.Warn(am.ctx, "Failed to refresh MCP tool list: %v", err)
				}
			}
		}
	}()

	logger.Info(am.ctx, "✓ MCP command listener has started")
}

func (am *AgentManager) refreshMCPTools() error {
	am.mu.Lock()
	defer am.mu.Unlock()

	previousFingerprint := toolRegistryFingerprint(am.toolReg)
	am.toolReg = tools.NewRegistry()
	if err := am.initPresetTools(); err != nil {
		logger.Warn(am.ctx, "Failed to reinitialize preset tools: %v", err)
	}
	if err := am.initMCPTools(); err != nil {
		return err
	}
	if err := am.initBretBrowserTools(); err != nil {
		logger.Warn(am.ctx, "Failed to reinitialize Bret Browser tools: %v", err)
	}
	if toolRegistryFingerprint(am.toolReg) != previousFingerprint {
		am.invalidateAgentInstancesLocked()
	}

	return nil
}

func (am *AgentManager) ReloadMCPServices() error {
	am.mu.Lock()
	defer am.mu.Unlock()

	previousFingerprint := toolRegistryFingerprint(am.toolReg)
	am.toolReg = tools.NewRegistry()
	if err := am.initPresetTools(); err != nil {
		logger.Warn(am.ctx, "Failed to reinitialize preset tools: %v", err)
	}
	if err := am.initMCPTools(); err != nil {
		return fmt.Errorf("failed to init MCP tools: %w", err)
	}
	if err := am.initBretBrowserTools(); err != nil {
		logger.Warn(am.ctx, "Failed to reinitialize Bret Browser tools: %v", err)
	}
	if toolRegistryFingerprint(am.toolReg) != previousFingerprint {
		am.invalidateAgentInstancesLocked()
	}

	logger.Info(am.ctx, "✓ MCP services reloaded successfully")
	return nil
}

func (am *AgentManager) invalidateAgentInstancesLocked() {
	if len(am.agents) == 0 {
		return
	}
	am.agents = make(map[string]*AgentInstances)
	logger.Info(am.ctx, "Tool registry changed; invalidated cached agent instances")
}

func toolRegistryFingerprint(reg *tools.Registry) string {
	if reg == nil {
		return ""
	}

	toolList := reg.List()
	if len(toolList) == 0 {
		return ""
	}

	parts := make([]string, 0, len(toolList))
	for _, tool := range toolList {
		payload := map[string]interface{}{
			"name":        tool.Name(),
			"description": tool.Description(),
			"parameters":  tool.Parameters(),
		}
		if toolWithSchema, ok := tool.(interface{ InputSchema() map[string]interface{} }); ok {
			payload["input_schema"] = toolWithSchema.InputSchema()
		}
		encoded, err := json.Marshal(payload)
		if err != nil {
			parts = append(parts, tool.Name()+"|"+tool.Description())
			continue
		}
		parts = append(parts, string(encoded))
	}
	sort.Strings(parts)
	return strings.Join(parts, "\n")
}

func (am *AgentManager) GetMCPStatus() map[string]interface{} {
	am.mu.RLock()
	defer am.mu.RUnlock()

	status := map[string]interface{}{
		"connected":  am.toolReg != nil,
		"tools":      []string{},
		"tool_count": 0,
	}

	if am.toolReg != nil {
		toolList := am.toolReg.List()
		toolNames := make([]string, len(toolList))
		for i, tool := range toolList {
			toolNames[i] = tool.Name()
		}
		status["tools"] = toolNames
		status["tool_count"] = len(toolList)
	}

	return status
}

func (am *AgentManager) printRegisteredTools() {
	registeredTools := am.toolReg.List()

	type ToolInfo struct {
		Name        string                 `json:"name"`
		Description string                 `json:"description"`
		InputSchema map[string]interface{} `json:"input_schema,omitempty"`
		Parameters  interface{}            `json:"parameters,omitempty"`
	}

	var toolList []ToolInfo
	for _, tool := range registeredTools {
		info := ToolInfo{
			Name:        tool.Name(),
			Description: tool.Description(),
		}

		if toolWithSchema, ok := tool.(interface{ InputSchema() map[string]interface{} }); ok {
			info.InputSchema = toolWithSchema.InputSchema()
		} else {
			info.Parameters = tool.Parameters()
		}
		toolList = append(toolList, info)
	}

	outputPath := "data/tools_schema.json"
	if _, err := os.Stat("backend/data"); err == nil {
		outputPath = "backend/data/tools_schema.json"
	} else {
		_ = os.MkdirAll("data", 0755)
	}
	if absPath, err := filepath.Abs(outputPath); err == nil {
		outputPath = absPath
	}

	jsonData, err := json.MarshalIndent(toolList, "", "  ")
	if err != nil {
		logger.Error(am.ctx, "Failed to marshal tools schema: %v", err)
		return
	}

	if err := os.WriteFile(outputPath, jsonData, 0644); err != nil {
		logger.Error(am.ctx, "Failed to write tools schema to %s: %v", outputPath, err)
		return
	}

	logger.Info(am.ctx, "✓ Tools schema exported to %s (Total: %d)", outputPath, len(toolList))
}
