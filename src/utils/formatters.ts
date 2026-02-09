/**
 * 格式化工具函数
 */

import type { ToolCall } from '@/type/ai-chat';
import { languageMap, toolNameLabels, actionLabels, directionLabels } from '@/constants/aiChat';

export function getLanguageLabel(language: string): string {
  return languageMap[language.toLowerCase()] || language.toUpperCase();
}

export function getToolLabel(name: string): string {
  return toolNameLabels[name] || name;
}

export function getActionLabel(action?: string): string {
  if (!action) return '?';
  return actionLabels[action] || action;
}

export function getStatusLabel(status: ToolCall['status']): string {
  if (status === 'executed') return '已完成';
  if (status === 'failed') return '失败';
  if (status === 'rejected') return '已拒绝';
  if (status === 'executing') return '执行中';
  if (status === 'approved') return '已批准';
  return '待确认';
}

export function getStatusColor(status: ToolCall['status']): string {
  if (status === 'executed') return '#2e7d32';
  if (status === 'failed') return '#d32f2f';
  if (status === 'rejected') return '#6d4c41';
  if (status === 'executing') return '#666';
  return '#666';
}

export function formatToolCallLabel(toolCall: ToolCall): string {
  const name = toolCall.name || '工具';
  const nameLabel = getToolLabel(name);
  const args = (toolCall.args || {}) as Record<string, any>;
  
  if (name === 'browser_element_action') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    const id = args.id ?? '?';
    if (action === 'input') {
      const length = args.value === undefined || args.value === null ? 0 : String(args.value).length;
      const valueInfo = length ? `，内容长度 ${length} 字符` : '';
      return `${nameLabel} ${actionLabel} id=${id}${valueInfo}`;
    }
    if (action === 'select') {
      const label = args.label ? ` 文本=${args.label}` : '';
      const value = args.value ? ` 值=${args.value}` : '';
      return `${nameLabel} ${actionLabel} id=${id}${label || value ? `${label}${value}` : ''}`;
    }
    return `${nameLabel} ${actionLabel} id=${id}`;
  }
  
  if (name === 'browser_navigate') {
    const action = args.action ?? 'to';
    const actionLabel = getActionLabel(action);
    if (action === 'to') {
      return `${nameLabel} ${actionLabel} ${args.url ?? '?'}`;
    }
    return `${nameLabel} ${actionLabel}`;
  }
  
  if (name === 'browser_page_action') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'wait') return `${nameLabel} ${actionLabel} ${args.ms ?? '?'}ms`;
    if (action === 'scroll') {
      const direction = args.direction ? ` ${directionLabels[args.direction] || args.direction}` : '';
      const amount = args.amount ? ` ${args.amount}` : '';
      return `${nameLabel} ${actionLabel}${direction}${amount}`.trim();
    }
    return `${nameLabel} ${actionLabel}`;
  }
  
  if (name === 'browser_keyboard') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'type') {
      const length = args.text === undefined || args.text === null ? 0 : String(args.text).length;
      return `${nameLabel} ${actionLabel}（${length} 字符）`;
    }
    const key = args.key ?? '?';
    return `${nameLabel} ${actionLabel} 键=${key}`;
  }
  
  if (name === 'browser_visual_action') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'highlight') {
      const count = Array.isArray(args.targets) ? args.targets.length : 0;
      return `${nameLabel} ${actionLabel}（${count}）`;
    }
    return `${nameLabel} ${actionLabel}`;
  }
  
  if (name === 'browser_drag') {
    const fromId = args.fromId ?? '?';
    const toId = args.toId ?? '?';
    return `${nameLabel} ${fromId}→${toId}`;
  }
  
  if (name === 'browser_file_upload') {
    const id = args.id ?? '?';
    const count = Array.isArray(args.filePaths) ? args.filePaths.length : 0;
    return `${nameLabel} id=${id}（${count} 个文件）`;
  }
  
  if (name === 'browser_fill_form') {
    const count = Array.isArray(args.fields) ? args.fields.length : 0;
    return `${nameLabel}（${count} 项）`;
  }
  
  if (name === 'browser_extract') {
    const id = args.id;
    return id ? `${nameLabel} id=${id}` : nameLabel;
  }
  
  if (name === 'browser_snapshot' || name === 'browser_get_page_info') {
    return nameLabel;
  }
  
  if (name === 'browser_wait_for') {
    const id = args.id;
    const text = args.text ? ` 文本=${args.text}` : '';
    const target = id ? `id=${id}` : text || '?';
    return `${nameLabel} ${target}`.trim();
  }
  
  if (name === 'browser_take_screenshot') {
    return nameLabel;
  }
  
  if (name === 'browser_evaluate') {
    return nameLabel;
  }
  
  if (name === 'browser_resize') {
    if (args.width && args.height) {
      return `${nameLabel} ${args.width}x${args.height}`;
    }
    return nameLabel;
  }
  
  if (name === 'browser_close') {
    return nameLabel;
  }
  
  if (name === 'browser_tabs') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'list') return `${nameLabel} ${actionLabel}`;
    if (action === 'new') return `${nameLabel} ${actionLabel} ${args.url ?? ''}`.trim();
    if (action === 'close') return `${nameLabel} ${actionLabel} id=${args.id ?? '?'}`;
    if (action === 'switch') return `${nameLabel} ${actionLabel} id=${args.id ?? '?'}`;
    return `${nameLabel} ${actionLabel}`;
  }
  
  if (name === 'browser_handle_dialog') {
    return `${nameLabel} ${args.action ?? ''}`.trim();
  }
  
  if (name === 'browser_console_messages' || name === 'browser_network_requests') {
    const limit = args.limit ? ` ${args.limit}` : '';
    return `${nameLabel}${limit}`;
  }
  
  if (name === 'fileops') {
    return `${nameLabel} ${args.action ?? ''}`.trim();
  }
  
  if (name === 'git') {
    return `${nameLabel} ${args.command ?? ''}`.trim();
  }
  
  if (name === 'pyexec') {
    return nameLabel;
  }
  
  if (name === 'webfetch') {
    return `${nameLabel} ${args.url ?? ''}`.trim();
  }
  
  if (name === 'browser_script_list' || name === 'browser_script_import') {
    return nameLabel;
  }
  
  if (name === 'browser_script_get' || name === 'browser_script_delete') {
    return `${nameLabel} ${args.id ?? ''}`.trim();
  }
  
  if (name === 'browser_script_upsert') {
    return `${nameLabel} ${args.name ?? ''}`.trim();
  }
  
  return nameLabel;
}
