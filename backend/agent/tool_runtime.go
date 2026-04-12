package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	btools "litevar/bret-browser/backend/bridge"
	browsermcp "litevar/bret-browser/backend/mcp"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
)

// BridgeScriptTool 实现 interfaces.Tool 接口,用于通过 Electron Bridge 执行脚本
type BridgeScriptTool struct {
	name        string
	description string
	inputSchema map[string]interface{}
	script      *models.Script
	bridge      *btools.BretBrowserTools
}

func (t *BridgeScriptTool) Name() string { return t.name }

func (t *BridgeScriptTool) Description() string { return t.description }

func (t *BridgeScriptTool) InputSchema() map[string]interface{} { return t.inputSchema }

func (t *BridgeScriptTool) Execute(ctx context.Context, input string) (string, error) {
	logger.Info(ctx, "Calling Bridge script tool: %s, input: %s", t.name, input)

	var args map[string]interface{}
	if err := json.Unmarshal([]byte(input), &args); err != nil {
		return "", fmt.Errorf("failed to parse input parameters: %w", err)
	}

	targetURL := t.script.URL
	for k, v := range args {
		keyStr := fmt.Sprintf("${%s}", k)
		if valStr, ok := v.(string); ok {
			targetURL = strings.ReplaceAll(targetURL, keyStr, valStr)
		}
	}
	if urlArg, ok := args["url"].(string); ok && urlArg != "" {
		targetURL = urlArg
	}

	if targetURL != "" {
		_, err := t.bridge.ExecuteTool(ctx, "navigate", map[string]interface{}{
			"action": "to",
			"url":    targetURL,
			"newTab": true,
		})
		if err != nil {
			return "", fmt.Errorf("failed to navigate: %w", err)
		}
		return fmt.Sprintf("Opened %s in new tab", targetURL), nil
	}

	return "Script execution via bridge is limited to URL navigation for now.", nil
}

func (t *BridgeScriptTool) Run(ctx context.Context, input string) (string, error) {
	return t.Execute(ctx, input)
}

func (t *BridgeScriptTool) Parameters() map[string]interfaces.ParameterSpec {
	params := make(map[string]interfaces.ParameterSpec)
	properties, _ := t.inputSchema["properties"].(map[string]interface{})
	requiredSet := readRequiredSchemaFields(t.inputSchema)
	for name, schema := range properties {
		schemaMap, ok := schema.(map[string]interface{})
		if !ok {
			continue
		}
		spec := interfaces.ParameterSpec{Required: false}
		if typeVal, ok := schemaMap["type"].(string); ok {
			spec.Type = typeVal
		}
		if descVal, ok := schemaMap["description"].(string); ok {
			spec.Description = descVal
		}
		if reqVal, ok := schemaMap["required"].(bool); ok {
			spec.Required = reqVal
		}
		if requiredSet[name] {
			spec.Required = true
		}
		params[name] = spec
	}
	return params
}

// MCPTool 实现 interfaces.Tool 接口,用于调用本地 MCP 服务
type MCPTool struct {
	name        string
	description string
	inputSchema map[string]interface{}
	mcpServer   browsermcp.IMCPServer
}

func (t *MCPTool) Name() string { return t.name }

func (t *MCPTool) Description() string { return t.description }

func (t *MCPTool) InputSchema() map[string]interface{} { return t.inputSchema }

func (t *MCPTool) Execute(ctx context.Context, input string) (string, error) {
	logger.Info(ctx, "Calling MCP tool: %s, input: %s, Parameters: %+v", t.name, input, t.Parameters())

	var args map[string]interface{}
	if err := json.Unmarshal([]byte(input), &args); err != nil {
		return "", fmt.Errorf("failed to parse input parameters: %w", err)
	}

	execCtx := ctx
	var cancel context.CancelFunc
	if isBrowserToolName(t.name) {
		select {
		case <-ctx.Done():
			logger.Warn(ctx, "Original context already done for tool %s: %v", t.name, ctx.Err())
			execCtx, cancel = context.WithTimeout(context.Background(), 120*time.Second)
		default:
			execCtx, cancel = context.WithTimeout(ctx, 120*time.Second)
		}
		defer cancel()
		logger.Info(ctx, "Using extended timeout (120s) for browser tool: %s", t.name)
	}

	result, err := t.mcpServer.CallTool(execCtx, t.name, args)
	if err != nil {
		return "", fmt.Errorf("failed to call MCP tool: %w", err)
	}

	var responseText string
	if resultMap, ok := result.(map[string]interface{}); ok {
		logger.Info(ctx, "[Agent MCPTool] Result map keys: %v", getMapKeys(resultMap))
		if message, ok := resultMap["message"].(string); ok {
			responseText = message
			logger.Info(ctx, "[Agent MCPTool] Got message: %s", message)
		}

		if data, ok := resultMap["data"].(map[string]interface{}); ok {
			logger.Info(ctx, "[Agent MCPTool] Found data field with keys: %v", getMapKeys(data))
			if semanticTree, ok := data["semantic_tree"].(string); ok && semanticTree != "" {
				responseText += "\n\nSemantic Tree:\n" + semanticTree
				logger.Info(ctx, "Added semantic_tree to response for tool: %s (tree length: %d)", t.name, len(semanticTree))
			} else if len(data) > 0 {
				dataJSON, err := json.MarshalIndent(data, "", "  ")
				if err == nil {
					responseText += "\n\nData:\n" + string(dataJSON)
					logger.Info(ctx, "[Agent MCPTool] Added data to response for tool: %s (data keys: %v)", t.name, getMapKeys(data))
				}
			}
		} else {
			logger.Info(ctx, "[Agent MCPTool] No data field found in result")
		}
	} else {
		logger.Info(ctx, "[Agent MCPTool] Result is not a map, type: %T", result)
	}

	if responseText == "" {
		resultJSON, err := json.Marshal(result)
		if err != nil {
			return "", fmt.Errorf("failed to serialize result: %w", err)
		}
		return string(resultJSON), nil
	}
	return responseText, nil
}

func (t *MCPTool) Run(ctx context.Context, input string) (string, error) {
	return t.Execute(ctx, input)
}

func (t *MCPTool) Parameters() map[string]interfaces.ParameterSpec {
	params := make(map[string]interfaces.ParameterSpec)
	properties, _ := t.inputSchema["properties"].(map[string]interface{})
	requiredSet := readRequiredSchemaFields(t.inputSchema)
	for name, schema := range properties {
		schemaMap, ok := schema.(map[string]interface{})
		if !ok {
			continue
		}

		spec := interfaces.ParameterSpec{Required: false}
		if typeVal, ok := schemaMap["type"].(string); ok {
			spec.Type = typeVal
		}
		if descVal, ok := schemaMap["description"].(string); ok {
			spec.Description = descVal
		}
		if reqVal, ok := schemaMap["required"].(bool); ok {
			spec.Required = reqVal
		}
		if requiredSet[name] {
			spec.Required = true
		}
		params[name] = spec
	}
	return params
}

func getMapKeys(m map[string]interface{}) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	return keys
}

func readRequiredSchemaFields(inputSchema map[string]interface{}) map[string]bool {
	requiredSet := make(map[string]bool)
	if inputSchema == nil {
		return requiredSet
	}
	switch requiredList := inputSchema["required"].(type) {
	case []interface{}:
		for _, item := range requiredList {
			name, ok := item.(string)
			if !ok || strings.TrimSpace(name) == "" {
				continue
			}
			requiredSet[name] = true
		}
	case []string:
		for _, name := range requiredList {
			if strings.TrimSpace(name) == "" {
				continue
			}
			requiredSet[name] = true
		}
	}
	return requiredSet
}

func isBrowserToolName(name string) bool {
	switch name {
	case "snapshot",
		"elementAction",
		"navigate",
		"tabs",
		"keyboard",
		"pageAction",
		"visualAction",
		"takeScreenshot",
		"getPageInfo",
		"evaluate",
		"drag",
		"fileUpload",
		"fillForm",
		"extract",
		"waitFor",
		"resize",
		"close",
		"handleDialog",
		"consoleMessages",
		"networkRequests",
		"downloadRecords",
		"scriptRun",
		"scriptList",
		"scriptGet",
		"scriptUpsert",
		"scriptDelete",
		"scriptImport":
		return true
	default:
		return false
	}
}
