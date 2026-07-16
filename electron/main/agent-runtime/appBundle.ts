import type { AppBundle } from 'agentos-sdk-ts'
import {
  DOCUMENT_CONVERTER_SERVER_NAME,
  DOCUMENT_CONVERTER_SERVER_REF,
} from '../../../shared/contracts/documentConverterTool'

const DEFAULT_AGENTOS_BUNDLE_ID = process.env.BRET_AGENTOS_BUNDLE_ID || 'com.litevar.bretBrowser'
const DEFAULT_AGENTOS_APP_GROUP_ID = process.env.BRET_AGENTOS_APP_GROUP_ID || 'com.litevar.bretBrowser.shared'

export const BRET_AGENTOS_APP_BUNDLE: AppBundle = {
  bundleId: DEFAULT_AGENTOS_BUNDLE_ID,
  appGroupId: DEFAULT_AGENTOS_APP_GROUP_ID,
  opentoolServers: [{
    ref: DOCUMENT_CONVERTER_SERVER_REF,
    name: DOCUMENT_CONVERTER_SERVER_NAME,
  }],
}
