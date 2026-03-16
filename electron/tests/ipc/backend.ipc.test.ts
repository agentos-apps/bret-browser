import { describe, expect, it } from 'vitest'
import { registerBackendHandlers } from '../../main/ipc/backend.ipc'
import { ipcMainHandleMock } from '../setup/electron-mocks'

describe('registerBackendHandlers', () => {
  it('注册 backend:get-config 并优先返回 manager 配置', async () => {
    const getConfig = () => ({ baseUrl: 'http://127.0.0.1:9000', managed: true, pid: 123 })
    registerBackendHandlers({
      backendProcessManager: { getConfig },
    } as never)

    expect(ipcMainHandleMock).toHaveBeenCalledTimes(1)
    expect(ipcMainHandleMock).toHaveBeenCalledWith('backend:get-config', expect.any(Function))

    const handler = ipcMainHandleMock.mock.calls[0][1]
    await expect(handler()).resolves.toEqual(getConfig())
  })

  it('在没有 backend manager 时返回默认配置', async () => {
    registerBackendHandlers({ backendProcessManager: null } as never)

    const handler = ipcMainHandleMock.mock.calls[0][1]
    await expect(handler()).resolves.toEqual({
      baseUrl: 'http://127.0.0.1:8080',
      managed: false,
      pid: null,
    })
  })
})
