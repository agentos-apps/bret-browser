package api

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"strings"
	"time"

	"litevar/bret-browser/backend/pkg/logger"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

var sensitiveLogFields = map[string]struct{}{
	"password":     {},
	"old_password": {},
	"new_password": {},
	"token":        {},
	"api_key":      {},
	"app_key":      {},
	"x-bret-key":   {},
}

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
						bodyLog = sanitizeRequestBodyForLog(path, bodyBytes)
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

func sanitizeRequestBodyForLog(path string, body []byte) string {
	if len(body) == 0 {
		return ""
	}

	var payload interface{}
	if err := json.Unmarshal(body, &payload); err != nil {
		if strings.Contains(path, "/auth/") {
			return "[REDACTED]"
		}
		return string(body)
	}

	sanitized := sanitizeValue(payload)
	data, err := json.Marshal(sanitized)
	if err != nil {
		return "[REDACTED]"
	}
	return string(data)
}

func sanitizeValue(value interface{}) interface{} {
	switch typed := value.(type) {
	case map[string]interface{}:
		result := make(map[string]interface{}, len(typed))
		for key, item := range typed {
			if _, sensitive := sensitiveLogFields[strings.ToLower(key)]; sensitive {
				result[key] = "[REDACTED]"
				continue
			}
			result[key] = sanitizeValue(item)
		}
		return result
	case []interface{}:
		result := make([]interface{}, len(typed))
		for index, item := range typed {
			result[index] = sanitizeValue(item)
		}
		return result
	default:
		return value
	}
}
