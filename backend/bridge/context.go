package bridge

import "context"

type clientIDContextKey struct{}

// WithClientID attaches a client_id to context for tool routing.
func WithClientID(ctx context.Context, clientID string) context.Context {
	if clientID == "" {
		return ctx
	}
	return context.WithValue(ctx, clientIDContextKey{}, clientID)
}

// ClientIDFromContext extracts client_id from context.
func ClientIDFromContext(ctx context.Context) (string, bool) {
	if ctx == nil {
		return "", false
	}
	value := ctx.Value(clientIDContextKey{})
	if value == nil {
		return "", false
	}
	clientID, ok := value.(string)
	if !ok || clientID == "" {
		return "", false
	}
	return clientID, true
}
