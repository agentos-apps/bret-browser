package api_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/tests/helpers"
)

func TestScriptExecutionsListFilterAndBatchDelete(t *testing.T) {
	app, _, token := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	now := time.Now()
	records := []*models.ScriptExecution{
		{
			ID:         "exec-1",
			ScriptID:   "script-a",
			ScriptName: "登录流程",
			StartTime:  now.Add(-3 * time.Hour),
			CreatedAt:  now.Add(-3 * time.Hour),
			Success:    true,
			VideoPath:  "recordings/a.mp4",
		},
		{
			ID:         "exec-2",
			ScriptID:   "script-a",
			ScriptName: "登录流程重试",
			StartTime:  now.Add(-time.Hour),
			CreatedAt:  now.Add(-time.Hour),
			Success:    false,
		},
		{
			ID:         "exec-3",
			ScriptID:   "script-b",
			ScriptName: "下单流程",
			StartTime:  now.Add(-2 * time.Hour),
			CreatedAt:  now.Add(-2 * time.Hour),
			Success:    true,
		},
	}
	for _, record := range records {
		if err := app.DB.SaveScriptExecution(record); err != nil {
			t.Fatalf("保存执行记录失败: %v", err)
		}
	}

	listResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/script-executions?script_id=script-a&success=true&search=登录", token, nil)
	if listResp.Code != http.StatusOK {
		t.Fatalf("筛选执行记录失败: code=%d body=%s", listResp.Code, listResp.Body.String())
	}
	body := listResp.Body.String()
	if !strings.Contains(body, "\"total\":1") || !strings.Contains(body, "/files/recordings/a.mp4") {
		t.Fatalf("筛选结果不符合预期: %s", body)
	}

	deleteResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/script-executions/batch/delete", token, map[string]any{
		"ids": []string{"exec-1", "exec-3"},
	})
	if deleteResp.Code != http.StatusOK || !strings.Contains(deleteResp.Body.String(), "\"count\":2") {
		t.Fatalf("批量删除执行记录失败: code=%d body=%s", deleteResp.Code, deleteResp.Body.String())
	}

	getResp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/script-executions/exec-1", token, nil)
	if getResp.Code != http.StatusNotFound {
		t.Fatalf("删除后读取执行记录应返回 404，实际 code=%d body=%s", getResp.Code, getResp.Body.String())
	}
}
