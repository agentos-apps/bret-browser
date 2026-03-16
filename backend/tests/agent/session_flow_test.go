package agent_test

import (
	"net/http"
	"strings"
	"testing"

	"litevar/bret-browser/backend/tests/helpers"
)

func TestAgentSessionFlow(t *testing.T) {
	app, _, token := helpers.NewTestApp(t, true)
	defer app.DB.Close()

	createResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/agent/sessions", token, map[string]any{})
	if createResp.Code != http.StatusOK {
		t.Fatalf("创建会话失败: code=%d body=%s", createResp.Code, createResp.Body.String())
	}

	sessionID := extractSessionID(t, createResp.Body.String())

	listResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/agent/sessions", token, nil)
	if listResp.Code != http.StatusOK || !strings.Contains(listResp.Body.String(), sessionID) {
		t.Fatalf("列出会话失败: code=%d body=%s", listResp.Code, listResp.Body.String())
	}

	getResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/agent/sessions/"+sessionID, token, nil)
	if getResp.Code != http.StatusOK || !strings.Contains(getResp.Body.String(), sessionID) {
		t.Fatalf("获取会话失败: code=%d body=%s", getResp.Code, getResp.Body.String())
	}

	deleteResp := helpers.JSONRequest(t, app.Router, http.MethodDelete, "/api/v1/agent/sessions/"+sessionID, token, nil)
	if deleteResp.Code != http.StatusOK {
		t.Fatalf("删除会话失败: code=%d body=%s", deleteResp.Code, deleteResp.Body.String())
	}

	getAfterDelete := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/agent/sessions/"+sessionID, token, nil)
	if getAfterDelete.Code != http.StatusNotFound {
		t.Fatalf("删除后获取会话应返回 404，实际 code=%d body=%s", getAfterDelete.Code, getAfterDelete.Body.String())
	}
}

func extractSessionID(t *testing.T, body string) string {
	t.Helper()
	start := strings.Index(body, "\"id\":\"")
	if start < 0 {
		t.Fatalf("会话响应缺少 id: %s", body)
	}
	start += len("\"id\":\"")
	end := strings.Index(body[start:], "\"")
	if end <= 0 {
		t.Fatalf("会话响应 id 非法: %s", body)
	}
	return body[start : start+end]
}
