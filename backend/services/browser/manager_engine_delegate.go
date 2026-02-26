package browser

import (
	"context"
	"fmt"

	"litevar/bret-browser/backend/models"

	"github.com/go-rod/rod"
)

func (m *Manager) getEngine() BrowserEngine {
	if m.engine == nil {
		m.engine = newBrowserEngine(m)
	}
	return m.engine
}

// Start 启动浏览器（委托给当前引擎）。
func (m *Manager) Start(ctx context.Context) error {
	engine := m.getEngine()
	if engine == nil {
		return fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.Start(ctx)
}

// Stop 停止浏览器（委托给当前引擎）。
func (m *Manager) Stop() error {
	engine := m.getEngine()
	if engine == nil {
		return fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.Stop()
}

// Status 获取浏览器状态（委托给当前引擎）。
func (m *Manager) Status() map[string]interface{} {
	engine := m.getEngine()
	if engine == nil {
		return map[string]interface{}{
			"is_running": false,
			"error":      "浏览器引擎未初始化",
		}
	}

	status := engine.Status()
	if status == nil {
		status = map[string]interface{}{}
	}
	status["engine"] = engine.Name()
	return status
}

// OpenPage 打开页面（委托给当前引擎）。
func (m *Manager) OpenPage(url string, language string, instanceID string, norecord ...bool) error {
	engine := m.getEngine()
	if engine == nil {
		return fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.OpenPage(url, language, instanceID, norecord...)
}

// StartRecording 开始录制（委托给当前引擎）。
func (m *Manager) StartRecording(ctx context.Context, instanceID string) error {
	engine := m.getEngine()
	if engine == nil {
		return fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.StartRecording(ctx, instanceID)
}

// StopRecording 停止录制（委托给当前引擎）。
func (m *Manager) StopRecording(ctx context.Context) ([]models.ScriptAction, []models.DownloadedFile, error) {
	engine := m.getEngine()
	if engine == nil {
		return nil, nil, fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.StopRecording(ctx)
}

// PlayScript 回放脚本（委托给当前引擎）。
func (m *Manager) PlayScript(ctx context.Context, script *models.Script, instanceID string) (*models.PlayResult, *rod.Page, error) {
	engine := m.getEngine()
	if engine == nil {
		return nil, nil, fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.PlayScript(ctx, script, instanceID)
}

// StartInstance 启动实例（委托给当前引擎）。
func (m *Manager) StartInstance(ctx context.Context, instanceID string) error {
	engine := m.getEngine()
	if engine == nil {
		return fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.StartInstance(ctx, instanceID)
}

// StopInstance 停止实例（委托给当前引擎）。
func (m *Manager) StopInstance(ctx context.Context, instanceID string) error {
	engine := m.getEngine()
	if engine == nil {
		return fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.StopInstance(ctx, instanceID)
}

// SwitchInstance 切换实例（委托给当前引擎）。
func (m *Manager) SwitchInstance(ctx context.Context, instanceID string) error {
	engine := m.getEngine()
	if engine == nil {
		return fmt.Errorf("浏览器引擎未初始化")
	}
	return engine.SwitchInstance(ctx, instanceID)
}
