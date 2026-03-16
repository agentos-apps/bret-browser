import { vi } from 'vitest'

export const ipcMainHandleMock = vi.fn()
export const ipcMainOnMock = vi.fn()

vi.mock('electron', () => ({
  ipcMain: {
    handle: ipcMainHandleMock,
    on: ipcMainOnMock,
  },
}))
