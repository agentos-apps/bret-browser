package browser

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	btools "litevar/bret-browser/backend/bridge"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/go-rod/rod"
)

const (
	electronDefaultInstanceID = "electron-default"
)

type electronToolError struct {
	Type    string                 `json:"type"`
	Message string                 `json:"message"`
	Context map[string]interface{} `json:"context,omitempty"`
}

type electronToolResult struct {
	Success          bool                   `json:"success"`
	Error            *electronToolError     `json:"error,omitempty"`
	ExtractedContent string                 `json:"extracted_content,omitempty"`
	Attachments      []string               `json:"attachments,omitempty"`
	Metadata         map[string]interface{} `json:"metadata,omitempty"`
}

type electronSnapshot struct {
	URL          string                    `json:"url"`
	Title        string                    `json:"title"`
	Content      string                    `json:"content"`
	Elements     []electronSnapshotElement `json:"elements"`
	PageRevision int64                     `json:"pageRevision"`
}

type electronSnapshotElement struct {
	ID      int    `json:"id"`
	Ref     string `json:"ref"`
	FrameID int    `json:"frameId"`
	Role    string `json:"role"`
	Name    string `json:"name"`
	TagName string `json:"tagName"`
}

// ElectronEngine 使用已注册回调通道调用 Electron 工具，实现 browser API 的 Electron 引擎。
type ElectronEngine struct {
	manager *Manager
	tools   *btools.BretBrowserTools
}

func NewElectronEngine(manager *Manager) BrowserEngine {
	return &ElectronEngine{
		manager: manager,
		tools:   btools.NewBretBrowserTools(btools.DefaultCallbackRegistry()),
	}
}

func (e *ElectronEngine) Name() string {
	return BrowserEngineElectron
}

func (e *ElectronEngine) Start(ctx context.Context) error {
	if err := e.ensureCallbackReady(ctx); err != nil {
		return err
	}

	e.manager.mu.Lock()
	defer e.manager.mu.Unlock()

	if e.manager.isRunning {
		return fmt.Errorf("浏览器已在运行")
	}

	e.manager.isRunning = true
	e.manager.startTime = time.Now()

	// Electron 当前按单实例语义运行；保留 default 实例，保证旧接口兼容。
	runtime := &BrowserInstanceRuntime{
		instance: &models.BrowserInstance{
			ID:        electronDefaultInstanceID,
			Name:      "Electron 默认实例",
			Type:      "electron",
			IsDefault: true,
			IsActive:  true,
			UpdatedAt: time.Now(),
		},
		startTime: e.manager.startTime,
	}
	e.manager.instances[electronDefaultInstanceID] = runtime
	e.manager.currentInstanceID = electronDefaultInstanceID

	logger.Info(ctx, "Electron 引擎已就绪")
	return nil
}

func (e *ElectronEngine) Stop() error {
	e.manager.mu.Lock()
	defer e.manager.mu.Unlock()

	if !e.manager.isRunning {
		return fmt.Errorf("浏览器未运行")
	}

	e.manager.isRunning = false
	e.manager.startTime = time.Time{}
	e.manager.currentInstanceID = ""

	for id, runtime := range e.manager.instances {
		if runtime != nil && runtime.instance != nil {
			runtime.instance.IsActive = false
			runtime.instance.UpdatedAt = time.Now()
		}
		delete(e.manager.instances, id)
	}

	return nil
}

func (e *ElectronEngine) Status() map[string]interface{} {
	e.manager.mu.Lock()
	isRunning := e.manager.isRunning
	start := e.manager.startTime
	currentInstanceID := e.manager.currentInstanceID
	e.manager.mu.Unlock()

	status := map[string]interface{}{
		"is_running":          isRunning,
		"current_instance_id": currentInstanceID,
	}

	if isRunning {
		status["start_time"] = start.Format(time.RFC3339)
		status["uptime"] = time.Since(start).String()

		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if result, err := e.executeTool(ctx, "browser_tabs", map[string]interface{}{"action": "list"}); err == nil && result != nil {
			if tabs, ok := readPath(result.Metadata, "tabs").([]interface{}); ok {
				status["pages_count"] = len(tabs)
			}
			if active, ok := readPath(result.Metadata, "activeTabId").(float64); ok {
				status["active_tab_id"] = int(active)
			}
		} else if err != nil {
			status["bridge_error"] = err.Error()
		}
	}

	return status
}

func (e *ElectronEngine) OpenPage(url string, language string, instanceID string) error {
	if strings.TrimSpace(url) == "" {
		return fmt.Errorf("URL 不能为空")
	}
	if !e.manager.IsRunning() {
		return fmt.Errorf("浏览器未运行")
	}
	_ = language

	e.manager.mu.Lock()
	if strings.TrimSpace(instanceID) != "" {
		e.manager.currentInstanceID = instanceID
	}
	e.manager.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), e.toolTimeout())
	defer cancel()

	navigate, err := e.executeTool(ctx, "browser_navigate", map[string]interface{}{
		"action": "to",
		"url":    url,
		"newTab": false,
	})
	if err != nil {
		return fmt.Errorf("页面导航失败: %w", err)
	}
	if !navigate.Success {
		return fmt.Errorf("页面导航失败: %s", toolErrorMessage(navigate))
	}

	return nil
}

func (e *ElectronEngine) PlayScript(ctx context.Context, script *models.Script, instanceID string) (*models.PlayResult, *rod.Page, error) {
	if script == nil {
		return nil, nil, fmt.Errorf("脚本不能为空")
	}
	if !e.manager.IsRunning() {
		return nil, nil, fmt.Errorf("浏览器未运行")
	}

	if strings.TrimSpace(instanceID) != "" {
		e.manager.mu.Lock()
		e.manager.currentInstanceID = instanceID
		e.manager.mu.Unlock()
	}

	usedInstanceID := instanceID
	if usedInstanceID == "" {
		e.manager.mu.Lock()
		usedInstanceID = e.manager.currentInstanceID
		e.manager.mu.Unlock()
	}
	if usedInstanceID == "" {
		usedInstanceID = electronDefaultInstanceID
	}

	executionID := fmt.Sprintf("%s-%d", script.ID, time.Now().UnixNano())
	execution := &models.ScriptExecution{
		ID:         executionID,
		ScriptID:   script.ID,
		ScriptName: script.Name,
		InstanceID: usedInstanceID,
		StartTime:  time.Now(),
		TotalSteps: len(script.Actions),
		CreatedAt:  time.Now(),
	}

	if script.URL != "" {
		if _, err := e.executeTool(ctx, "browser_navigate", map[string]interface{}{"action": "to", "url": script.URL, "newTab": false}); err != nil {
			execution.EndTime = time.Now()
			execution.Duration = execution.EndTime.Sub(execution.StartTime).Milliseconds()
			execution.Success = false
			execution.ErrorMsg = err.Error()
			execution.Message = "脚本执行失败"
			e.saveExecution(ctx, execution)
			return &models.PlayResult{Success: false, Message: err.Error(), Errors: []string{err.Error()}}, nil, err
		}
	}

	variables := map[string]string{}
	for k, v := range script.Variables {
		variables[k] = v
	}

	extractedData := map[string]interface{}{}
	actionLogs := make([]map[string]interface{}, 0, len(script.Actions))
	tabOrder := make([]int, 0)
	if active, _ := e.getActiveTabID(ctx); active > 0 {
		tabOrder = append(tabOrder, active)
	}

	successCount := 0
	failCount := 0
	errorsList := make([]string, 0)

	for idx, action := range script.Actions {
		if action.Condition != nil && action.Condition.Enabled {
			ok, err := evaluateActionCondition(action.Condition, variables)
			if err != nil {
				logger.Warn(ctx, "条件判断失败，按不满足处理: %v", err)
			}
			if !ok {
				actionLogs = append(actionLogs, map[string]interface{}{
					"index":          idx + 1,
					"type":           action.Type,
					"success":        true,
					"skipped":        true,
					"match_strategy": "condition_skip",
					"retry_count":    0,
					"page_revision":  0,
				})
				continue
			}
		}

		logItem := map[string]interface{}{
			"index":         idx + 1,
			"type":          action.Type,
			"retry_count":   0,
			"page_revision": 0,
		}

		extractValue, meta, err := e.executeScriptAction(ctx, action, tabOrder)
		if meta != nil {
			for k, v := range meta {
				logItem[k] = v
			}
		}

		if err != nil {
			failCount++
			logItem["success"] = false
			logItem["error"] = err.Error()
			errorsList = append(errorsList, fmt.Sprintf("步骤 %d (%s) 失败: %v", idx+1, action.Type, err))
			actionLogs = append(actionLogs, logItem)
			continue
		}

		successCount++
		logItem["success"] = true
		actionLogs = append(actionLogs, logItem)

		if extractValue != nil {
			variableName := strings.TrimSpace(action.VariableName)
			if variableName == "" {
				variableName = fmt.Sprintf("%s_%d", action.Type, idx+1)
			}
			extractedData[variableName] = extractValue
			variables[variableName] = fmt.Sprintf("%v", extractValue)
		}

		if action.Type == "open_tab" {
			if tabID, ok := readInt(meta, "tab_id"); ok && tabID > 0 {
				tabOrder = append(tabOrder, tabID)
			}
		}
	}

	extractedData["__action_logs"] = actionLogs

	execution.EndTime = time.Now()
	execution.Duration = execution.EndTime.Sub(execution.StartTime).Milliseconds()
	execution.SuccessSteps = successCount
	execution.FailedSteps = failCount
	execution.ExtractedData = extractedData

	playResult := &models.PlayResult{
		Success:       true,
		Message:       "Script replay completed",
		ExtractedData: extractedData,
		Errors:        errorsList,
	}

	if failCount > 0 && successCount == 0 {
		playResult.Success = false
		playResult.Message = "all operations failed"
		execution.Success = false
		execution.ErrorMsg = playResult.Message
		execution.Message = "脚本执行失败"
		e.saveExecution(ctx, execution)
		return playResult, nil, fmt.Errorf("%s", playResult.Message)
	}

	execution.Success = true
	execution.Message = "脚本执行成功"
	e.saveExecution(ctx, execution)

	return playResult, nil, nil
}

func (e *ElectronEngine) StartInstance(ctx context.Context, instanceID string) error {
	if strings.TrimSpace(instanceID) == "" {
		return fmt.Errorf("实例 ID 不能为空")
	}
	if err := e.ensureCallbackReady(ctx); err != nil {
		return err
	}

	var instance *models.BrowserInstance
	if e.manager.db != nil {
		dbInstance, err := e.manager.db.GetBrowserInstance(instanceID)
		if err != nil {
			return fmt.Errorf("实例不存在: %w", err)
		}
		dbInstance.Type = "electron"
		instance = dbInstance
	} else {
		instance = &models.BrowserInstance{ID: instanceID, Name: instanceID, Type: "electron"}
	}

	e.manager.mu.Lock()
	defer e.manager.mu.Unlock()

	if _, exists := e.manager.instances[instanceID]; exists {
		return fmt.Errorf("实例 %s 已在运行", instanceID)
	}

	instance.IsActive = true
	instance.UpdatedAt = time.Now()
	e.manager.instances[instanceID] = &BrowserInstanceRuntime{instance: instance, startTime: time.Now()}
	e.manager.currentInstanceID = instanceID
	e.manager.isRunning = true
	e.manager.startTime = time.Now()

	if e.manager.db != nil {
		if err := e.manager.db.SaveBrowserInstance(instance); err != nil {
			logger.Warn(ctx, "更新实例状态失败: %v", err)
		}
	}

	return nil
}

func (e *ElectronEngine) StopInstance(ctx context.Context, instanceID string) error {
	e.manager.mu.Lock()
	defer e.manager.mu.Unlock()

	runtime, exists := e.manager.instances[instanceID]
	if !exists || runtime == nil {
		return fmt.Errorf("实例 %s 未运行", instanceID)
	}

	if runtime.instance != nil {
		runtime.instance.IsActive = false
		runtime.instance.UpdatedAt = time.Now()
		if e.manager.db != nil {
			if err := e.manager.db.SaveBrowserInstance(runtime.instance); err != nil {
				logger.Warn(ctx, "更新实例状态失败: %v", err)
			}
		}
	}

	delete(e.manager.instances, instanceID)
	if e.manager.currentInstanceID == instanceID {
		e.manager.currentInstanceID = ""
		e.manager.isRunning = false
		for id, rt := range e.manager.instances {
			if rt != nil {
				e.manager.currentInstanceID = id
				e.manager.isRunning = true
				e.manager.startTime = rt.startTime
				break
			}
		}
	}

	return nil
}

func (e *ElectronEngine) SwitchInstance(ctx context.Context, instanceID string) error {
	if strings.TrimSpace(instanceID) == "" {
		return fmt.Errorf("实例 ID 不能为空")
	}

	if e.manager.db != nil {
		if _, err := e.manager.db.GetBrowserInstance(instanceID); err != nil {
			return fmt.Errorf("实例不存在: %w", err)
		}
	}

	e.manager.mu.Lock()
	defer e.manager.mu.Unlock()

	e.manager.currentInstanceID = instanceID
	_, running := e.manager.instances[instanceID]
	e.manager.isRunning = running
	if running {
		e.manager.startTime = e.manager.instances[instanceID].startTime
	}
	logger.Info(ctx, "切换到实例: %s (running=%v)", instanceID, running)
	return nil
}

func (e *ElectronEngine) GetCurrentPageCookies(ctx context.Context) (interface{}, error) {
	result, err := e.executeTool(ctx, "browser_evaluate", map[string]interface{}{
		"script": `(() => {
			const text = document.cookie || '';
			if (!text) return [];
			return text.split(';').map((item) => {
				const idx = item.indexOf('=');
				const name = idx >= 0 ? item.slice(0, idx).trim() : item.trim();
				const value = idx >= 0 ? item.slice(idx + 1).trim() : '';
				return { name, value };
			});
		})()`,
	})
	if err != nil {
		return nil, err
	}
	if !result.Success {
		return nil, fmt.Errorf("获取 cookie 失败: %s", toolErrorMessage(result))
	}
	return extractEvaluateResult(result), nil
}

func (e *ElectronEngine) executeScriptAction(ctx context.Context, action models.ScriptAction, tabOrder []int) (interface{}, map[string]interface{}, error) {
	meta := map[string]interface{}{
		"match_strategy": "n/a",
		"retry_count":    0,
		"page_revision":  0,
	}

	switch action.Type {
	case "navigate":
		if strings.TrimSpace(action.URL) == "" {
			return nil, meta, fmt.Errorf("navigate 缺少 URL")
		}
		res, err := e.executeTool(ctx, "browser_navigate", map[string]interface{}{"action": "to", "url": action.URL, "newTab": false})
		if err != nil {
			return nil, meta, err
		}
		if !res.Success {
			return nil, meta, fmt.Errorf("%s", toolErrorMessage(res))
		}
		return nil, meta, nil
	case "wait", "sleep":
		ms := action.Duration
		if action.Type == "wait" && ms <= 0 && action.Timestamp > 0 && action.Timestamp < 600000 {
			ms = int(action.Timestamp)
		}
		if ms <= 0 {
			ms = 1000
		}
		res, err := e.executeTool(ctx, "browser_page_action", map[string]interface{}{"action": "wait", "ms": ms})
		if err != nil {
			return nil, meta, err
		}
		if !res.Success {
			return nil, meta, fmt.Errorf("%s", toolErrorMessage(res))
		}
		return nil, meta, nil
	case "open_tab":
		if strings.TrimSpace(action.URL) == "" {
			return nil, meta, fmt.Errorf("open_tab 缺少 URL")
		}
		res, err := e.executeTool(ctx, "browser_tabs", map[string]interface{}{"action": "new", "url": action.URL})
		if err != nil {
			return nil, meta, err
		}
		if !res.Success {
			return nil, meta, fmt.Errorf("%s", toolErrorMessage(res))
		}
		if tabID, ok := readInt(res.Metadata, "tabId"); ok {
			meta["tab_id"] = tabID
		}
		return nil, meta, nil
	case "switch_active_tab":
		activeID, err := e.getActiveTabID(ctx)
		if err != nil {
			return nil, meta, err
		}
		if activeID <= 0 {
			return nil, meta, fmt.Errorf("当前没有可切换的活跃标签页")
		}
		res, err := e.executeTool(ctx, "browser_tabs", map[string]interface{}{"action": "switch", "id": activeID})
		if err != nil {
			return nil, meta, err
		}
		if !res.Success {
			return nil, meta, fmt.Errorf("%s", toolErrorMessage(res))
		}
		meta["tab_id"] = activeID
		return nil, meta, nil
	case "switch_tab":
		id, err := e.resolveSwitchTabID(ctx, action.Value, tabOrder)
		if err != nil {
			return nil, meta, err
		}
		res, err := e.executeTool(ctx, "browser_tabs", map[string]interface{}{"action": "switch", "id": id})
		if err != nil {
			return nil, meta, err
		}
		if !res.Success {
			return nil, meta, fmt.Errorf("%s", toolErrorMessage(res))
		}
		meta["tab_id"] = id
		return nil, meta, nil
	case "execute_js":
		if strings.TrimSpace(action.JSCode) == "" {
			return nil, meta, fmt.Errorf("execute_js 缺少 JSCode")
		}
		res, err := e.executeTool(ctx, "browser_evaluate", map[string]interface{}{"script": action.JSCode})
		if err != nil {
			return nil, meta, err
		}
		if !res.Success {
			return nil, meta, fmt.Errorf("%s", toolErrorMessage(res))
		}
		return extractEvaluateResult(res), meta, nil
	case "scroll":
		x := action.ScrollX
		y := action.ScrollY
		script := fmt.Sprintf(`(() => { window.scrollTo(%d, %d); return true; })()`, x, y)
		res, err := e.executeTool(ctx, "browser_evaluate", map[string]interface{}{"script": script})
		if err != nil {
			return nil, meta, err
		}
		if !res.Success {
			return nil, meta, fmt.Errorf("%s", toolErrorMessage(res))
		}
		return nil, meta, nil
	case "keyboard":
		return nil, meta, e.executeKeyboardAction(ctx, action)
	case "upload_file":
		return nil, meta, e.executeUploadAction(ctx, action, meta)
	case "click", "input", "select":
		return nil, meta, e.executeElementAction(ctx, action, meta)
	case "extract_text", "extract_html", "extract_attribute":
		value, err := e.executeExtractAction(ctx, action, meta)
		return value, meta, err
	default:
		logger.Warn(ctx, "未知动作类型，按跳过处理: %s", action.Type)
		meta["match_strategy"] = "unknown_skip"
		return nil, meta, nil
	}
}

func (e *ElectronEngine) executeElementAction(ctx context.Context, action models.ScriptAction, meta map[string]interface{}) error {
	maxRetry := e.locatorRetryMax() + e.locatorSnapshotRetry()
	var lastErr error
	for attempt := 0; attempt <= maxRetry; attempt++ {
		id, frameID, strategy, pageRevision, resolveErr := e.resolveActionElement(ctx, action)
		meta["retry_count"] = attempt
		meta["page_revision"] = pageRevision
		meta["match_strategy"] = strategy

		if resolveErr != nil {
			lastErr = resolveErr
			continue
		}

		args := map[string]interface{}{
			"action": action.Type,
			"id":     id,
		}
		if frameID > 0 {
			args["frameId"] = frameID
		}
		if action.Type == "input" {
			args["value"] = action.Value
			args["clear"] = true
		}
		if action.Type == "select" {
			args["value"] = action.Value
			if strings.TrimSpace(action.Text) != "" {
				args["label"] = action.Text
			}
		}

		res, err := e.executeTool(ctx, "browser_element_action", args)
		if err != nil {
			lastErr = err
			continue
		}
		if res.Success {
			return nil
		}
		lastErr = fmt.Errorf("%s", toolErrorMessage(res))
	}

	if e.enableXPathFallback() {
		meta["match_strategy"] = fallbackStrategy(action)
		if err := e.executeElementFallback(ctx, action); err == nil {
			return nil
		} else {
			lastErr = err
		}
	}

	if lastErr == nil {
		lastErr = fmt.Errorf("元素动作执行失败")
	}
	return lastErr
}

func (e *ElectronEngine) executeUploadAction(ctx context.Context, action models.ScriptAction, meta map[string]interface{}) error {
	id, frameID, strategy, pageRevision, err := e.resolveActionElement(ctx, action)
	meta["page_revision"] = pageRevision
	meta["match_strategy"] = strategy
	if err != nil {
		return err
	}

	filePaths := action.FilePaths
	if len(filePaths) == 0 && strings.TrimSpace(action.Value) != "" {
		filePaths = []string{action.Value}
	}
	if len(filePaths) == 0 {
		return fmt.Errorf("upload_file 缺少 file_paths")
	}

	args := map[string]interface{}{
		"id":        id,
		"filePaths": filePaths,
	}
	if frameID > 0 {
		args["frameId"] = frameID
	}
	res, err := e.executeTool(ctx, "browser_file_upload", args)
	if err != nil {
		return err
	}
	if !res.Success {
		return fmt.Errorf("%s", toolErrorMessage(res))
	}
	return nil
}

func (e *ElectronEngine) executeExtractAction(ctx context.Context, action models.ScriptAction, meta map[string]interface{}) (interface{}, error) {
	id, frameID, strategy, pageRevision, err := e.resolveActionElement(ctx, action)
	meta["page_revision"] = pageRevision
	meta["match_strategy"] = strategy

	if err == nil {
		res, callErr := e.executeTool(ctx, "browser_extract", map[string]interface{}{"id": id, "frameId": frameID})
		if callErr == nil && res.Success {
			if action.Type == "extract_text" {
				if text, ok := readPath(res.Metadata, "result", "text").(string); ok {
					return text, nil
				}
			}
		}
	}

	if !e.enableXPathFallback() {
		if err != nil {
			return nil, err
		}
		return nil, fmt.Errorf("提取动作执行失败")
	}

	meta["match_strategy"] = fallbackStrategy(action)
	return e.executeExtractFallback(ctx, action)
}

func (e *ElectronEngine) executeKeyboardAction(ctx context.Context, action models.ScriptAction) error {
	key := strings.TrimSpace(strings.ToLower(action.Key))
	if key == "" {
		return fmt.Errorf("keyboard 动作缺少 key")
	}

	if strings.Contains(key, "+") {
		parts := strings.Split(key, "+")
		if len(parts) >= 2 {
			baseKey := normalizeKey(parts[len(parts)-1])
			mods := make([]string, 0, len(parts)-1)
			for _, p := range parts[:len(parts)-1] {
				mod := normalizeModifier(p)
				if mod != "" {
					mods = append(mods, mod)
				}
			}
			res, err := e.executeTool(ctx, "browser_keyboard", map[string]interface{}{
				"action":    "shortcut",
				"key":       baseKey,
				"modifiers": mods,
			})
			if err != nil {
				return err
			}
			if !res.Success {
				return fmt.Errorf("%s", toolErrorMessage(res))
			}
			return nil
		}
	}

	res, err := e.executeTool(ctx, "browser_keyboard", map[string]interface{}{
		"action": "press",
		"key":    normalizeKey(key),
	})
	if err != nil {
		return err
	}
	if !res.Success {
		return fmt.Errorf("%s", toolErrorMessage(res))
	}
	return nil
}

func (e *ElectronEngine) executeElementFallback(ctx context.Context, action models.ScriptAction) error {
	script := buildElementFallbackScript(action)
	if script == "" {
		return fmt.Errorf("无法为动作 %s 构建 fallback 脚本", action.Type)
	}
	res, err := e.executeTool(ctx, "browser_evaluate", map[string]interface{}{"script": script})
	if err != nil {
		return err
	}
	if !res.Success {
		return fmt.Errorf("%s", toolErrorMessage(res))
	}

	value := extractEvaluateResult(res)
	if result, ok := value.(map[string]interface{}); ok {
		if succeeded, ok := result["ok"].(bool); ok && succeeded {
			return nil
		}
		if errMsg, ok := result["error"].(string); ok && strings.TrimSpace(errMsg) != "" {
			return fmt.Errorf("%s", errMsg)
		}
		return fmt.Errorf("fallback 执行失败")
	}
	if succeeded, ok := value.(bool); ok && succeeded {
		return nil
	}
	return fmt.Errorf("fallback 执行失败")
}

func (e *ElectronEngine) executeExtractFallback(ctx context.Context, action models.ScriptAction) (interface{}, error) {
	script := buildExtractFallbackScript(action)
	if script == "" {
		return nil, fmt.Errorf("无法构建提取 fallback 脚本")
	}
	res, err := e.executeTool(ctx, "browser_evaluate", map[string]interface{}{"script": script})
	if err != nil {
		return nil, err
	}
	if !res.Success {
		return nil, fmt.Errorf("%s", toolErrorMessage(res))
	}
	return extractEvaluateResult(res), nil
}

func (e *ElectronEngine) resolveActionElement(ctx context.Context, action models.ScriptAction) (int, int, string, int64, error) {
	if id, ok := parseElementRef(action); ok {
		return id, 0, "ref", 0, nil
	}

	snapshot, err := e.readSnapshot(ctx)
	if err != nil {
		return 0, 0, "snapshot_error", 0, err
	}
	pageRevision := snapshot.PageRevision

	// 先通过 selector/xpath 在页面上定位，然后读取 data-bret-id。
	if strings.TrimSpace(action.Selector) != "" || strings.TrimSpace(action.XPath) != "" {
		script := fmt.Sprintf(`(() => {
			const selector = %q;
			const xpath = %q;
			const pick = () => {
				if (selector && selector !== 'unknown') {
					try {
						const el = document.querySelector(selector);
						if (el) return el;
					} catch (_) {}
				}
				if (xpath && xpath !== '//*') {
					try {
						const node = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
						if (node && node.nodeType === 1) return node;
					} catch (_) {}
				}
				return null;
			};
			const el = pick();
			if (!el) return { found: false };
			const rawId = el.getAttribute('data-bret-id') || '';
			const parsed = rawId ? Number(rawId) : null;
			return {
				found: true,
				id: Number.isFinite(parsed) ? parsed : null,
				frameId: null,
				tagName: (el.tagName || '').toLowerCase(),
				name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 200)
			};
		})()`, action.Selector, action.XPath)

		result, evalErr := e.executeTool(ctx, "browser_evaluate", map[string]interface{}{"script": script})
		if evalErr == nil && result != nil && result.Success {
			value := extractEvaluateResult(result)
			if m, ok := value.(map[string]interface{}); ok {
				if found, _ := m["found"].(bool); found {
					if parsedID, ok := asInt(m["id"]); ok && parsedID > 0 {
						return parsedID, 0, strategyFromSelectorXPath(action), pageRevision, nil
					}
				}
			}
		}
	}

	// 兜底：根据可访问性语义信息匹配 snapshot 元素。
	candidates := semanticCandidates(action)
	if len(candidates) > 0 {
		// 优先精确匹配
		for _, target := range candidates {
			normalizedTarget := normalizeSemanticText(target)
			if normalizedTarget == "" {
				continue
			}
			for _, el := range snapshot.Elements {
				if !semanticRoleCompatible(action, el) {
					continue
				}
				if normalizeSemanticText(el.Name) == normalizedTarget {
					return el.ID, el.FrameID, "semantic", pageRevision, nil
				}
			}
		}

		// 再做模糊匹配（contains 双向匹配），提高动态页面稳健性
		bestScore := 0
		bestID := 0
		bestFrameID := 0
		for _, el := range snapshot.Elements {
			if !semanticRoleCompatible(action, el) {
				continue
			}
			elName := normalizeSemanticText(el.Name)
			if elName == "" {
				continue
			}
			score := 0
			for _, target := range candidates {
				targetName := normalizeSemanticText(target)
				if targetName == "" {
					continue
				}
				if elName == targetName {
					score = maxInt(score, 100)
					continue
				}
				if strings.Contains(elName, targetName) {
					score = maxInt(score, 80)
					continue
				}
				if len(elName) >= 2 && strings.Contains(targetName, elName) {
					score = maxInt(score, 70)
				}
			}
			if score > bestScore {
				bestScore = score
				bestID = el.ID
				bestFrameID = el.FrameID
			}
		}
		if bestScore > 0 && bestID > 0 {
			return bestID, bestFrameID, "semantic_fuzzy", pageRevision, nil
		}
	}

	return 0, 0, "unresolved", pageRevision, fmt.Errorf("无法定位元素（selector=%q, xpath=%q）", action.Selector, action.XPath)
}

func (e *ElectronEngine) readSnapshot(ctx context.Context) (*electronSnapshot, error) {
	result, err := e.executeTool(ctx, "browser_snapshot", map[string]interface{}{})
	if err != nil {
		return nil, err
	}
	if !result.Success {
		return nil, fmt.Errorf("读取页面快照失败: %s", toolErrorMessage(result))
	}

	value := readPath(result.Metadata, "page")
	if value == nil {
		value = extractEvaluateResult(result)
	}
	if value == nil {
		return nil, fmt.Errorf("快照结果为空")
	}

	bytes, err := json.Marshal(value)
	if err != nil {
		return nil, fmt.Errorf("解析快照失败: %w", err)
	}

	var snapshot electronSnapshot
	if err := json.Unmarshal(bytes, &snapshot); err != nil {
		return nil, fmt.Errorf("解析快照失败: %w", err)
	}
	return &snapshot, nil
}

func (e *ElectronEngine) ensureCallbackReady(ctx context.Context) error {
	_, err := e.executeTool(ctx, "browser_tabs", map[string]interface{}{"action": "list"})
	if err != nil {
		return fmt.Errorf("Electron 工具通道不可用: %w", err)
	}
	return nil
}

func (e *ElectronEngine) executeTool(ctx context.Context, toolName string, args map[string]interface{}) (*electronToolResult, error) {
	if e.tools == nil {
		return nil, fmt.Errorf("Electron 工具桥未初始化")
	}

	var lastErr error
	maxRetry := e.electronRetry()
	for attempt := 0; attempt <= maxRetry; attempt++ {
		callCtx, cancel := context.WithTimeout(ctx, e.toolTimeout())
		raw, err := e.tools.ExecuteTool(callCtx, toolName, args)
		cancel()
		if err != nil {
			lastErr = err
			continue
		}

		parsed, parseErr := parseElectronToolResult(raw)
		if parseErr != nil {
			lastErr = parseErr
			continue
		}
		return parsed, nil
	}

	if lastErr == nil {
		lastErr = fmt.Errorf("工具调用失败")
	}
	return nil, fmt.Errorf("调用工具 %s 失败: %w", toolName, lastErr)
}

func (e *ElectronEngine) getActiveTabID(ctx context.Context) (int, error) {
	res, err := e.executeTool(ctx, "browser_tabs", map[string]interface{}{"action": "list"})
	if err != nil {
		return 0, err
	}
	if !res.Success {
		return 0, fmt.Errorf("%s", toolErrorMessage(res))
	}
	if id, ok := readInt(res.Metadata, "activeTabId"); ok {
		return id, nil
	}
	return 0, nil
}

func (e *ElectronEngine) resolveSwitchTabID(ctx context.Context, value string, tabOrder []int) (int, error) {
	raw := strings.TrimSpace(value)
	if raw == "" {
		return 0, fmt.Errorf("switch_tab 缺少目标 tab")
	}

	idx, err := strconv.Atoi(raw)
	if err != nil {
		return 0, fmt.Errorf("switch_tab 参数无效: %s", value)
	}

	// 优先按录制语义（tab 索引）解析。
	if idx >= 0 && idx < len(tabOrder) {
		if tabOrder[idx] > 0 {
			return tabOrder[idx], nil
		}
	}

	res, err := e.executeTool(ctx, "browser_tabs", map[string]interface{}{"action": "list"})
	if err != nil {
		return 0, err
	}
	if !res.Success {
		return 0, fmt.Errorf("%s", toolErrorMessage(res))
	}

	rawTabs, _ := readPath(res.Metadata, "tabs").([]interface{})
	if len(rawTabs) == 0 {
		return 0, fmt.Errorf("当前没有可用标签页")
	}

	tabIDs := make([]int, 0, len(rawTabs))
	for _, item := range rawTabs {
		if tab, ok := item.(map[string]interface{}); ok {
			if id, ok := asInt(tab["id"]); ok {
				tabIDs = append(tabIDs, id)
			}
		}
	}
	sort.Ints(tabIDs)

	for _, id := range tabIDs {
		if id == idx {
			return id, nil
		}
	}
	if idx >= 0 && idx < len(tabIDs) {
		return tabIDs[idx], nil
	}

	return 0, fmt.Errorf("找不到目标标签页: %s", value)
}

func (e *ElectronEngine) saveExecution(ctx context.Context, execution *models.ScriptExecution) {
	if e.manager.db == nil || execution == nil {
		return
	}
	if err := e.manager.db.SaveScriptExecution(execution); err != nil {
		logger.Warn(ctx, "保存脚本执行记录失败: %v", err)
	}
}

func (e *ElectronEngine) toolTimeout() time.Duration {
	if e.manager != nil && e.manager.config != nil && e.manager.config.Browser != nil && e.manager.config.Browser.ElectronToolTimeoutMS > 0 {
		return time.Duration(e.manager.config.Browser.ElectronToolTimeoutMS) * time.Millisecond
	}
	return 30 * time.Second
}

func (e *ElectronEngine) electronRetry() int {
	if e.manager != nil && e.manager.config != nil && e.manager.config.Browser != nil && e.manager.config.Browser.ElectronRetry > 0 {
		return e.manager.config.Browser.ElectronRetry
	}
	return 1
}

func (e *ElectronEngine) locatorRetryMax() int {
	if e.manager != nil && e.manager.config != nil && e.manager.config.Browser != nil && e.manager.config.Browser.LocatorRetryMax > 0 {
		return e.manager.config.Browser.LocatorRetryMax
	}
	return 2
}

func (e *ElectronEngine) locatorSnapshotRetry() int {
	if e.manager != nil && e.manager.config != nil && e.manager.config.Browser != nil && e.manager.config.Browser.LocatorSnapshotRetry > 0 {
		return e.manager.config.Browser.LocatorSnapshotRetry
	}
	return 1
}

func (e *ElectronEngine) enableXPathFallback() bool {
	if e.manager != nil && e.manager.config != nil && e.manager.config.Browser != nil && e.manager.config.Browser.LocatorEnableXPathFallback != nil {
		return *e.manager.config.Browser.LocatorEnableXPathFallback
	}
	return true
}

func parseElectronToolResult(raw interface{}) (*electronToolResult, error) {
	if raw == nil {
		return nil, fmt.Errorf("工具返回为空")
	}

	bytes, err := json.Marshal(raw)
	if err != nil {
		return nil, fmt.Errorf("解析工具返回失败: %w", err)
	}

	var result electronToolResult
	if err := json.Unmarshal(bytes, &result); err != nil {
		return nil, fmt.Errorf("解析工具返回失败: %w", err)
	}

	if !result.Success && result.Error == nil {
		// 部分工具可能返回非标准错误结构，兜底为统一错误。
		result.Error = &electronToolError{Message: "工具执行失败"}
	}

	return &result, nil
}

func toolErrorMessage(result *electronToolResult) string {
	if result == nil {
		return "工具执行失败"
	}
	if result.Error != nil {
		if strings.TrimSpace(result.Error.Message) != "" {
			return result.Error.Message
		}
		if strings.TrimSpace(result.Error.Type) != "" {
			return result.Error.Type
		}
	}
	if strings.TrimSpace(result.ExtractedContent) != "" {
		return result.ExtractedContent
	}
	return "工具执行失败"
}

func extractEvaluateResult(result *electronToolResult) interface{} {
	if result == nil {
		return nil
	}
	if result.Metadata != nil {
		if value, ok := result.Metadata["result"]; ok {
			return value
		}
	}
	text := strings.TrimSpace(result.ExtractedContent)
	if text == "" {
		return nil
	}
	var decoded interface{}
	if err := json.Unmarshal([]byte(text), &decoded); err == nil {
		return decoded
	}
	return text
}

func readPath(m map[string]interface{}, keys ...string) interface{} {
	if m == nil {
		return nil
	}
	var current interface{} = m
	for _, key := range keys {
		obj, ok := current.(map[string]interface{})
		if !ok {
			return nil
		}
		current = obj[key]
	}
	return current
}

func readInt(m map[string]interface{}, keys ...string) (int, bool) {
	return asInt(readPath(m, keys...))
}

func asInt(value interface{}) (int, bool) {
	switch v := value.(type) {
	case int:
		return v, true
	case int32:
		return int(v), true
	case int64:
		return int(v), true
	case float64:
		return int(v), true
	case json.Number:
		i, err := v.Int64()
		if err == nil {
			return int(i), true
		}
	case string:
		i, err := strconv.Atoi(strings.TrimSpace(v))
		if err == nil {
			return i, true
		}
	}
	return 0, false
}

func parseElementRef(action models.ScriptAction) (int, bool) {
	if action.Attrs == nil {
		return 0, false
	}
	candidates := []string{"element_ref", "ref", "id"}
	for _, key := range candidates {
		v := strings.TrimSpace(action.Attrs[key])
		if v == "" {
			continue
		}
		v = strings.TrimPrefix(strings.ToLower(v), "@e")
		if id, err := strconv.Atoi(v); err == nil && id > 0 {
			return id, true
		}
	}
	return 0, false
}

func strategyFromSelectorXPath(action models.ScriptAction) string {
	selector := strings.TrimSpace(action.Selector)
	xpath := strings.TrimSpace(action.XPath)
	if selector != "" && selector != "unknown" {
		return "selector"
	}
	if xpath != "" && xpath != "//*" {
		return "xpath"
	}
	return "unknown"
}

func fallbackStrategy(action models.ScriptAction) string {
	if strings.TrimSpace(action.Selector) != "" && strings.TrimSpace(action.Selector) != "unknown" {
		return "fallback_selector"
	}
	if strings.TrimSpace(action.XPath) != "" && strings.TrimSpace(action.XPath) != "//*" {
		return "fallback_xpath"
	}
	return "fallback_evaluate"
}

func buildElementFallbackScript(action models.ScriptAction) string {
	selector := strings.TrimSpace(action.Selector)
	xpath := strings.TrimSpace(action.XPath)
	value := action.Value
	label := action.Text
	roleHint := ""
	if action.Accessibility != nil {
		roleHint = strings.TrimSpace(strings.ToLower(action.Accessibility.Role))
	}
	semanticHintsJSON := toJSONLiteral(semanticCandidates(action))
	actionType := strings.TrimSpace(strings.ToLower(action.Type))

	return fmt.Sprintf(`(() => {
		const selector = %q;
		const xpath = %q;
		const value = %q;
		const label = %q;
		const actionType = %q;
		const roleHint = %q;
		const pointX = %d;
		const pointY = %d;
		const semanticHints = %s;

		const normalize = (text) => (text || '').replace(/\s+/g, ' ').trim().toLowerCase();
		const isVisible = (el) => {
			if (!el || !el.isConnected) return false;
			const style = window.getComputedStyle(el);
			if (style.display === 'none') return false;
			if (style.visibility === 'hidden') return false;
			if (parseFloat(style.opacity || '1') <= 0.01) return false;
			const rect = el.getBoundingClientRect();
			return rect.width >= 2 && rect.height >= 2;
		};
		const readLabelFor = (el) => {
			if (!el || !el.id) return '';
			try {
				if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
					const linked = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
					if (linked) return linked.textContent || '';
				}
			} catch (_) {}
			const labels = document.querySelectorAll('label');
			for (let i = 0; i < labels.length; i += 1) {
				if (labels[i].htmlFor === el.id) {
					return labels[i].textContent || '';
				}
			}
			return '';
		};
		const collectNames = (el) => {
			if (!el) return [];
			const names = [];
			const attrs = ['aria-label', 'placeholder', 'title', 'name', 'id'];
			for (const attr of attrs) {
				const v = el.getAttribute ? (el.getAttribute(attr) || '') : '';
				if (v) names.push(v);
			}
			const labelText = readLabelFor(el);
			if (labelText) names.push(labelText);
			const text = (el.textContent || '').trim();
			if (text) names.push(text);
			return names;
		};
		const rolePass = (el) => {
			if (!roleHint || roleHint === 'generic') return true;
			const role = (el.getAttribute && el.getAttribute('role') || '').toLowerCase();
			const tag = (el.tagName || '').toLowerCase();
			if (roleHint === 'textbox' || roleHint === 'searchbox') {
				return role === 'textbox' || tag === 'input' || tag === 'textarea' || el.isContentEditable;
			}
			if (roleHint === 'button') {
				return role === 'button' || tag === 'button' || tag === 'a';
			}
			if (roleHint === 'combobox' || roleHint === 'listbox') {
				return role === 'combobox' || role === 'listbox' || tag === 'select';
			}
			return role === roleHint;
		};
		const pickBySelector = () => {
			if (selector && selector !== 'unknown') {
				try {
					const el = document.querySelector(selector);
					if (el) return el;
				} catch (_) {}
			}
			if (xpath && xpath !== '//*') {
				try {
					const node = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
					if (node && node.nodeType === 1) return node;
				} catch (_) {}
			}
			return null;
		};
		const semanticNodes = () => {
			if (actionType === 'input') {
				return Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea, select, [role="textbox"], [contenteditable="true"]'));
			}
			if (actionType === 'select') {
				return Array.from(document.querySelectorAll('select, [role="combobox"], [role="listbox"]'));
			}
			return Array.from(document.querySelectorAll('button, a, [role="button"], [onclick], [tabindex], li, span, div'));
		};
		const pickBySemantic = () => {
			const normalizedHints = Array.isArray(semanticHints) ? semanticHints.map((v) => normalize(String(v))).filter(Boolean) : [];
			if (!normalizedHints.length) return null;
			let best = null;
			let bestScore = 0;
			const nodes = semanticNodes();
			for (const node of nodes) {
				if (!(node instanceof HTMLElement)) continue;
				if (!isVisible(node)) continue;
				if (!rolePass(node)) continue;
				const names = collectNames(node).map((v) => normalize(v)).filter(Boolean);
				let score = 0;
				for (const hint of normalizedHints) {
					for (const name of names) {
						if (name === hint) {
							score = Math.max(score, 100);
						} else if (name.includes(hint)) {
							score = Math.max(score, 80);
						} else if (name.length >= 2 && hint.includes(name)) {
							score = Math.max(score, 70);
						}
					}
				}
				const tag = (node.tagName || '').toLowerCase();
				if (score > 0 && actionType === 'click' && (tag === 'button' || tag === 'a')) {
					score += 5;
				}
				if (score > bestScore) {
					best = node;
					bestScore = score;
				}
			}
			return bestScore > 0 ? best : null;
		};
		const pickByPoint = () => {
			if (actionType !== 'click') return null;
			if (!(pointX >= 0 && pointY >= 0)) return null;
			let target = null;
			try {
				target = document.elementFromPoint(pointX, pointY);
			} catch (_) {
				target = null;
			}
			if (!target) return null;
			if (target.closest) {
				return target.closest('button, a, [role="button"], [onclick], [tabindex], li, span, div') || target;
			}
			return target;
		};

		try {
			let el = pickBySelector();
			if (!el) el = pickBySemantic();
			if (!el) el = pickByPoint();
			if (!el) return { ok: false, error: 'fallback element not found' };

			if (typeof el.scrollIntoView === 'function') {
				el.scrollIntoView({ block: 'center', inline: 'center' });
			}

			if (actionType === 'click') {
				const clickable = (el.closest && el.closest('button, a, [role="button"], [onclick], [tabindex], li, span, div')) || el;
				const eventOpts = { bubbles: true, cancelable: true, view: window };
				clickable.dispatchEvent(new MouseEvent('mouseover', eventOpts));
				clickable.dispatchEvent(new MouseEvent('mousedown', eventOpts));
				clickable.dispatchEvent(new MouseEvent('mouseup', eventOpts));
				if (typeof clickable.click === 'function') clickable.click();
				return { ok: true };
			}

			if (actionType === 'input') {
				const tag = (el.tagName || '').toLowerCase();
				const readonly = el.getAttribute && (el.getAttribute('readonly') !== null || el.getAttribute('aria-readonly') === 'true');
				const disabled = el.getAttribute && (el.getAttribute('disabled') !== null || el.getAttribute('aria-disabled') === 'true');
				if (readonly) return { ok: false, error: 'input target is readonly' };
				if (disabled) return { ok: false, error: 'input target is disabled' };
				if (el.isContentEditable) {
					el.textContent = value;
				} else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
					el.value = value;
				} else {
					el.textContent = value;
				}
				el.dispatchEvent(new Event('input', { bubbles: true }));
				el.dispatchEvent(new Event('change', { bubbles: true }));
				if (typeof el.blur === 'function') el.blur();
				return { ok: true };
			}

			if (actionType === 'select') {
				const tag = (el.tagName || '').toLowerCase();
				if (tag !== 'select' || !el.options) {
					return { ok: false, error: 'fallback select target is invalid' };
				}
				let target = null;
				if (value) target = Array.from(el.options).find((opt) => opt.value === value);
				if (!target && label) target = Array.from(el.options).find((opt) => (opt.label || opt.textContent || '').trim() === label);
				if (!target) return { ok: false, error: 'fallback select option not found' };
				el.value = target.value;
				target.selected = true;
				el.dispatchEvent(new Event('input', { bubbles: true }));
				el.dispatchEvent(new Event('change', { bubbles: true }));
				return { ok: true };
			}

			return { ok: false, error: 'unsupported fallback action' };
		} catch (err) {
			return { ok: false, error: (err && err.message) ? err.message : String(err) };
		}
	})()`,
		selector,
		xpath,
		value,
		label,
		actionType,
		roleHint,
		action.X,
		action.Y,
		semanticHintsJSON,
	)
}

func semanticCandidates(action models.ScriptAction) []string {
	values := make([]string, 0, 8)
	appendCandidate := func(v string) {
		cleaned := strings.TrimSpace(v)
		if cleaned == "" {
			return
		}
		for _, existing := range values {
			if strings.EqualFold(existing, cleaned) {
				return
			}
		}
		values = append(values, cleaned)
	}

	appendCandidate(action.Text)
	if action.Accessibility != nil {
		appendCandidate(action.Accessibility.Name)
	}
	if action.Intent != nil {
		appendCandidate(action.Intent.Object)
	}
	if action.Context != nil {
		for _, nearby := range action.Context.NearbyText {
			appendCandidate(nearby)
			if len(values) >= 8 {
				break
			}
		}
	}
	return values
}

func semanticRoleCompatible(action models.ScriptAction, el electronSnapshotElement) bool {
	if action.Accessibility == nil {
		return true
	}
	roleHint := strings.TrimSpace(strings.ToLower(action.Accessibility.Role))
	if roleHint == "" || roleHint == "generic" {
		return true
	}

	elRole := strings.TrimSpace(strings.ToLower(el.Role))
	elTag := strings.TrimSpace(strings.ToLower(el.TagName))
	switch roleHint {
	case "textbox", "searchbox":
		return elRole == "textbox" || elRole == "searchbox" || elTag == "input" || elTag == "textarea"
	case "button":
		return elRole == "button" || elTag == "button" || elTag == "a"
	case "combobox", "listbox":
		return elRole == "combobox" || elRole == "listbox" || elTag == "select"
	default:
		return elRole == roleHint
	}
}

func normalizeSemanticText(v string) string {
	parts := strings.Fields(strings.ToLower(v))
	return strings.Join(parts, "")
}

func maxInt(a, b int) int {
	if a >= b {
		return a
	}
	return b
}

func toJSONLiteral(value interface{}) string {
	bytes, err := json.Marshal(value)
	if err != nil {
		return "null"
	}
	return string(bytes)
}

func buildExtractFallbackScript(action models.ScriptAction) string {
	selector := strings.TrimSpace(action.Selector)
	xpath := strings.TrimSpace(action.XPath)
	attributeName := strings.TrimSpace(action.AttributeName)
	common := fmt.Sprintf(`
		const selector = %q;
		const xpath = %q;
		const pick = () => {
			if (selector && selector !== 'unknown') {
				try {
					const el = document.querySelector(selector);
					if (el) return el;
				} catch (_) {}
			}
			if (xpath && xpath !== '//*') {
				try {
					const node = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
					if (node && node.nodeType === 1) return node;
				} catch (_) {}
			}
			return null;
		};
		const el = pick();
		if (!el) throw new Error('fallback extract element not found');`, selector, xpath)

	switch action.Type {
	case "extract_text":
		return fmt.Sprintf(`(() => { %s return (el.innerText || el.textContent || '').trim(); })()`, common)
	case "extract_html":
		return fmt.Sprintf(`(() => { %s return el.outerHTML || el.innerHTML || ''; })()`, common)
	case "extract_attribute":
		return fmt.Sprintf(`(() => { %s return el.getAttribute(%q); })()`, common, attributeName)
	default:
		return ""
	}
}

func normalizeModifier(mod string) string {
	switch strings.TrimSpace(strings.ToLower(mod)) {
	case "ctrl", "control":
		return "control"
	case "cmd", "command", "meta":
		return "command"
	case "alt", "option":
		return "alt"
	case "shift":
		return "shift"
	default:
		return ""
	}
}

func normalizeKey(key string) string {
	switch strings.TrimSpace(strings.ToLower(key)) {
	case "enter", "return":
		return "Enter"
	case "tab":
		return "Tab"
	case "backspace":
		return "Backspace"
	case "delete":
		return "Delete"
	case "escape", "esc":
		return "Escape"
	case "space":
		return "Space"
	default:
		if len(key) == 1 {
			return strings.ToUpper(key)
		}
		return key
	}
}

func evaluateActionCondition(condition *models.ActionCondition, variables map[string]string) (bool, error) {
	if condition == nil {
		return true, nil
	}
	varName := condition.Variable
	operator := strings.TrimSpace(strings.ToLower(condition.Operator))
	expectedValue := condition.Value

	if operator == "exists" {
		_, exists := variables[varName]
		return exists, nil
	}
	if operator == "not_exists" {
		_, exists := variables[varName]
		return !exists, nil
	}

	actualValue, exists := variables[varName]
	if !exists {
		return false, fmt.Errorf("变量不存在: %s", varName)
	}

	switch operator {
	case "=", "==":
		return actualValue == expectedValue, nil
	case "!=":
		return actualValue != expectedValue, nil
	case ">", "<", ">=", "<=":
		return compareValues(actualValue, expectedValue, operator)
	case "in":
		for _, item := range strings.Split(expectedValue, ",") {
			if strings.TrimSpace(item) == actualValue {
				return true, nil
			}
		}
		return false, nil
	case "not_in":
		for _, item := range strings.Split(expectedValue, ",") {
			if strings.TrimSpace(item) == actualValue {
				return false, nil
			}
		}
		return true, nil
	case "contains":
		return strings.Contains(actualValue, expectedValue), nil
	case "not_contains":
		return !strings.Contains(actualValue, expectedValue), nil
	default:
		return false, fmt.Errorf("不支持的条件操作符: %s", condition.Operator)
	}
}

func compareValues(actual, expected, operator string) (bool, error) {
	actualNum, errA := strconv.ParseFloat(strings.TrimSpace(actual), 64)
	expectedNum, errB := strconv.ParseFloat(strings.TrimSpace(expected), 64)
	if errA == nil && errB == nil {
		switch operator {
		case ">":
			return actualNum > expectedNum, nil
		case "<":
			return actualNum < expectedNum, nil
		case ">=":
			return actualNum >= expectedNum, nil
		case "<=":
			return actualNum <= expectedNum, nil
		}
	}

	switch operator {
	case ">":
		return actual > expected, nil
	case "<":
		return actual < expected, nil
	case ">=":
		return actual >= expected, nil
	case "<=":
		return actual <= expected, nil
	}
	return false, fmt.Errorf("不支持的比较操作符: %s", operator)
}
