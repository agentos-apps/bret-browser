export interface AuthUser {
  id: string
  username: string
}

export type AuthCheckState = 'authenticated' | 'need_login' | 'error'

export interface AuthCheckResult {
  state: AuthCheckState
  user?: AuthUser
  reason?: string
}

export interface AuthLoginResult {
  success: boolean
  error?: string
  user?: AuthUser
}

export type AuthStateChangedState = AuthCheckState | 'welcome'

export interface AuthStateChangedPayload {
  state: AuthStateChangedState
  user?: AuthUser
  reason?: string
}

export type HostAuthViewState =
  | 'loading'
  | 'welcome'
  | 'login'
  | 'register'
  | 'terms'
  | 'privacy'
  | 'authenticated'
