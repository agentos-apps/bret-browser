.PHONY: help dev build clean run debug

APP_NAME = bret
VERSION ?= $(shell node -e "console.log(require('../package.json').version)")
BUILD_TIME = $(shell date -u '+%Y-%m-%d_%H:%M:%S')
GO_VERSION = $(shell go version | awk '{print $$3}')

LDFLAGS = -ldflags "-s -w \
	-X 'main.Version=$(VERSION)' \
	-X 'main.BuildTime=$(BUILD_TIME)' \
	-X 'main.GoVersion=$(GO_VERSION)'"

help:
	@echo "Backend 服务管理"
	@echo ""
	@echo "可用命令："
	@echo "  make dev      - 开发模式运行（端口 8080）"
	@echo "  make debug    - 调试模式运行（启用 delve，端口 2345）"
	@echo "  make build    - 构建生产版本"
	@echo "  make run      - 运行已构建的版本"
	@echo "  make clean    - 清理构建文件"

dev:
	@echo "🚀 启动 Backend 开发服务..."
	go run main.go --port 8080

debug:
	@echo "🐛 启动 Backend 调试服务..."
	@echo "调试端口: 2345"
	@echo "服务端口: 8080"
	dlv debug main.go --headless --listen=:2345 --api-version=2 --accept-multiclient -- --port 8080

build:
	@echo "📦 构建 Backend..."
	go build $(LDFLAGS) -o $(APP_NAME) main.go
	@echo "✅ 构建完成: ./$(APP_NAME)"

run:
	@./$(APP_NAME) --port 8080

clean:
	@rm -f $(APP_NAME)
	@rm -rf dist/
	@echo "🧹 清理完成"
