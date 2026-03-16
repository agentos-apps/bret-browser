package api_test

import (
	"net/http"
	"strings"
	"testing"

	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/tests/helpers"
)

func TestAuthFlowRegisterThenLogin(t *testing.T) {
	app, _, _ := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	registerResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/auth/register", "", models.CreateUserRequest{
		Username: "alice",
		Password: "secret-123",
	})
	if registerResp.Code != http.StatusOK {
		t.Fatalf("注册失败: code=%d body=%s", registerResp.Code, registerResp.Body.String())
	}
	if strings.Contains(registerResp.Body.String(), "password_hash") {
		t.Fatalf("注册响应不应包含 password_hash: %s", registerResp.Body.String())
	}

	loginResp := helpers.JSONRequest(t, app.Router, http.MethodPost, "/api/v1/auth/login", "", models.LoginRequest{
		Username: "alice",
		Password: "secret-123",
	})
	if loginResp.Code != http.StatusOK {
		t.Fatalf("登录失败: code=%d body=%s", loginResp.Code, loginResp.Body.String())
	}
	if !strings.Contains(loginResp.Body.String(), "\"token\":") {
		t.Fatalf("登录响应缺少 token: %s", loginResp.Body.String())
	}
}

func TestAuthProtectedRouteRejectsMissingJWT(t *testing.T) {
	app, _, _ := helpers.NewTestApp(t, false)
	defer app.DB.Close()

	resp := helpers.JSONRequest(t, app.Router, http.MethodGet, "/api/v1/scripts", "", nil)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("未携带 JWT 应返回 401，实际 code=%d body=%s", resp.Code, resp.Body.String())
	}
}
