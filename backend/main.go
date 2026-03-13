package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"litevar/bret-browser/backend/agent"
	"litevar/bret-browser/backend/api"
	"litevar/bret-browser/backend/auth"
	btools "litevar/bret-browser/backend/bridge"
	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/llm"
	"litevar/bret-browser/backend/mcp"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"
	"litevar/bret-browser/backend/storage"

	"github.com/google/uuid"
	"github.com/rs/zerolog"
)

// 构建信息变量，通过Makefile的LDFLAGS注入
var (
	Version   = "v0.1.0"
	BuildTime = ""
	GoVersion = ""
)

func main() {
	// 命令行参数
	port := flag.String("port", "", "Server port (default: 8080)")
	host := flag.String("host", "", "Server host (default: 127.0.0.1)")
	configPath := flag.String("config", "config.toml", "Path to config file (default: config.toml)")
	version := flag.Bool("version", false, "Show version information")
	flag.Parse()

	// 显示版本信息
	if *version {
		fmt.Printf("Version: %s\n", Version)
		fmt.Printf("Build Time: %s\n", BuildTime)
		fmt.Printf("Go Version: %s\n", GoVersion)
		os.Exit(0)
	}

	// 加载配置
	cfg, err := config.Load(*configPath)
	if err != nil {
		log.Printf("Failed to load config file, using default config: %v", err)
	}

	logger.InitLogger(cfg.Log)

	// 完全禁用 agent-sdk-go 内部 zerolog 的日志输出
	// 避免在终端输出调试信息
	zerolog.SetGlobalLevel(zerolog.Disabled)

	// 优先级: 命令行参数 > 环境变量 > 配置文件
	if *port != "" {
		cfg.Server.Port = *port
	} else if envPort := os.Getenv("PORT"); envPort != "" {
		cfg.Server.Port = envPort
	}

	if *host != "" {
		cfg.Server.Host = *host
	} else if envHost := os.Getenv("HOST"); envHost != "" {
		cfg.Server.Host = envHost
	}

	enforceLocalServerBinding(cfg)

	// 确保数据库目录存在
	dbDir := filepath.Dir(cfg.Database.Path)
	err = os.MkdirAll(dbDir, 0o755)
	if err != nil {
		log.Fatalf("Failed to create database directory: %v", err)
	}

	// 初始化数据库
	db, err := storage.NewBoltDB(cfg.Database.Path)
	if err != nil {
		log.Fatalf("Failed to initialize database: %v", err)
	}
	defer db.Close()

	log.Println("✓ Database initialization successful")

	// 初始化默认用户（如果启用了认证）
	if cfg.Auth.Enabled {
		err = initDefaultUser(db, cfg)
		if err != nil {
			log.Printf("Warning: Failed to initialize default user: %v", err)
		} else {
			log.Println("✓ Default user initialized successfully")
		}
	}

	// 初始化 LLM 管理器
	llmManager := llm.NewManager(db)
	// 从配置文件加载 LLM 配置
	err = llmManager.LoadFromConfig(cfg)
	if err != nil {
		log.Printf("Warning: Failed to load LLM config from file: %v", err)
	} else {
		log.Printf("✓ LLM manager initialized successfully, loaded %d configs", len(llmManager.List()))
	}

	callbackRegistry := btools.DefaultCallbackRegistry()

	// 初始化 MCP 服务器 (使用 mcp-go 库)
	mcpServer := mcp.NewMCPServer(db, callbackRegistry)
	err = mcpServer.Start()
	if err != nil {
		log.Printf("Warning: Failed to start MCP server: %v", err)
	} else {
		log.Println("✓ MCP server initialized successfully")
	}

	if cfg.Server.MCPPort != "" {
		err = mcpServer.StartStreamableHTTPServer(
			net.JoinHostPort(cfg.Server.MCPHost, cfg.Server.MCPPort),
			func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					_, statusCode, errorKey := api.ValidateAPIKeyForRequest(cfg, db, r)
					if errorKey != "" {
						w.Header().Set("Content-Type", "application/json")
						w.WriteHeader(statusCode)
						_, _ = w.Write([]byte(fmt.Sprintf(`{"error":"%s"}`, errorKey)))
						return
					}
					next.ServeHTTP(w, r)
				})
			},
		)
		if err != nil {
			log.Printf("Warning: Failed to start streamable HTTP server: %v", err)
		} else {
			log.Println("✓ Streamable HTTP server initialized successfully")
		}
	}

	// 初始化 Agent 管理器
	agentManager, err := agent.NewAgentManager(db, mcpServer, callbackRegistry)
	if err != nil {
		log.Printf("Warning: Failed to initialize Agent manager: %v", err)
	} else {
		log.Println("✓ Agent manager initialized successfully")
	}

	// 创建HTTP处理器
	handler := api.NewHandler(db, cfg, llmManager)

	// 将 MCP 服务器实例注入到 Handler
	handler.SetMCPServer(mcpServer)

	// 将 Agent 管理器注入到 Handler (用于 LLM 配置更新后的热加载)
	handler.SetAgentManager(agentManager)

	// 创建 Agent HTTP 处理器
	agentHandler := agent.NewHandler(agentManager)

	toolRegistryHandler := api.NewToolRegistryHandler(callbackRegistry)
	router := api.SetupRouter(handler, agentHandler, toolRegistryHandler, cfg.Debug)

	addr := fmt.Sprintf("%s:%s", cfg.Server.Host, cfg.Server.Port)
	log.Printf("🚀 server started at http://%s", addr)

	if err := router.Run(addr); err != nil {
		log.Fatalf("Failed to start server: %v", err)
	}
}

func isLoopbackHost(host string) bool {
	if host == "" || host == "localhost" {
		return true
	}
	if host == "127.0.0.1" || host == "::1" || host == "[::1]" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func enforceLocalServerBinding(cfg *config.Config) {
	if cfg == nil || cfg.Server == nil {
		return
	}
	if cfg.Debug {
		if cfg.Server.MCPPort != "" && strings.TrimSpace(cfg.Server.MCPHost) == "" {
			cfg.Server.MCPHost = "127.0.0.1"
		}
		return
	}

	if !isLoopbackHost(cfg.Server.Host) {
		log.Printf("非开发环境强制使用 loopback 监听，已将 server.host 从 %q 收敛到 127.0.0.1", cfg.Server.Host)
		cfg.Server.Host = "127.0.0.1"
	}

	if cfg.Server.MCPPort != "" && !isLoopbackHost(cfg.Server.MCPHost) {
		log.Printf("非开发环境强制使用 loopback 监听，已将 server.mcp_host 从 %q 收敛到 127.0.0.1", cfg.Server.MCPHost)
		cfg.Server.MCPHost = "127.0.0.1"
	}
}

// initDefaultUser 初始化默认用户
func initDefaultUser(db *storage.BoltDB, cfg *config.Config) error {
	// 检查是否已存在用户
	users, err := db.ListUsers()
	if err != nil {
		log.Printf("Warning: Failed to list users: %v", err)
		return err
	}

	log.Printf("Current user count: %d", len(users))

	// 如果已有用户，显示现有用户信息（不显示密码）
	if len(users) > 0 {
		log.Printf("Existing users:")
		for _, u := range users {
			log.Printf("  - Username: %s, ID: %s", u.Username, u.ID)
		}
		log.Printf("Default user already exists, skipping creation")
		return nil
	}

	passwordHash, err := auth.HashPassword(cfg.Auth.DefaultPassword)
	if err != nil {
		return err
	}

	// 创建默认用户
	log.Printf("Creating default user: username=%s", cfg.Auth.DefaultUsername)
	defaultUser := &models.User{
		ID:           uuid.New().String(),
		Username:     cfg.Auth.DefaultUsername,
		PasswordHash: passwordHash,
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}

	err = db.CreateUser(defaultUser)
	if err != nil {
		log.Printf("Error: Failed to create default user: %v", err)
		return err
	}

	log.Printf("✓ Created default user: username=%s, id=%s", defaultUser.Username, defaultUser.ID)
	return nil
}
