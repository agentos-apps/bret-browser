package api

import (
	"strings"
	"testing"
)

func TestSanitizeRequestBodyForLogRedactsSensitiveFields(t *testing.T) {
	body := []byte(`{"username":"alice","password":"secret","nested":{"token":"abc"},"list":[{"api_key":"k"}]}`)
	sanitized := sanitizeRequestBodyForLog("/api/v1/auth/login", body)

	for _, secret := range []string{"secret", "abc", `"api_key":"k"`} {
		if strings.Contains(sanitized, secret) {
			t.Fatalf("敏感信息不应出现在日志中: %s", sanitized)
		}
	}
	if !strings.Contains(sanitized, `"[REDACTED]"`) {
		t.Fatalf("敏感字段应被打码: %s", sanitized)
	}
}

func TestSanitizeRequestBodyForLogRedactsNonJSONAuthBody(t *testing.T) {
	sanitized := sanitizeRequestBodyForLog("/api/v1/auth/login", []byte("username=alice&password=secret"))
	if sanitized != "[REDACTED]" {
		t.Fatalf("认证路径的非 JSON body 应整体打码: %s", sanitized)
	}
}
