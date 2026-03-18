import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const ipcMainHandleMock = vi.fn()
  const appGetVersionMock = vi.fn(() => '1.0.0')
  const existsSyncMock = vi.fn(() => true)
  const autoUpdater = {
    autoDownload: true,
    disableWebInstaller: true,
    allowDowngrade: true,
    on: vi.fn(),
    once: vi.fn(),
    removeListener: vi.fn(),
    checkForUpdatesAndNotify: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
  }

  return {
    ipcMainHandleMock,
    appGetVersionMock,
    existsSyncMock,
    autoUpdater,
  }
})

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron')
  return {
    ...actual,
    app: {
      isPackaged: true,
      getVersion: mocks.appGetVersionMock,
    },
    ipcMain: {
      handle: mocks.ipcMainHandleMock,
    },
  }
})

vi.mock('node:module', async () => {
  const actual = await vi.importActual<typeof import('node:module')>('node:module')
  return {
    ...actual,
    createRequire: vi.fn(() => vi.fn(() => ({ autoUpdater: mocks.autoUpdater }))),
  }
})

vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
  return {
    ...actual,
    default: {
      ...actual.default,
      existsSync: mocks.existsSyncMock,
    },
    existsSync: mocks.existsSyncMock,
  }
})

function createWindow() {
  return {
    isDestroyed: vi.fn(() => false),
    webContents: {
      send: vi.fn(),
    },
  } as unknown as Electron.BrowserWindow
}

describe('update', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.appGetVersionMock.mockReturnValue('1.0.0')
    mocks.existsSyncMock.mockReturnValue(true)
    mocks.autoUpdater.autoDownload = true
    mocks.autoUpdater.disableWebInstaller = true
    mocks.autoUpdater.allowDowngrade = true
  })

  it('多次创建窗口时只注册一次更新 IPC handler', async () => {
    const { update } = await import('../../main/update')

    update(createWindow())
    update(createWindow())

    expect(mocks.ipcMainHandleMock).toHaveBeenCalledTimes(3)
    expect(mocks.ipcMainHandleMock.mock.calls.map(([channel]) => channel)).toEqual([
      'check-update',
      'start-download',
      'quit-and-install',
    ])
  })

  it('更新事件始终发送到最新窗口', async () => {
    const { update } = await import('../../main/update')
    const firstWindow = createWindow()
    const secondWindow = createWindow()

    update(firstWindow)
    update(secondWindow)

    const updateAvailableListener = mocks.autoUpdater.on.mock.calls.find(([event]) => event === 'update-available')?.[1]

    expect(updateAvailableListener).toBeTypeOf('function')

    updateAvailableListener?.({ version: '2.0.0' })

    expect(firstWindow.webContents.send).not.toHaveBeenCalled()
    expect(secondWindow.webContents.send).toHaveBeenCalledWith('update-can-available', {
      update: true,
      version: '1.0.0',
      newVersion: '2.0.0',
    })
  })
})
