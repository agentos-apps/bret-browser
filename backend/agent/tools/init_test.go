package tools

import (
	"context"
	"testing"

	"github.com/Ingenimax/agent-sdk-go/pkg/interfaces"
)

type schemaTestTool struct {
	schema map[string]interface{}
}

func (t *schemaTestTool) Name() string { return "schema_test_tool" }

func (t *schemaTestTool) Description() string { return "schema test tool" }

func (t *schemaTestTool) InputSchema() map[string]interface{} { return t.schema }

func (t *schemaTestTool) Parameters() map[string]interfaces.ParameterSpec { return map[string]interfaces.ParameterSpec{} }

func (t *schemaTestTool) Run(_ context.Context, _ string) (string, error) { return "", nil }

func (t *schemaTestTool) Execute(_ context.Context, _ string) (string, error) { return "", nil }

func TestToolWrapperInputSchemaPreservesRequiredFieldsAndMakesInstructionsOptional(t *testing.T) {
	wrapped := WrapTool(&schemaTestTool{
		schema: map[string]interface{}{
			"type": "object",
			"properties": map[string]interface{}{
				"action": map[string]interface{}{"type": "string"},
				"id":     map[string]interface{}{"type": "string"},
			},
			"required": []string{"action", "id"},
		},
	})

	schemaProvider, ok := wrapped.(interface{ InputSchema() map[string]interface{} })
	if !ok {
		t.Fatalf("wrapped tool should expose InputSchema")
	}

	schema := schemaProvider.InputSchema()
	required, ok := schema["required"].([]string)
	if !ok {
		t.Fatalf("required should remain []string, got %T", schema["required"])
	}
	if len(required) != 2 || required[0] != "action" || required[1] != "id" {
		t.Fatalf("required fields changed unexpectedly: %#v", required)
	}

	properties, ok := schema["properties"].(map[string]interface{})
	if !ok {
		t.Fatalf("properties missing from wrapped schema")
	}
	if _, ok := properties["instructions"]; !ok {
		t.Fatalf("instructions property should be added")
	}

	params := wrapped.Parameters()
	if params["instructions"].Required {
		t.Fatalf("instructions should be optional in wrapped parameters")
	}
}
