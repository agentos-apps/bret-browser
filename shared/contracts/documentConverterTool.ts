export const DOCUMENT_CONVERTER_SERVER_NAME = 'opentool-server-markitdown'

export type DocumentConverterToolOption = {
  id: string
  label: string
  status?: string
  server: {
    repo: string
    name: string
    tag: string
  }
}
