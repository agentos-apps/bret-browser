package agent

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	btools "litevar/bret-browser/backend/bridge"
	browsermcp "litevar/bret-browser/backend/mcp"
	"litevar/bret-browser/backend/models"
)

type fakeMCPServer struct {
	lastCtx  context.Context
	lastName string
	lastArgs map[string]interface{}
	result   interface{}
	err      error
}

func (f *fakeMCPServer) Start() error { return nil }
func (f *fakeMCPServer) Stop() {}
func (f *fakeMCPServer) RegisterScript(_ *models.Script) error { return nil }
func (f *fakeMCPServer) UnregisterScript(_ string) {}
func (f *fakeMCPServer) GetStatus() map[string]interface{} { return map[string]interface{}{} }
func (f *fakeMCPServer) CallTool(ctx context.Context, name string, arguments map[string]interface{}) (interface{}, error) {
	f.lastCtx = ctx
	f.lastName = name
	f.lastArgs = arguments
	return f.result, f.err
}

var _ browsermcp.IMCPServer = (*fakeMCPServer)(nil)

func TestBridgeScriptToolExecuteInterpolatesURLAndNavigates(t *testing.T) {
	var received struct {
		Name string                 `json:"name"`
		Args map[string]interface{} `json:"args"`
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()
		if err := json.NewDecoder(r.Body).Decode(&received); err != nil {
			t.Fatalf("解析 bridge 请求失败: %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"data":{"ok":true}}`))
	}))
	defer server.Close()

	registry := btools.NewCallbackRegistry()
	registry.Register(server.URL, "bridge-token")
	tool := &BridgeScriptTool{
		name:        "open_report",
		description: "打开报告页",
		script: &models.Script{
			URL: "https://example.com/report/${keyword}",
		},
		bridge: btools.NewBretBrowserTools(registry),
	}

	result, err := tool.Execute(context.Background(), `{"keyword":"sales"}`)
	if err != nil {
		t.Fatalf("执行 BridgeScriptTool 失败: %v", err)
	}
	if result != "Opened https://example.com/report/sales in new tab" {
		t.Fatalf("返回结果不符合预期: %s", result)
	}
	if received.Name != "browser_navigate" {
		t.Fatalf("应调用 browser_navigate，实际=%s", received.Name)
	}
	if received.Args["url"] != "https://example.com/report/sales" {
		t.Fatalf("URL 模板替换失败: %+v", received.Args)
	}
}

func TestMCPToolExecutePrefersMessageAndSemanticTree(t *testing.T) {
	fake := &fakeMCPServer{
		result: map[string]interface{}{
			"message": "执行成功",
			"data": map[string]interface{}{
				"semantic_tree": "root > button",
			},
		},
	}
	tool := &MCPTool{
		name:        "browser_snapshot",
		description: "快照",
		inputSchema: map[string]interface{}{
			"properties": map[string]interface{}{
				"id": map[string]interface{}{
					"type":        "string",
					"description": "元素 ID",
				},
			},
			"required": []interface{}{"id"},
		},
		mcpServer: fake,
	}

	result, err := tool.Execute(context.Background(), `{"id":"12"}`)
	if err != nil {
		t.Fatalf("执行 MCPTool 失败: %v", err)
	}
	if fake.lastName != "browser_snapshot" || fake.lastArgs["id"] != "12" {
		t.Fatalf("MCP 调用参数不符合预期: name=%s args=%+v", fake.lastName, fake.lastArgs)
	}
	if result != "执行成功\n\nSemantic Tree:\nroot > button" {
		t.Fatalf("结果拼装不符合预期: %s", result)
	}

	params := tool.Parameters()
	if !params["id"].Required {
		t.Fatalf("required 字段应被识别为必填: %+v", params["id"])
	}
}

func TestReadRequiredSchemaFieldsSupportsStringSlices(t *testing.T) {
	requiredSet := readRequiredSchemaFields(map[string]interface{}{
		"required": []string{"action", "id"},
	})

	if !requiredSet["action"] || !requiredSet["id"] {
		t.Fatalf("required 字段应兼容 []string: %+v", requiredSet)
	}
}
