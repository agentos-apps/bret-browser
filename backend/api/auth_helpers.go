package api

import (
	"net/http"

	"litevar/bret-browser/backend/config"
	"litevar/bret-browser/backend/models"
	"litevar/bret-browser/backend/storage"
)

func ValidateAPIKeyForRequest(config *config.Config, db *storage.BoltDB, r *http.Request) (*models.ApiKey, int, string) {
	if r == nil {
		return nil, http.StatusUnauthorized, "error.unauthorized"
	}
	return validateAPIKey(config, db, r.Header.Get("X-Bret-Key"))
}

func validateAPIKey(config *config.Config, db *storage.BoltDB, apiKey string) (*models.ApiKey, int, string) {
	if config == nil || config.Auth == nil || !config.Auth.Enabled {
		return nil, 0, ""
	}
	if apiKey == "" {
		return nil, http.StatusUnauthorized, "error.unauthorized"
	}

	key, err := db.GetApiKeyByKey(apiKey)
	if err != nil {
		return nil, http.StatusUnauthorized, "error.invalidApiKey"
	}
	return key, 0, ""
}
