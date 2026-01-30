package api

import (
	"bytes"
	"io"
	"log"
	"time"

	"litevar/bret-browser/backend/pkg/logger"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// TraceIDMiddleware 为每个请求生成 trace_id
func TraceIDMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		// 尝试从请求头获取 trace_id，如果没有则生成新的
		traceID := c.GetHeader("X-Trace-ID")
		if traceID == "" {
			traceID = uuid.New().String()
		}

		// 将 trace_id 存入 context
		ctx := logger.WithTraceID(c.Request.Context(), traceID)
		c.Request = c.Request.WithContext(ctx)

		// 将 trace_id 添加到响应头
		c.Header("X-Trace-ID", traceID)

		c.Next()
	}
}

// LoggerMiddleware 记录请求日志
func LoggerMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		// OPTIONS 类型的不需要记录日志
		if c.Request.Method == "OPTIONS" {
			c.Next()
			return
		}

		// 开始时间
		startTime := time.Now()

		// 获取请求信息
		path := c.Request.URL.Path
		raw := c.Request.URL.RawQuery
		method := c.Request.Method
		clientIP := c.ClientIP()

		if raw != "" {
			path = path + "?" + raw
		}

		// 获取 Body 参数
		var bodyLog string
		if method == "POST" || method == "PUT" || method == "PATCH" || method == "DELETE" || method == "GET" {
			if c.Request.Body != nil {
				bodyBytes, err := io.ReadAll(c.Request.Body)
				if err == nil {
					// 读取后需要重新赋值回去，否则后续无法读取
					c.Request.Body = io.NopCloser(bytes.NewBuffer(bodyBytes))
					if len(bodyBytes) > 0 {
						bodyLog = string(bodyBytes)
					}
				}
			}
		}

		// 打印请求进入日志 (同时输出到控制台和日志系统)
		logMsgIn := "-> " + method + " " + path + " | " + clientIP
		if bodyLog != "" {
			logMsgIn += " | Body: " + bodyLog
		}

		log.Println(logMsgIn)
		logger.Info(c.Request.Context(), logMsgIn)

		// 处理请求
		c.Next()

		// 结束时间
		endTime := time.Now()
		latency := endTime.Sub(startTime)

		// 状态码
		statusCode := c.Writer.Status()

		// 打印请求结束日志 (同时输出到控制台和日志系统)
		logger.Info(c.Request.Context(), "<- %d | %13v | %s | %s %s",
			statusCode,
			latency,
			clientIP,
			method,
			path,
		)
		log.Printf("<- %d | %v | %s | %s %s\n", statusCode, latency, clientIP, method, path)
	}
}
