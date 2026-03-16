package helpers

import (
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"litevar/bret-browser/backend/agent"
	"litevar/bret-browser/backend/api"
	btools "litevar/bret-browser/backend/bridge"
	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/mcp"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/storage"
)

type TestApp struct {
	DB       *storage.BoltDB
	Config   *config.Config
	Router   http.Handler
	Registry *btools.CallbackRegistry
	MCP      *mcp.MCPServer
}

func NewTestConfig() *config.Config {
	return &config.Config{
		Auth: &config.AuthConfig{
			Enabled: true,
			AppKey:  "test-secret",
		},
	}
}

func NewTestApp(t *testing.T, withAgent bool) (*TestApp, *models.User, string) {
	t.Helper()

	db, err := storage.NewBoltDB(filepath.Join(t.TempDir(), "integration.db"))
	if err != nil {
		t.Fatalf("初始化测试数据库失败: %v", err)
	}

	cfg := NewTestConfig()
	registry := btools.NewCallbackRegistry()
	mcpServer := mcp.NewMCPServer(db, registry)
	handler := api.NewHandler(db, cfg, nil)
	handler.SetMCPServer(mcpServer)

	var agentHandler interface{}
	if withAgent {
		manager, err := agent.NewAgentManager(db, nil, registry)
		if err != nil {
			t.Fatalf("初始化 AgentManager 失败: %v", err)
		}
		t.Cleanup(manager.Stop)
		agentHandler = agent.NewHandler(manager)
	}

	router := api.SetupRouter(handler, agentHandler, api.NewToolRegistryHandler(registry), false)
	user, token := SeedUser(t, db, cfg)

	return &TestApp{
		DB:       db,
		Config:   cfg,
		Router:   router,
		Registry: registry,
		MCP:      mcpServer,
	}, user, token
}

func SeedUser(t *testing.T, db *storage.BoltDB, cfg *config.Config) (*models.User, string) {
	t.Helper()

	user := &models.User{
		ID:        uuid.NewString(),
		Username:  "tester",
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	if err := db.CreateUser(user); err != nil {
		t.Fatalf("创建测试用户失败: %v", err)
	}

	token, err := api.GenerateJWT(user.ID, user.Username, cfg)
	if err != nil {
		t.Fatalf("生成测试 token 失败: %v", err)
	}

	return user, token
}
