package auth

import (
	"errors"
	"strings"

	"golang.org/x/crypto/bcrypt"
	"litevar/bret-browser/backend/models"
)

var ErrInvalidPassword = errors.New("invalid password")

func HashPassword(password string) (string, error) {
	trimmed := strings.TrimSpace(password)
	if trimmed == "" {
		return "", errors.New("password is empty")
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(hash), nil
}

func VerifyPassword(user *models.User, password string) (bool, bool, error) {
	if user == nil {
		return false, false, errors.New("user is nil")
	}

	if user.PasswordHash != "" {
		err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(password))
		if err == nil {
			return true, false, nil
		}
		if errors.Is(err, bcrypt.ErrMismatchedHashAndPassword) {
			return false, false, nil
		}
		return false, false, err
	}

	if user.Password == "" {
		return false, false, nil
	}

	return user.Password == password, true, nil
}

func UpgradeLegacyPassword(user *models.User, password string) error {
	if user == nil {
		return errors.New("user is nil")
	}

	hash, err := HashPassword(password)
	if err != nil {
		return err
	}

	user.PasswordHash = hash
	user.Password = ""
	return nil
}

func SanitizeUser(user *models.User) *models.User {
	if user == nil {
		return nil
	}

	cloned := *user
	cloned.Password = ""
	cloned.PasswordHash = ""
	return &cloned
}
