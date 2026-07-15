import { Protocol, type OpenSpec, type ToolDto } from 'agentos-sdk-ts'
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
}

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

function formatToolLabel(tool: ToolDto, fallbackVersion = '') {
  const server = tool.server
  if (!server) {
    return fallbackVersion
      ? `${DOCUMENT_CONVERTER_SERVER_NAME}:${fallbackVersion}`
      : DOCUMENT_CONVERTER_SERVER_NAME
  }
  const repoPrefix = server.repo?.trim() ? `${server.repo.trim()}/` : ''
  const tagSuffix = server.tag?.trim() ? `:${server.tag.trim()}` : ''
  return `${repoPrefix}${server.name}${tagSuffix}`
}

function toToolOption(tool: ToolDto, fallbackOpenTool?: LoadedOpenTool): DocumentConverterToolOption {
  const fallbackVersion = fallbackOpenTool ? getOpenToolVersion(fallbackOpenTool) : ''
  return {
    id: tool.id,
    label: formatToolLabel(tool, fallbackVersion),
    ...(typeof tool.status === 'string' && tool.status.trim() ? { status: tool.status.trim() } : {}),
    server: {
      repo: tool.server?.repo || '',
      name: tool.server?.name || DOCUMENT_CONVERTER_SERVER_NAME,
      tag: tool.server?.tag || fallbackVersion,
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
