package bridge

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
	sdktools "github.com/Ingenimax/agent-sdk-go/pkg/tools"
	localtools "litevar/bret-browser/backend/agent/tools"
)

// BretBrowserTools registers Electron-executed tools.
type BretBrowserTools struct {
	registry *CallbackRegistry
}

func NewBretBrowserTools(registry *CallbackRegistry) *BretBrowserTools {
	return &BretBrowserTools{registry: registry}
}

func (b *BretBrowserTools) RegisterTools(registry *sdktools.Registry) error {
	if registry == nil {
		return fmt.Errorf("tool registry is nil")
	}

	toolDefs := []struct {
		name string
		desc string
	}{
		{"browser_snapshot", "Inspect the current page and return a semantic snapshot with stable element IDs. Use this before clicking, typing, selecting, dragging, waiting on specific elements, or extracting structured page content."},
		{"browser_element_action", "Act on a specific page element by ID for click, input, select, focus, blur, hover, or scrollIntoView. Prefer IDs returned by browser_snapshot instead of guessing selectors."},
		{"browser_navigate", "Open a URL or move through browser history. Use this for page transitions, refreshes, or opening a known destination in the current tab or a new tab."},
		{"browser_tabs", "List, create, switch, or close tabs when the task spans multiple pages. Use this to manage browsing context explicitly instead of assuming the active tab."},
		{"browser_keyboard", "Type text or send key presses and shortcuts to the active page. Use this when keyboard input is required and no specific element action is a better fit."},
		{"browser_page_action", "Perform page-level scroll or wait operations when no element-specific action is needed. Prefer browser_wait_for for waiting on a known element or text."},
		{"browser_visual_action", "Highlight elements or show visual cursor guidance for presentation and debugging. Use this for visual feedback, not as a substitute for real interactions."},
		{"browser_take_screenshot", "Capture a screenshot of the whole page or a specific region. Use this for visual verification, reporting, or debugging layout issues."},
		{"browser_get_page_info", "Return high-level metadata about the current page. Use this to confirm URL, title, and other page state before or after important actions."},
		{"browser_evaluate", "Run custom JavaScript in the page as an advanced fallback. Prefer standard browser tools first; use this only when normal navigation, element actions, extraction, and waits cannot complete the task."},
		{"browser_drag", "Drag from one element ID to another. Use IDs from browser_snapshot and reserve this for true drag-and-drop interactions."},
		{"browser_file_upload", "Upload one or more local files through a file input element identified by ID. Use after locating the target input from browser_snapshot."},
		{"browser_fill_form", "Fill multiple form fields in one call using known element IDs. Use this for structured form completion after the page has been inspected."},
		{"browser_extract", "Extract structured data from the current page or a specific element. Use this after navigation or inspection when the goal is to read page content rather than interact with it."},
		{"browser_wait_for", "Wait for a specific element ID or text to appear. Use this after navigation or interactions when the page needs time to update."},
		{"browser_resize", "Resize the browser window to a target viewport. Use this before layout-sensitive tasks or screenshots."},
		{"browser_close", "Close the current page or tab when it is no longer needed."},
		{"browser_handle_dialog", "Accept or dismiss browser dialogs such as alert, confirm, or prompt. Use only when a dialog is blocking progress."},
		{"browser_console_messages", "Read recent console messages for debugging page behavior. Use this when troubleshooting JavaScript or page runtime issues."},
		{"browser_network_requests", "Inspect recent network requests for debugging or verification. Use this for API troubleshooting, request auditing, or checking page activity."},
		{"browser_download_records", "Inspect recent download records. Use this to confirm whether a file download succeeded and where it was saved."},
		{"browser_script_run", "Run a recorded browser script for repeatable workflows. Use this when an existing script already matches the task better than step-by-step manual tool calls."},
		{"browser_script_list", "List recorded browser scripts that are available for reuse."},
		{"browser_script_get", "Fetch the details of a recorded browser script by ID."},
		{"browser_script_upsert", "Create or update a recorded browser script for future reuse."},
		{"browser_script_delete", "Delete a recorded browser script by ID."},
		{"browser_script_import", "Import a browser script from a local file path."},
	}

	for _, toolDef := range toolDefs {
		tool := NewElectronTool(toolDef.name, toolDef.desc, b.callElectron)
		registry.Register(localtools.WrapTool(tool))
	}

	return nil
}

type ElectronTool struct {
	name        string
	description string
	caller      func(context.Context, string, map[string]interface{}) (interface{}, error)
}

func NewElectronTool(name, desc string, caller func(context.Context, string, map[string]interface{}) (interface{}, error)) interfaces.Tool {
	return &ElectronTool{name: name, description: desc, caller: caller}
}

func (t *ElectronTool) Name() string        { return t.name }
func (t *ElectronTool) Description() string { return t.description }

// InputSchema 返回工具的完整 JSON Schema（符合 MCP 标准）
func (t *ElectronTool) InputSchema() map[string]interface{} {
	return getToolInputSchema(t.name)
}

func (t *ElectronTool) Parameters() map[string]interfaces.ParameterSpec {
	paramSpecs := map[string]map[string]interfaces.ParameterSpec{
		"browser_snapshot": {},
		"browser_element_action": {
			"action":  {Type: "string", Description: "操作类型：click/input/select/focus/blur/hover/scrollIntoView", Required: true, Enum: []interface{}{"click", "input", "select", "focus", "blur", "hover", "scrollIntoView"}},
			"id":      {Type: "string", Description: "元素ID（从页面快照获取）", Required: true},
			"value":   {Type: "string", Description: "输入值（action=input/select时需要）", Required: false},
			"label":   {Type: "string", Description: "选项文本（action=select时可用）", Required: false},
			"clear":   {Type: "boolean", Description: "输入前是否清空", Required: false},
			"align":   {Type: "string", Description: "滚动对齐方式：start/center/end/nearest", Required: false, Enum: []interface{}{"start", "center", "end", "nearest"}},
			"frameId": {Type: "number", Description: "iframe ID", Required: false},
		},
		"browser_navigate": {
			"action": {Type: "string", Description: "导航动作：to/back/forward/refresh", Required: true, Enum: []interface{}{"to", "back", "forward", "refresh"}},
			"url":    {Type: "string", Description: "目标URL（action=to时必填）", Required: false},
			"newTab": {Type: "boolean", Description: "是否新标签打开", Required: false},
		},
		"browser_tabs": {
			"action": {Type: "string", Description: "标签页操作：list/switch/close/new", Required: true, Enum: []interface{}{"list", "switch", "close", "new"}},
			"id":     {Type: "string", Description: "标签页ID（action=switch/close时需要）", Required: false},
			"url":    {Type: "string", Description: "新标签页URL（action=new时可选）", Required: false},
		},
		"browser_keyboard": {
			"action":    {Type: "string", Description: "键盘操作：type/press/shortcut", Required: true, Enum: []interface{}{"type", "press", "shortcut"}},
			"text":      {Type: "string", Description: "输入文本（action=type时需要）", Required: false},
			"key":       {Type: "string", Description: "按键名称（action=press时需要）", Required: false},
			"modifiers": {Type: "array", Description: "修饰键数组（action=shortcut时需要）", Required: false},
		},
		"browser_page_action": {
			"action":    {Type: "string", Description: "页面操作：scroll/wait", Required: true, Enum: []interface{}{"scroll", "wait"}},
			"direction": {Type: "string", Description: "滚动方向：up/down/left/right", Required: false, Enum: []interface{}{"up", "down", "left", "right"}},
			"amount":    {Type: "number", Description: "滚动距离", Required: false},
			"x":         {Type: "number", Description: "滚动到的X坐标", Required: false},
			"y":         {Type: "number", Description: "滚动到的Y坐标", Required: false},
			"ms":        {Type: "number", Description: "等待时长（毫秒）", Required: false},
		},
		"browser_visual_action": {
			"action":     {Type: "string", Description: "视觉操作：highlight/clear/ghostCursor", Required: true, Enum: []interface{}{"highlight", "clear", "ghostCursor"}},
			"targets":    {Type: "array", Description: "高亮目标数组（元素id、frameId、label、color）", Required: false},
			"durationMs": {Type: "number", Description: "持续时长（毫秒）", Required: false},
			"hoverMs":    {Type: "number", Description: "hover时长（毫秒）", Required: false},
		},
		"browser_take_screenshot": {
			"rect": {Type: "object", Description: "截图区域 {x,y,width,height}", Required: false},
		},
		"browser_get_page_info": {},
		"browser_script_list":   {},
		"browser_script_get":    {"id": {Type: "string", Description: "脚本ID", Required: true}},
		"browser_script_upsert": {
			"id":          {Type: "string", Description: "脚本ID（更新时需要）", Required: false},
			"name":        {Type: "string", Description: "脚本名称", Required: true},
			"script":      {Type: "string", Description: "脚本代码", Required: true},
			"description": {Type: "string", Description: "脚本描述", Required: false},
			"tags":        {Type: "array", Description: "脚本标签", Required: false},
		},
		"browser_script_delete": {"id": {Type: "string", Description: "脚本ID", Required: true}},
		"browser_script_import": {"path": {Type: "string", Description: "脚本文件路径", Required: true}},
		"browser_drag": {
			"fromId":  {Type: "string", Description: "源元素ID（从页面快照获取）", Required: true},
			"toId":    {Type: "string", Description: "目标元素ID（从页面快照获取）", Required: true},
			"steps":   {Type: "number", Description: "拖拽步骤数（默认12，最大50）", Required: false},
			"holdMs":  {Type: "number", Description: "拖拽前按住时长（毫秒，默认120）", Required: false},
			"frameId": {Type: "number", Description: "iframe ID", Required: false},
		},
		"browser_file_upload": {
			"id":        {Type: "string", Description: "文件输入框元素ID", Required: true},
			"filePaths": {Type: "array", Description: "要上传的文件路径列表", Required: true},
			"frameId":   {Type: "number", Description: "iframe ID", Required: false},
		},
		"browser_fill_form": {
			"fields": {Type: "array", Description: "表单字段数组（每项需含 id/action/value/label/clear/frameId）", Required: true},
		},
		"browser_extract": {
			"script":  {Type: "string", Description: "提取数据的JavaScript脚本", Required: false},
			"id":      {Type: "string", Description: "元素ID", Required: false},
			"frameId": {Type: "number", Description: "iframe ID", Required: false},
		},
		"browser_wait_for": {
			"id":         {Type: "string", Description: "要等待的元素ID", Required: false},
			"text":       {Type: "string", Description: "要等待的文本内容", Required: false},
			"timeoutMs":  {Type: "number", Description: "超时时间（毫秒）", Required: false},
			"intervalMs": {Type: "number", Description: "轮询间隔（毫秒）", Required: false},
			"frameId":    {Type: "number", Description: "iframe ID", Required: false},
		},
		"browser_evaluate": {
			"script":   {Type: "string", Description: "要执行的JavaScript代码", Required: false},
			"scriptId": {Type: "string", Description: "脚本库中的脚本ID（与script二选一）", Required: false},
		},
		"browser_resize": {
			"width":  {Type: "number", Description: "窗口宽度（像素）", Required: true},
			"height": {Type: "number", Description: "窗口高度（像素）", Required: true},
		},
		"browser_close": {},
		"browser_handle_dialog": {
			"action":     {Type: "string", Description: "对话框操作：accept/dismiss", Required: false, Enum: []interface{}{"accept", "dismiss"}},
			"promptText": {Type: "string", Description: "输入文本（对于prompt对话框）", Required: false},
		},
		"browser_console_messages": {
			"limit": {Type: "number", Description: "返回的最大消息数", Required: false},
		},
		"browser_network_requests": {
			"limit": {Type: "number", Description: "返回的最大请求数", Required: false},
		},
		"browser_download_records": {
			"limit": {Type: "number", Description: "返回的最大下载记录数", Required: false},
		},
		"browser_script_run": {
			"scriptId":   {Type: "string", Description: "脚本ID", Required: false},
			"scriptName": {Type: "string", Description: "脚本名称", Required: false},
			"startUrl":   {Type: "string", Description: "脚本起始URL", Required: false},
			"actions":    {Type: "array", Description: "脚本动作数组", Required: true},
			"variables":  {Type: "object", Description: "脚本变量", Required: false},
			"options":    {Type: "object", Description: "执行选项", Required: false},
		},
	}
	if specs, ok := paramSpecs[t.name]; ok {
		return specs
	}
	return map[string]interfaces.ParameterSpec{}
}

func (t *ElectronTool) Execute(ctx context.Context, input string) (string, error) {
	inputPreview := input
	if len(inputPreview) > 800 {
		inputPreview = inputPreview[:800] + "..."
	}
	log.Printf("[工具日志] backend Execute name=%s input=%s", t.name, inputPreview)

	args := map[string]interface{}{}
	if strings.TrimSpace(input) != "" {
		if err := json.Unmarshal([]byte(input), &args); err != nil {
			return "", fmt.Errorf("解析参数失败: %w", err)
		}
	}

	log.Printf("[工具日志] backend Execute parsed name=%s args=%v", t.name, args)

	// instructions 仅用于 UI 展示，发送给 Electron 前移除
	delete(args, "instructions")

	result, err := t.caller(ctx, t.name, args)
	if err != nil {
		return "", err
	}

	encoded, err := json.Marshal(result)
	if err != nil {
		return "", fmt.Errorf("序列化结果失败: %w", err)
	}
	return string(encoded), nil
}

func (t *ElectronTool) Run(ctx context.Context, input string) (string, error) {
	return t.Execute(ctx, input)
}

func (b *BretBrowserTools) ExecuteTool(ctx context.Context, toolName string, args map[string]interface{}) (interface{}, error) {
	return b.callElectron(ctx, toolName, args)
}

func (b *BretBrowserTools) callElectron(ctx context.Context, toolName string, args map[string]interface{}) (interface{}, error) {
	if b.registry == nil {
		return nil, fmt.Errorf("回调注册表未初始化")
	}

	callback, ok := b.registry.Get()
	if !ok || callback.URL == "" {
		return nil, fmt.Errorf("未找到可用的回调地址")
	}

	payload := map[string]interface{}{
		"name": toolName,
		"args": args,
	}
	log.Printf("[工具日志] backend callElectron name=%s args=%v", toolName, args)
	data, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("marshal payload: %w", err)
	}

	endpoint := strings.TrimRight(callback.URL, "/") + "/api/v1/tools/execute"
	req, err := http.NewRequestWithContext(ctx, "POST", endpoint, bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if callback.Token != "" {
		req.Header.Set("Authorization", "Bearer "+callback.Token)
	}

	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("send request: %w", err)
	}
	defer resp.Body.Close()

	var result map[string]interface{}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, fmt.Errorf("decode response: %w", err)
	}

	if resp.StatusCode >= 400 {
		if errMsg, ok := result["error"]; ok {
			return nil, fmt.Errorf("electron error: %v", errMsg)
		}
		return nil, fmt.Errorf("electron error: status %d", resp.StatusCode)
	}

	if errMsg, ok := result["error"]; ok {
		return nil, fmt.Errorf("electron error: %v", errMsg)
	}

	if success, ok := result["success"].(bool); ok && !success {
		return nil, fmt.Errorf("electron error: unknown failure")
	}

	if data, ok := result["data"]; ok {
		return data, nil
	}
	return result, nil
}

// getToolInputSchema 返回工具的完整 JSON Schema
func getToolInputSchema(toolName string) map[string]interface{} {
	schemas := map[string]map[string]interface{}{
		"browser_snapshot": {
			"type":       "object",
			"properties": map[string]interface{}{},
		},
		"browser_element_action": {
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{
					"type":        "string",
					"description": "操作类型：click/input/select/focus/blur/hover/scrollIntoView",
					"enum":        []string{"click", "input", "select", "focus", "blur", "hover", "scrollIntoView"},
				},
				"id": map[string]interface{}{
					"type":        "string",
					"description": "元素ID（从页面快照获取）",
				},
				"value": map[string]interface{}{
					"type":        "string",
					"description": "输入值（action=input或select时需要）",
				},
				"label": map[string]interface{}{
					"type":        "string",
					"description": "选项文本（action=select时可用）",
				},
				"clear": map[string]interface{}{
					"type":        "boolean",
					"description": "输入前是否清空",
				},
				"align": map[string]interface{}{
					"type":        "string",
					"description": "滚动对齐方式：start/center/end/nearest",
					"enum":        []string{"start", "center", "end", "nearest"},
				},
				"frameId": map[string]interface{}{
					"type":        "number",
					"description": "iframe ID",
				},
			},
			"required": []string{"action", "id"},
		},
		"browser_navigate": {
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{
					"type":        "string",
					"description": "导航动作：to（打开URL）、back（后退）、forward（前进）、refresh（刷新）",
					"enum":        []string{"to", "back", "forward", "refresh"},
				},
				"url": map[string]interface{}{
					"type":        "string",
					"description": "目标URL（action=to时必填）",
				},
				"newTab": map[string]interface{}{
					"type":        "boolean",
					"description": "是否在新标签页打开",
					"default":     false,
				},
			},
			"required": []string{"action"},
		},
		"browser_tabs": {
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{
					"type":        "string",
					"description": "标签页操作：list（列出）、switch（切换）、close（关闭）、new（新建）",
					"enum":        []string{"list", "switch", "close", "new"},
				},
				"id": map[string]interface{}{
					"type":        "string",
					"description": "标签页ID（action=switch或close时需要）",
				},
				"url": map[string]interface{}{
					"type":        "string",
					"description": "新标签页URL（action=new时可选）",
				},
			},
			"required": []string{"action"},
		},
		"browser_keyboard": {
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{
					"type":        "string",
					"description": "键盘操作：type（输入文本）、press（按键）、shortcut（组合键）",
					"enum":        []string{"type", "press", "shortcut"},
				},
				"text": map[string]interface{}{
					"type":        "string",
					"description": "要输入的文本（action=type时需要）",
				},
				"key": map[string]interface{}{
					"type":        "string",
					"description": "按键名称，如Enter、Tab、Escape等（action=press时需要）",
				},
				"modifiers": map[string]interface{}{
					"type":        "array",
					"description": "修饰键数组，如['Control', 'Shift']（action=shortcut时需要）",
					"items": map[string]interface{}{
						"type": "string",
					},
				},
			},
			"required": []string{"action"},
		},
		"browser_page_action": {
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{
					"type":        "string",
					"description": "页面操作：scroll（滚动）、wait（等待）",
					"enum":        []string{"scroll", "wait"},
				},
				"direction": map[string]interface{}{
					"type":        "string",
					"description": "滚动方向：up、down、left、right（action=scroll时需要）",
					"enum":        []string{"up", "down", "left", "right"},
				},
				"amount": map[string]interface{}{
					"type":        "number",
					"description": "滚动距离（action=scroll时可选）",
				},
				"x": map[string]interface{}{
					"type":        "number",
					"description": "滚动到的X坐标（action=scroll时可选）",
				},
				"y": map[string]interface{}{
					"type":        "number",
					"description": "滚动到的Y坐标（action=scroll时可选）",
				},
				"ms": map[string]interface{}{
					"type":        "number",
					"description": "等待时长（毫秒）（action=wait时需要）",
				},
			},
			"required": []string{"action"},
		},
		"browser_visual_action": {
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{
					"type":        "string",
					"description": "视觉操作：highlight/clear/ghostCursor",
					"enum":        []string{"highlight", "clear", "ghostCursor"},
				},
				"targets": map[string]interface{}{
					"type":        "array",
					"description": "高亮目标数组（元素id、frameId、label、color）",
					"items": map[string]interface{}{
						"type": "object",
						"properties": map[string]interface{}{
							"id":      map[string]interface{}{"type": "number"},
							"frameId": map[string]interface{}{"type": "number"},
							"label":   map[string]interface{}{"type": "string"},
							"color":   map[string]interface{}{"type": "string"},
						},
					},
				},
				"durationMs": map[string]interface{}{
					"type":        "number",
					"description": "持续时长（毫秒）",
				},
				"hoverMs": map[string]interface{}{
					"type":        "number",
					"description": "hover时长（毫秒）",
				},
			},
			"required": []string{"action"},
		},
		"browser_take_screenshot": {
			"type": "object",
			"properties": map[string]interface{}{
				"rect": map[string]interface{}{
					"type":        "object",
					"description": "截图区域 {x,y,width,height}",
				},
			},
		},
		"browser_get_page_info": {
			"type":       "object",
			"properties": map[string]interface{}{},
		},
		"browser_script_list": {
			"type":       "object",
			"properties": map[string]interface{}{},
		},
		"browser_script_get": {
			"type": "object",
			"properties": map[string]interface{}{
				"id": map[string]interface{}{
					"type":        "string",
					"description": "脚本ID",
				},
			},
			"required": []string{"id"},
		},
		"browser_script_upsert": {
			"type": "object",
			"properties": map[string]interface{}{
				"id": map[string]interface{}{
					"type":        "string",
					"description": "脚本ID（更新时需要）",
				},
				"name": map[string]interface{}{
					"type":        "string",
					"description": "脚本名称",
				},
				"script": map[string]interface{}{
					"type":        "string",
					"description": "脚本代码",
				},
				"description": map[string]interface{}{
					"type":        "string",
					"description": "脚本描述",
				},
				"tags": map[string]interface{}{
					"type":        "array",
					"description": "脚本标签",
					"items": map[string]interface{}{
						"type": "string",
					},
				},
			},
			"required": []string{"name", "script"},
		},
		"browser_script_delete": {
			"type": "object",
			"properties": map[string]interface{}{
				"id": map[string]interface{}{
					"type":        "string",
					"description": "脚本ID",
				},
			},
			"required": []string{"id"},
		},
		"browser_script_import": {
			"type": "object",
			"properties": map[string]interface{}{
				"path": map[string]interface{}{
					"type":        "string",
					"description": "脚本文件路径",
				},
				"name": map[string]interface{}{
					"type":        "string",
					"description": "脚本名称（可选）",
				},
			},
			"required": []string{"path"},
		},
		"browser_drag": {
			"type": "object",
			"properties": map[string]interface{}{
				"fromId": map[string]interface{}{
					"type":        "string",
					"description": "源元素ID（从页面快照获取）",
				},
				"toId": map[string]interface{}{
					"type":        "string",
					"description": "目标元素ID（从页面快照获取）",
				},
				"steps": map[string]interface{}{
					"type":        "number",
					"description": "拖拽步骤数，影响流畅度（默认12，最大50）",
					"default":     12,
				},
				"holdMs": map[string]interface{}{
					"type":        "number",
					"description": "拖拽前按住时长（毫秒，默认120）",
					"default":     120,
				},
				"frameId": map[string]interface{}{
					"type":        "number",
					"description": "iframe ID（如果元素在iframe中）",
				},
			},
			"required": []string{"fromId", "toId"},
		},
		"browser_file_upload": {
			"type": "object",
			"properties": map[string]interface{}{
				"id": map[string]interface{}{
					"type":        "string",
					"description": "文件输入框元素ID",
				},
				"filePaths": map[string]interface{}{
					"type":        "array",
					"description": "要上传的文件路径列表",
					"items": map[string]interface{}{
						"type": "string",
					},
				},
				"frameId": map[string]interface{}{
					"type":        "number",
					"description": "iframe ID（如果元素在iframe中）",
				},
			},
			"required": []string{"id", "filePaths"},
		},
		"browser_fill_form": {
			"type": "object",
			"properties": map[string]interface{}{
				"fields": map[string]interface{}{
					"type":        "array",
					"description": "表单字段数组（每项需含 id）",
					"items": map[string]interface{}{
						"type": "object",
						"properties": map[string]interface{}{
							"id":      map[string]interface{}{"type": "string"},
							"action":  map[string]interface{}{"type": "string", "enum": []string{"input", "select"}},
							"value":   map[string]interface{}{"type": "string"},
							"label":   map[string]interface{}{"type": "string"},
							"clear":   map[string]interface{}{"type": "boolean"},
							"frameId": map[string]interface{}{"type": "number"},
						},
						"required": []string{"id"},
					},
				},
			},
			"required": []string{"fields"},
		},
		"browser_extract": {
			"type": "object",
			"properties": map[string]interface{}{
				"script": map[string]interface{}{
					"type":        "string",
					"description": "提取数据的JavaScript脚本",
				},
				"id": map[string]interface{}{
					"type":        "string",
					"description": "元素ID",
				},
				"frameId": map[string]interface{}{
					"type":        "number",
					"description": "iframe ID（如果元素在iframe中）",
				},
			},
		},
		"browser_wait_for": {
			"type": "object",
			"properties": map[string]interface{}{
				"id": map[string]interface{}{
					"type":        "string",
					"description": "要等待的元素ID",
				},
				"text": map[string]interface{}{
					"type":        "string",
					"description": "要等待的文本内容",
				},
				"timeoutMs": map[string]interface{}{
					"type":        "number",
					"description": "超时时间（毫秒）",
				},
				"intervalMs": map[string]interface{}{
					"type":        "number",
					"description": "轮询间隔（毫秒）",
				},
				"frameId": map[string]interface{}{
					"type":        "number",
					"description": "iframe ID（如果元素在iframe中）",
				},
			},
		},
		"browser_evaluate": {
			"type": "object",
			"properties": map[string]interface{}{
				"script": map[string]interface{}{
					"type":        "string",
					"description": "要执行的JavaScript代码",
				},
				"scriptId": map[string]interface{}{
					"type":        "string",
					"description": "脚本库中的脚本ID（与script二选一）",
				},
			},
		},
		"browser_resize": {
			"type": "object",
			"properties": map[string]interface{}{
				"width": map[string]interface{}{
					"type":        "number",
					"description": "窗口宽度",
				},
				"height": map[string]interface{}{
					"type":        "number",
					"description": "窗口高度",
				},
			},
			"required": []string{"width", "height"},
		},
		"browser_close": {
			"type":       "object",
			"properties": map[string]interface{}{},
		},
		"browser_handle_dialog": {
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{
					"type":        "string",
					"description": "对话框操作：accept（确认）、dismiss（取消）",
					"enum":        []string{"accept", "dismiss"},
				},
				"promptText": map[string]interface{}{
					"type":        "string",
					"description": "输入文本（对于prompt对话框）",
				},
			},
		},
		"browser_console_messages": {
			"type": "object",
			"properties": map[string]interface{}{
				"limit": map[string]interface{}{
					"type":        "number",
					"description": "返回的最大消息数",
				},
			},
		},
		"browser_network_requests": {
			"type": "object",
			"properties": map[string]interface{}{
				"limit": map[string]interface{}{
					"type":        "number",
					"description": "返回的最大请求数",
				},
			},
		},
		"browser_download_records": {
			"type": "object",
			"properties": map[string]interface{}{
				"limit": map[string]interface{}{
					"type":        "number",
					"description": "返回的最大下载记录数",
				},
			},
		},
		"browser_script_run": {
			"type": "object",
			"properties": map[string]interface{}{
				"scriptId": map[string]interface{}{
					"type":        "string",
					"description": "脚本ID",
				},
				"scriptName": map[string]interface{}{
					"type":        "string",
					"description": "脚本名称",
				},
				"startUrl": map[string]interface{}{
					"type":        "string",
					"description": "脚本起始URL",
				},
				"actions": map[string]interface{}{
					"type":        "array",
					"description": "脚本动作数组",
					"items": map[string]interface{}{
						"type": "object",
					},
				},
				"variables": map[string]interface{}{
					"type":        "object",
					"description": "脚本变量",
					"additionalProperties": map[string]interface{}{
						"type": "string",
					},
				},
				"options": map[string]interface{}{
					"type":        "object",
					"description": "执行选项",
					"properties": map[string]interface{}{
						"closeOnFinish": map[string]interface{}{
							"type":        "boolean",
							"description": "执行完成后关闭页面",
						},
						"stopOnError": map[string]interface{}{
							"type":        "boolean",
							"description": "失败时是否终止后续步骤",
						},
						"maxStepRetry": map[string]interface{}{
							"type":        "number",
							"description": "单步骤最大重试次数",
						},
						"stepDelayMs": map[string]interface{}{
							"type":        "number",
							"description": "步骤间隔时长（毫秒），用于控制回放节奏",
						},
						"showOverlayPanel": map[string]interface{}{
							"type":        "boolean",
							"description": "是否显示回放面板",
						},
						"openInNewTab": map[string]interface{}{
							"type":        "boolean",
							"description": "起始 URL 是否在新标签页打开",
						},
					},
				},
			},
			"required": []string{"actions"},
		},
	}

	if schema, ok := schemas[toolName]; ok {
		return schema
	}

	// 默认返回空 schema
	return map[string]interface{}{
		"type":       "object",
		"properties": map[string]interface{}{},
	}
}
