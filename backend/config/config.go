package config

import (
	"os"

	"github.com/pelletier/go-toml/v2"
	"litevar/bret-browser/backend/pkg/logger"
)

type Config struct {
	Debug     bool                 `json:"debug" yaml:"debug" toml:"debug"`
	Server    *ServerConfig        `json:"server" yaml:"server" toml:"server"`
	Database  *DatabaseConfig      `json:"database" yaml:"database" toml:"database"`
	LLM       *LLMConfig           `json:"llm" yaml:"llm" toml:"llm"` // 系统内置 LLM（仅一条）
	Browser   *BrowserConfig       `json:"browser" yaml:"browser" toml:"browser"`
	AssetsDir string               `json:"assets_dir,omitempty" yaml:"assets_dir,omitempty" toml:"assets_dir,omitempty"`
	Log       *logger.LoggerConfig `json:"log,omitempty" yaml:"log,omitempty" toml:"log,omitempty"`
	Auth      *AuthConfig          `json:"auth,omitempty" yaml:"auth,omitempty" toml:"auth,omitempty"`
}

type ServerConfig struct {
	Port string `json:"port" toml:"port"`
	Host string `json:"host" toml:"host"`

	MCPHost string `json:"mcp_host" toml:"mcp_host"`
	MCPPort string `json:"mcp_port" toml:"mcp_port"`
}

type DatabaseConfig struct {
	Path string `json:"path" toml:"path"`
}

type LLMConfig struct {
	Name     string `json:"name" toml:"name"` // 可选：名称标识
	Provider string `json:"provider" toml:"provider"`
	APIKey   string `json:"api_key" toml:"api_key"`
	Model    string `json:"model" toml:"model"`
	BaseURL  string `json:"base_url,omitempty" toml:"base_url,omitempty"` // 可选：自定义 API 地址
}

type BrowserConfig struct {
	BinPath                    string `json:"bin_path" toml:"bin_path"`
	UserDataDir                string `json:"user_data_dir" toml:"user_data_dir"`
	ControlURL                 string `json:"control_url,omitempty" toml:"control_url,omitempty"` // 远程 Chrome DevTools URL，例如：ws://192.168.1.100:9222 或 http://192.168.1.100:9222
	ElectronToolTimeoutMS      int    `json:"electron_tool_timeout_ms,omitempty" toml:"electron_tool_timeout_ms,omitempty"`
	ElectronRetry              int    `json:"electron_retry,omitempty" toml:"electron_retry,omitempty"`
	LocatorRetryMax            int    `json:"locator_retry_max,omitempty" toml:"locator_retry_max,omitempty"`
	LocatorSnapshotRetry       int    `json:"locator_snapshot_retry,omitempty" toml:"locator_snapshot_retry,omitempty"`
	LocatorEnableXPathFallback *bool  `json:"locator_enable_xpath_fallback,omitempty" toml:"locator_enable_xpath_fallback,omitempty"`
}

func Load(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		browserCfg := &BrowserConfig{}
		// 根据系统设置默认的 binpath
		chromeBinPath := ""
		if envPath := os.Getenv("CHROME_BIN_PATH"); envPath != "" {
			chromeBinPath = envPath
		} else {
			// 常见的 Chrome/Chromium 安装路径
			commonPaths := []string{
				"/usr/bin/google-chrome",
				"/usr/bin/chromium-browser",
				"/usr/bin/chromium",
				"/usr/bin/google-chrome-stable",
				"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
				"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
				"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
			}
			for _, p := range commonPaths {
				if _, err := os.Stat(p); err == nil {
					chromeBinPath = p
					break
				}
			}
		}
		browserCfg.BinPath = chromeBinPath
		browserCfg.UserDataDir = "./chrome_user_data"
		browserCfg.ElectronToolTimeoutMS = 30000
		browserCfg.ElectronRetry = 1
		browserCfg.LocatorRetryMax = 2
		browserCfg.LocatorSnapshotRetry = 1
		enableXPathFallback := true
		browserCfg.LocatorEnableXPathFallback = &enableXPathFallback
		// 如果本地不存在 data 和 log 目录，则创建
		_, err := os.Stat("./data")
		if os.IsNotExist(err) {
			os.Mkdir("./data", 0o755)
		}
		_, err = os.Stat("./log")
		if os.IsNotExist(err) {
			os.Mkdir("./log", 0o755)
		}
		// 返回默认配置
		defConfig := &Config{
			Server: &ServerConfig{
				Port: "8080",
				Host: "127.0.0.1",
			},
			Database: &DatabaseConfig{
				Path: "./data/browserwing.db",
			},
			AssetsDir: "./data",
			Browser:   browserCfg,
			Log: &logger.LoggerConfig{
				Level: "info",
				File:  "./log/browserwing.log",
			},
			Auth: &AuthConfig{
				Enabled:         false,
				AppKey:          "default-secret-key-change-in-production",
				DefaultUsername: "admin",
				DefaultPassword: "admin123",
			},
		}
		// 如果错误是文件不存在，则将defConfig写到本地的path位置
		if os.IsNotExist(err) {
			cfgData, err := toml.Marshal(defConfig)
			if err == nil {
				os.WriteFile(path, cfgData, 0o644)
			}
		}
		return defConfig, nil
	}

	var cfg Config
	err = toml.Unmarshal(data, &cfg)
	if err != nil {
		return nil, err
	}

	// 确保所有必需的配置项都有值
	if cfg.Browser == nil {
		cfg.Browser = &BrowserConfig{}
	}
	if cfg.Browser.ElectronToolTimeoutMS <= 0 {
		cfg.Browser.ElectronToolTimeoutMS = 30000
	}
	if cfg.Browser.ElectronRetry <= 0 {
		cfg.Browser.ElectronRetry = 1
	}
	if cfg.Browser.LocatorRetryMax <= 0 {
		cfg.Browser.LocatorRetryMax = 2
	}
	if cfg.Browser.LocatorSnapshotRetry <= 0 {
		cfg.Browser.LocatorSnapshotRetry = 1
	}
	if cfg.Browser.LocatorEnableXPathFallback == nil {
		enabled := true
		cfg.Browser.LocatorEnableXPathFallback = &enabled
	}
	if cfg.Log == nil {
		cfg.Log = &logger.LoggerConfig{
			Level:      "info",
			MaxSize:    100,
			MaxBackups: 3,
			MaxAge:     7,
			Compress:   false,
		}
	}
	if cfg.Auth == nil {
		cfg.Auth = &AuthConfig{
			Enabled:         false,
			AppKey:          "default-secret-key-change-in-production",
			DefaultUsername: "admin",
			DefaultPassword: "admin123",
		}
	}

	// 从环境变量覆盖API Key
	if apiKey := os.Getenv("LLM_API_KEY"); apiKey != "" {
		if cfg.LLM != nil {
			cfg.LLM.APIKey = apiKey
		}
	}

	return &cfg, nil
}

// GetLLMConfig 根据名称获取 LLM 配置
func (c *Config) GetLLMConfig(name string) *LLMConfig {
	_ = name
	return c.LLM
}

// ListLLMs 返回所有可用的 LLM 配置
func (c *Config) ListLLMs() []LLMConfig {
	if c.LLM != nil {
		return []LLMConfig{*c.LLM}
	}
	return []LLMConfig{}
}

type AuthConfig struct {
	Enabled bool `json:"enabled" toml:"enabled"`
	// 用于生成JWT Token的密钥
	AppKey          string `json:"app_key" toml:"app_key"`
	DefaultUsername string `json:"default_username" toml:"default_username"`
	DefaultPassword string `json:"default_password" toml:"default_password"`
}
