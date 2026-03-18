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

func TestSaveScriptRejectsDuplicateMCPCommandName(t *testing.T) {
	app, _, token := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	firstResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/scripts", token, map[string]any{
		"name":             "第一个脚本",
		"url":              "https://example.com/one",
		"is_mcp_command":   true,
		"mcp_command_name": "shared_command",
		"actions": []map[string]any{
			{"type": "navigate", "timestamp": 1000, "url": "https://example.com/one"},
		},
	})
	if firstResp.Code != http.StatusOK {
		t.Fatalf("创建首个 MCP 脚本失败: code=%d body=%s", firstResp.Code, firstResp.Body.String())
	}

	duplicateResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/scripts", token, map[string]any{
		"name":             "第二个脚本",
		"url":              "https://example.com/two",
		"is_mcp_command":   true,
		"mcp_command_name": "shared_command",
		"actions": []map[string]any{
			{"type": "navigate", "timestamp": 1000, "url": "https://example.com/two"},
		},
	})
	if duplicateResp.Code != http.StatusBadRequest {
		t.Fatalf("重复 MCP 命令名应返回 400，实际 code=%d body=%s", duplicateResp.Code, duplicateResp.Body.String())
	}
	if !strings.Contains(duplicateResp.Body.String(), "error.mcpCommandNameUsed") {
		t.Fatalf("重复 MCP 命令名错误不符合预期: %s", duplicateResp.Body.String())
	}
}

func TestUpdateScriptRejectsDuplicateMCPCommandName(t *testing.T) {
	app, _, token := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	firstResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/scripts", token, map[string]any{
		"name":             "第一个脚本",
		"url":              "https://example.com/one",
		"is_mcp_command":   true,
		"mcp_command_name": "shared_command",
		"actions": []map[string]any{
			{"type": "navigate", "timestamp": 1000, "url": "https://example.com/one"},
		},
	})
	if firstResp.Code != http.StatusOK {
		t.Fatalf("创建首个 MCP 脚本失败: code=%d body=%s", firstResp.Code, firstResp.Body.String())
	}

	secondResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/scripts", token, map[string]any{
		"name": "第二个脚本",
		"url":  "https://example.com/two",
		"actions": []map[string]any{
			{"type": "navigate", "timestamp": 1000, "url": "https://example.com/two"},
		},
	})
	if secondResp.Code != http.StatusOK {
		t.Fatalf("创建第二个脚本失败: code=%d body=%s", secondResp.Code, secondResp.Body.String())
	}

	secondID := extractJSONField(t, secondResp.Body.String(), "script.id")
	updateResp := helpers.JSONRequest(t, app.Router, http.MethodPut, "/api/v1/scripts/"+secondID, token, map[string]any{
		"is_mcp_command":   true,
		"mcp_command_name": "shared_command",
	})
	if updateResp.Code != http.StatusBadRequest {
		t.Fatalf("更新为重复 MCP 命令名应返回 400，实际 code=%d body=%s", updateResp.Code, updateResp.Body.String())
	}
	if !strings.Contains(updateResp.Body.String(), "error.mcpCommandNameUsed") {
		t.Fatalf("更新重复 MCP 命令名错误不符合预期: %s", updateResp.Body.String())
	}
}
