package api

import (
	"net/http"
	"time"

	"litevar/bret-browser/backend/auth"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/pkg/logger"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Login 用户登录
func (h *Handler) Login(c *gin.Context) {
	var req models.LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	user, err := h.db.GetUserByUsername(req.Username)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidCredentials"})
		return
	}

	matched, needsUpgrade, err := auth.VerifyPassword(user, req.Password)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.invalidCredentials"})
		return
	}
	if !matched {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "error.invalidCredentials"})
		return
	}
	if needsUpgrade {
		if err := auth.UpgradeLegacyPassword(user, req.Password); err == nil {
			user.UpdatedAt = time.Now()
			if saveErr := h.db.UpdateUser(user); saveErr != nil {
				logger.Warn(c.Request.Context(), "legacy password upgraded but failed to persist", "user_id", user.ID, "error", saveErr)
			}
		} else {
			logger.Warn(c.Request.Context(), "failed to upgrade legacy password", "user_id", user.ID, "error", err)
		}
	}

	token, err := GenerateJWT(user.ID, user.Username, h.config)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.generateTokenFailed"})
		return
	}

	c.JSON(http.StatusOK, models.LoginResponse{
		Token: token,
		User:  auth.SanitizeUser(user),
	})
}

// Register 用户注册
func (h *Handler) Register(c *gin.Context) {
	var req models.CreateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidRequest"})
		return
	}

	if _, err := h.db.GetUserByUsername(req.Username); err == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.usernameExists"})
		return
	}

	passwordHash, err := auth.HashPassword(req.Password)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "error.invalidPassword"})
		return
	}

	user := &models.User{
		ID:           uuid.New().String(),
		Username:     req.Username,
		PasswordHash: passwordHash,
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}

	if err := h.db.CreateUser(user); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.createUserFailed"})
		return
	}

	token, err := GenerateJWT(user.ID, user.Username, h.config)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "error.generateTokenFailed"})
		return
	}

	c.JSON(http.StatusOK, models.LoginResponse{
		Token: token,
		User:  auth.SanitizeUser(user),
	})
}
