package api

import (
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/storage"
)

func SetupRouter(handler *Handler, agentHandler interface{}, toolRegistryHandler *ToolRegistryHandler, isDebug bool) *gin.Engine {
	var r *gin.Engine
	if isDebug {
		gin.SetMode(gin.DebugMode)
		r = gin.Default()
	} else {
		gin.SetMode(gin.ReleaseMode)
		r = gin.New()
		r.Use(gin.Recovery())
	}

	// TraceID 中间件 - 必须在其他中间件之前
	r.Use(TraceIDMiddleware())
	// 请求日志中间件
	r.Use(LoggerMiddleware())

	// CORS 配置只允许本地开发源、Electron file 页面的 null origin，以及无 Origin 的本地调用。
	r.Use(cors.New(cors.Config{
		AllowMethods:  []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowHeaders:  []string{"Origin", "Content-Type", "Accept", "Authorization", "X-Trace-ID", "X-Bret-Key"},
		ExposeHeaders: []string{"Content-Length", "X-Trace-ID"},
		AllowOriginFunc: func(origin string) bool {
			if origin == "" || origin == "null" {
				return true
			}
			parsed, err := url.Parse(origin)
			if err != nil {
				return false
			}
			if parsed.Scheme != "http" && parsed.Scheme != "https" {
				return false
			}
			host := parsed.Hostname()
			return host == "localhost" || host == "127.0.0.1" || host == "::1"
		},
	}))

	// 健康检查
	r.GET("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{"status": "ok"})
	})

	r.Static("/files/recordings", "./recordings")

	// 认证相关API（不需要认证）
	auth := r.Group("/api/v1/auth")
	{
		auth.POST("/login", handler.Login)
		auth.POST("/register", handler.Register)
	}

	// API路由组（需要JWT认证）
	api := r.Group("/api/v1")
	api.Use(JWTAuthenticationMiddleware(handler.config, handler.db))
	{
		// Electron Bridge 工具注册（JWT）
		if toolRegistryHandler != nil {
			api.POST("/tools/register", toolRegistryHandler.RegisterTools)
		}

		// 脚本相关
		scripts := api.Group("/scripts")
		{
			scripts.GET("", handler.ListScripts)
			scripts.GET("/:id", handler.GetScript)
			scripts.POST("", handler.SaveScript)
			scripts.PUT("/:id", handler.UpdateScript)
			scripts.DELETE("/:id", handler.DeleteScript)
			// MCP 命令相关
			scripts.POST("/:id/mcp/generate", handler.GenerateMCPConfig) // AI 生成 MCP 配置
			scripts.POST("/:id/mcp", handler.ToggleScriptMCPCommand)     // 设置/取消 MCP 命令

			// 批量操作
			scripts.POST("/batch/group", handler.BatchSetGroup)       // 批量设置分组
			scripts.POST("/batch/tags", handler.BatchAddTags)         // 批量添加标签
			scripts.POST("/batch/delete", handler.BatchDeleteScripts) // 批量删除

			// Claude Skills 导出
			scripts.POST("/export/skill", handler.ExportScriptsSkill) // 导出 SKILL.md
			scripts.GET("/summary", handler.GetScriptsSummary)        // 获取脚本摘要（用于 Claude Skills）
		}

		// 脚本执行记录相关
		executions := api.Group("/script-executions")
		{
			executions.GET("", handler.ListScriptExecutions)                      // 列出执行记录（支持分页和搜索）
			executions.GET("/:id", handler.GetScriptExecution)                    // 获取单个执行记录
			executions.DELETE("/:id", handler.DeleteScriptExecution)              // 删除执行记录
			executions.POST("/batch/delete", handler.BatchDeleteScriptExecutions) // 批量删除
		}

		// MCP 服务相关（管理接口）
		mcp := api.Group("/mcp")
		{
			mcp.GET("/status", handler.GetMCPStatus)      // 获取 MCP 服务状态
			mcp.GET("/commands", handler.ListMCPCommands) // 列出所有 MCP 命令
		}

		// MCP SSE端点（使用ApiKey认证，供外部MCP客户端调用）
		mcpSSE := r.Group("/api/v1/mcp")
		mcpSSE.Use(ApiKeyAuthenticationMiddleware(handler.config, handler.db))
		{
			mcpSSE.Any("/sse", gin.WrapH(handler.mcpServer.GetSSEServer().SSEHandler()))
			mcpSSE.Any("/sse_message", gin.WrapH(handler.mcpServer.GetSSEServer().MessageHandler()))
		}

		// MCP服务管理
		mcpServices := api.Group("/mcp-services")
		{
			mcpServices.GET("", handler.ListMCPServices)                                 // 列出所有MCP服务
			mcpServices.GET("/:id", handler.GetMCPService)                               // 获取单个MCP服务
			mcpServices.POST("", handler.CreateMCPService)                               // 创建MCP服务
			mcpServices.PUT("/:id", handler.UpdateMCPService)                            // 更新MCP服务
			mcpServices.DELETE("/:id", handler.DeleteMCPService)                         // 删除MCP服务
			mcpServices.POST("/:id/toggle", handler.ToggleMCPService)                    // 启用/禁用MCP服务
			mcpServices.GET("/:id/tools", handler.GetMCPServiceTools)                    // 获取MCP服务的工具列表
			mcpServices.POST("/:id/discover", handler.DiscoverMCPServiceTools)           // 发现MCP服务的工具
			mcpServices.PUT("/:id/tools/:toolName", handler.UpdateMCPServiceToolEnabled) // 更新工具启用状态
		}

		// Agent 聊天相关
		if agentHandler != nil {
			type AgentHandlerInterface interface {
				CreateSession(c *gin.Context)
				GetSession(c *gin.Context)
				ListSessions(c *gin.Context)
				DeleteSession(c *gin.Context)
				SendMessage(c *gin.Context)
				GetMCPStatus(c *gin.Context)
			}

			if ah, ok := agentHandler.(AgentHandlerInterface); ok {
				agentAPI := api.Group("/agent")
				{
					agentAPI.POST("/sessions", ah.CreateSession)            // 创建会话
					agentAPI.GET("/sessions", ah.ListSessions)              // 列出会话
					agentAPI.GET("/sessions/:id", ah.GetSession)            // 获取会话
					agentAPI.DELETE("/sessions/:id", ah.DeleteSession)      // 删除会话
					agentAPI.POST("/sessions/:id/messages", ah.SendMessage) // 发送消息 (SSE流式)
					agentAPI.GET("/mcp/status", ah.GetMCPStatus)            // 获取 MCP 状态
				}
			}
		}
	}

	r.NoRoute(func(c *gin.Context) {
		if strings.HasPrefix(c.Request.URL.Path, "/api/v1/mcp/message") {
			// 验证ApiKey
			if handler.config.Auth.Enabled {
				apiKey := c.GetHeader("X-Bret-Key")
				if apiKey == "" {
					c.JSON(http.StatusUnauthorized, gin.H{"error": "error.unauthorized"})
					return
				}
				_, err := handler.db.GetApiKeyByKey(apiKey)
				if err != nil {
					c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidApiKey"})
					return
				}
			}
			handler.mcpServer.ServeSteamableHTTP(c.Writer, c.Request)
			return
		}
		c.String(http.StatusNotFound, "404 page not found")
	})

	return r
}

// JWTClaims JWT声明
type JWTClaims struct {
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	jwt.RegisteredClaims
}

// GenerateJWT 生成JWT Token
func GenerateJWT(userID, username string, config *config.Config) (string, error) {
	claims := JWTClaims{
		UserID:   userID,
		Username: username,
		RegisteredClaims: jwt.RegisteredClaims{
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(24 * time.Hour * 7)), // 7天过期
			IssuedAt:  jwt.NewNumericDate(time.Now()),
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(config.Auth.AppKey))
}

// JWTAuthenticationMiddleware JWT认证中间件
func JWTAuthenticationMiddleware(config *config.Config, db *storage.BoltDB) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !config.Auth.Enabled {
			c.Next()
			return
		}

		tokenString := c.GetHeader("Authorization")
		if tokenString == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "error.unauthorized"})
			c.Abort()
			return
		}

		tokenString = strings.TrimPrefix(tokenString, "Bearer ")
		if tokenString == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "error.unauthorized"})
			c.Abort()
			return
		}

		// 解析JWT Token
		token, err := jwt.ParseWithClaims(tokenString, &JWTClaims{}, func(token *jwt.Token) (interface{}, error) {
			return []byte(config.Auth.AppKey), nil
		})

		if err != nil || !token.Valid {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidToken"})
			c.Abort()
			return
		}

		claims, ok := token.Claims.(*JWTClaims)
		if !ok {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidToken"})
			c.Abort()
			return
		}

		// 验证用户是否存在
		user, err := db.GetUser(claims.UserID)
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "error.userNotFound"})
			c.Abort()
			return
		}

		// 将用户信息存入上下文
		c.Set("user_id", user.ID)
		c.Set("username", user.Username)
		c.Next()
	}
}

// ApiKeyAuthenticationMiddleware ApiKey认证中间件
func ApiKeyAuthenticationMiddleware(config *config.Config, db *storage.BoltDB) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !config.Auth.Enabled {
			c.Next()
			return
		}

		apiKey := c.GetHeader("X-Bret-Key")
		if apiKey == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "error.unauthorized"})
			c.Abort()
			return
		}

		// 验证API Key
		key, err := db.GetApiKeyByKey(apiKey)
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidApiKey"})
			c.Abort()
			return
		}

		// 将用户信息存入上下文
		c.Set("user_id", key.UserID)
		c.Set("api_key_id", key.ID)
		c.Next()
	}
}

// JWTOrApiKeyAuthenticationMiddleware JWT或ApiKey认证中间件（两者任一即可）
func JWTOrApiKeyAuthenticationMiddleware(config *config.Config, db *storage.BoltDB) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !config.Auth.Enabled {
			c.Next()
			return
		}

		// 先尝试API Key认证
		apiKey := c.GetHeader("X-Bret-Key")
		if apiKey != "" {
			key, err := db.GetApiKeyByKey(apiKey)
			if err == nil {
				// API Key验证成功
				c.Set("user_id", key.UserID)
				c.Set("api_key_id", key.ID)
				c.Next()
				return
			}
		}

		// API Key不存在或验证失败，尝试JWT Token
		tokenString := c.GetHeader("Authorization")
		if tokenString != "" {
			tokenString = strings.TrimPrefix(tokenString, "Bearer ")
			if tokenString != "" {
				// 解析JWT Token
				token, err := jwt.ParseWithClaims(tokenString, &JWTClaims{}, func(token *jwt.Token) (interface{}, error) {
					return []byte(config.Auth.AppKey), nil
				})

				if err == nil && token.Valid {
					claims, ok := token.Claims.(*JWTClaims)
					if ok {
						// 验证用户是否存在
						user, err := db.GetUser(claims.UserID)
						if err == nil {
							// JWT验证成功
							c.Set("user_id", user.ID)
							c.Set("username", user.Username)
							c.Next()
							return
						}
					}
				}
			}
		}

		// 两种认证方式都失败
		c.JSON(http.StatusUnauthorized, gin.H{"error": "error.unauthorized"})
		c.Abort()
	}
}
