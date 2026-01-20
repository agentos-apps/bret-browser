import { TabManager } from './TabManager'

export class AgentExecutor {
  constructor(private tabManager: TabManager) {}

  async readPage(): Promise<{ url: string; title: string; content: string } | null> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return null

    // In a real implementation, we would use a more sophisticated content extraction library
    // (like Readability.js) injected into the page. For MVP, innerText is sufficient.
    const content = await tab.view.webContents.executeJavaScript(`
      (function() {
        return document.body.innerText;
      })();
    `)

    return {
      url: tab.url,
      title: tab.title,
      content
    }
  }

  async executeAction(action: { type: 'click' | 'input'; selector: string; value?: string }): Promise<{ success: boolean; error?: string }> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return { success: false, error: 'No active tab' }

    try {
      if (action.type === 'click') {
        const script = `
          (function() {
            const el = document.querySelector(${JSON.stringify(action.selector)});
            if (!el) throw new Error('Element not found: ' + ${JSON.stringify(action.selector)});
            el.click();
            return true;
          })();
        `
        await tab.view.webContents.executeJavaScript(script)
      } else if (action.type === 'input') {
        if (action.value === undefined) return { success: false, error: 'Value required for input action' }
        
        const script = `
          (function() {
            const el = document.querySelector(${JSON.stringify(action.selector)});
            if (!el) throw new Error('Element not found: ' + ${JSON.stringify(action.selector)});
            el.value = ${JSON.stringify(action.value)};
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          })();
        `
        await tab.view.webContents.executeJavaScript(script)
      } else {
        return { success: false, error: `Unknown action type: ${(action as any).type}` }
      }
      
      return { success: true }
    } catch (error: any) {
      console.error('Agent Execution Error:', error)
      return { success: false, error: error.message || 'Unknown execution error' }
    }
  }
}
