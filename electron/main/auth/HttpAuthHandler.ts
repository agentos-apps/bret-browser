import { app, BrowserWindow } from 'electron'
import type {
  AuthenticationResponseDetails,
  AuthInfo,
  Event,
  WebContents,
} from 'electron'

export type HttpAuthCredentials = {
  username: string
  password: string
}

type HttpAuthPrompt = (options: {
  parent: BrowserWindow | null
  requestUrl: string
  authInfo: AuthInfo
  webContents: WebContents
}) => Promise<HttpAuthCredentials | null>

type HttpAuthLoginHandler = (
  event: Event,
  webContents: WebContents,
  details: AuthenticationResponseDetails,
  authInfo: AuthInfo,
  callback: (username?: string, password?: string) => void,
) => void

export function createHttpAuthLoginHandler(
  getParentWindow: () => BrowserWindow | null,
  prompt: HttpAuthPrompt = showHttpAuthDialog,
): HttpAuthLoginHandler {
  return (event, webContents, details, authInfo, callback) => {
    // Electron cancels HTTP authentication by default. Taking ownership of the
    // challenge lets us collect credentials and continue the original request.
    event.preventDefault()

    void prompt({
      parent: getParentWindow(),
      requestUrl: details.url,
      authInfo,
      webContents,
    }).then(
      (credentials) => {
        if (!credentials) {
          callback()
          return
        }
        callback(credentials.username, credentials.password)
      },
      () => callback(),
    )
  }
}

export function registerHttpAuthHandler(getParentWindow: () => BrowserWindow | null): () => void {
  const handler = createHttpAuthLoginHandler(getParentWindow)
  app.on('login', handler)
  return () => app.removeListener('login', handler)
}

async function showHttpAuthDialog(options: {
  parent: BrowserWindow | null
  requestUrl: string
  authInfo: AuthInfo
  webContents: WebContents
}): Promise<HttpAuthCredentials | null> {
  const { parent, requestUrl, authInfo, webContents } = options
  const authWindow = new BrowserWindow({
    ...(parent && !parent.isDestroyed() ? { parent, modal: true } : {}),
    title: 'Sign in',
    width: 440,
    height: 360,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })

  const closeDialog = () => {
    if (!authWindow.isDestroyed()) authWindow.close()
  }
  webContents.once('destroyed', closeDialog)

  try {
    await authWindow.loadURL(buildDialogDataUrl(requestUrl, authInfo))
    if (authWindow.isDestroyed()) return null

    authWindow.show()
    const credentials = await authWindow.webContents.executeJavaScript(`
      new Promise((resolve) => {
        const form = document.getElementById('auth-form')
        const username = document.getElementById('username')
        const password = document.getElementById('password')
        document.getElementById('cancel').addEventListener('click', () => resolve(null), { once: true })
        form.addEventListener('submit', (event) => {
          event.preventDefault()
          resolve({ username: username.value, password: password.value })
        }, { once: true })
        document.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') resolve(null)
        })
        username.focus()
      })
    `, true) as HttpAuthCredentials | null

    return credentials
  } catch {
    return null
  } finally {
    webContents.removeListener('destroyed', closeDialog)
    closeDialog()
  }
}

function buildDialogDataUrl(requestUrl: string, authInfo: AuthInfo): string {
  const target = formatAuthTarget(requestUrl, authInfo)
  const detail = authInfo.isProxy
    ? `The proxy ${target} requires a username and password.`
    : `${target} requires a username and password.`
  const realm = authInfo.realm ? `<p class="realm">Realm: ${escapeHtml(authInfo.realm)}</p>` : ''
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>Sign in</title>
  <style>
    :root { color-scheme: light dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #fff; color: #202124; }
    main { width: 100%; padding: 28px 32px 24px; }
    h1 { margin: 0 0 12px; font-size: 23px; font-weight: 600; }
    .detail, .realm { margin: 0 0 6px; color: #4b5563; font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
    .realm { margin-bottom: 18px; }
    form { margin-top: 20px; }
    label { display: grid; grid-template-columns: 90px 1fr; align-items: center; gap: 12px; margin-top: 14px; font-size: 14px; }
    input { width: 100%; height: 38px; padding: 6px 10px; border: 1px solid #c7c9cc; border-radius: 8px; background: #fff; color: #202124; font: inherit; outline: none; }
    input:focus { border-color: #0b57d0; box-shadow: 0 0 0 2px rgba(11, 87, 208, .18); }
    .actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 24px; }
    button { min-width: 88px; height: 38px; padding: 0 18px; border: 0; border-radius: 19px; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
    #cancel { background: #dbe8ff; color: #174ea6; }
    #submit { background: #0b57d0; color: #fff; }
    @media (prefers-color-scheme: dark) {
      body { background: #292a2d; color: #f1f3f4; }
      .detail, .realm { color: #bdc1c6; }
      input { background: #202124; border-color: #5f6368; color: #f1f3f4; }
      #cancel { background: #3c4043; color: #8ab4f8; }
    }
  </style>
</head>
<body>
  <main>
    <h1>Sign in</h1>
    <p class="detail">${escapeHtml(detail)}</p>
    ${realm}
    <form id="auth-form">
      <label>Username <input id="username" name="username" autocomplete="username"></label>
      <label>Password <input id="password" name="password" type="password" autocomplete="current-password"></label>
      <div class="actions">
        <button id="cancel" type="button">Cancel</button>
        <button id="submit" type="submit">Sign in</button>
      </div>
    </form>
  </main>
</body>
</html>`

  return `data:text/html;charset=UTF-8,${encodeURIComponent(html)}`
}

function formatAuthTarget(requestUrl: string, authInfo: AuthInfo): string {
  try {
    return new URL(requestUrl).origin
  } catch {
    const port = authInfo.port > 0 ? `:${authInfo.port}` : ''
    return `${authInfo.host}${port}`
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}
