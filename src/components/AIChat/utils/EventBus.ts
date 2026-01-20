/**
 * 事件总线 - 用于组件间通信
 */

type EventCallback = (data?: unknown) => void;

export class EventBus {
  private events: Map<string, EventCallback[]> = new Map();

  /**
   * 订阅事件
   */
  on(event: string, callback: EventCallback): void {
    if (!this.events.has(event)) {
      this.events.set(event, []);
    }
    this.events.get(event)!.push(callback);
  }

  /**
   * 发布事件
   */
  emit(event: string, data?: unknown): void {
    const callbacks = this.events.get(event);
    if (callbacks) {
      callbacks.forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`Error in event handler for ${event}:`, error);
        }
      });
    }
  }

  /**
   * 取消订阅
   */
  off(event: string, callback?: EventCallback): void {
    if (!callback) {
      this.events.delete(event);
    } else {
      const callbacks = this.events.get(event);
      if (callbacks) {
        const index = callbacks.indexOf(callback);
        if (index > -1) {
          callbacks.splice(index, 1);
        }
        if (callbacks.length === 0) {
          this.events.delete(event);
        }
      }
    }
  }

  /**
   * 清除所有事件监听
   */
  clear(): void {
    this.events.clear();
  }
}
