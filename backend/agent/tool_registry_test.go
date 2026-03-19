package agent

import (
	"context"
	"testing"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
	"github.com/Ingenimax/agent-sdk-go/pkg/tools"
)

type registryTestTool struct {
	name string
	desc string
	schema map[string]interface{}
}

func (t *registryTestTool) Name() string { return t.name }

func (t *registryTestTool) Description() string { return t.desc }

func (t *registryTestTool) InputSchema() map[string]interface{} { return t.schema }

func (t *registryTestTool) Parameters() map[string]interfaces.ParameterSpec {
	return map[string]interfaces.ParameterSpec{}
}

func (t *registryTestTool) Run(_ context.Context, _ string) (string, error) {
	return "", nil
}

func (t *registryTestTool) Execute(_ context.Context, _ string) (string, error) {
	return "", nil
}

func TestInvalidateAgentInstancesLockedClearsCachedSessions(t *testing.T) {
	am := &AgentManager{
		ctx: context.Background(),
		agents: map[string]*AgentInstances{
			"session-1": {},
			"session-2": {},
		},
	}

	am.invalidateAgentInstancesLocked()

	if len(am.agents) != 0 {
		t.Fatalf("expected cached agent instances to be cleared, got %d", len(am.agents))
	}
}

func TestToolRegistryFingerprintIgnoresRegistrationOrder(t *testing.T) {
	regA := tools.NewRegistry()
	regA.Register(&registryTestTool{name: "a", desc: "first", schema: map[string]interface{}{"type": "object"}})
	regA.Register(&registryTestTool{name: "b", desc: "second", schema: map[string]interface{}{"type": "object"}})

	regB := tools.NewRegistry()
	regB.Register(&registryTestTool{name: "b", desc: "second", schema: map[string]interface{}{"type": "object"}})
	regB.Register(&registryTestTool{name: "a", desc: "first", schema: map[string]interface{}{"type": "object"}})

	if toolRegistryFingerprint(regA) != toolRegistryFingerprint(regB) {
		t.Fatalf("tool registry fingerprint should be stable across registration order")
	}
}

func TestToolRegistryFingerprintChangesWhenSchemaChanges(t *testing.T) {
	regA := tools.NewRegistry()
	regA.Register(&registryTestTool{
		name: "browser_extract",
		desc: "extract",
		schema: map[string]interface{}{
			"type":     "object",
			"required": []string{"script"},
		},
	})

	regB := tools.NewRegistry()
	regB.Register(&registryTestTool{
		name: "browser_extract",
		desc: "extract",
		schema: map[string]interface{}{
			"type":     "object",
			"required": []string{"script", "frameId"},
		},
	})

	if toolRegistryFingerprint(regA) == toolRegistryFingerprint(regB) {
		t.Fatalf("tool registry fingerprint should change when schema changes")
	}
}
