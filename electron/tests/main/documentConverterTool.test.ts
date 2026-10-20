import { access, readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { Protocol } from 'agentos-sdk-ts'
import {
  getDocumentConverterFunctions,
  listDocumentConverterTools,
  loadDocumentConverterOpenSpec,
  withTemporaryHtmlDocument,
} from '../../main/agent-runtime/documentConverterTool'

function createSdk() {
  return {
    listTools: vi.fn(async () => [
      {
        id: 'markitdown-1',
        alias: 'markitdown',
        host: '127.0.0.1',
        port: 9010,
        status: 'running',
        server: {
          repo: 'native',
          name: 'opentool-server-markitdown',
          tag: '0.1.0',
        },
      },
      {
        id: 'other-1',
        server: {
          repo: 'native',
          name: 'opentool-server-websearch',
          tag: '0.2.0',
        },
      },
    ]),
    loadTool: vi.fn(async () => ({
      toJson: () => ({ opentool: '0.1.0', info: { title: 'MarkItDown' }, functions: [] }),
    })),
  }
}

describe('documentConverterTool', () => {
  it('only exposes toolkit entries owned by the MarkItDown server', async () => {
    const sdk = createSdk()

    await expect(listDocumentConverterTools(sdk as never)).resolves.toEqual([
      {
        id: 'markitdown-1',
        label: 'native/opentool-server-markitdown:0.1.0',
        status: 'running',
        server: {
          repo: 'native',
          name: 'opentool-server-markitdown',
          tag: '0.1.0',
        },
      },
    ])
  })

  it('reads namespace/version from SDK 2.x server metadata', async () => {
    const sdk = {
      listTools: vi.fn(async () => [{
        id: 'markitdown-2',
        host: '127.0.0.1',
        port: 9010,
        status: 'running',
        server: {
          namespace: 'native',
          name: 'opentool-server-markitdown',
          version: '0.3.0',
        },
      }]),
      loadTool: vi.fn(),
    }

    await expect(listDocumentConverterTools(sdk as never)).resolves.toEqual([
      {
        id: 'markitdown-2',
        label: 'native/opentool-server-markitdown:0.3.0',
        status: 'running',
        server: {
          repo: 'native',
          name: 'opentool-server-markitdown',
          tag: '0.3.0',
        },
      },
    ])
  })

  it('loads the selected tool as an AgentOS OpenSpec', async () => {
    const sdk = createSdk()

    await expect(loadDocumentConverterOpenSpec(sdk as never, 'markitdown-1')).resolves.toEqual({
      openSpec: JSON.stringify({ opentool: '0.1.0', info: { title: 'MarkItDown' }, functions: [] }),
      protocol: Protocol.opentool,
      openToolId: 'markitdown-1',
      serverUrl: 'http://127.0.0.1:9010',
    })
    expect(sdk.loadTool).toHaveBeenCalledWith('markitdown-1')
  })

  it('falls back to the OpenTool title when the live backend omits server metadata', async () => {
    const sdk = {
      listTools: vi.fn(async () => [{
        id: 'markitdown-without-server',
        alias: '2074371982903873536',
        host: '127.0.0.1',
        port: 9010,
        status: 'running',
        serverId: 'server-1',
      }]),
      loadTool: vi.fn(async () => ({
        toJson: () => ({
          opentool: '1.0.0',
          info: { title: 'MarkItDown', version: '0.1.0' },
          functions: [],
        }),
      })),
    }

    await expect(listDocumentConverterTools(sdk as never)).resolves.toEqual([{
      id: 'markitdown-without-server',
      label: 'opentool-server-markitdown:0.1.0',
      status: 'running',
      server: {
        repo: '',
        name: 'opentool-server-markitdown',
        tag: '0.1.0',
      },
    }])
    await expect(loadDocumentConverterOpenSpec(sdk as never, 'markitdown-without-server')).resolves.toMatchObject({
      protocol: Protocol.opentool,
      openToolId: 'markitdown-without-server',
      serverUrl: 'http://127.0.0.1:9010',
    })
  })

  it('does not load a selected id owned by another server', async () => {
    const sdk = createSdk()

    await expect(loadDocumentConverterOpenSpec(sdk as never, 'other-1')).resolves.toBeNull()
    expect(sdk.loadTool).not.toHaveBeenCalled()
  })

  it('extracts converter functions for Bret callback registration', () => {
    expect(getDocumentConverterFunctions({
      openSpec: JSON.stringify({
        functions: [
          { name: 'convert', description: 'Convert a document.' },
          { description: 'missing name' },
        ],
      }),
      protocol: Protocol.opentool,
    })).toEqual([{
      name: 'convert',
      description: 'Convert the fully loaded active browser page to Markdown without fetching its URL again.',
      parameters: [{
        name: 'maxChars',
        schema: { type: 'integer' },
        description: 'Optional maximum number of Markdown characters to return.',
        required: false,
      }],
    }])
  })

  it('writes loaded HTML to a private temporary file and always removes it', async () => {
    let temporaryPath = ''
    const result = await withTemporaryHtmlDocument('<html><body>loaded</body></html>', async (filePath) => {
      temporaryPath = filePath
      await expect(readFile(filePath, 'utf8')).resolves.toContain('loaded')
      return 'converted'
    })

    expect(result).toBe('converted')
    await expect(access(temporaryPath)).rejects.toThrow()
  })

  it('removes the temporary HTML when conversion fails', async () => {
    let temporaryPath = ''
    await expect(withTemporaryHtmlDocument('<html></html>', async (filePath) => {
      temporaryPath = filePath
      throw new Error('conversion failed')
    })).rejects.toThrow('conversion failed')

    await expect(access(temporaryPath)).rejects.toThrow()
  })
})
