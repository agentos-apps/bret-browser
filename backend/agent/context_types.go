package agent

import "strings"

const (
	ContextTypePage        = "page"
	ContextTypeSelection   = "selection"
	ContextTypeTab         = "tab"
	ContextTypeFile        = "file"
	ContextTypeInstruction = "instruction"
	ContextTypeMemory      = "memory"
)

var supportedContextTypes = map[string]struct{}{
	ContextTypePage:        {},
	ContextTypeSelection:   {},
	ContextTypeTab:         {},
	ContextTypeFile:        {},
	ContextTypeInstruction: {},
	ContextTypeMemory:      {},
}

type MessageContext struct {
	Type      string `json:"type"`
	Title     string `json:"title"`
	Content   string `json:"content"`
	Priority  int    `json:"priority"`
	Ephemeral bool   `json:"ephemeral"`
}

func (c MessageContext) Normalize() (MessageContext, bool) {
	normalized := MessageContext{
		Type:      strings.TrimSpace(strings.ToLower(c.Type)),
		Title:     strings.TrimSpace(c.Title),
		Content:   strings.TrimSpace(c.Content),
		Priority:  c.Priority,
		Ephemeral: c.Ephemeral,
	}
	if normalized.Content == "" {
		return MessageContext{}, false
	}
	if normalized.Priority == 0 {
		normalized.Priority = defaultContextPriority(normalized.Type)
	}
	if normalized.Title == "" {
		normalized.Title = defaultContextTitle(normalized.Type)
	}
	if _, ok := supportedContextTypes[normalized.Type]; !ok {
		normalized.Type = ContextTypeInstruction
		if normalized.Title == "" {
			normalized.Title = defaultContextTitle(normalized.Type)
		}
	}
	return normalized, true
}

func defaultContextPriority(contextType string) int {
	switch contextType {
	case ContextTypeSelection:
		return 100
	case ContextTypePage:
		return 90
	case ContextTypeInstruction:
		return 80
	case ContextTypeMemory:
		return 75
	case ContextTypeTab:
		return 70
	case ContextTypeFile:
		return 60
	default:
		return 50
	}
}

func defaultContextTitle(contextType string) string {
	switch contextType {
	case ContextTypeSelection:
		return "用户选中文本"
	case ContextTypePage:
		return "当前页面内容"
	case ContextTypeTab:
		return "当前标签页信息"
	case ContextTypeFile:
		return "文件片段"
	case ContextTypeInstruction:
		return "附加说明"
	case ContextTypeMemory:
		return "长期背景"
	default:
		return "附加上下文"
	}
}
