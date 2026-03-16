export class AgentSessionStore {
  private sessionId: string | null = null

  getSessionId(): string | null {
    return this.sessionId
  }

  setSessionId(sessionId: string | null): void {
    this.sessionId = sessionId && sessionId.trim() ? sessionId : null
  }

  clear(): void {
    this.sessionId = null
  }
}
