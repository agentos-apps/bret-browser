/**
 * MultiAgentCoordinator - 多代理调度骨架
 */

import { AgentService } from './AgentService';
import type { AgentProfile, AgentRole } from '../type/ai-chat';

export class MultiAgentCoordinator {
  private agents = new Map<AgentRole, AgentService>();

  registerAgents(profiles: AgentProfile[]): void {
    profiles.forEach((profile) => {
      this.agents.set(profile.role, new AgentService(profile.config));
    });
  }

  getAgent(role: AgentRole): AgentService | null {
    return this.agents.get(role) || null;
  }

  route(userMessage: string): AgentRole {
    const normalized = userMessage.toLowerCase();
    if (/(summarize|summary|explain|read)/.test(normalized)) return 'reader';
    if (/(fill|input|form|signup|login)/.test(normalized)) return 'form_filler';
    if (/(verify|check|confirm|validate)/.test(normalized)) return 'verifier';
    return 'navigator';
  }

  destroy(): void {
    this.agents.forEach((agent) => agent.destroy());
    this.agents.clear();
  }
}
