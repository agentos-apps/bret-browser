/**
 * AI Agent 配置
 * TODO: 后续可改为从设置界面配置
 */

import type { AgentConfig } from '../type/ai-chat';

// 硬编码配置 - 请替换为实际的 baseUrl 和 apiKey
export const defaultAgentConfig: AgentConfig = {
  name: 'LiteAgent',
  baseUrl: 'http://192.168.2.205:8082/liteAgent/v1',
  apiKey: 'sk-a44c006a73ae4842abe446d4e94fa1c0',
  modelType: 'default',
};

// Agent 列表（支持多 Agent 切换）
export const agentList: AgentConfig[] = [
  defaultAgentConfig,
];
