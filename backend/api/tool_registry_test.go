package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	btools "litevar/bret-browser/backend/bridge"
)

func TestRegisterToolsRejectsNonLocalCallbackURL(t *testing.T) {
	gin.SetMode(gin.TestMode)

	handler := NewToolRegistryHandler(btools.NewCallbackRegistry())
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)

	body, err := json.Marshal(map[string]string{
		"callback_url": "https://example.com/callback",
	})
	if err != nil {
		t.Fatalf("序列化请求失败: %v", err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/tools/register", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx.Request = req

	handler.RegisterTools(ctx)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("期望拒绝非本地 callback_url，实际 got=%d body=%s", recorder.Code, recorder.Body.String())
	}
}
