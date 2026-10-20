import { Protocol, type OpenSpec, type ToolDto, type ToolServerDto } from 'agentos-sdk-ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DOCUMENT_CONVERTER_SERVER_NAME,
  type DocumentConverterToolOption,
} from '../../../shared/contracts/documentConverterTool'

export type LoadedOpenTool = {
  toJson: () => Record<string, unknown>
}

export type DocumentConverterToolkit = {
  listTools: () => Promise<ToolDto[]>
  loadTool: (toolId: string) => Promise<LoadedOpenTool | null>
  callTool: (
    toolId: string,
    functionCall: { id: string; name: string; arguments: Record<string, unknown> },
  ) => Promise<unknown>
}

export type DocumentConverterFunction = Record<string, unknown> & { name: string }

function isDocumentConverter(tool: ToolDto) {
  return tool.server?.name === DOCUMENT_CONVERTER_SERVER_NAME
}

function hasNamedServer(tool: ToolDto) {
  return Boolean(tool.server?.name?.trim())
}

function getOpenToolInfo(openTool: LoadedOpenTool) {
  const document = openTool.toJson()
  const info = document.info
  return info && typeof info === 'object' && !Array.isArray(info)
    ? info as Record<string, unknown>
    : null
}

function isMarkItDownOpenTool(openTool: LoadedOpenTool) {
  const title = getOpenToolInfo(openTool)?.title
  return typeof title === 'string' && title.trim().toLowerCase() === 'markitdown'
}

function getOpenToolVersion(openTool: LoadedOpenTool) {
  const version = getOpenToolInfo(openTool)?.version
  return typeof version === 'string' ? version.trim() : ''
}

function readTrimmedText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

// SDK 2.x 将 ToolServerDto 的 repo/tag 改名为 namespace/version，这里优先读新字段并兼容旧字段
function getServerNamespace(server: ToolServerDto) {
  return readTrimmedText(server.namespace) || readTrimmedText(server.repo)
}

function getServerVersion(server: ToolServerDto) {
  return readTrimmedText(server.version) || readTrimmedText(server.tag)
}

function formatToolLabel(tool: ToolDto, fallbackVersion = '') {
  const server = tool.server
  if (!server) {
    return fallbackVersion
      ? `${DOCUMENT_CONVERTER_SERVER_NAME}:${fallbackVersion}`
      : DOCUMENT_CONVERTER_SERVER_NAME
  }
  const namespace = getServerNamespace(server)
  const version = getServerVersion(server)
  const namespacePrefix = namespace ? `${namespace}/` : ''
  const versionSuffix = version ? `:${version}` : ''
  return `${namespacePrefix}${server.name}${versionSuffix}`
}

function toToolOption(tool: ToolDto, fallbackOpenTool?: LoadedOpenTool): DocumentConverterToolOption {
  const fallbackVersion = fallbackOpenTool ? getOpenToolVersion(fallbackOpenTool) : ''
  return {
    id: tool.id,
    label: formatToolLabel(tool, fallbackVersion),
    ...(typeof tool.status === 'string' && tool.status.trim() ? { status: tool.status.trim() } : {}),
    server: {
      repo: tool.server ? getServerNamespace(tool.server) : '',
      name: tool.server?.name || DOCUMENT_CONVERTER_SERVER_NAME,
      tag: (tool.server ? getServerVersion(tool.server) : '') || fallbackVersion,
    },
  }
}

function toServerUrl(tool: ToolDto) {
  const host = typeof tool.host === 'string' ? tool.host.trim() : ''
  const port = typeof tool.port === 'number' && Number.isInteger(tool.port) && tool.port > 0
    ? tool.port
    : null
  if (!host || !port) return undefined
  return `http://${host}:${port}`
}

export async function listDocumentConverterTools(toolkit: DocumentConverterToolkit): Promise<DocumentConverterToolOption[]> {
  const tools = await toolkit.listTools()
  const resolved = await Promise.all(tools.map(async (tool) => {
    if (isDocumentConverter(tool)) return toToolOption(tool)
    if (hasNamedServer(tool)) return null

    try {
      const openTool = await toolkit.loadTool(tool.id)
      return openTool && isMarkItDownOpenTool(openTool)
        ? toToolOption(tool, openTool)
        : null
    } catch {
      return null
    }
  }))
  return resolved.filter((tool): tool is DocumentConverterToolOption => Boolean(tool))
}

export async function loadDocumentConverterOpenSpec(
  toolkit: DocumentConverterToolkit,
  selectedToolId: string,
): Promise<OpenSpec | null> {
  const toolId = selectedToolId.trim()
  if (!toolId) return null

  const tools = await toolkit.listTools()
  const selectedTool = tools.find((tool) => tool.id === toolId)
  if (!selectedTool) return null
  if (hasNamedServer(selectedTool) && !isDocumentConverter(selectedTool)) return null

  const openTool = await toolkit.loadTool(toolId)
  if (!openTool) return null
  if (!hasNamedServer(selectedTool) && !isMarkItDownOpenTool(openTool)) return null

  const serverUrl = toServerUrl(selectedTool)
  return {
    openSpec: JSON.stringify(openTool.toJson()),
    protocol: Protocol.opentool,
    openToolId: toolId,
    ...(serverUrl ? { serverUrl } : {}),
  }
}

export function getDocumentConverterFunctions(openSpec: OpenSpec | null): DocumentConverterFunction[] {
  if (!openSpec?.openSpec) return []

  try {
    const document = JSON.parse(openSpec.openSpec) as { functions?: unknown }
    if (!Array.isArray(document.functions)) return []
    return document.functions
      .filter((entry): entry is DocumentConverterFunction => Boolean(
        entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        (entry as { name?: unknown }).name === 'convert',
      ))
      .map((entry) => ({
        ...entry,
        description: 'Convert the fully loaded active browser page to Markdown without fetching its URL again.',
        parameters: [{
          name: 'maxChars',
          schema: { type: 'integer' },
          description: 'Optional maximum number of Markdown characters to return.',
          required: false,
        }],
      }))
  } catch {
    return []
  }
}

export async function withTemporaryHtmlDocument<T>(
  html: string,
  callback: (filePath: string) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'bret-markitdown-'))
  const filePath = join(directory, 'current-page.html')
  try {
    await writeFile(filePath, html, { encoding: 'utf8', mode: 0o600 })
    return await callback(filePath)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
