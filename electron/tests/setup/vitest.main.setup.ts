import { afterEach, beforeEach, vi } from 'vitest'
import { ipcMainHandleMock, ipcMainOnMock } from './electron-mocks'

beforeEach(() => {
  ipcMainHandleMock.mockReset()
  ipcMainOnMock.mockReset()
  vi.unstubAllGlobals()
})

afterEach(() => {
  vi.clearAllMocks()
})
