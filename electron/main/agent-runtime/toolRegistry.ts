type JsonSchema = {
  type?: string | string[]
  description?: string
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
  enum?: unknown[]
  required?: string[]
  additionalProperties?: boolean
}

type ToolDefinition = {
  name: string
  description: string
  parameters: JsonSchema
}

export type AgentSurface = 'sidebar' | 'fullpage'

const SIDEBAR_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'snapshot',
    description: 'Inspect the active page and return a semantic snapshot with stable element IDs before interacting.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'elementAction',
    description: 'Interact with an element on the active page by stable element ID.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['click', 'input', 'select', 'focus', 'blur', 'hover', 'scrollIntoView'] },
        id: { type: ['string', 'number'] },
        value: { type: 'string' },
        label: { type: 'string' },
        clear: { type: 'boolean' },
        align: { type: 'string', enum: ['start', 'center', 'end', 'nearest'] },
        frameId: { type: 'number' },
      },
      required: ['action', 'id'],
      additionalProperties: false,
    },
  },
  {
    name: 'navigate',
    description: 'Navigate the active tab or open a URL in a new tab.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['to', 'back', 'forward', 'refresh'] },
        url: { type: 'string' },
        newTab: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'tabs',
    description: 'List, create, switch, or close browser tabs.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'new', 'close', 'switch'] },
        id: { type: ['string', 'number'] },
        url: { type: 'string' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'keyboard',
    description: 'Type text, press keys, or send keyboard shortcuts to the active page.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['press', 'type', 'shortcut'] },
        key: { type: 'string' },
        text: { type: 'string' },
        modifiers: { type: 'array', items: { type: 'string' } },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'pageAction',
    description: 'Scroll or wait on the active page when a specific element action is not needed.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['scroll', 'wait'] },
        direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
        amount: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
        ms: { type: 'number' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'takeScreenshot',
    description: 'Capture the active page for visual confirmation.',
    parameters: {
      type: 'object',
      properties: {
        rect: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' },
          },
          required: ['x', 'y', 'width', 'height'],
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'getPageInfo',
    description: 'Read high-level metadata about the active page.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'getRuntimeContext',
    description: 'Read the current runtime context, including time, timezone, browser language, and browser settings.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'extract',
    description: 'Extract data from the active page by element id or script.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: ['string', 'number'] },
        script: { type: 'string' },
        frameId: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'waitFor',
    description: 'Wait for a specific element or text to appear on the active page.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: ['string', 'number'] },
        text: { type: 'string' },
        timeoutMs: { type: 'number' },
        intervalMs: { type: 'number' },
        frameId: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
]

const FULLPAGE_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'getRuntimeContext',
    description: 'Read the current runtime context, including time, timezone, browser language, and browser settings.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'navigateToUrl',
    description: 'Open a URL in a new page tab. Do not assume sidebar mode will open automatically.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'searchWeb',
    description: 'Search the web for a query and open the results page in a new tab. Do not assume sidebar mode will open automatically.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
]

export function getOpenToolFunctionsForSurface(surface: AgentSurface): Array<{
  name: string
  description: string
  parameters: Array<{
    name: string
    schema: Record<string, unknown>
    required: boolean
    description?: string
  }>
}> {
  const definitions = surface === 'sidebar' ? SIDEBAR_TOOL_DEFINITIONS : FULLPAGE_TOOL_DEFINITIONS
  return definitions.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: toOpenToolParameters(tool.parameters),
  }))
}

function toOpenToolParameters(schema: JsonSchema | undefined): Array<{
  name: string
  schema: Record<string, unknown>
  required: boolean
  description?: string
}> {
  const properties = schema?.properties || {}
  const requiredSet = new Set(Array.isArray(schema?.required) ? schema.required : [])

  return Object.entries(properties).map(([name, propertySchema]) => ({
    name,
    schema: toOpenToolSchema(propertySchema),
    required: requiredSet.has(name),
    ...(propertySchema.description ? { description: propertySchema.description } : {}),
  }))
}

function toOpenToolSchema(schema: JsonSchema | undefined): Record<string, unknown> {
  const resolvedType = resolveSchemaType(schema?.type)
  const result: Record<string, unknown> = { type: resolvedType }

  if (schema?.description) result.description = schema.description
  if (Array.isArray(schema?.enum) && schema.enum.length) result.enum = schema.enum
  if (schema?.items) result.items = toOpenToolSchema(schema.items)
  if (schema?.properties && Object.keys(schema.properties).length) {
    result.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toOpenToolSchema(value)])
    )
  }
  if (Array.isArray(schema?.required) && schema.required.length) result.required = schema.required

  return result
}

function resolveSchemaType(type: string | string[] | undefined): string {
  if (Array.isArray(type)) {
    if (type.includes('string')) return 'string'
    if (type.includes('integer')) return 'integer'
    if (type.includes('number')) return 'number'
    if (type.includes('boolean')) return 'boolean'
    if (type.includes('array')) return 'array'
    if (type.includes('object')) return 'object'
  }

  switch (type) {
    case 'integer':
    case 'number':
    case 'boolean':
    case 'array':
    case 'object':
    case 'string':
      return type
    default:
      return 'string'
  }
}
