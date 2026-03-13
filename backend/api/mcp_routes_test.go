package api

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	btools "litevar/bret-browser/backend/bridge"
	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/mcp"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/storage"
)

func newTestRouterWithMCP(t *testing.T) (*storage.BoltDB, *config.Config, http.Handler) {
	t.Helper()

	db, err := storage.NewBoltDB(filepath.Join(t.TempDir(), "router.db"))
	if err != nil {
		t.Fatalf("初始化测试数据库失败: %v", err)
	}

	cfg := &config.Config{
		Auth: &config.AuthConfig{
			Enabled: true,
			AppKey:  "test-secret",
		},
	}

	handler := NewHandler(db, cfg, nil)
	mcpServer := mcp.NewMCPServer(db, btools.NewCallbackRegistry())
	handler.SetMCPServer(mcpServer)

	return db, cfg, SetupRouter(handler, nil, nil, false)
}

func TestMCPMessageRouteRequiresAPIKey(t *testing.T) {
	db, _, router := newTestRouterWithMCP(t)
	defer db.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/mcp/message", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()

	router.ServeHTTP(recorder, req)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("未携带 API Key 时应返回 401，实际 got=%d body=%s", recorder.Code, recorder.Body.String())
	}
}

func TestMCPMessageRouteAcceptsValidAPIKey(t *testing.T) {
	db, _, router := newTestRouterWithMCP(t)
	defer db.Close()

	if err := db.CreateApiKey(&models.ApiKey{
		ID:        "key-1",
		Name:      "test",
		Key:       "valid-key",
		UserID:    "user-1",
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatalf("创建 API Key 失败: %v", err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/mcp/message", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Bret-Key", "valid-key")
	recorder := httptest.NewRecorder()

	router.ServeHTTP(recorder, req)

	if recorder.Code == http.StatusUnauthorized || recorder.Code == http.StatusNotFound {
		t.Fatalf("携带有效 API Key 时不应被鉴权拒绝，实际 got=%d body=%s", recorder.Code, recorder.Body.String())
	}
}
