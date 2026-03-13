function resolveGithubPublishConfig() {
  const repository = process.env.GITHUB_REPOSITORY
  const [ownerFromEnv, repoFromEnv] = repository ? repository.split('/') : []
  const owner = process.env.BRET_GH_OWNER || ownerFromEnv
  const repo = process.env.BRET_GH_REPO || repoFromEnv

  if (!owner || !repo) {
    return null
  }

  return {
    provider: 'github',
    owner,
    repo,
    releaseType: process.env.BRET_GH_RELEASE_TYPE || 'release',
  }
}

function resolveGenericPublishConfig() {
  const url = process.env.BRET_UPDATE_BASE_URL
  if (!url) {
    return null
  }

  return {
    provider: 'generic',
    channel: process.env.BRET_UPDATE_CHANNEL || 'latest',
    url,
  }
}

function resolvePublishConfig() {
  return resolveGenericPublishConfig() || resolveGithubPublishConfig() || undefined
}

module.exports = {
  appId: 'com.litevar.bret-browser',
  productName: 'Bret 浏览器',
  asar: true,
  directories: {
    output: 'release/${version}',
    buildResources: 'build',
  },
  files: [
    'dist-electron',
    'dist',
  ],
  extraResources: [
    {
      from: 'backend/dist',
      to: 'backend',
      filter: [
        'bret',
        'bret.exe',
      ],
    },
  ],
  mac: {
    icon: 'build/icon.icns',
    artifactName: '${productName}_${version}.${ext}',
    target: [
      'dmg',
      'zip',
    ],
    category: 'public.app-category.productivity',
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: process.env.BRET_ENABLE_NOTARIZE === '1',
  },
  dmg: {
    sign: false,
  },
  win: {
    target: [
      {
        target: 'nsis',
        arch: [
          'x64',
        ],
      },
    ],
    artifactName: '${productName}_${version}.${ext}',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    deleteAppDataOnUninstall: false,
  },
  publish: resolvePublishConfig(),
}
