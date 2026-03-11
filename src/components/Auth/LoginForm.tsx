import React, { useState, FormEvent } from 'react'

interface LoginFormProps {
  onBack: () => void
  onRegister: () => void
}

export const LoginForm: React.FC<LoginFormProps> = ({ onBack, onRegister }) => {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()

    if (!username || !password) {
      setError('请输入用户名和密码')
      return
    }

    setLoading(true)
    setError('')

    try {
      const result = await window.authAPI.login(username, password)
      if (!result.success) {
        setError(result.error || '登录失败')
      }
    } catch {
      setError('网络错误,请检查后端服务是否启动')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="w-full h-screen flex flex-col relative overflow-hidden bret-app-shell" style={{ WebkitAppRegion: 'drag' } as any}>
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-[-8%] top-[-10%] h-72 w-72 rounded-full bg-[rgba(31,111,235,0.1)] blur-3xl" />
        <div className="absolute right-[-10%] bottom-[-18%] h-80 w-80 rounded-full bg-[rgba(18,128,92,0.08)] blur-3xl" />
      </div>

      <div className="h-16 flex items-center px-6 relative z-20">
        <button
          onClick={onBack}
          className="flex items-center space-x-2 text-[var(--text-faint)] hover:text-[var(--text)] transition-colors border-none bg-transparent"
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          <span className="text-lg">←</span>
          <span className="text-sm">返回</span>
        </button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-8 pb-20 relative z-10">
        <div className="w-full max-w-[430px] animate-slide-up flex flex-col items-center rounded-[30px] px-8 py-9 bret-glass-panel" style={{ WebkitAppRegion: 'no-drag' } as any}>
          <div className="text-center mb-8 w-full">
            <div className="bret-chip bret-chip-primary mx-auto mb-4">账号访问</div>
            <h2 className="text-[28px] font-semibold text-[var(--text)] mb-2 tracking-[-0.04em]">欢迎回来</h2>
            <p className="text-[var(--text-soft)] text-sm leading-6">登录以同步浏览器偏好、LLM 设置与会话状态。</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 w-full">
            <div className="space-y-3">
              <input
                type="text"
                placeholder="用户名 / 邮箱"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={loading}
                className="w-full px-4 py-3 bg-white/90 text-[var(--text)] placeholder-[var(--text-faint)] border border-[var(--line)] rounded-[16px] focus:outline-none transition-all disabled:opacity-50"
                autoFocus
              />

              <input
                type="password"
                placeholder="密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                className="w-full px-4 py-3 bg-white/90 text-[var(--text)] placeholder-[var(--text-faint)] border border-[var(--line)] rounded-[16px] focus:outline-none transition-all disabled:opacity-50"
              />
            </div>

            {error && (
              <div className="p-3 border border-[rgba(201,58,47,0.2)] bg-[var(--danger-soft)] rounded-[16px]">
                <p className="text-[var(--danger)] text-xs">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-6 text-white font-medium rounded-[16px] transition-all duration-150 disabled:opacity-70 disabled:hover:scale-100 disabled:cursor-not-allowed bret-solid-button"
            >
              <div className="flex items-center justify-center">
                {loading ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  '登录'
                )}
              </div>
            </button>
          </form>

          <div className="mt-8 text-center">
            <p className="text-xs text-[var(--text-faint)]">
              还没有账号？
              <button onClick={onRegister} className="text-[var(--primary)] hover:text-[var(--primary-hover)] font-medium transition-colors border-none bg-transparent p-0 ml-1">
                立即创建
              </button>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
