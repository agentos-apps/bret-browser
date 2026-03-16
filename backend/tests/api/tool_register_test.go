package api_test

import (
	"net/http"
	"testing"

	"litevar/bret-browser/backend/tests/helpers"
)

func TestToolRegisterStoresCallbackIntoRegistry(t *testing.T) {
	app, _, token := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	resp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/tools/register", token, map[string]any{
		"callback_url": "http://127.0.0.1:9527",
		"token":        "bridge-token",
	})
	if resp.Code != http.StatusOK {
		t.Fatalf("注册工具桥失败: code=%d body=%s", resp.Code, resp.Body.String())
	}

	callback, ready := app.Registry.Get()
	if !ready {
		t.Fatalf("注册成功后 registry 应处于 ready 状态")
	}
	if callback.URL != "http://127.0.0.1:9527" || callback.Token != "bridge-token" {
		t.Fatalf("registry 保存内容不正确: %+v", callback)
	}
}
