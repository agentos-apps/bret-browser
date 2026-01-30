package bridge

import "sync"

// CallbackInfo stores Electron callback endpoint and token.
type CallbackInfo struct {
	URL   string
	Token string
}

// CallbackRegistry stores client_id -> callback info mappings.
type CallbackRegistry struct {
	mu        sync.RWMutex
	callbacks map[string]CallbackInfo
}

// NewCallbackRegistry creates an empty registry.
func NewCallbackRegistry() *CallbackRegistry {
	return &CallbackRegistry{
		callbacks: make(map[string]CallbackInfo),
	}
}

// Register stores the callback info for a client.
func (r *CallbackRegistry) Register(clientID, url, token string) {
	if clientID == "" {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.callbacks[clientID] = CallbackInfo{
		URL:   url,
		Token: token,
	}
}

// Get returns callback info for a client.
func (r *CallbackRegistry) Get(clientID string) (CallbackInfo, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	info, ok := r.callbacks[clientID]
	return info, ok
}

// Remove deletes callback info for a client.
func (r *CallbackRegistry) Remove(clientID string) {
	if clientID == "" {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.callbacks, clientID)
}
