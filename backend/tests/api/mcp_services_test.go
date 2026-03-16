package api_test

import (
	"net/http"
	"strings"
	"testing"

	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/tests/helpers"
)

func TestMCPServicesCreateToggleAndListTools(t *testing.T) {
	app, _, token := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	createResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/mcp-services", token, map[string]any{
		"name":    "本地 MCP",
		"type":    "stdio",
		"command": "echo",
		"args":    []string{"hello"},
		"enabled": true,
	})
	if createResp.Code != http.StatusOK {
		t.Fatalf("创建 MCP 服务失败: code=%d body=%s", createResp.Code, createResp.Body.String())
	}
	body := createResp.Body.String()
	serviceID := extractJSONField(t, body, "service.id")

	toggleResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/mcp-services/"+serviceID+"/toggle", token, map[string]any{
		"enabled": false,
	})
	if toggleResp.Code != http.StatusOK || !strings.Contains(toggleResp.Body.String(), "\"enabled\":false") {
		t.Fatalf("切换 MCP 服务状态失败: code=%d body=%s", toggleResp.Code, toggleResp.Body.String())
	}

	if err := app.DB.SaveMCPServiceTools(serviceID, []models.MCPDiscoveredTool{
		{Name: "browser_search", Enabled: true},
	}); err != nil {
		t.Fatalf("预置 MCP 工具失败: %v", err)
	}

	toolsResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/mcp-services/"+serviceID+"/tools", token, nil)
	if toolsResp.Code != http.StatusOK || !strings.Contains(toolsResp.Body.String(), "browser_search") {
		t.Fatalf("读取 MCP 工具列表失败: code=%d body=%s", toolsResp.Code, toolsResp.Body.String())
	}
}
