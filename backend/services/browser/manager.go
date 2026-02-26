package browser

import (
	"context"
	"fmt"
	"sync"
	"time"

	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/llm"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/storage"

	"github.com/go-rod/rod"
)

// BrowserInstanceRuntime 浏览器实例运行时信息。
type BrowserInstanceRuntime struct {
	instance  *models.BrowserInstance
	startTime time.Time
}

// Manager 浏览器管理器。
type Manager struct {
	config     *config.Config
	db         *storage.BoltDB
	llmManager *llm.Manager
	mu         sync.Mutex
	engine     BrowserEngine

	// 多实例管理
	instances         map[string]*BrowserInstanceRuntime
	currentInstanceID string

	// 录制状态（页面内停止录制兼容）
	lastRecordedActions    []models.ScriptAction
	lastRecordedStartURL   string
	lastDownloadedFiles    []models.DownloadedFile
	inPageRecordingStopped bool
	currentLanguage        string
	downloadPath           string

	// 运行状态
	isRunning bool
	startTime time.Time
}

// NewManager 创建浏览器管理器。
func NewManager(cfg *config.Config, db *storage.BoltDB, llmManager *llm.Manager) *Manager {
	manager := &Manager{
		config:     cfg,
		db:         db,
		llmManager: llmManager,
		instances:  make(map[string]*BrowserInstanceRuntime),
	}

	manager.engine = newBrowserEngine(manager)
	return manager
}

// IsRunning 检查浏览器是否运行。
func (m *Manager) IsRunning() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.isRunning
}

// CloseActivePage 关闭当前活动页面。
// Electron 引擎不返回 rod 页面句柄，这里保持 no-op 兼容。
func (m *Manager) CloseActivePage(_ context.Context, page *rod.Page) error {
	if page == nil {
		return nil
	}
	return nil
}

// GetCurrentPageCookies 获取当前活动页面 Cookie。
func (m *Manager) GetCurrentPageCookies() (interface{}, error) {
	if m.engine != nil && m.engine.Name() == BrowserEngineElectron {
		if engine, ok := m.engine.(*ElectronEngine); ok {
			return engine.GetCurrentPageCookies(context.Background())
		}
	}
	return nil, fmt.Errorf("浏览器引擎不可用")
}

// IsRecording 检查是否正在录制。
func (m *Manager) IsRecording() bool {
	if m.engine != nil && m.engine.Name() == BrowserEngineElectron {
		if engine, ok := m.engine.(*ElectronEngine); ok {
			return engine.IsRecording()
		}
	}
	return false
}

// GetRecordingInfo 获取录制信息。
func (m *Manager) GetRecordingInfo() map[string]interface{} {
	var info map[string]interface{}
	if m.engine != nil && m.engine.Name() == BrowserEngineElectron {
		if engine, ok := m.engine.(*ElectronEngine); ok {
			info = engine.GetRecordingInfo()
		}
	}
	if info == nil {
		info = map[string]interface{}{
			"is_recording": false,
			"count":        0,
		}
	}

	m.mu.Lock()
	if m.inPageRecordingStopped {
		info["in_page_stopped"] = true
		info["actions"] = m.lastRecordedActions
		info["count"] = len(m.lastRecordedActions)
		info["downloaded_files"] = m.lastDownloadedFiles
		if m.lastRecordedStartURL != "" {
			info["start_url"] = m.lastRecordedStartURL
		}
	}
	m.mu.Unlock()

	return info
}

// ClearInPageRecordingState 清除页面内录制状态。
func (m *Manager) ClearInPageRecordingState() {
	m.mu.Lock()
	m.inPageRecordingStopped = false
	m.lastRecordedActions = nil
	m.lastRecordedStartURL = ""
	m.lastDownloadedFiles = nil
	m.mu.Unlock()
}

// GetCurrentInstance 获取当前活动实例。
func (m *Manager) GetCurrentInstance() *models.BrowserInstance {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.currentInstanceID == "" {
		return nil
	}

	if runtime, exists := m.instances[m.currentInstanceID]; exists && runtime != nil {
		return runtime.instance
	}

	if m.db == nil {
		return nil
	}
	instance, err := m.db.GetBrowserInstance(m.currentInstanceID)
	if err != nil {
		return nil
	}
	return instance
}

// GetInstanceRuntime 获取指定实例运行时信息。
func (m *Manager) GetInstanceRuntime(instanceID string) (*BrowserInstanceRuntime, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	runtime, exists := m.instances[instanceID]
	if !exists || runtime == nil {
		return nil, fmt.Errorf("instance %s is not running", instanceID)
	}

	return runtime, nil
}

// ListRunningInstances 列出运行中的实例。
func (m *Manager) ListRunningInstances() []*models.BrowserInstance {
	m.mu.Lock()
	defer m.mu.Unlock()

	instances := make([]*models.BrowserInstance, 0, len(m.instances))
	for _, runtime := range m.instances {
		if runtime != nil && runtime.instance != nil {
			instances = append(instances, runtime.instance)
		}
	}
	return instances
}
