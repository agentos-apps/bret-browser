package api_test

import (
	"encoding/json"
	"strings"
	"testing"
)

func extractJSONField(t *testing.T, body, path string) string {
	t.Helper()

	var payload map[string]any
	if err := json.Unmarshal([]byte(body), &payload); err != nil {
		t.Fatalf("解析响应失败: %v", err)
	}

	current := any(payload)
	for _, key := range strings.Split(path, ".") {
		obj, ok := current.(map[string]any)
		if !ok {
			t.Fatalf("字段路径无效: %s", path)
		}
		current = obj[key]
	}

	value, ok := current.(string)
	if !ok || value == "" {
		t.Fatalf("字段不存在或为空: %s", path)
	}
	return value
}
