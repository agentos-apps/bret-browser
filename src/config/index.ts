/**
 * AI Agent 配置
 * TODO: 后续可改为从设置界面配置
 */

import type { AgentConfig } from '../type/ai-chat';

// 硬编码配置 - 请替换为实际的 baseUrl 和 apiKey
export const defaultAgentConfig: AgentConfig = {
  name: 'LiteAgent',
  baseUrl: 'https://www.liteagent.cn/liteAgent/v1',
  apiKey: 'sk-59b39baa8395403aac51c59f204a1a97',
  modelType: 'default',
};

// Agent 列表（支持多 Agent 切换）
export const agentList: AgentConfig[] = [
  defaultAgentConfig,
];
