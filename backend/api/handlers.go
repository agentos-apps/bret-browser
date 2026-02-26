package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"litevar/bret-browser/backend/agent"
	localtools "litevar/bret-browser/backend/agent/tools"
	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/llm"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"
	"litevar/bret-browser/backend/services/browser"
	"litevar/bret-browser/backend/storage"

	sdkagent "github.com/Ingenimax/agent-sdk-go/pkg/agent"
	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
	"github.com/Ingenimax/agent-sdk-go/pkg/mcp"
	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
	"github.com/go-rod/rod/lib/proto"
	"github.com/google/uuid"
	"github.com/mark3labs/mcp-go/server"
)

// 使用类型断言访问 MCP 服务器的 ServeHTTP 方法
type MCPHTTPHandler interface {
	GetStatus() map[string]interface{}
	RegisterScript(*models.Script) error
	UnregisterScript(string)
	ServeSteamableHTTP(http.ResponseWriter, *http.Request)
	GetSSEServer() *server.SSEServer
}

type Handler struct {
	db             *storage.BoltDB
	browserManager *browser.Manager
	config         *config.Config
	llmManager     *llm.Manager
	mcpServer      MCPHTTPHandler // MCP 服务器（使用 interface{} 避免循环依赖）
	agentManager   interface{}    // Agent 管理器（用于 LLM 配置更新后的热加载）
}

func NewHandler(
	db *storage.BoltDB,
	browserMgr *browser.Manager,
	cfg *config.Config,
	llmMgr *llm.Manager,
) *Handler {
	return &Handler{
		db:             db,
		browserManager: browserMgr,
		config:         cfg,
		llmManager:     llmMgr,
		mcpServer:      nil, // 将在主程序中设置
	}
}

func currentUserID(c *gin.Context) string {
	if userID, ok := c.Get("user_id"); ok {
		if v, ok := userID.(string); ok && v != "" {
			return v
		}
	}
	// 兼容未开启认证的本地开发模式
	return "local-user"
}

// ============= 浏览器控制相关 API =============

// StartBrowser 启动浏览器
func (h *Handler) StartBrowser(c *gin.Context) {
	if h.browserManager.IsRunning() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.browserAlreadyRunning"})
		return
	}

	if err := h.browserManager.Start(c.Request.Context()); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.startBrowserFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.browserStarted",
		"status":  h.browserManager.Status(),
	})
}

// StopBrowser 停止浏览器
func (h *Handler) StopBrowser(c *gin.Context) {
	if !h.browserManager.IsRunning() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.browserNotRunning"})
		return
	}

	// 获取当前浏览器的所有 Cookie
	cookies, err := h.browserManager.GetCurrentPageCookies()
	if err != nil {
		logger.Error(c.Request.Context(), "Failed to get current page cookies: %v", err)
	} else {
		normalizedCookies, normalizeErr := normalizeNetworkCookies(cookies)
		if normalizeErr != nil {
			logger.Error(c.Request.Context(), "Failed to normalize browser cookies: %v", normalizeErr)
		}

		// 保存到数据库，使用固定 ID "browser"
		cookieStore := &models.CookieStore{
			ID:       "browser",
			Platform: "browser",
			Cookies:  normalizedCookies,
		}

		if err := h.db.SaveCookies(cookieStore); err != nil {
			logger.Error(c.Request.Context(), "Failed to save cookies: %v", err)
		} else {
			logger.Info(c.Request.Context(), "Saved %d cookies", len(cookieStore.Cookies))
		}
	}

	if err := h.browserManager.Stop(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.stopBrowserFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.browserStopped",
	})
}

// BrowserStatus 获取浏览器状态
func (h *Handler) BrowserStatus(c *gin.Context) {
	c.JSON(http.StatusOK, h.browserManager.Status())
}

// OpenBrowserPage 在浏览器中打开页面
func (h *Handler) OpenBrowserPage(c *gin.Context) {
	var req struct {
		URL        string `json:"url" binding:"required"`
		Language   string `json:"language"`    // 前端当前语言
		InstanceID string `json:"instance_id"` // 指定实例ID，空字符串表示使用当前实例
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	if !h.browserManager.IsRunning() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.browserNotRunning"})
		return
	}

	if err := h.browserManager.OpenPage(req.URL, req.Language, req.InstanceID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.openPageFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.pageOpened",
		"url":     req.URL,
	})
}

// SaveBrowserCookies 保存浏览器Cookie
func (h *Handler) SaveBrowserCookies(c *gin.Context) {
	if !h.browserManager.IsRunning() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.browserNotRunning"})
		return
	}

	// 获取当前浏览器的所有 Cookie
	cookies, err := h.browserManager.GetCurrentPageCookies()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getCookiesFailed"})
		return
	}

	normalizedCookies, err := normalizeNetworkCookies(cookies)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getCookiesFailed"})
		return
	}

	// 保存到数据库，使用固定 ID "browser"
	cookieStore := &models.CookieStore{
		ID:       "browser",
		Platform: "browser",
		Cookies:  normalizedCookies,
	}

	if err := h.db.SaveCookies(cookieStore); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveCookiesFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.cookiesSaved",
		"count":   len(cookieStore.Cookies),
	})
}

func normalizeNetworkCookies(raw interface{}) ([]*proto.NetworkCookie, error) {
	if raw == nil {
		return []*proto.NetworkCookie{}, nil
	}

	switch value := raw.(type) {
	case []*proto.NetworkCookie:
		return value, nil
	case []proto.NetworkCookie:
		out := make([]*proto.NetworkCookie, 0, len(value))
		for i := range value {
			c := value[i]
			out = append(out, &c)
		}
		return out, nil
	case []map[string]interface{}:
		return convertCookieMaps(value), nil
	case []interface{}:
		maps := make([]map[string]interface{}, 0, len(value))
		for _, item := range value {
			m, ok := item.(map[string]interface{})
			if ok {
				maps = append(maps, m)
			}
		}
		return convertCookieMaps(maps), nil
	default:
		return nil, fmt.Errorf("unsupported cookie payload type: %T", raw)
	}
}

func convertCookieMaps(cookieMaps []map[string]interface{}) []*proto.NetworkCookie {
	cookies := make([]*proto.NetworkCookie, 0, len(cookieMaps))

	for _, cookieMap := range cookieMaps {
		cookie := &proto.NetworkCookie{}

		if name, ok := cookieMap["name"].(string); ok {
			cookie.Name = name
		}
		if value, ok := cookieMap["value"].(string); ok {
			cookie.Value = value
		}
		if domain, ok := cookieMap["domain"].(string); ok {
			cookie.Domain = domain
		}
		if path, ok := cookieMap["path"].(string); ok {
			cookie.Path = path
		}
		if cookie.Path == "" {
			cookie.Path = "/"
		}
		if secure, ok := cookieMap["secure"].(bool); ok {
			cookie.Secure = secure
		}
		if httpOnly, ok := cookieMap["httpOnly"].(bool); ok {
			cookie.HTTPOnly = httpOnly
		}
		if sameSite, ok := cookieMap["sameSite"].(string); ok {
			cookie.SameSite = proto.NetworkCookieSameSite(sameSite)
		}
		if expires, ok := cookieMap["expires"].(float64); ok {
			cookie.Expires = proto.TimeSinceEpoch(expires)
		}

		if cookie.Name != "" && cookie.Value != "" {
			cookies = append(cookies, cookie)
		}
	}

	return cookies
}

// ImportBrowserCookies 导入Cookie
func (h *Handler) ImportBrowserCookies(c *gin.Context) {
	var req struct {
		Cookies []map[string]interface{} `json:"cookies"`
		URL     string                   `json:"url"` // 可选，用于日志记录
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	if len(req.Cookies) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	// 转换为 NetworkCookie 格式
	cookies := make([]*proto.NetworkCookie, 0, len(req.Cookies))
	for _, cookieMap := range req.Cookies {
		cookie := &proto.NetworkCookie{}

		// 解析必需字段
		if name, ok := cookieMap["name"].(string); ok {
			cookie.Name = name
		}
		if value, ok := cookieMap["value"].(string); ok {
			cookie.Value = value
		}
		if domain, ok := cookieMap["domain"].(string); ok {
			cookie.Domain = domain
		}
		if path, ok := cookieMap["path"].(string); ok {
			cookie.Path = path
		} else {
			cookie.Path = "/"
		}

		// 解析可选字段
		if secure, ok := cookieMap["secure"].(bool); ok {
			cookie.Secure = secure
		}
		if httpOnly, ok := cookieMap["httpOnly"].(bool); ok {
			cookie.HTTPOnly = httpOnly
		}
		if sameSite, ok := cookieMap["sameSite"].(string); ok {
			cookie.SameSite = proto.NetworkCookieSameSite(sameSite)
		}
		if expires, ok := cookieMap["expires"].(float64); ok {
			cookie.Expires = proto.TimeSinceEpoch(expires)
		}

		// 只添加有效的 Cookie（至少有 name 和 value）
		if cookie.Name != "" && cookie.Value != "" {
			cookies = append(cookies, cookie)
		}
	}

	if len(cookies) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.noValidCookies"})
		return
	}

	// 保存到数据库
	cookieStore := &models.CookieStore{
		ID:       "browser",
		Platform: "browser",
		Cookies:  cookies,
	}

	if err := h.db.SaveCookies(cookieStore); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveCookiesFailed"})
		return
	}

	if req.URL != "" {
		logger.Info(c.Request.Context(), "Imported %d cookies (target URL: %s)", len(cookies), req.URL)
	} else {
		logger.Info(c.Request.Context(), "Imported %d cookies", len(cookies))
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.cookiesImported",
		"count":   len(cookies),
	})
}

// GetCookies 获取保存的 Cookie
func (h *Handler) GetCookies(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	cookieStore, err := h.db.GetCookies(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.cookieNotFound"})
		return
	}

	c.JSON(http.StatusOK, cookieStore)
}

// ============= 脚本录制和回放相关 API =============

// StartRecording 开始录制操作
func (h *Handler) StartRecording(c *gin.Context) {
	var req struct {
		InstanceID string `json:"instance_id"` // 指定实例ID，空字符串表示使用当前实例
	}
	// 尝试解析请求体，如果失败或为空则使用默认值
	_ = c.ShouldBindJSON(&req)

	if !h.browserManager.IsRunning() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.browserNotRunning"})
		return
	}

	if err := h.browserManager.StartRecording(c.Request.Context(), req.InstanceID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.startRecordingFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.recordingStarted"})
}

// StopRecording 停止录制
func (h *Handler) StopRecording(c *gin.Context) {
	actions, downloadedFiles, err := h.browserManager.StopRecording(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.stopRecordingFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":          "success.recordingStopped",
		"actions":          actions,
		"count":            len(actions),
		"downloaded_files": downloadedFiles,
	})
}

// GetRecordingStatus 获取录制状态
func (h *Handler) GetRecordingStatus(c *gin.Context) {
	info := h.browserManager.GetRecordingInfo()
	c.JSON(http.StatusOK, info)
}

// ClearInPageRecordingState 清除页面内录制状态
func (h *Handler) ClearInPageRecordingState(c *gin.Context) {
	h.browserManager.ClearInPageRecordingState()
	c.JSON(http.StatusOK, gin.H{"success": true})
}

// SaveScript 保存脚本
func (h *Handler) SaveScript(c *gin.Context) {
	userID := currentUserID(c)

	var req struct {
		ID                    string                  `json:"id"` // 可选，更新时使用
		Name                  string                  `json:"name" binding:"required"`
		Description           string                  `json:"description"`
		URL                   string                  `json:"url" binding:"required"`
		Actions               []models.ScriptAction   `json:"actions" binding:"required"`
		DownloadedFiles       []models.DownloadedFile `json:"downloaded_files"` // 下载的文件列表
		Tags                  []string                `json:"tags"`
		IsMCPCommand          *bool                   `json:"is_mcp_command"`
		MCPCommandName        string                  `json:"mcp_command_name"`
		MCPCommandDescription string                  `json:"mcp_command_description"`
		MCPInputSchema        map[string]interface{}  `json:"mcp_input_schema"`
		Variables             map[string]string       `json:"variables"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	// 计算录制时长
	var duration int64
	if len(req.Actions) > 0 {
		duration = req.Actions[len(req.Actions)-1].Timestamp - req.Actions[0].Timestamp
	}

	id := req.ID
	if id == "" {
		id = uuid.New().String()
	}

	script := &models.Script{
		ID:              id,
		UserID:          userID,
		Name:            req.Name,
		Description:     req.Description,
		URL:             req.URL,
		Actions:         req.Actions,
		DownloadedFiles: req.DownloadedFiles, // 保存下载文件信息
		Tags:            req.Tags,
		Duration:        duration,
		CreatedAt:       time.Now(),
		UpdatedAt:       time.Now(),
		Variables:       req.Variables,
	}

	// 如果提供了 MCP 相关字段，则设置
	if req.IsMCPCommand != nil {
		script.IsMCPCommand = *req.IsMCPCommand
	}
	if req.MCPCommandName != "" {
		script.MCPCommandName = req.MCPCommandName
	}
	if req.MCPCommandDescription != "" {
		script.MCPCommandDescription = req.MCPCommandDescription
	}
	if req.MCPInputSchema != nil {
		script.MCPInputSchema = req.MCPInputSchema
	}

	if err := h.db.SaveScriptForUser(userID, script); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveScriptFailed"})
		return
	}

	// 同步 MCP 注册状态
	h.syncMCPRegistration(c, script)

	c.JSON(http.StatusOK, gin.H{
		"message": "success.scriptSaved",
		"script":  script,
	})
}

// ListScripts 列出所有脚本（支持分页和过滤）
func (h *Handler) ListScripts(c *gin.Context) {
	userID := currentUserID(c)

	// 获取分页参数
	page := 1
	pageSize := 20
	if p := c.Query("page"); p != "" {
		if parsed, err := fmt.Sscanf(p, "%d", &page); err == nil && parsed == 1 && page > 0 {
			// page is valid
		} else {
			page = 1
		}
	}
	if ps := c.Query("page_size"); ps != "" {
		if parsed, err := fmt.Sscanf(ps, "%d", &pageSize); err == nil && parsed == 1 && pageSize > 0 && pageSize <= 100 {
			// pageSize is valid
		} else {
			pageSize = 20
		}
	}

	// 获取过滤参数
	group := c.Query("group")
	tag := c.Query("tag")

	scripts, err := h.db.ListScriptsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to get script list: " + err.Error()})
		return
	}

	// 应用过滤
	filteredScripts := make([]*models.Script, 0)
	for _, script := range scripts {
		// 按分组过滤
		if group != "" && script.Group != group {
			continue
		}
		// 按标签过滤
		if tag != "" {
			hasTag := false
			for _, t := range script.Tags {
				if t == tag {
					hasTag = true
					break
				}
			}
			if !hasTag {
				continue
			}
		}
		filteredScripts = append(filteredScripts, script)
	}

	total := len(filteredScripts)

	// 应用分页
	start := (page - 1) * pageSize
	end := start + pageSize
	if start >= total {
		filteredScripts = []*models.Script{}
	} else {
		if end > total {
			end = total
		}
		filteredScripts = filteredScripts[start:end]
	}

	c.JSON(http.StatusOK, gin.H{
		"scripts":   filteredScripts,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

// GetScript 获取单个脚本详情
func (h *Handler) GetScript(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")
	script, err := h.db.GetScriptForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.scriptNotFound"})
		return
	}

	c.JSON(http.StatusOK, script)
}

// UpdateScript 更新脚本
func (h *Handler) UpdateScript(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	// 检查脚本是否存在
	script, err := h.db.GetScriptForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.scriptNotFound"})
		return
	}

	var req struct {
		Name                  string                 `json:"name"`
		Description           string                 `json:"description"`
		URL                   string                 `json:"url"`
		Actions               []models.ScriptAction  `json:"actions"`
		Tags                  []string               `json:"tags"`
		IsMCPCommand          *bool                  `json:"is_mcp_command"`
		MCPCommandName        *string                `json:"mcp_command_name"`
		MCPCommandDescription *string                `json:"mcp_command_description"`
		MCPInputSchema        map[string]interface{} `json:"mcp_input_schema"`
		Variables             map[string]string      `json:"variables"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	// 更新字段
	if req.Name != "" {
		script.Name = req.Name
	}
	if req.Description != "" {
		script.Description = req.Description
	}
	if req.URL != "" {
		script.URL = req.URL
	}
	if req.Actions != nil {
		script.Actions = req.Actions
		// 重新计算时长
		if len(req.Actions) > 0 {
			script.Duration = req.Actions[len(req.Actions)-1].Timestamp - req.Actions[0].Timestamp
		}
	}
	if req.Variables != nil {
		script.Variables = req.Variables
	}
	if req.Tags != nil {
		script.Tags = req.Tags
	}

	// 如果提供了 MCP 相关字段，则更新（使用指针类型来区分未提供和提供了false）
	if req.IsMCPCommand != nil {
		script.IsMCPCommand = *req.IsMCPCommand
	}
	if req.MCPCommandName != nil {
		script.MCPCommandName = *req.MCPCommandName
	}
	if req.MCPCommandDescription != nil {
		script.MCPCommandDescription = *req.MCPCommandDescription
	}
	if req.MCPInputSchema != nil {
		script.MCPInputSchema = req.MCPInputSchema
	}

	if err := h.db.SaveScriptForUser(userID, script); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updateScriptFailed"})
		return
	}

	// 同步 MCP 注册状态
	h.syncMCPRegistration(c, script)

	c.JSON(http.StatusOK, gin.H{
		"message": "success.scriptUpdated",
		"script":  script,
	})
}

// DeleteScript 删除脚本
func (h *Handler) DeleteScript(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	if err := h.db.DeleteScriptForUser(userID, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteScriptFailed"})
		return
	}

	if err := h.db.DeleteToolConfigByScriptIDForUser(userID, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteScriptFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.scriptDeleted"})
}

// PlayScript 回放脚本
func (h *Handler) PlayScript(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	// 检查浏览器是否运行
	if !h.browserManager.IsRunning() {
		logger.Info(c, "Browser not running, starting...")
		if err := h.browserManager.Start(c); err != nil {
			logger.Error(c.Request.Context(), "Failed to start browser: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "error.playScriptFailed"})
			return
		}
	}

	// 获取脚本
	script, err := h.db.GetScriptForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.scriptNotFound"})
		return
	}

	// 解析请求体中的参数
	var req struct {
		Params     map[string]string `json:"params"`
		InstanceID string            `json:"instance_id"` // 指定实例ID，空字符串表示使用当前实例
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		// 如果没有请求体或解析失败,使用空参数
		req.Params = make(map[string]string)
	}

	// 创建脚本副本并合并参数
	scriptToRun := script.Copy()

	// 合并参数：先使用脚本预设变量，再用外部传入的参数覆盖
	mergedParams := make(map[string]string)

	// 1. 首先添加脚本的预设变量
	if scriptToRun.Variables != nil {
		for key, value := range scriptToRun.Variables {
			mergedParams[key] = value
		}
		for key := range scriptToRun.Variables {
			if _, ok := req.Params[key]; ok {
				scriptToRun.Variables[key] = req.Params[key]
			}
		}
	}

	// 2. 外部传入的参数会覆盖预设变量
	for key, value := range req.Params {
		mergedParams[key] = value
	}

	// 如果有参数（包括预设变量和外部参数），替换占位符
	if len(mergedParams) > 0 {

		// 如果用户提供了 url 参数,使用它;否则替换 URL 中的占位符
		if urlParam, ok := mergedParams["url"]; ok && urlParam != "" {
			scriptToRun.URL = urlParam
		} else {
			scriptToRun.URL = replacePlaceholders(scriptToRun.URL, mergedParams)
		}

		// 复制 actions 数组以避免修改原始数据
		scriptToRun.Actions = make([]models.ScriptAction, len(script.Actions))
		copy(scriptToRun.Actions, script.Actions)

		// 替换所有 action 中的占位符
		for i := range scriptToRun.Actions {
			scriptToRun.Actions[i].Selector = replacePlaceholders(scriptToRun.Actions[i].Selector, mergedParams)
			scriptToRun.Actions[i].XPath = replacePlaceholders(scriptToRun.Actions[i].XPath, mergedParams)
			scriptToRun.Actions[i].Value = replacePlaceholders(scriptToRun.Actions[i].Value, mergedParams)
			scriptToRun.Actions[i].URL = replacePlaceholders(scriptToRun.Actions[i].URL, mergedParams)
			scriptToRun.Actions[i].JSCode = replacePlaceholders(scriptToRun.Actions[i].JSCode, mergedParams)

			// 替换文件路径中的占位符
			if len(scriptToRun.Actions[i].FilePaths) > 0 {
				newFilePaths := make([]string, len(scriptToRun.Actions[i].FilePaths))
				for j, path := range scriptToRun.Actions[i].FilePaths {
					newFilePaths[j] = replacePlaceholders(path, mergedParams)
				}
				scriptToRun.Actions[i].FilePaths = newFilePaths
			}
		}
	}

	// 执行回放
	result, page, err := h.browserManager.PlayScript(c.Request.Context(), scriptToRun, req.InstanceID)
	if err != nil {
		logger.Error(c.Request.Context(), "Failed to play script: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":  "error.playScriptFailed",
			"result": result,
		})
		return
	}

	// 关闭页面
	if err := h.browserManager.CloseActivePage(c.Request.Context(), page); err != nil {
		logger.Warn(c.Request.Context(), "Failed to close page: %v", err)
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.scriptPlaybackCompleted",
		"script":  script.Name,
		"result":  result,
	})
}

// GetPlayResult 获取上次脚本回放的抓取数据
func (h *Handler) GetPlayResult(c *gin.Context) {
	if !h.browserManager.IsRunning() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.browserNotRunning"})
		return
	}

	scriptID := c.Query("script_id")
	if scriptID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.scriptIDRequired"})
		return
	}

	execution, err := h.db.GetLatestScriptExecutionByScriptID(scriptID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.executionNotFound"})
		return
	}

	extractedData := execution.ExtractedData

	c.JSON(http.StatusOK, gin.H{
		"data": extractedData,
	})
}

// ============= LLM 配置管理相关处理器 =============

// ListLLMConfigs 列出所有 LLM 配置
func (h *Handler) ListLLMConfigs(c *gin.Context) {
	userID := currentUserID(c)
	configs, err := h.db.ListLLMConfigsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getLLMConfigsFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"configs": configs})
}

// GetLLMConfig 获取单个 LLM 配置
func (h *Handler) GetLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	config, err := h.db.GetLLMConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.llmConfigNotFound"})
		return
	}

	c.JSON(http.StatusOK, config)
}

// CreateLLMConfig 创建 LLM 配置
func (h *Handler) CreateLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	var req models.LLMConfigModel
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	// 验证必填字段
	if req.Name == "" || req.Provider == "" || req.Model == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.llmConfigRequiredFields"})
		return
	}

	if req.Provider == "ollama" {
		req.APIKey = "ollama"
	}

	req.ID = uuid.New().String()
	req.UserID = userID
	req.CreatedAt = time.Now()
	req.UpdatedAt = time.Now()

	// 通过 Manager 添加配置
	if err := h.llmManager.Add(&req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.createLLMConfigFailed"})
		return
	}

	// 如果是默认配置或启用的配置，通知 Agent 重新加载
	if (req.IsDefault || req.IsActive) && h.agentManager != nil {
		if am, ok := h.agentManager.(interface{ ReloadLLM() error }); ok {
			if err := am.ReloadLLM(); err != nil {
				logger.Warn(c.Request.Context(), "Agent failed to reload LLM: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, req)
}

// UpdateLLMConfig 更新 LLM 配置
func (h *Handler) UpdateLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	existing, err := h.db.GetLLMConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.llmConfigNotFound"})
		return
	}

	var req models.LLMConfigModel
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	// 确保 ID 一致
	req.ID = id
	req.UserID = userID
	req.CreatedAt = existing.CreatedAt
	req.UpdatedAt = time.Now()

	// 通过 Manager 更新配置
	if err := h.llmManager.Update(&req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updateLLMConfigFailed"})
		return
	}

	// 如果是默认配置或启用的配置，通知 Agent 重新加载
	if (req.IsDefault || req.IsActive) && h.agentManager != nil {
		if am, ok := h.agentManager.(interface{ ReloadLLM() error }); ok {
			if err := am.ReloadLLM(); err != nil {
				logger.Warn(c.Request.Context(), "Agent failed to reload LLM: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, req)
}

// DeleteLLMConfig 删除 LLM 配置
func (h *Handler) DeleteLLMConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	existing, err := h.db.GetLLMConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.llmConfigNotFound"})
		return
	}

	if err := h.llmManager.Delete(existing.ID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteLLMConfigFailed"})
		return
	}

	// 删除后尝试热加载，保证运行时默认配置与数据库一致
	if h.agentManager != nil {
		if am, ok := h.agentManager.(interface{ ReloadLLM() error }); ok {
			if err := am.ReloadLLM(); err != nil {
				logger.Warn(c.Request.Context(), "Agent failed to reload LLM after delete: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.llmConfigDeleted"})
}

// TestLLMConfig 测试 LLM 配置连接
func (h *Handler) TestLLMConfig(c *gin.Context) {
	var req models.LLMConfigModel
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": "error.invalidParams",
			"error":   err.Error(),
		})
		return
	}

	// 验证必填字段
	if req.Provider == "" || req.APIKey == "" || req.Model == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": "error.llmConfigRequiredFields",
		})
		return
	}

	// 创建临时 LLM 客户端进行测试
	client, err := agent.CreateLLMClient(&req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"message": "llm.messages.testError",
			"error":   err.Error(),
		})
		return
	}

	// 创建 Agent 实例并发送简单的测试消息
	ctx := c.Request.Context()
	testPrompt := "Reply with 'OK' if you can read this message."

	// 使用 agent-sdk-go 的接口进行简单测试
	// 创建一个临时 Agent 进行测试
	ag, err := sdkagent.NewAgent(
		sdkagent.WithLLM(client),
		sdkagent.WithMaxIterations(1),
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"message": "llm.messages.testError",
			"error":   "Failed to create agent: " + err.Error(),
		})
		return
	}

	// 使用非流式方法测试
	response, err := ag.Run(ctx, testPrompt)
	if err != nil {
		logger.Error(ctx, "LLM test failed: %v", err)
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": "llm.messages.testError",
			"error":   err.Error(),
		})
		return
	}

	logger.Info(ctx, "LLM test successful: %s", response)
	c.JSON(http.StatusOK, gin.H{
		"success":  true,
		"message":  "llm.messages.testSuccess",
		"response": response,
	})
}

// ============= MCP 相关 API =============

// SetMCPServer 设置 MCP 服务器实例
func (h *Handler) SetMCPServer(mcpServer MCPHTTPHandler) {
	h.mcpServer = mcpServer
}

// SetAgentManager 设置 Agent 管理器实例
func (h *Handler) SetAgentManager(agentManager interface{}) {
	h.agentManager = agentManager
}

// GenerateMCPConfig 使用 LLM 自动生成 MCP 配置
func (h *Handler) GenerateMCPConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	// 获取脚本
	script, err := h.db.GetScriptForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.scriptNotFound"})
		return
	}

	// 获取用户有效 LLM（用户默认优先，否则系统）
	selected, err := h.db.GetEffectiveLLMConfigForUser(userID)
	if err != nil || selected == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "No LLM configuration available"})
		return
	}

	// 构建提示词
	actionsJSON := fmt.Sprintf("Script Variables: %+v\nActions: %s", script.Variables, script.GetActionsWithoutSemanticInfoJSON())

	// 调用 LLM（按当前用户配置）
	extractor, err := llm.NewExtractor(&config.LLMConfig{
		Name:     selected.Name,
		Provider: selected.Provider,
		APIKey:   selected.APIKey,
		Model:    selected.Model,
		BaseURL:  selected.BaseURL,
	}, h.db)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to get LLM extractor: " + err.Error()})
		return
	}

	resp, err := extractor.GetMCPInfo(c.Request.Context(), script.Name, script.Description, script.URL, actionsJSON)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate config: " + err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"result": resp,
	})
}

// ToggleScriptMCPCommand 设置/取消脚本为 MCP 命令
func (h *Handler) ToggleScriptMCPCommand(c *gin.Context) {
	userID := currentUserID(c)
	scriptID := c.Param("id")

	var req struct {
		IsMCPCommand          bool                   `json:"is_mcp_command"`
		MCPCommandName        string                 `json:"mcp_command_name"`
		MCPCommandDescription string                 `json:"mcp_command_description"`
		MCPInputSchema        map[string]interface{} `json:"mcp_input_schema"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(400, gin.H{"error": "error.invalidParams"})
		return
	}

	// 获取脚本
	script, err := h.db.GetScriptForUser(userID, scriptID)
	if err != nil {
		c.JSON(404, gin.H{"error": "error.scriptNotFound"})
		return
	}

	// 如果要启用 MCP 命令，需要验证命令名称
	if req.IsMCPCommand {
		if req.MCPCommandName == "" {
			c.JSON(400, gin.H{"error": "error.mcpCommandNameEmpty"})
			return
		}

		// 检查命令名是否已被其他脚本使用
		scripts, err := h.db.ListScriptsForUser(userID)
		if err == nil {
			for _, s := range scripts {
				if s.ID != scriptID && s.IsMCPCommand && s.MCPCommandName == req.MCPCommandName {
					c.JSON(400, gin.H{"error": "error.mcpCommandNameUsed"})
					return
				}
			}
		}
	}

	// 更新脚本
	script.IsMCPCommand = req.IsMCPCommand
	script.MCPCommandName = req.MCPCommandName
	script.MCPCommandDescription = req.MCPCommandDescription
	script.MCPInputSchema = req.MCPInputSchema

	if err := h.db.SaveScriptForUser(userID, script); err != nil {
		c.JSON(500, gin.H{"error": "error.updateScriptFailed"})
		return
	}

	// 同步 MCP 注册状态
	h.syncMCPRegistration(c, script)

	messageKey := "success.mcpCommandDisabled"
	if req.IsMCPCommand {
		messageKey = "success.mcpCommandSet"
	}

	c.JSON(200, gin.H{
		"message": messageKey,
		"script":  script,
	})
}

// GetMCPStatus 获取 MCP 服务状态
func (h *Handler) GetMCPStatus(c *gin.Context) {
	if h.mcpServer == nil {
		c.JSON(200, gin.H{
			"running":       false,
			"commands":      []interface{}{},
			"command_count": 0,
		})
		return
	}

	status := h.mcpServer.GetStatus()
	c.JSON(200, status)
}

// ListMCPCommands 列出所有 MCP 命令
func (h *Handler) ListMCPCommands(c *gin.Context) {
	userID := currentUserID(c)
	scripts, err := h.db.ListScriptsForUser(userID)
	if err != nil {
		c.JSON(500, gin.H{"error": "error.getScriptListFailed"})
		return
	}

	commands := []map[string]interface{}{}
	for _, script := range scripts {
		if script.IsMCPCommand {
			commands = append(commands, map[string]interface{}{
				"id":          script.ID,
				"name":        script.Name,
				"command":     script.MCPCommandName,
				"description": script.MCPCommandDescription,
				"created_at":  script.CreatedAt,
			})
		}
	}

	c.JSON(200, gin.H{
		"commands": commands,
		"count":    len(commands),
	})
}

// ============= 脚本批量操作相关 API =============

// BatchSetGroup 批量设置脚本分组
func (h *Handler) BatchSetGroup(c *gin.Context) {
	userID := currentUserID(c)
	var req struct {
		ScriptIDs []string `json:"script_ids" binding:"required"`
		Group     string   `json:"group" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	successCount := 0
	for _, id := range req.ScriptIDs {
		script, err := h.db.GetScriptForUser(userID, id)
		if err != nil {
			continue
		}
		script.Group = req.Group
		script.UpdatedAt = time.Now()
		if err := h.db.SaveScriptForUser(userID, script); err != nil {
			continue
		}
		successCount++
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "script.messages.batchGroupSuccess",
		"count":   successCount,
	})
}

// BatchAddTags 批量添加标签
func (h *Handler) BatchAddTags(c *gin.Context) {
	userID := currentUserID(c)
	var req struct {
		ScriptIDs []string `json:"script_ids" binding:"required"`
		Tags      []string `json:"tags" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	successCount := 0
	for _, id := range req.ScriptIDs {
		script, err := h.db.GetScriptForUser(userID, id)
		if err != nil {
			continue
		}

		// 合并标签，去重
		tagMap := make(map[string]bool)
		for _, tag := range script.Tags {
			tagMap[tag] = true
		}
		for _, tag := range req.Tags {
			tagMap[tag] = true
		}

		newTags := make([]string, 0, len(tagMap))
		for tag := range tagMap {
			newTags = append(newTags, tag)
		}

		script.Tags = newTags
		script.UpdatedAt = time.Now()
		if err := h.db.SaveScriptForUser(userID, script); err != nil {
			continue
		}
		successCount++
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "script.messages.batchTagsSuccess",
		"count":   successCount,
	})
}

// BatchDeleteScripts 批量删除脚本
func (h *Handler) BatchDeleteScripts(c *gin.Context) {
	userID := currentUserID(c)
	var req struct {
		ScriptIDs []string `json:"script_ids" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	successCount := 0
	for _, id := range req.ScriptIDs {
		if err := h.db.DeleteScriptForUser(userID, id); err != nil {
			continue
		}
		if err := h.db.DeleteToolConfigByScriptIDForUser(userID, id); err != nil {
			continue
		}
		successCount++
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "script.messages.batchDeleteSuccess",
		"count":   successCount,
	})
}

// ============= 脚本执行记录相关 API =============

// ListScriptExecutions 列出脚本执行记录（支持分页和搜索）
func (h *Handler) ListScriptExecutions(c *gin.Context) {
	// 获取分页参数
	page := 1
	pageSize := 20
	if pageStr := c.Query("page"); pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil && p > 0 {
			page = p
		}
	}
	if pageSizeStr := c.Query("page_size"); pageSizeStr != "" {
		if ps, err := strconv.Atoi(pageSizeStr); err == nil && ps > 0 && ps <= 100 {
			pageSize = ps
		}
	}

	// 获取过滤参数
	scriptID := c.Query("script_id")    // 按脚本ID过滤
	searchQuery := c.Query("search")    // 搜索脚本名称
	successFilter := c.Query("success") // 按成功/失败过滤

	// 获取所有执行记录
	executions, err := h.db.ListScriptExecutions(scriptID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getExecutionRecordsFailed"})
		return
	}

	// 应用搜索过滤
	filteredExecutions := make([]*models.ScriptExecution, 0)
	for _, exec := range executions {
		// 搜索过滤
		if searchQuery != "" {
			if !strings.Contains(strings.ToLower(exec.ScriptName), strings.ToLower(searchQuery)) {
				continue
			}
		}

		// 成功/失败过滤
		if successFilter != "" {
			isSuccess := successFilter == "true"
			if exec.Success != isSuccess {
				continue
			}
		}

		if exec.VideoPath != "" {
			exec.VideoPath = "/files/" + exec.VideoPath
		}

		filteredExecutions = append(filteredExecutions, exec)
	}

	total := len(filteredExecutions)

	// 应用分页
	start := (page - 1) * pageSize
	end := start + pageSize
	if start >= total {
		filteredExecutions = []*models.ScriptExecution{}
	} else {
		if end > total {
			end = total
		}
		filteredExecutions = filteredExecutions[start:end]
	}

	c.JSON(http.StatusOK, gin.H{
		"executions": filteredExecutions,
		"total":      total,
		"page":       page,
		"page_size":  pageSize,
	})
}

// GetScriptExecution 获取单个执行记录详情
func (h *Handler) GetScriptExecution(c *gin.Context) {
	id := c.Param("id")

	execution, err := h.db.GetScriptExecution(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.executionRecordNotFound"})
		return
	}

	c.JSON(http.StatusOK, execution)
}

// DeleteScriptExecution 删除执行记录
func (h *Handler) DeleteScriptExecution(c *gin.Context) {
	id := c.Param("id")

	if err := h.db.DeleteScriptExecution(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteExecutionRecordFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.executionRecordDeleted"})
}

// BatchDeleteScriptExecutions 批量删除执行记录
func (h *Handler) BatchDeleteScriptExecutions(c *gin.Context) {
	var req struct {
		IDs []string `json:"ids" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	if len(req.IDs) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.selectExecutionRecords"})
		return
	}

	successCount := 0
	for _, id := range req.IDs {
		if err := h.db.DeleteScriptExecution(id); err == nil {
			successCount++
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "execution.messages.batchDeleteSuccess",
		"count":   successCount,
	})
}

// ============= 录制配置相关 API =============

// GetRecordingConfig 获取录制配置
func (h *Handler) GetRecordingConfig(c *gin.Context) {
	config := h.db.GetDefaultRecordingConfig()
	c.JSON(200, config)
}

// UpdateRecordingConfig 更新录制配置
func (h *Handler) UpdateRecordingConfig(c *gin.Context) {
	var req models.RecordingConfig
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(400, gin.H{"error": "error.invalidParams"})
		return
	}

	// 固定ID为 default
	req.ID = "default"

	// 验证参数
	if req.FrameRate <= 0 || req.FrameRate > 60 {
		c.JSON(400, gin.H{"error": "error.frameRateRange"})
		return
	}
	if req.Quality <= 0 || req.Quality > 100 {
		c.JSON(400, gin.H{"error": "error.qualityRange"})
		return
	}
	if req.Format == "" {
		req.Format = "mp4"
	}
	if req.OutputDir == "" {
		req.OutputDir = "recordings"
	}

	if err := h.db.SaveRecordingConfig(&req); err != nil {
		c.JSON(500, gin.H{"error": "error.saveConfigFailed"})
		return
	}

	c.JSON(200, gin.H{
		"message": "success.recordingConfigUpdated",
		"config":  req,
	})
}

// ============= 辅助函数 =============

// replacePlaceholders 替换字符串中的占位符
// 支持 ${field} 格式，例如 ${keyword}, ${page}, ${category} 等
func replacePlaceholders(text string, params map[string]string) string {
	if text == "" {
		return text
	}

	// 替换所有占位符
	result := text
	for key, value := range params {
		placeholder := fmt.Sprintf("${%s}", key)
		result = strings.ReplaceAll(result, placeholder, value)
	}

	// 注意：这里不移除未替换的占位符，保留它们以便调试
	return result
}

// syncMCPRegistration 同步 MCP 命令注册状态
// 如果脚本是 MCP 命令则注册，否则取消注册
func (h *Handler) syncMCPRegistration(ctx context.Context, script *models.Script) {
	if h.mcpServer == nil {
		return
	}

	if script.IsMCPCommand {
		if err := h.mcpServer.RegisterScript(script); err != nil {
			logger.Error(ctx, "Failed to register MCP command: %v", err)
		}
	} else {
		h.mcpServer.UnregisterScript(script.ID)
	}
}

// ============= 工具管理相关 API =============

// ListToolConfigs 列出所有工具配置
func (h *Handler) ListToolConfigs(c *gin.Context) {
	userID := currentUserID(c)
	// 获取分页参数
	page := 1
	pageSize := 20
	noPagination := false // 是否禁用分页

	if pageStr := c.Query("page"); pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil && p > 0 {
			page = p
		}
	}
	if pageSizeStr := c.Query("page_size"); pageSizeStr != "" {
		if ps, err := strconv.Atoi(pageSizeStr); err == nil {
			if ps == 0 {
				// page_size=0 表示不分页，返回所有数据
				noPagination = true
			} else if ps > 0 && ps <= 1000 {
				pageSize = ps
			}
		}
	}

	// 获取搜索和过滤参数
	searchQuery := c.Query("search")
	toolType := c.Query("type") // 可选: preset, script

	// 获取工具配置
	toolConfigs, err := h.db.ListToolConfigsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	// 构建配置映射以便快速查找
	configMap := make(map[string]*models.ToolConfig)
	for _, cfg := range toolConfigs {
		configMap[cfg.ID] = cfg
	}

	// 检查并初始化预设工具配置
	presetToolsMetadata := localtools.GetPresetToolsMetadata()
	for _, meta := range presetToolsMetadata {
		if _, exists := configMap[meta.ID]; !exists {
			config := &models.ToolConfig{
				ID:          meta.ID,
				UserID:      userID,
				Name:        meta.Name,
				Type:        models.ToolTypePreset,
				Description: meta.Description,
				Enabled:     true,
				Parameters:  make(map[string]interface{}),
			}
			if err := h.db.SaveToolConfigForUser(userID, config); err == nil {
				toolConfigs = append(toolConfigs, config)
				configMap[config.ID] = config
			}
		}
	}

	// 检查并初始化脚本工具配置
	scripts, _ := h.db.ListScriptsForUser(userID)
	for _, script := range scripts {
		if !script.IsMCPCommand || script.MCPCommandName == "" {
			continue
		}
		toolID := "script_" + script.ID
		if _, exists := configMap[toolID]; !exists {
			config := &models.ToolConfig{
				ID:          toolID,
				UserID:      userID,
				Name:        script.MCPCommandName,
				Type:        models.ToolTypeScript,
				Description: script.MCPCommandDescription,
				Enabled:     true,
				Parameters:  make(map[string]interface{}),
				ScriptID:    script.ID,
			}
			if err := h.db.SaveToolConfigForUser(userID, config); err == nil {
				toolConfigs = append(toolConfigs, config)
				configMap[config.ID] = config
			}
		}
	}

	// 获取脚本信息，构建脚本工具的完整信息
	scriptMap := make(map[string]*models.Script)
	for _, script := range scripts {
		scriptMap[script.ID] = script
	}

	// 获取预设工具元数据
	presetMetaMap := make(map[string]models.PresetToolMetadata)
	for _, meta := range presetToolsMetadata {
		presetMetaMap[meta.ID] = meta
	}

	// 构建响应
	type ToolConfigResponse struct {
		*models.ToolConfig
		Metadata *models.PresetToolMetadata `json:"metadata,omitempty"` // 预设工具的元数据
		Script   *models.Script             `json:"script,omitempty"`   // 脚本工具关联的脚本
	}

	var allTools []ToolConfigResponse
	for _, cfg := range toolConfigs {
		resp := ToolConfigResponse{ToolConfig: cfg}
		if cfg.Type == models.ToolTypePreset {
			if meta, ok := presetMetaMap[cfg.ID]; ok {
				resp.Metadata = &meta
			}
		} else if cfg.Type == models.ToolTypeScript {
			if script, ok := scriptMap[cfg.ScriptID]; ok {
				resp.Script = script
			}
		}
		allTools = append(allTools, resp)
	}

	// 应用搜索和类型过滤
	var filteredTools []ToolConfigResponse
	for _, tool := range allTools {
		// 类型过滤
		if toolType != "" && string(tool.Type) != toolType {
			continue
		}

		// 搜索过滤
		if searchQuery != "" {
			searchLower := strings.ToLower(searchQuery)
			if !strings.Contains(strings.ToLower(tool.Name), searchLower) &&
				!strings.Contains(strings.ToLower(tool.Description), searchLower) {
				continue
			}
		}

		filteredTools = append(filteredTools, tool)
	}

	total := len(filteredTools)

	// 应用分页（如果启用）
	if !noPagination {
		start := (page - 1) * pageSize
		end := start + pageSize
		if start >= total {
			filteredTools = []ToolConfigResponse{}
		} else {
			if end > total {
				end = total
			}
			filteredTools = filteredTools[start:end]
		}
	}

	// 确保至少返回空数组而不是 null
	if filteredTools == nil {
		filteredTools = []ToolConfigResponse{}
	}

	c.JSON(http.StatusOK, gin.H{
		"data":      filteredTools,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

// GetToolConfig 获取单个工具配置
func (h *Handler) GetToolConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")
	config, err := h.db.GetToolConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Tool config not found"})
		return
	}
	c.JSON(http.StatusOK, config)
}

// UpdateToolConfig 更新工具配置
func (h *Handler) UpdateToolConfig(c *gin.Context) {
	userID := currentUserID(c)
	id := c.Param("id")

	var req struct {
		Enabled    *bool                  `json:"enabled"`
		Parameters map[string]interface{} `json:"parameters"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// 获取现有配置
	config, err := h.db.GetToolConfigForUser(userID, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Tool config not found"})
		return
	}

	// 更新字段
	if req.Enabled != nil {
		config.Enabled = *req.Enabled
	}
	if req.Parameters != nil {
		config.Parameters = req.Parameters
	}

	// 保存
	if err := h.db.SaveToolConfigForUser(userID, config); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, config)
}

// SyncToolConfigs 同步工具配置（确保数据库中有所有工具的配置）
func (h *Handler) SyncToolConfigs(c *gin.Context) {
	userID := currentUserID(c)
	// 获取现有配置
	existingConfigs, err := h.db.ListToolConfigsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	configMap := make(map[string]*models.ToolConfig)
	for _, cfg := range existingConfigs {
		configMap[cfg.ID] = cfg
	}

	// 同步预设工具
	presetToolsMetadata := localtools.GetPresetToolsMetadata()
	for _, meta := range presetToolsMetadata {
		if _, exists := configMap[meta.ID]; !exists {
			config := &models.ToolConfig{
				ID:          meta.ID,
				UserID:      userID,
				Name:        meta.Name,
				Type:        models.ToolTypePreset,
				Description: meta.Description,
				Enabled:     true,
				Parameters:  make(map[string]interface{}),
			}
			if err := h.db.SaveToolConfigForUser(userID, config); err != nil {
				logger.Warn(c.Request.Context(), "Failed to sync tool config: %s, error: %v", meta.ID, err)
			}
		}
	}

	// 同步脚本工具
	scripts, err := h.db.ListScriptsForUser(userID)
	if err == nil {
		for _, script := range scripts {
			if !script.IsMCPCommand || script.MCPCommandName == "" {
				continue
			}

			toolID := "script_" + script.ID
			if _, exists := configMap[toolID]; !exists {
				config := &models.ToolConfig{
					ID:          toolID,
					UserID:      userID,
					Name:        script.MCPCommandName,
					Type:        models.ToolTypeScript,
					Description: script.MCPCommandDescription,
					Enabled:     true,
					Parameters:  make(map[string]interface{}),
					ScriptID:    script.ID,
				}
				if err := h.db.SaveToolConfigForUser(userID, config); err != nil {
					logger.Warn(c.Request.Context(), "Failed to sync script tool config: %s, error: %v", script.ID, err)
				}
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{"message": "toolManager.syncSuccess"})
}

// ============= MCP服务管理相关 API =============

// ListMCPServices 列出所有MCP服务
func (h *Handler) ListMCPServices(c *gin.Context) {
	services, err := h.db.ListMCPServices()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getMCPServicesFailed"})
		return
	}

	if services == nil {
		services = []*models.MCPService{}
	}

	c.JSON(http.StatusOK, gin.H{"data": services})
}

// GetMCPService 获取单个MCP服务
func (h *Handler) GetMCPService(c *gin.Context) {
	id := c.Param("id")

	service, err := h.db.GetMCPService(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.mcpServiceNotFound"})
		return
	}

	c.JSON(http.StatusOK, service)
}

// CreateMCPService 创建MCP服务
func (h *Handler) CreateMCPService(c *gin.Context) {
	var req models.MCPService
	if err := c.ShouldBindJSON(&req); err != nil {
		logger.Error(c.Request.Context(), "Failed to bind MCP service JSON: %v", err)
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "error.invalidParams",
			"details": err.Error(),
		})
		return
	}

	// 验证必填字段
	if req.Name == "" || req.Type == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.mcpServiceRequiredFields"})
		return
	}

	// 根据类型验证必填字段
	switch req.Type {
	case models.MCPServiceTypeStdio:
		if req.Command == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "error.mcpServiceCommandRequired"})
			return
		}
	case models.MCPServiceTypeSSE, models.MCPServiceTypeHTTP:
		if req.URL == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "error.mcpServiceURLRequired"})
			return
		}
	}

	// 生成ID
	req.ID = fmt.Sprintf("mcp_%d", time.Now().Unix())
	req.CreatedAt = time.Now()
	req.UpdatedAt = time.Now()
	req.Status = models.MCPServiceStatusDisconnected
	req.ToolCount = 0

	if err := h.db.SaveMCPService(&req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveMCPServiceFailed"})
		return
	}

	// 自动发现工具（异步执行，不阻塞响应）
	go func() {
		ctx := context.Background()
		tools, err := h.discoverMCPTools(ctx, &req)
		if err != nil {
			logger.Warn(ctx, "Failed to auto-discover tools for MCP service %s: %v", req.Name, err)
			req.Status = models.MCPServiceStatusError
			req.LastError = fmt.Sprintf("Auto-discovery failed: %v", err)
		} else {
			req.Status = models.MCPServiceStatusConnected
			req.ToolCount = len(tools)
			req.LastError = ""
			if err := h.db.SaveMCPServiceTools(req.ID, tools); err != nil {
				logger.Error(ctx, "Failed to save discovered tools: %v", err)
			}
		}
		req.UpdatedAt = time.Now()
		h.db.SaveMCPService(&req)

		// 通知Agent重新加载MCP配置
		if h.agentManager != nil {
			type AgentManagerInterface interface {
				ReloadMCPServices() error
			}
			if am, ok := h.agentManager.(AgentManagerInterface); ok {
				am.ReloadMCPServices()
			}
		}
	}()

	// 通知Agent重新加载MCP配置
	if h.agentManager != nil {
		type AgentManagerInterface interface {
			ReloadMCPServices() error
		}
		if am, ok := h.agentManager.(AgentManagerInterface); ok {
			if err := am.ReloadMCPServices(); err != nil {
				logger.Warn(c.Request.Context(), "Failed to reload MCP services: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.mcpServiceCreated",
		"service": req,
	})
}

// UpdateMCPService 更新MCP服务
func (h *Handler) UpdateMCPService(c *gin.Context) {
	id := c.Param("id")

	var req models.MCPService
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	// 检查服务是否存在
	_, err := h.db.GetMCPService(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.mcpServiceNotFound"})
		return
	}

	// 确保ID一致
	req.ID = id
	req.UpdatedAt = time.Now()

	if err := h.db.SaveMCPService(&req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updateMCPServiceFailed"})
		return
	}

	// 自动重新发现工具（异步执行）
	go func() {
		ctx := context.Background()
		tools, err := h.discoverMCPTools(ctx, &req)
		if err != nil {
			logger.Warn(ctx, "Failed to re-discover tools for MCP service %s: %v", req.Name, err)
			req.Status = models.MCPServiceStatusError
			req.LastError = fmt.Sprintf("Re-discovery failed: %v", err)
		} else {
			req.Status = models.MCPServiceStatusConnected
			req.ToolCount = len(tools)
			req.LastError = ""
			if err := h.db.SaveMCPServiceTools(req.ID, tools); err != nil {
				logger.Error(ctx, "Failed to save re-discovered tools: %v", err)
			}
		}
		req.UpdatedAt = time.Now()
		h.db.SaveMCPService(&req)

		// 通知Agent重新加载MCP配置
		if h.agentManager != nil {
			type AgentManagerInterface interface {
				ReloadMCPServices() error
			}
			if am, ok := h.agentManager.(AgentManagerInterface); ok {
				am.ReloadMCPServices()
			}
		}
	}()

	// 通知Agent重新加载MCP配置
	if h.agentManager != nil {
		type AgentManagerInterface interface {
			ReloadMCPServices() error
		}
		if am, ok := h.agentManager.(AgentManagerInterface); ok {
			if err := am.ReloadMCPServices(); err != nil {
				logger.Warn(c.Request.Context(), "Failed to reload MCP services: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.mcpServiceUpdated",
		"service": req,
	})
}

// DeleteMCPService 删除MCP服务
func (h *Handler) DeleteMCPService(c *gin.Context) {
	id := c.Param("id")

	if err := h.db.DeleteMCPService(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteMCPServiceFailed"})
		return
	}

	// 通知Agent重新加载MCP配置
	if h.agentManager != nil {
		type AgentManagerInterface interface {
			ReloadMCPServices() error
		}
		if am, ok := h.agentManager.(AgentManagerInterface); ok {
			if err := am.ReloadMCPServices(); err != nil {
				logger.Warn(c.Request.Context(), "Failed to reload MCP services: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.mcpServiceDeleted"})
}

// ToggleMCPService 启用/禁用MCP服务
func (h *Handler) ToggleMCPService(c *gin.Context) {
	id := c.Param("id")

	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	service, err := h.db.GetMCPService(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.mcpServiceNotFound"})
		return
	}

	service.Enabled = req.Enabled
	service.UpdatedAt = time.Now()

	if err := h.db.SaveMCPService(service); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updateMCPServiceFailed"})
		return
	}

	// 通知Agent重新加载MCP配置
	if h.agentManager != nil {
		type AgentManagerInterface interface {
			ReloadMCPServices() error
		}
		if am, ok := h.agentManager.(AgentManagerInterface); ok {
			if err := am.ReloadMCPServices(); err != nil {
				logger.Warn(c.Request.Context(), "Failed to reload MCP services: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.mcpServiceToggled",
		"service": service,
	})
}

// GetMCPServiceTools 获取MCP服务的工具列表
func (h *Handler) GetMCPServiceTools(c *gin.Context) {
	id := c.Param("id")

	tools, err := h.db.GetMCPServiceTools(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getMCPServiceToolsFailed"})
		return
	}

	if tools == nil {
		tools = []models.MCPDiscoveredTool{}
	}

	c.JSON(http.StatusOK, gin.H{"data": tools})
}

// DiscoverMCPServiceTools 发现MCP服务的工具(连接服务并获取工具列表)
func (h *Handler) DiscoverMCPServiceTools(c *gin.Context) {
	id := c.Param("id")

	service, err := h.db.GetMCPService(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.mcpServiceNotFound"})
		return
	}

	// 更新状态为连接中
	service.Status = models.MCPServiceStatusConnecting
	service.LastError = ""
	h.db.SaveMCPService(service)

	// 实际连接MCP服务并发现工具
	discoveredTools, err := h.discoverMCPTools(c.Request.Context(), service)
	if err != nil {
		service.Status = models.MCPServiceStatusError
		service.LastError = fmt.Sprintf("Failed to discover tools: %v", err)
		h.db.SaveMCPService(service)
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "error.discoverMCPServiceToolsFailed",
			"details": err.Error(),
		})
		return
	}

	// 保存发现的工具
	if err := h.db.SaveMCPServiceTools(id, discoveredTools); err != nil {
		service.Status = models.MCPServiceStatusError
		service.LastError = err.Error()
		h.db.SaveMCPService(service)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveMCPServiceToolsFailed"})
		return
	}

	// 更新服务状态
	service.Status = models.MCPServiceStatusConnected
	service.ToolCount = len(discoveredTools)
	service.UpdatedAt = time.Now()
	h.db.SaveMCPService(service)

	// 通知Agent重新加载MCP配置
	if h.agentManager != nil {
		type AgentManagerInterface interface {
			ReloadMCPServices() error
		}
		if am, ok := h.agentManager.(AgentManagerInterface); ok {
			if err := am.ReloadMCPServices(); err != nil {
				logger.Warn(c.Request.Context(), "Failed to reload MCP services: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.mcpServiceToolsDiscovered",
		"tools":   discoveredTools,
	})
}

// UpdateMCPServiceToolEnabled 更新单个工具的启用状态
func (h *Handler) UpdateMCPServiceToolEnabled(c *gin.Context) {
	id := c.Param("id")
	toolName := c.Param("toolName")

	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidParams"})
		return
	}

	// 获取工具列表
	tools, err := h.db.GetMCPServiceTools(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.getMCPServiceToolsFailed"})
		return
	}

	// 查找并更新工具
	found := false
	for i := range tools {
		if tools[i].Name == toolName {
			tools[i].Enabled = req.Enabled
			found = true
			break
		}
	}

	if !found {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.toolNotFound"})
		return
	}

	// 保存更新后的工具列表
	if err := h.db.SaveMCPServiceTools(id, tools); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveMCPServiceToolsFailed"})
		return
	}

	// 通知Agent重新加载MCP配置
	if h.agentManager != nil {
		type AgentManagerInterface interface {
			ReloadMCPServices() error
		}
		if am, ok := h.agentManager.(AgentManagerInterface); ok {
			if err := am.ReloadMCPServices(); err != nil {
				logger.Warn(c.Request.Context(), "Failed to reload MCP services: %v", err)
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.mcpServiceToolUpdated",
	})
}

// discoverMCPTools 连接MCP服务并发现工具
func (h *Handler) discoverMCPTools(ctx context.Context, service *models.MCPService) ([]models.MCPDiscoveredTool, error) {
	logger.Info(ctx, "Discovering tools for MCP service: %s (type: %s, url: %s)", service.Name, service.Type, service.URL)

	var mcpServer interfaces.MCPServer
	var err error

	// 根据服务类型创建MCP服务器连接
	switch service.Type {
	case models.MCPServiceTypeStdio:
		// 创建stdio类型的MCP服务器
		config := mcp.StdioServerConfig{
			Command: service.Command,
			Args:    service.Args,
		}
		// 转换环境变量
		if len(service.Env) > 0 {
			envSlice := make([]string, 0, len(service.Env))
			for k, v := range service.Env {
				envSlice = append(envSlice, k+"="+v)
			}
			config.Env = envSlice
		}

		mcpServer, err = mcp.NewStdioServer(ctx, config)
		if err != nil {
			return nil, fmt.Errorf("failed to create stdio MCP server: %w", err)
		}

	case models.MCPServiceTypeSSE, models.MCPServiceTypeHTTP:
		// 创建HTTP/SSE类型的MCP服务器
		if service.URL == "" {
			return nil, fmt.Errorf("%s type requires URL", service.Type)
		}

		// 根据类型设置ProtocolType
		protocolType := mcp.StreamableHTTP
		if service.Type == models.MCPServiceTypeSSE {
			protocolType = mcp.SSE
		}

		config := mcp.HTTPServerConfig{
			BaseURL:      service.URL,
			ProtocolType: protocolType,
		}

		logger.Info(ctx, "Creating MCP HTTP server with BaseURL: %s, Path: %s, ProtocolType: %s", config.BaseURL, config.Path, config.ProtocolType)

		mcpServer, err = mcp.NewHTTPServer(ctx, config)
		if err != nil {
			return nil, fmt.Errorf("failed to create HTTP/SSE MCP server: %w", err)
		}

	default:
		return nil, fmt.Errorf("unsupported MCP service type: %s", service.Type)
	}

	// 确保关闭连接
	defer func() {
		if mcpServer != nil {
			mcpServer.Close()
		}
	}()

	// 初始化连接
	if err := mcpServer.Initialize(ctx); err != nil {
		return nil, fmt.Errorf("failed to initialize MCP server: %w", err)
	}

	// 获取工具列表
	tools, err := mcpServer.ListTools(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to list tools: %w", err)
	}

	// 转换为我们的工具模型
	discoveredTools := make([]models.MCPDiscoveredTool, 0, len(tools))
	for _, tool := range tools {
		discoveredTool := models.MCPDiscoveredTool{
			Name:        tool.Name,
			Description: tool.Description,
			Enabled:     true, // 默认启用所有发现的工具
		}

		// 保存工具的输入Schema
		if tool.Schema != nil {
			// 将Schema转换为map[string]interface{}
			schemaMap, ok := tool.Schema.(map[string]interface{})
			if ok {
				discoveredTool.Schema = schemaMap
			} else {
				// 尝试JSON序列化再反序列化
				schemaBytes, err := json.Marshal(tool.Schema)
				if err == nil {
					var schemaObj map[string]interface{}
					if err := json.Unmarshal(schemaBytes, &schemaObj); err == nil {
						discoveredTool.Schema = schemaObj
					}
				}
			}
		}

		discoveredTools = append(discoveredTools, discoveredTool)
	}

	logger.Info(ctx, "Discovered %d tools from MCP service: %s", len(discoveredTools), service.Name)
	return discoveredTools, nil
}

// ============= 认证相关 API =============

// CheckAuth 检查是否需要认证
func (h *Handler) CheckAuth(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"enabled": h.config.Auth.Enabled,
	})
}

// Login 用户登录
func (h *Handler) Login(c *gin.Context) {
	var req models.LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	// 获取用户
	user, err := h.db.GetUserByUsername(req.Username)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidCredentials"})
		return
	}

	// 验证密码
	if user.Password != req.Password {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidCredentials"})
		return
	}

	// 生成JWT Token
	token, err := GenerateJWT(user.ID, user.Username, h.config)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.generateTokenFailed"})
		return
	}

	// 清空密码字段，不返回给前端
	user.Password = ""

	c.JSON(http.StatusOK, models.LoginResponse{
		Token: token,
		User:  user,
	})
}

// Register 用户注册
func (h *Handler) Register(c *gin.Context) {
	var req models.CreateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	// 检查用户名是否已存在
	_, err := h.db.GetUserByUsername(req.Username)
	if err == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.usernameExists"})
		return
	}

	// 创建用户
	user := &models.User{
		ID:        uuid.New().String(),
		Username:  req.Username,
		Password:  req.Password,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	if err := h.db.CreateUser(user); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.createUserFailed"})
		return
	}

	// 生成JWT Token
	token, err := GenerateJWT(user.ID, user.Username, h.config)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.generateTokenFailed"})
		return
	}

	// 清空密码字段，不返回给前端
	user.Password = ""

	c.JSON(http.StatusOK, models.LoginResponse{
		Token: token,
		User:  user,
	})
}

// ============= 用户管理 API =============

// ListUsers 列出所有用户
func (h *Handler) ListUsers(c *gin.Context) {
	users, err := h.db.ListUsers()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.listUsersFailed"})
		return
	}

	// 清空所有用户的密码字段
	for _, user := range users {
		user.Password = ""
	}

	c.JSON(http.StatusOK, users)
}

// GetUser 获取用户信息
func (h *Handler) GetUser(c *gin.Context) {
	id := c.Param("id")

	user, err := h.db.GetUser(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.userNotFound"})
		return
	}

	// 清空密码字段
	user.Password = ""

	c.JSON(http.StatusOK, user)
}

// CreateUser 创建用户
func (h *Handler) CreateUser(c *gin.Context) {
	var req models.CreateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	// 检查用户名是否已存在
	_, err := h.db.GetUserByUsername(req.Username)
	if err == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.usernameExists"})
		return
	}

	// 创建用户
	user := &models.User{
		ID:        uuid.New().String(),
		Username:  req.Username,
		Password:  req.Password, // 实际应该加密
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	if err := h.db.CreateUser(user); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.createUserFailed"})
		return
	}

	// 清空密码字段，不返回给前端
	user.Password = ""

	c.JSON(http.StatusOK, user)
}

// UpdatePassword 更新密码
func (h *Handler) UpdatePassword(c *gin.Context) {
	id := c.Param("id")

	var req models.UpdatePasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	// 获取用户
	user, err := h.db.GetUser(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.userNotFound"})
		return
	}

	// 验证旧密码
	if user.Password != req.OldPassword {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidOldPassword"})
		return
	}

	// 更新密码
	user.Password = req.NewPassword
	user.UpdatedAt = time.Now()

	if err := h.db.UpdateUser(user); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updatePasswordFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.passwordUpdated"})
}

// DeleteUser 删除用户
func (h *Handler) DeleteUser(c *gin.Context) {
	id := c.Param("id")

	// 删除用户的所有API密钥
	apiKeys, err := h.db.ListApiKeysByUser(id)
	if err == nil {
		for _, key := range apiKeys {
			h.db.DeleteApiKey(key.ID)
		}
	}

	if err := h.db.DeleteUser(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteUserFailed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "success.userDeleted"})
}

// ============= Claude Skills 相关 API =============

// ExportScriptsSkill 导出脚本为 Claude Skills 的 SKILL.md 格式
func (h *Handler) ExportScriptsSkill(c *gin.Context) {
	userID := currentUserID(c)

	var req struct {
		ScriptIDs []string `json:"script_ids"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	// 获取脚本列表
	var scripts []*models.Script
	var err error

	if len(req.ScriptIDs) == 0 {
		// 如果没有指定脚本ID，导出所有脚本
		scripts, err = h.db.ListScriptsForUser(userID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "error.listScriptsFailed"})
			return
		}
	} else {
		// 导出指定的脚本
		for _, id := range req.ScriptIDs {
			script, err := h.db.GetScriptForUser(userID, id)
			if err != nil {
				continue // 跳过不存在的脚本
			}
			scripts = append(scripts, script)
		}
	}

	if len(scripts) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.noScriptsToExport"})
		return
	}

	// 获取服务端地址
	host := c.Request.Host

	// 判断是否导出所有脚本
	isExportAll := len(req.ScriptIDs) == 0

	// 收集脚本 ID
	scriptIDs := make([]string, len(scripts))
	for i, script := range scripts {
		scriptIDs[i] = script.ID
	}

	// 生成 SKILL.md 内容
	skillContent := generateSkillMD(scripts, host, isExportAll, scriptIDs)

	fileName := fmt.Sprintf("SKILL_%s.md", time.Now().Format("20060102150405"))

	// 返回内容
	c.Header("Content-Type", "text/markdown; charset=utf-8")
	c.Header("Content-Disposition", "attachment; filename="+fileName)
	c.String(http.StatusOK, skillContent)
}

// GetScriptsSummary 获取脚本摘要信息（用于 Claude Skills）
func (h *Handler) GetScriptsSummary(c *gin.Context) {
	userID := currentUserID(c)
	// 获取脚本 ID 列表（可选）
	idsParam := c.Query("ids")
	var filterIDs []string
	if idsParam != "" {
		filterIDs = strings.Split(idsParam, ",")
	}

	// 获取所有脚本
	allScripts, err := h.db.ListScriptsForUser(userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.listScriptsFailed"})
		return
	}

	// 如果有 ID 过滤，只返回指定的脚本
	var scripts []*models.Script
	if len(filterIDs) > 0 {
		idSet := make(map[string]bool)
		for _, id := range filterIDs {
			idSet[strings.TrimSpace(id)] = true
		}
		for _, script := range allScripts {
			if idSet[script.ID] {
				scripts = append(scripts, script)
			}
		}
	} else {
		scripts = allScripts
	}

	// 构建摘要信息
	type ParameterInfo struct {
		Name        string `json:"name"`
		Description string `json:"description,omitempty"`
		Type        string `json:"type,omitempty"`
		Required    bool   `json:"required,omitempty"`
		Default     string `json:"default,omitempty"`
	}

	type ScriptSummary struct {
		ID          string          `json:"id"`
		Name        string          `json:"name"`
		Description string          `json:"description"`
		Parameters  []ParameterInfo `json:"parameters,omitempty"`
		Tags        []string        `json:"tags,omitempty"`
		Group       string          `json:"group,omitempty"`
	}

	summaries := make([]ScriptSummary, 0, len(scripts))
	for _, script := range scripts {
		summary := ScriptSummary{
			ID:          script.ID,
			Name:        script.Name,
			Description: script.Description,
			Tags:        script.Tags,
			Group:       script.Group,
		}

		// 从 MCP Input Schema 提取参数信息
		if script.MCPInputSchema != nil {
			if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok {
				var required []string
				if req, ok := script.MCPInputSchema["required"].([]interface{}); ok {
					for _, r := range req {
						if rStr, ok := r.(string); ok {
							required = append(required, rStr)
						}
					}
				}
				requiredSet := make(map[string]bool)
				for _, r := range required {
					requiredSet[r] = true
				}

				for paramName, paramSchema := range properties {
					if paramMap, ok := paramSchema.(map[string]interface{}); ok {
						param := ParameterInfo{
							Name:     paramName,
							Required: requiredSet[paramName],
						}
						if desc, ok := paramMap["description"].(string); ok {
							param.Description = desc
						}
						if paramType, ok := paramMap["type"].(string); ok {
							param.Type = paramType
						}
						if defVal, ok := paramMap["default"].(string); ok {
							param.Default = defVal
						}
						summary.Parameters = append(summary.Parameters, param)
					}
				}
			}
		}

		// 如果没有 MCP Schema，从 Variables 提取
		if len(summary.Parameters) == 0 && len(script.Variables) > 0 {
			for varName, varValue := range script.Variables {
				param := ParameterInfo{
					Name:    varName,
					Default: varValue,
					Type:    "string",
				}
				summary.Parameters = append(summary.Parameters, param)
			}
		}

		summaries = append(summaries, summary)
	}

	c.JSON(http.StatusOK, gin.H{
		"scripts": summaries,
		"total":   len(summaries),
	})
}

// generateSkillMD 生成 SKILL.md 内容
func generateSkillMD(scripts []*models.Script, host string, isExportAll bool, scriptIDs []string) string {
	var sb strings.Builder

	skillDescription := "Execute browser automation scripts via HTTP API. Scripts include: "

	for i, script := range scripts {
		// 最多10个脚本描述
		if i >= 10 {
			break
		}
		description := script.Description
		if description == "" && script.Name != "" {
			description = script.Name
		}
		if description == "" && script.MCPCommandDescription != "" {
			description = script.MCPCommandDescription
		}
		if i == len(scripts)-1 || i == 9 {
			skillDescription += description
		} else {
			skillDescription += description + ","
		}
	}

	// YAML Frontmatter
	sb.WriteString("---\n")
	sb.WriteString("name: browserwing-scripts\n")
	sb.WriteString("description: " + skillDescription + "\n")
	sb.WriteString("---\n\n")

	// 主标题
	sb.WriteString("# BrowserWing Automation Scripts\n\n")

	// 简介
	sb.WriteString("## Overview\n\n")
	sb.WriteString("BrowserWing provides browser automation capabilities through HTTP APIs. You can execute pre-configured scripts to automate web tasks.\n\n")
	sb.WriteString(fmt.Sprintf("**Total Scripts Available:** %d\n\n", len(scripts)))
	sb.WriteString(fmt.Sprintf("**API Base URL:** `http://%s/api/v1`\n\n", host))

	// API 端点基础信息
	sb.WriteString("## API Endpoints\n\n")

	// 判断是否需要调用接口获取脚本列表
	needListAPI := len(scripts) >= 5

	if needListAPI {
		// 1. 获取脚本摘要列表
		sb.WriteString("### 1. Get Scripts Summary\n\n")
		sb.WriteString("Get summary information for available scripts (name, description, parameters).\n\n")
		sb.WriteString("```bash\n")
		if isExportAll {
			sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary'\n", host))
		} else {
			// 限制只能获取导出的脚本
			idsParam := strings.Join(scriptIDs, ",")
			sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary?ids=%s'\n", host, idsParam))
		}
		sb.WriteString("```\n\n")
		sb.WriteString("**Response Example:**\n")
		sb.WriteString("```json\n")
		sb.WriteString("{\n")
		sb.WriteString("  \"scripts\": [\n")
		sb.WriteString("    {\n")
		sb.WriteString("      \"id\": \"script-id\",\n")
		sb.WriteString("      \"name\": \"Script Name\",\n")
		sb.WriteString("      \"description\": \"What this script does\",\n")
		sb.WriteString("      \"url\": \"https://target-website.com\",\n")
		sb.WriteString("      \"parameters\": [\n")
		sb.WriteString("        {\n")
		sb.WriteString("          \"name\": \"username\",\n")
		sb.WriteString("          \"description\": \"User login name\",\n")
		sb.WriteString("          \"type\": \"string\",\n")
		sb.WriteString("          \"required\": true\n")
		sb.WriteString("        }\n")
		sb.WriteString("      ],\n")
		sb.WriteString("      \"tags\": [\"login\", \"authentication\"],\n")
		sb.WriteString("      \"group\": \"User Management\"\n")
		sb.WriteString("    }\n")
		sb.WriteString("  ],\n")
		sb.WriteString("  \"total\": 10\n")
		sb.WriteString("}\n")
		sb.WriteString("```\n\n")
		if !isExportAll {
			sb.WriteString("**Note:** This endpoint is restricted to only return the scripts included in this SKILL.md file.\n\n")
		}
	}

	// 执行脚本接口
	apiNumber := 1
	if needListAPI {
		apiNumber = 2
	}
	sb.WriteString(fmt.Sprintf("### %d. Execute Script\n\n", apiNumber))
	sb.WriteString("Run a script with optional parameters.\n\n")
	sb.WriteString("```bash\n")
	sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/{{script_id}}/play' \\\n", host))
	sb.WriteString("  -H 'Content-Type: application/json' \\\n")
	sb.WriteString("  -d '{\n")
	sb.WriteString("    \"params\": {\n")
	sb.WriteString("      \"parameter_name\": \"value\"\n")
	sb.WriteString("    }\n")
	sb.WriteString("  }'\n")
	sb.WriteString("```\n\n")
	sb.WriteString("**Request Body:**\n")
	sb.WriteString("- `params` (optional): Object mapping parameter names to values. Check script's parameters to see which are required.\n\n")
	sb.WriteString("**Response:**\n")
	sb.WriteString("```json\n")
	sb.WriteString("{\n")
	sb.WriteString("  \"message\": \"success.scriptPlaybackCompleted\",\n")
	sb.WriteString("  \"result\": {\n")
	sb.WriteString("    \"success\": true,\n")
	sb.WriteString("    \"extracted_data\": {\n")
	sb.WriteString("      \"variable_name\": \"extracted_value\"\n")
	sb.WriteString("    }\n")
	sb.WriteString("  }\n")
	sb.WriteString("}\n")
	sb.WriteString("```\n\n")

	// 如果脚本数量少于 5 个，直接列出所有脚本信息
	if len(scripts) < 5 {
		sb.WriteString("## Available Scripts\n\n")
		for i, script := range scripts {
			sb.WriteString(fmt.Sprintf("### %d. %s\n\n", i+1, script.Name))
			sb.WriteString(fmt.Sprintf("**ID:** `%s`\n\n", script.ID))
			if script.Description != "" {
				sb.WriteString(fmt.Sprintf("**Description:** %s\n\n", script.Description))
			}
			if script.URL != "" {
				sb.WriteString(fmt.Sprintf("**Target URL:** `%s`\n\n", script.URL))
			}

			// 显示参数（从 MCP Schema 或 Variables 提取）
			hasParams := false
			if script.MCPInputSchema != nil {
				if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok && len(properties) > 0 {
					sb.WriteString("**Parameters:**\n")
					hasParams = true

					var required []string
					if req, ok := script.MCPInputSchema["required"].([]interface{}); ok {
						for _, r := range req {
							if rStr, ok := r.(string); ok {
								required = append(required, rStr)
							}
						}
					}
					requiredSet := make(map[string]bool)
					for _, r := range required {
						requiredSet[r] = true
					}

					for paramName, paramSchema := range properties {
						if paramMap, ok := paramSchema.(map[string]interface{}); ok {
							isRequired := requiredSet[paramName]
							requiredText := ""
							if isRequired {
								requiredText = " **(required)**"
							}

							sb.WriteString(fmt.Sprintf("- `%s`%s", paramName, requiredText))

							if paramType, ok := paramMap["type"].(string); ok {
								sb.WriteString(fmt.Sprintf(" - Type: %s", paramType))
							}
							if desc, ok := paramMap["description"].(string); ok {
								sb.WriteString(fmt.Sprintf(" - %s", desc))
							}
							if defVal, ok := paramMap["default"]; ok {
								sb.WriteString(fmt.Sprintf(" - Default: `%v`", defVal))
							}
							sb.WriteString("\n")
						}
					}
					sb.WriteString("\n")
				}
			}

			if !hasParams && len(script.Variables) > 0 {
				sb.WriteString("**Parameters:**\n")
				for varName, varValue := range script.Variables {
					if varValue != "" {
						sb.WriteString(fmt.Sprintf("- `%s` - Default: `%s`\n", varName, varValue))
					} else {
						sb.WriteString(fmt.Sprintf("- `%s` **(required)**\n", varName))
					}
				}
				sb.WriteString("\n")
			}

			if len(script.Tags) > 0 {
				sb.WriteString(fmt.Sprintf("**Tags:** %s\n\n", strings.Join(script.Tags, ", ")))
			}

			// 执行示例
			sb.WriteString("**Execution Example:**\n")
			sb.WriteString("```bash\n")
			sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/%s/play'", host, script.ID))

			// 根据参数生成示例
			needParams := false
			if script.MCPInputSchema != nil {
				if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok && len(properties) > 0 {
					needParams = true
				}
			} else if len(script.Variables) > 0 {
				needParams = true
			}

			if needParams {
				sb.WriteString(" \\\n  -H 'Content-Type: application/json' \\\n  -d '{\n    \"params\": {\n")

				if script.MCPInputSchema != nil {
					if properties, ok := script.MCPInputSchema["properties"].(map[string]interface{}); ok {
						i := 0
						propCount := len(properties)
						for paramName := range properties {
							comma := ","
							if i == propCount-1 {
								comma = ""
							}
							sb.WriteString(fmt.Sprintf("      \"%s\": \"<value>\"%s\n", paramName, comma))
							i++
						}
					}
				} else {
					i := 0
					varCount := len(script.Variables)
					for varName := range script.Variables {
						comma := ","
						if i == varCount-1 {
							comma = ""
						}
						sb.WriteString(fmt.Sprintf("      \"%s\": \"<value>\"%s\n", varName, comma))
						i++
					}
				}
				sb.WriteString("    }\n  }'")
			}
			sb.WriteString("\n```\n\n")
		}
	}

	// 使用说明
	sb.WriteString("## Instructions\n\n")
	sb.WriteString("**Step-by-step workflow:**\n\n")
	sb.WriteString("1. **Understand the request:** Identify what web automation task the user needs.\n\n")

	if needListAPI {
		sb.WriteString("2. **Fetch script list:** Call `GET /api/v1/scripts/summary` to see all available scripts with their parameters.\n\n")
		sb.WriteString("3. **Select appropriate script:** Based on script names, descriptions, parameters, and target URLs, choose the most relevant script.\n\n")
		sb.WriteString("4. **Collect parameters:** Check the script's `parameters` array. For each parameter where `required: true`, ask the user for a value or determine it from context.\n\n")
		sb.WriteString("5. **Execute script:** Call `POST /api/v1/scripts/{script_id}/play` with parameters in the request body.\n\n")
		sb.WriteString("6. **Present results:** Parse the response and show:\n")
	} else {
		sb.WriteString("2. **Select script:** Choose from the available scripts listed above based on the user's needs.\n\n")
		sb.WriteString("3. **Check parameters:** Review the script's parameter list. Ask the user for required parameter values.\n\n")
		sb.WriteString("4. **Execute script:** Call `POST /api/v1/scripts/{script_id}/play` with parameters in the request body.\n\n")
		sb.WriteString("5. **Present results:** Parse the response and show:\n")
	}

	sb.WriteString("   - Execution status (`success: true/false`)\n")
	sb.WriteString("   - Extracted data (in `extracted_data` field)\n")
	sb.WriteString("   - Any error messages\n\n")

	// 完整示例
	if len(scripts) > 0 {
		example := scripts[0]
		sb.WriteString("## Complete Example\n\n")

		if example.Description != "" {
			sb.WriteString(fmt.Sprintf("**User Request:** \"%s\"\n\n", example.Description))
		} else {
			sb.WriteString(fmt.Sprintf("**User Request:** \"Run the %s script\"\n\n", example.Name))
		}

		sb.WriteString("**Your Actions:**\n\n")

		stepNum := 1
		if needListAPI {
			sb.WriteString(fmt.Sprintf("%d. Fetch script list:\n", stepNum))
			sb.WriteString("```bash\n")
			if isExportAll {
				sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary'\n", host))
			} else {
				idsParam := strings.Join(scriptIDs, ",")
				sb.WriteString(fmt.Sprintf("curl -X GET 'http://%s/api/v1/scripts/summary?ids=%s'\n", host, idsParam))
			}
			sb.WriteString("```\n\n")
			stepNum++

			sb.WriteString(fmt.Sprintf("%d. Found script: `%s` (ID: `%s`)\n\n", stepNum, example.Name, example.ID))
			stepNum++
		} else {
			sb.WriteString(fmt.Sprintf("%d. Select script: `%s` (ID: `%s`)\n\n", stepNum, example.Name, example.ID))
			stepNum++
		}

		// 检查是否有参数
		hasParams := false
		if example.MCPInputSchema != nil {
			if properties, ok := example.MCPInputSchema["properties"].(map[string]interface{}); ok && len(properties) > 0 {
				hasParams = true
			}
		} else if len(example.Variables) > 0 {
			hasParams = true
		}

		if hasParams {
			sb.WriteString(fmt.Sprintf("%d. Collect required parameters from user.\n\n", stepNum))
			stepNum++
		}

		sb.WriteString(fmt.Sprintf("%d. Execute the script", stepNum))
		if hasParams {
			sb.WriteString(":\n")
			sb.WriteString("```bash\n")
			sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/%s/play' \\\n", host, example.ID))
			sb.WriteString("  -H 'Content-Type: application/json' \\\n")
			sb.WriteString("  -d '{\n    \"params\": {\n")

			if example.MCPInputSchema != nil {
				if properties, ok := example.MCPInputSchema["properties"].(map[string]interface{}); ok {
					i := 0
					propCount := len(properties)
					for paramName := range properties {
						comma := ","
						if i == propCount-1 {
							comma = ""
						}
						sb.WriteString(fmt.Sprintf("      \"%s\": \"value\"%s\n", paramName, comma))
						i++
					}
				}
			} else {
				i := 0
				varCount := len(example.Variables)
				for varName := range example.Variables {
					comma := ","
					if i == varCount-1 {
						comma = ""
					}
					sb.WriteString(fmt.Sprintf("      \"%s\": \"value\"%s\n", varName, comma))
					i++
				}
			}
			sb.WriteString("    }\n  }'\n")
		} else {
			sb.WriteString(":\n")
			sb.WriteString("```bash\n")
			sb.WriteString(fmt.Sprintf("curl -X POST 'http://%s/api/v1/scripts/%s/play'\n", host, example.ID))
		}
		sb.WriteString("```\n\n")
		stepNum++

		sb.WriteString(fmt.Sprintf("%d. Present the extracted data to the user.\n\n", stepNum))
	}

	// 最佳实践
	sb.WriteString("## Guidelines\n\n")
	if needListAPI {
		sb.WriteString("- **Always fetch script list first** to see available scripts and their parameters\n")
		sb.WriteString("- **Check parameter requirements** - look at the `required` field for each parameter\n")
	} else {
		sb.WriteString("- **Review script details** carefully including parameters and their requirements\n")
	}
	sb.WriteString("- **Match URLs carefully** - ensure the script's target URL matches the user's request\n")
	sb.WriteString("- **Check parameter descriptions** - they provide context about what values are expected\n")
	sb.WriteString("- **Handle errors gracefully** - if execution fails, explain the error to the user\n")
	sb.WriteString("- **Present data clearly** - format extracted data in a readable way for the user\n")
	sb.WriteString("- **Don't assume parameters** - if a required parameter is unclear, ask the user for clarification\n")
	if !isExportAll {
		sb.WriteString("- **Stay within scope** - only use the scripts provided in this SKILL.md file\n")
	}
	sb.WriteString("\n")

	// 注意事项
	sb.WriteString("## Important Notes\n\n")
	sb.WriteString("- The browser must be started before executing scripts\n")
	sb.WriteString("- Scripts run in the actual browser, so execution may take a few seconds\n")
	sb.WriteString("- Some scripts may require authentication cookies or specific browser state\n")
	sb.WriteString("- Always replace `<host>` with the actual BrowserWing API host address\n\n")

	return sb.String()
}

// ==================== 浏览器实例管理 ====================

var deprecatedBrowserInstanceFields = []string{
	"bin_path",
	"user_data_dir",
	"control_url",
	"user_agent",
	"use_stealth",
	"headless",
	"launch_args",
	"proxy",
}

func collectDeprecatedBrowserInstanceFields(payload map[string]interface{}) []string {
	invalid := make([]string, 0)
	for _, key := range deprecatedBrowserInstanceFields {
		value, exists := payload[key]
		if !exists {
			continue
		}
		if !legacyFieldProvided(value) {
			continue
		}
		invalid = append(invalid, key)
	}
	return invalid
}

func legacyFieldProvided(value interface{}) bool {
	switch v := value.(type) {
	case nil:
		return false
	case string:
		return strings.TrimSpace(v) != ""
	case []interface{}:
		return len(v) > 0
	case map[string]interface{}:
		return len(v) > 0
	default:
		return true
	}
}

func normalizeInstanceTypeForElectron(instance *models.BrowserInstance) error {
	instanceType := strings.ToLower(strings.TrimSpace(instance.Type))
	if instanceType == "" || instanceType == "electron" {
		instance.Type = "electron"
		return nil
	}
	return fmt.Errorf("实例类型仅支持 electron")
}

// CreateBrowserInstance 创建浏览器实例
func (h *Handler) CreateBrowserInstance(c *gin.Context) {
	var payload map[string]interface{}
	if err := c.ShouldBindBodyWith(&payload, binding.JSON); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest", "detail": err.Error()})
		return
	}
	if invalid := collectDeprecatedBrowserInstanceFields(payload); len(invalid) > 0 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":  "error.invalidRequest",
			"detail": fmt.Sprintf("不再支持外部浏览器字段: %s", strings.Join(invalid, ", ")),
		})
		return
	}

	var instance models.BrowserInstance
	if err := c.ShouldBindBodyWith(&instance, binding.JSON); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest", "detail": err.Error()})
		return
	}
	if err := normalizeInstanceTypeForElectron(&instance); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest", "detail": err.Error()})
		return
	}

	// 生成ID
	if instance.ID == "" {
		instance.ID = fmt.Sprintf("instance-%d", time.Now().UnixNano())
	}

	// 设置时间
	instance.CreatedAt = time.Now()
	instance.UpdatedAt = time.Now()
	instance.IsActive = false

	// 保存到数据库
	if err := h.db.SaveBrowserInstance(&instance); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.saveFailed", "detail": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":  "success.instanceCreated",
		"instance": instance,
	})
}

// ListBrowserInstances 列出所有浏览器实例
func (h *Handler) ListBrowserInstances(c *gin.Context) {
	instances, err := h.db.ListBrowserInstances()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.loadFailed", "detail": err.Error()})
		return
	}

	// 标记运行中的实例
	runningInstances := h.browserManager.ListRunningInstances()
	runningIDs := make(map[string]bool)
	for _, inst := range runningInstances {
		runningIDs[inst.ID] = true
	}

	for i := range instances {
		instances[i].IsActive = runningIDs[instances[i].ID]
		instances[i].Type = "electron"
	}

	c.JSON(http.StatusOK, gin.H{
		"instances": instances,
	})
}

// GetBrowserInstance 获取浏览器实例详情
func (h *Handler) GetBrowserInstance(c *gin.Context) {
	id := c.Param("id")

	instance, err := h.db.GetBrowserInstance(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.notFound", "detail": err.Error()})
		return
	}

	// 检查是否正在运行
	runtime, _ := h.browserManager.GetInstanceRuntime(id)
	if runtime != nil {
		instance.IsActive = true
	}
	instance.Type = "electron"

	c.JSON(http.StatusOK, gin.H{
		"instance": instance,
	})
}

// UpdateBrowserInstance 更新浏览器实例
func (h *Handler) UpdateBrowserInstance(c *gin.Context) {
	id := c.Param("id")

	var payload map[string]interface{}
	if err := c.ShouldBindBodyWith(&payload, binding.JSON); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest", "detail": err.Error()})
		return
	}
	if invalid := collectDeprecatedBrowserInstanceFields(payload); len(invalid) > 0 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":  "error.invalidRequest",
			"detail": fmt.Sprintf("不再支持外部浏览器字段: %s", strings.Join(invalid, ", ")),
		})
		return
	}

	existing, err := h.db.GetBrowserInstance(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.notFound", "detail": err.Error()})
		return
	}

	var instance models.BrowserInstance
	if err := c.ShouldBindBodyWith(&instance, binding.JSON); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest", "detail": err.Error()})
		return
	}
	if err := normalizeInstanceTypeForElectron(&instance); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest", "detail": err.Error()})
		return
	}

	instance.ID = id
	instance.CreatedAt = existing.CreatedAt
	instance.IsActive = existing.IsActive
	if err := h.db.UpdateBrowserInstance(id, &instance); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.updateFailed", "detail": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":  "success.instanceUpdated",
		"instance": instance,
	})
}

// DeleteBrowserInstance 删除浏览器实例
func (h *Handler) DeleteBrowserInstance(c *gin.Context) {
	id := c.Param("id")

	// 检查是否正在运行
	if runtime, _ := h.browserManager.GetInstanceRuntime(id); runtime != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.instanceRunning", "detail": "Please stop the instance before deleting"})
		return
	}

	if err := h.db.DeleteBrowserInstance(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.deleteFailed", "detail": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.instanceDeleted",
	})
}

// StartBrowserInstance 启动浏览器实例
func (h *Handler) StartBrowserInstance(c *gin.Context) {
	id := c.Param("id")

	ctx := context.Background()
	if err := h.browserManager.StartInstance(ctx, id); err != nil {
		logger.Error(ctx, "Failed to start browser instance: %s", err.Error())
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.startBrowserFailed", "detail": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.browserStarted",
	})
}

// StopBrowserInstance 停止浏览器实例
func (h *Handler) StopBrowserInstance(c *gin.Context) {
	id := c.Param("id")

	ctx := context.Background()
	if err := h.browserManager.StopInstance(ctx, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.stopBrowserFailed", "detail": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.browserStopped",
	})
}

// SwitchBrowserInstance 切换当前活动实例
func (h *Handler) SwitchBrowserInstance(c *gin.Context) {
	id := c.Param("id")

	ctx := context.Background()
	if err := h.browserManager.SwitchInstance(ctx, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.switchFailed", "detail": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success.instanceSwitched",
	})
}

// GetCurrentBrowserInstance 获取当前活动实例
func (h *Handler) GetCurrentBrowserInstance(c *gin.Context) {
	instance := h.browserManager.GetCurrentInstance()
	if instance == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "error.noActiveInstance"})
		return
	}
	instance.Type = "electron"

	c.JSON(http.StatusOK, gin.H{
		"instance": instance,
	})
}
