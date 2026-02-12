/**
 * AI Agent 配置
 * TODO: 后续可改为从设置界面配置
 */

import type { AgentConfig } from '../type/ai-chat';

// 硬编码配置 - 请替换为实际的 baseUrl 和 apiKey
export const defaultAgentConfig: AgentConfig = {
  name: '浏览器助手',
  baseUrl: import.meta.env.VITE_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080',
  modelType: 'default',
};

// Agent 列表（支持多 Agent 切换）
export const agentList: AgentConfig[] = [
  defaultAgentConfig,
];
