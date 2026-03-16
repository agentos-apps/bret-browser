package bridge_test

import (
	"testing"

	btools "litevar/bret-browser/backend/bridge"
)

func TestCallbackRegistryRegisterGetRemove(t *testing.T) {
	registry := btools.NewCallbackRegistry()

	registry.Register("http://127.0.0.1:9527", "secret")
	callback, ready := registry.Get()
	if !ready {
		t.Fatalf("注册后应返回 ready=true")
	}
	if callback.URL != "http://127.0.0.1:9527" || callback.Token != "secret" {
		t.Fatalf("读取回调信息不正确: %+v", callback)
	}

	registry.Remove()
	removed, ready := registry.Get()
	if ready {
		t.Fatalf("移除后不应再 ready: %+v", removed)
	}
}
