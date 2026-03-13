package models

import (
	"time"
)

// User 用户模型
type User struct {
	ID           string    `json:"id"`
	Username     string    `json:"username"`
	Password     string    `json:"password,omitempty"`      // 兼容旧库中的明文字段，迁移完成后应保持为空
	PasswordHash string    `json:"password_hash,omitempty"` // 当前使用的密码哈希
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// ApiKey API密钥模型
type ApiKey struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`        // API密钥名称
	Key         string    `json:"key"`         // 实际的密钥
	Description string    `json:"description"` // 描述
	UserID      string    `json:"user_id"`     // 所属用户ID
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// LoginRequest 登录请求
type LoginRequest struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// LoginResponse 登录响应
type LoginResponse struct {
	Token string `json:"token"`
	User  *User  `json:"user"`
}

// CreateUserRequest 创建用户请求
type CreateUserRequest struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// UpdatePasswordRequest 更新密码请求
type UpdatePasswordRequest struct {
	OldPassword string `json:"old_password" binding:"required"`
	NewPassword string `json:"new_password" binding:"required"`
}
