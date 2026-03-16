package storage

import (
	"path/filepath"
	"testing"
	"time"

	"litevar/bret-browser/backend/models"
)

func newTestBoltDB(t *testing.T) *BoltDB {
	t.Helper()

	db, err := NewBoltDB(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("初始化 BoltDB 失败: %v", err)
	}
	t.Cleanup(func() {
		_ = db.Close()
	})
	return db
}

func TestBoltDBLLMConfigUserAndSystemSelection(t *testing.T) {
	db := newTestBoltDB(t)
	now := time.Now()

	systemCfg := &models.LLMConfigModel{
		ID:        "system-default",
		UserID:    models.SystemLLMUserID,
		Name:      "system",
		Provider:  "openai",
		APIKey:    "test-key",
		Model:     "gpt-4o-mini",
		IsDefault: true,
		IsActive:  true,
		CreatedAt: now.Add(-2 * time.Hour),
		UpdatedAt: now.Add(-2 * time.Hour),
	}
	userCfg := &models.LLMConfigModel{
		ID:        "user-default",
		UserID:    "user-1",
		Name:      "user",
		Provider:  "openai",
		APIKey:    "user-key",
		Model:     "gpt-4.1-mini",
		IsDefault: true,
		IsActive:  true,
		CreatedAt: now.Add(-time.Hour),
		UpdatedAt: now.Add(-time.Hour),
	}

	if err := db.SaveLLMConfig(systemCfg); err != nil {
		t.Fatalf("保存系统配置失败: %v", err)
	}
	if err := db.SaveLLMConfig(userCfg); err != nil {
		t.Fatalf("保存用户配置失败: %v", err)
	}

	cfg, err := db.GetEffectiveLLMConfigForUser("user-1")
	if err != nil {
		t.Fatalf("获取用户生效配置失败: %v", err)
	}
	if cfg.ID != "user-default" {
		t.Fatalf("应优先返回用户默认配置，实际=%s", cfg.ID)
	}

	if err := db.ClearDefaultLLMConfigForUser("user-1"); err != nil {
		t.Fatalf("清除用户默认配置失败: %v", err)
	}
	cfg, err = db.GetEffectiveLLMConfigForUser("user-1")
	if err != nil {
		t.Fatalf("回退系统配置失败: %v", err)
	}
	if cfg.ID != "system-default" {
		t.Fatalf("清除用户默认配置后应回退系统配置，实际=%s", cfg.ID)
	}
}

func TestBoltDBScriptExecutionListAndDeleteByScriptID(t *testing.T) {
	db := newTestBoltDB(t)
	now := time.Now()

	executions := []*models.ScriptExecution{
		{ID: "exec-1", ScriptID: "script-a", ScriptName: "A", StartTime: now.Add(-3 * time.Hour), CreatedAt: now.Add(-3 * time.Hour)},
		{ID: "exec-2", ScriptID: "script-a", ScriptName: "A", StartTime: now.Add(-time.Hour), CreatedAt: now.Add(-time.Hour)},
		{ID: "exec-3", ScriptID: "script-b", ScriptName: "B", StartTime: now.Add(-2 * time.Hour), CreatedAt: now.Add(-2 * time.Hour)},
	}
	for _, exec := range executions {
		if err := db.SaveScriptExecution(exec); err != nil {
			t.Fatalf("保存执行记录失败: %v", err)
		}
	}

	filtered, err := db.ListScriptExecutions("script-a")
	if err != nil {
		t.Fatalf("按脚本筛选执行记录失败: %v", err)
	}
	if len(filtered) != 2 {
		t.Fatalf("应返回 2 条 script-a 记录，实际=%d", len(filtered))
	}
	if filtered[0].ID != "exec-2" || filtered[1].ID != "exec-1" {
		t.Fatalf("执行记录应按 StartTime 倒序排列，实际=%s,%s", filtered[0].ID, filtered[1].ID)
	}

	if err := db.DeleteScriptExecutionsByScriptID("script-a"); err != nil {
		t.Fatalf("批量删除脚本执行记录失败: %v", err)
	}
	remaining, err := db.ListScriptExecutions("")
	if err != nil {
		t.Fatalf("列出剩余记录失败: %v", err)
	}
	if len(remaining) != 1 || remaining[0].ID != "exec-3" {
		t.Fatalf("删除后应只剩 script-b 记录，实际=%+v", remaining)
	}
}

func TestBoltDBSaveMCPServiceToolsUpdatesToolCount(t *testing.T) {
	db := newTestBoltDB(t)
	service := &models.MCPService{
		ID:      "mcp-1",
		Name:    "search",
		Type:    models.MCPServiceTypeHTTP,
		URL:     "http://127.0.0.1:9999",
		Enabled: true,
	}
	if err := db.SaveMCPService(service); err != nil {
		t.Fatalf("保存 MCP 服务失败: %v", err)
	}

	tools := []models.MCPDiscoveredTool{
		{Name: "browser_search", Enabled: true},
		{Name: "browser_open", Enabled: false},
	}
	if err := db.SaveMCPServiceTools(service.ID, tools); err != nil {
		t.Fatalf("保存 MCP 工具列表失败: %v", err)
	}

	storedService, err := db.GetMCPService(service.ID)
	if err != nil {
		t.Fatalf("读取 MCP 服务失败: %v", err)
	}
	if storedService.ToolCount != 2 {
		t.Fatalf("工具数量应同步更新为 2，实际=%d", storedService.ToolCount)
	}

	storedTools, err := db.GetMCPServiceTools(service.ID)
	if err != nil {
		t.Fatalf("读取 MCP 工具列表失败: %v", err)
	}
	if len(storedTools) != 2 || storedTools[0].Name != "browser_search" {
		t.Fatalf("MCP 工具列表不符合预期: %+v", storedTools)
	}
}
