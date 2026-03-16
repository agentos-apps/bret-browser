package api_test

import (
	"net/http"
	"strings"
	"testing"

	"litevar/bret-browser/backend/tests/helpers"
)

func TestScriptsCRUDFlow(t *testing.T) {
	app, _, token := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	createResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/scripts", token, map[string]any{
		"name": "登录脚本",
		"url":  "https://example.com",
		"actions": []map[string]any{
			{"type": "navigate", "timestamp": 1000, "url": "https://example.com"},
			{"type": "click", "timestamp": 1600, "selector": "#submit"},
		},
		"tags": []string{"smoke"},
	})
	if createResp.Code != http.StatusOK {
		t.Fatalf("创建脚本失败: code=%d body=%s", createResp.Code, createResp.Body.String())
	}
	body := createResp.Body.String()
	if !strings.Contains(body, "\"duration\":600") {
		t.Fatalf("脚本时长计算不符合预期: %s", body)
	}

	scriptID := extractJSONField(t, body, "script.id")

	listResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/scripts", token, nil)
	if listResp.Code != http.StatusOK || !strings.Contains(listResp.Body.String(), scriptID) {
		t.Fatalf("列出脚本失败: code=%d body=%s", listResp.Code, listResp.Body.String())
	}

	updateResp := helpers.JSONRequest(t, app.Router, http.MethodPut, "/api/v1/scripts/"+scriptID, token, map[string]any{
		"name": "更新后的脚本",
		"tags": []string{"regression"},
	})
	if updateResp.Code != http.StatusOK || !strings.Contains(updateResp.Body.String(), "更新后的脚本") {
		t.Fatalf("更新脚本失败: code=%d body=%s", updateResp.Code, updateResp.Body.String())
	}

	deleteResp := helpers.JSONRequest(t, app.Router, http.MethodDelete, "/api/v1/scripts/"+scriptID, token, nil)
	if deleteResp.Code != http.StatusOK {
		t.Fatalf("删除脚本失败: code=%d body=%s", deleteResp.Code, deleteResp.Body.String())
	}

	getResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/scripts/"+scriptID, token, nil)
	if getResp.Code != http.StatusNotFound {
		t.Fatalf("删除后获取脚本应返回 404，实际 code=%d body=%s", getResp.Code, getResp.Body.String())
	}
}
