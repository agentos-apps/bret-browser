package bridge_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	btools "litevar/bret-browser/backend/bridge"
)

func TestBretBrowserToolsExecuteToolSuccess(t *testing.T) {
	var authHeader string
	var payload map[string]interface{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader = r.Header.Get("Authorization")
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			t.Fatalf("解析请求失败: %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"data":{"ok":true}}`))
	}))
	defer server.Close()

	registry := btools.NewCallbackRegistry()
	registry.Register(server.URL, "bridge-token")
	tools := btools.NewBretBrowserTools(registry)

	result, err := tools.ExecuteTool(context.Background(), "browser_snapshot", map[string]interface{}{"url": "https://example.com"})
	if err != nil {
		t.Fatalf("执行工具失败: %v", err)
	}

	if authHeader != "Bearer bridge-token" {
		t.Fatalf("Authorization 头不正确: %s", authHeader)
	}
	if payload["name"] != "browser_snapshot" {
		t.Fatalf("工具名未正确透传: %+v", payload)
	}
	data, ok := result.(map[string]interface{})
	if !ok || data["ok"] != true {
		t.Fatalf("返回结果不正确: %#v", result)
	}
}

func TestBretBrowserToolsExecuteToolErrorPaths(t *testing.T) {
	t.Run("未注册回调时报错", func(t *testing.T) {
		tools := btools.NewBretBrowserTools(btools.NewCallbackRegistry())
		_, err := tools.ExecuteTool(context.Background(), "browser_snapshot", nil)
		if err == nil || !strings.Contains(err.Error(), "未找到可用的回调地址") {
			t.Fatalf("期望返回未注册错误，实际 err=%v", err)
		}
	})

	t.Run("electron 返回业务错误时报错", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte(`{"error":"bridge failed"}`))
		}))
		defer server.Close()

		registry := btools.NewCallbackRegistry()
		registry.Register(server.URL, "")
		tools := btools.NewBretBrowserTools(registry)

		_, err := tools.ExecuteTool(context.Background(), "browser_snapshot", nil)
		if err == nil || !strings.Contains(err.Error(), "electron error: bridge failed") {
			t.Fatalf("期望返回 electron 错误，实际 err=%v", err)
		}
	})

	t.Run("electron 返回非法 JSON 时报错", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write([]byte(`not-json`))
		}))
		defer server.Close()

		registry := btools.NewCallbackRegistry()
		registry.Register(server.URL, "")
		tools := btools.NewBretBrowserTools(registry)

		_, err := tools.ExecuteTool(context.Background(), "browser_snapshot", nil)
		if err == nil || !strings.Contains(err.Error(), "decode response") {
			t.Fatalf("期望返回解码错误，实际 err=%v", err)
		}
	})

	t.Run("上下文超时时稳定失败", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			time.Sleep(100 * time.Millisecond)
			_, _ = w.Write([]byte(`{"success":true}`))
		}))
		defer server.Close()

		registry := btools.NewCallbackRegistry()
		registry.Register(server.URL, "")
		tools := btools.NewBretBrowserTools(registry)

		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Millisecond)
		defer cancel()

		_, err := tools.ExecuteTool(ctx, "browser_snapshot", nil)
		if err == nil || !strings.Contains(err.Error(), "send request") {
			t.Fatalf("期望返回请求超时错误，实际 err=%v", err)
		}
	})
}
