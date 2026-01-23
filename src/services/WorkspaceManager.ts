/**
 * Workspace 管理器 - 管理知识工作区条目
 */

import type { WorkspaceItem } from '../type/ai-chat';
import { EventType } from '../type/ai-chat';
import { EventBus } from '../utils/EventBus';

export class WorkspaceManager {
  private items: WorkspaceItem[] = [];
  private eventBus: EventBus;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  addItem(itemData: Partial<WorkspaceItem>): WorkspaceItem {
    const item: WorkspaceItem = {
      id: itemData.id || this.generateId(),
      type: itemData.type || 'note',
      content: itemData.content || '',
      source: itemData.source,
      tags: itemData.tags,
      timestamp: itemData.timestamp || Date.now(),
    };

    this.items.unshift(item);
    this.eventBus.emit(EventType.WORKSPACE_ADD, { item });
    return item;
  }

  removeItem(id: string): void {
    const next = this.items.filter(item => item.id !== id);
    if (next.length === this.items.length) return;
    this.items = next;
    this.eventBus.emit(EventType.WORKSPACE_REMOVE, { id });
  }

  clear(): void {
    this.items = [];
    this.eventBus.emit(EventType.WORKSPACE_CLEAR);
  }

  getItems(): WorkspaceItem[] {
    return [...this.items];
  }

  private generateId(): string {
    return `ws_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  }
}
