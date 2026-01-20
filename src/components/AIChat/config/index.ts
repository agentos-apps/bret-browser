/**
 * AI Agent 配置
 * TODO: 后续可改为从设置界面配置
 */

import type { AgentConfig } from '../types';

// 硬编码配置 - 请替换为实际的 baseUrl 和 apiKey
export const defaultAgentConfig: AgentConfig = {
  name: 'LiteAgent',
  baseUrl: 'https://www.liteagent.cn/liteAgent/v1',
  apiKey: 'sk-59497c31c47941ba9f1e49fea27faf9b',
  modelType: 'default',
};

// Agent 列表（支持多 Agent 切换）
export const agentList: AgentConfig[] = [
  defaultAgentConfig,
];
