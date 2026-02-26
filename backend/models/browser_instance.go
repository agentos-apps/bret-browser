package models

import "time"

// BrowserInstance 浏览器实例
type BrowserInstance struct {
	ID          string `json:"id"`
	Name        string `json:"name"`        // 实例名称
	Description string `json:"description"` // 实例描述
	IsDefault   bool   `json:"is_default"`  // 是否为默认实例
	IsActive    bool   `json:"is_active"`   // 是否正在运行

	// 实例类型：仅支持 electron（保留该字段用于兼容旧客户端）
	Type string `json:"type"` // 固定为 "electron"

	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}
