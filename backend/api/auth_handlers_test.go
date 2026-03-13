package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/storage"
)

func newTestAuthHandler(t *testing.T) (*Handler, *storage.BoltDB) {
	t.Helper()

	db, err := storage.NewBoltDB(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("初始化测试数据库失败: %v", err)
	}

	cfg := &config.Config{
		Auth: &config.AuthConfig{
			Enabled: true,
			AppKey:  "test-secret",
		},
	}

	return NewHandler(db, cfg, nil), db
}

func performJSONRequest(t *testing.T, fn gin.HandlerFunc, method string, body any) *httptest.ResponseRecorder {
	t.Helper()

	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)

	var payload []byte
	if body != nil {
		var err error
		payload, err = json.Marshal(body)
		if err != nil {
			t.Fatalf("序列化请求失败: %v", err)
		}
	}

	req := httptest.NewRequest(method, "/", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	ctx.Request = req
	fn(ctx)
	return recorder
}

func TestRegisterStoresPasswordHash(t *testing.T) {
	handler, db := newTestAuthHandler(t)
	defer db.Close()

	recorder := performJSONRequest(t, handler.Register, http.MethodPost, models.CreateUserRequest{
		Username: "alice",
		Password: "secret-123",
	})

	if recorder.Code != http.StatusOK {
		t.Fatalf("注册响应码错误: got=%d body=%s", recorder.Code, recorder.Body.String())
	}

	user, err := db.GetUserByUsername("alice")
	if err != nil {
		t.Fatalf("读取用户失败: %v", err)
	}
	if user.PasswordHash == "" {
		t.Fatalf("注册后未写入密码哈希")
	}
	if user.Password != "" {
		t.Fatalf("注册后仍然保留明文密码")
	}
	if bytes.Contains(recorder.Body.Bytes(), []byte("password_hash")) {
		t.Fatalf("响应中不应暴露 password_hash")
	}
}

func TestLoginWithHashedPassword(t *testing.T) {
	handler, db := newTestAuthHandler(t)
	defer db.Close()

	performJSONRequest(t, handler.Register, http.MethodPost, models.CreateUserRequest{
		Username: "bob",
		Password: "secret-456",
	})

	recorder := performJSONRequest(t, handler.Login, http.MethodPost, models.LoginRequest{
		Username: "bob",
		Password: "secret-456",
	})

	if recorder.Code != http.StatusOK {
		t.Fatalf("登录响应码错误: got=%d body=%s", recorder.Code, recorder.Body.String())
	}
	if bytes.Contains(recorder.Body.Bytes(), []byte("password")) {
		t.Fatalf("登录响应中不应包含密码字段")
	}
}

func TestLoginUpgradesLegacyPlaintextPassword(t *testing.T) {
	handler, db := newTestAuthHandler(t)
	defer db.Close()

	user := &models.User{
		ID:        uuid.New().String(),
		Username:  "legacy",
		Password:  "legacy-pass",
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}
	if err := db.CreateUser(user); err != nil {
		t.Fatalf("写入旧用户失败: %v", err)
	}

	recorder := performJSONRequest(t, handler.Login, http.MethodPost, models.LoginRequest{
		Username: "legacy",
		Password: "legacy-pass",
	})

	if recorder.Code != http.StatusOK {
		t.Fatalf("旧用户登录失败: got=%d body=%s", recorder.Code, recorder.Body.String())
	}

	upgraded, err := db.GetUser(user.ID)
	if err != nil {
		t.Fatalf("读取迁移后的用户失败: %v", err)
	}
	if upgraded.PasswordHash == "" {
		t.Fatalf("旧用户登录后未升级为密码哈希")
	}
	if upgraded.Password != "" {
		t.Fatalf("旧用户迁移后仍保留明文密码")
	}
}
