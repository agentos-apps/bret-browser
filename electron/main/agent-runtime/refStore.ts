export type RefLocator = {
  id: number
  ref: string
  role: string
  name: string
  nth: number
  frameId?: number
  tagName?: string
  type?: string
  placeholder?: string
  href?: string
}

type SignatureState = {
  signatureToIds: Map<string, number[]>
  nextId: number
  lastUrl?: string
}

export class RefStore {
  private perTab = new Map<number, Map<number, RefLocator>>()
  private perTabSignatures = new Map<number, SignatureState>()

  ensureTab(tabId: number, url?: string) {
    if (!this.perTab.has(tabId)) {
      this.perTab.set(tabId, new Map())
    }
    if (!this.perTabSignatures.has(tabId)) {
      this.perTabSignatures.set(tabId, { signatureToIds: new Map(), nextId: 1, lastUrl: url })
      return
    }
    if (url && this.perTabSignatures.get(tabId)?.lastUrl !== url) {
      const state = this.perTabSignatures.get(tabId)
      if (state) {
        state.signatureToIds.clear()
        state.nextId = 1
        state.lastUrl = url
      }
    }
  }

  assignId(tabId: number, signature: string, nth: number): number {
    this.ensureTab(tabId)
    const state = this.perTabSignatures.get(tabId)!
    const bucket = state.signatureToIds.get(signature) ?? []
    let id = bucket[nth]
    if (!id) {
      id = state.nextId++
      bucket[nth] = id
      state.signatureToIds.set(signature, bucket)
    }
    return id
  }

  setSnapshot(tabId: number, locators: RefLocator[]) {
    this.ensureTab(tabId)
    const map = this.perTab.get(tabId)!
    map.clear()
    for (const locator of locators) {
      map.set(locator.id, locator)
    }
  }

  getLocator(tabId: number, id: number): RefLocator | undefined {
    return this.perTab.get(tabId)?.get(id)
  }
}
