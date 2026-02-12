package bridge

import "sync"

// CallbackInfo stores Electron callback endpoint and token.
type CallbackInfo struct {
	URL   string
	Token string
}

// CallbackRegistry stores a single callback slot.
type CallbackRegistry struct {
	mu       sync.RWMutex
	callback CallbackInfo
	ready    bool
}

// NewCallbackRegistry creates an empty registry.
func NewCallbackRegistry() *CallbackRegistry {
	return &CallbackRegistry{}
}

// Register stores callback info in the single slot.
func (r *CallbackRegistry) Register(url, token string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.callback = CallbackInfo{
		URL:   url,
		Token: token,
	}
	r.ready = true
}

// Get returns callback info from the single slot.
func (r *CallbackRegistry) Get() (CallbackInfo, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.callback, r.ready
}

// Remove clears callback info.
func (r *CallbackRegistry) Remove() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.callback = CallbackInfo{}
	r.ready = false
}
