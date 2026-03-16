package api_test

import (
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"litevar/bret-browser/backend/api"
	btools "litevar/bret-browser/backend/bridge"
	"litevar/bret-browser/backend/llm"
	"litevar/bret-browser/backend/mcp"
	"litevar/bret-browser/backend/storage"
	"litevar/bret-browser/backend/tests/helpers"
)

func newLLMTestApp(t *testing.T) (*helpers.TestApp, string) {
	t.Helper()

	db, err := storage.NewBoltDB(filepath.Join(t.TempDir(), "integration.db"))
	if err != nil {
		t.Fatalf("初始化测试数据库失败: %v", err)
	}

	cfg := helpers.NewTestConfig()
	registry := btools.NewCallbackRegistry()
	mcpServer := mcp.NewMCPServer(db, registry)
	llmManager := llm.NewManager(db)
	handler := api.NewHandler(db, cfg, llmManager)
	handler.SetMCPServer(mcpServer)
	router := api.SetupRouter(handler, nil, api.NewToolRegistryHandler(registry), false)
	_, token := helpers.SeedUser(t, db, cfg)

	return &helpers.TestApp{
		DB:       db,
		Config:   cfg,
		Router:   router,
		Registry: registry,
		MCP:      mcpServer,
	}, token
}

func TestLLMConfigsCRUDFlow(t *testing.T) {
	app, token := newLLMTestApp(t)
	defer app.DB.Close()

	createResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/llm-configs", token, map[string]any{
		"name":       "测试模型",
		"provider":   "openai",
		"api_key":    "test-key",
		"model":      "gpt-4o-mini",
		"is_active":  false,
		"is_default": true,
	})
	if createResp.Code != http.StatusOK {
		t.Fatalf("创建 LLM 配置失败: code=%d body=%s", createResp.Code, createResp.Body.String())
	}
	body := createResp.Body.String()
	configID := extractJSONField(t, body, "id")
	if !strings.Contains(body, "\"name\":\"测试模型\"") {
		t.Fatalf("创建响应未返回配置内容: %s", body)
	}

	listResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/llm-configs", token, nil)
	if listResp.Code != http.StatusOK || !strings.Contains(listResp.Body.String(), configID) {
		t.Fatalf("列出 LLM 配置失败: code=%d body=%s", listResp.Code, listResp.Body.String())
	}

	updateResp := helpers.JSONRequest(t, app.Router, http.MethodPut, "/api/v1/llm-configs/"+configID, token, map[string]any{
		"name":       "更新后的模型",
		"provider":   "openai",
		"api_key":    "test-key-2",
		"model":      "gpt-4.1-mini",
		"is_active":  false,
		"is_default": false,
	})
	if updateResp.Code != http.StatusOK || !strings.Contains(updateResp.Body.String(), "更新后的模型") {
		t.Fatalf("更新 LLM 配置失败: code=%d body=%s", updateResp.Code, updateResp.Body.String())
	}

	deleteResp := helpers.JSONRequest(t, app.Router, http.MethodDelete, "/api/v1/llm-configs/"+configID, token, nil)
	if deleteResp.Code != http.StatusOK {
		t.Fatalf("删除 LLM 配置失败: code=%d body=%s", deleteResp.Code, deleteResp.Body.String())
	}

	getResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/llm-configs/"+configID, token, nil)
	if getResp.Code != http.StatusNotFound {
		t.Fatalf("删除后读取 LLM 配置应返回 404，实际 code=%d body=%s", getResp.Code, getResp.Body.String())
	}
}
