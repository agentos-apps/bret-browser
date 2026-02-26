package browser

import (
	"context"

	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/go-rod/rod"
)

const (
	BrowserEngineElectron = "electron"
)

// BrowserEngine 定义浏览器引擎抽象接口。
type BrowserEngine interface {
	Name() string
	Start(ctx context.Context) error
	Stop() error
	Status() map[string]interface{}
	OpenPage(url string, language string, instanceID string, norecord ...bool) error
	StartRecording(ctx context.Context, instanceID string) error
	StopRecording(ctx context.Context) ([]models.ScriptAction, []models.DownloadedFile, error)
	PlayScript(ctx context.Context, script *models.Script, instanceID string) (*models.PlayResult, *rod.Page, error)
	StartInstance(ctx context.Context, instanceID string) error
	StopInstance(ctx context.Context, instanceID string) error
	SwitchInstance(ctx context.Context, instanceID string) error
}

func newBrowserEngine(manager *Manager) BrowserEngine {
	if manager == nil {
		return nil
	}
	logger.Info(context.Background(), "使用浏览器引擎: %s", BrowserEngineElectron)
	return NewElectronEngine(manager)
}
