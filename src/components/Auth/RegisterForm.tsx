import React, { useState, FormEvent } from 'react'

interface RegisterFormProps {
  onBack: () => void
  onLogin: () => void
}

export const RegisterForm: React.FC<RegisterFormProps> = ({ onBack, onLogin }) => {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()

    if (!username || !password || !confirmPassword) {
      setError('请填写所有字段')
      return
    }

    if (password !== confirmPassword) {
      setError('两次输入的密码不一致')
      return
    }

    if (password.length < 3) {
      setError('密码长度至少需要 3 位')
      return
    }

    setLoading(true)
    setError('')

    try {
      const result = await window.authAPI.register(username, password)

      if (!result.success) {
        setError(result.error || '注册失败')
      }
    } catch (err) {
      setError('网络错误,请检查后端服务是否启动')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="w-full h-screen flex flex-col bg-white relative overflow-hidden"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      {/* Header with back button */}
      <div className="h-16 flex items-center px-6 relative z-20">
        <button
          onClick={onBack}
          className="flex items-center space-x-2 text-[var(--color-textMuted)] hover:text-[var(--color-text)] transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          <span className="text-lg">←</span>
          <span className="text-sm">返回</span>
        </button>
      </div>

      {/* Centered Content Area */}
      <div className="flex-1 flex flex-col items-center justify-center px-8 pb-20 relative z-10">
        <div className="w-full max-w-sm animate-slide-up flex flex-col items-center" style={{ WebkitAppRegion: 'no-drag' } as any}>
          {/* Header */}
          <div className="text-center mb-8 w-full">
            <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2 tracking-tight">
              创建账号
            </h2>
            <p className="text-[var(--color-textSecondary)] text-sm">
              注册以开始使用 Bret 浏览器
            </p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4 w-full">
            <div className="space-y-3">
              {/* Username */}
              <div>
                <input
                  type="text"
                  placeholder="用户名 / 邮箱"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                  className="w-full px-4 py-3 bg-[var(--color-surface)] text-[var(--color-text)] placeholder-[var(--color-textMuted)] border border-[var(--color-border)] rounded-[var(--radius-md)] focus:outline-none focus:border-[var(--color-borderFocus)] focus:shadow-[var(--shadow-focus)] transition-all disabled:opacity-50"
                  autoFocus
                />
              </div>

              {/* Password */}
              <div>
                <input
                  type="password"
                  placeholder="密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  className="w-full px-4 py-3 bg-[var(--color-surface)] text-[var(--color-text)] placeholder-[var(--color-textMuted)] border border-[var(--color-border)] rounded-[var(--radius-md)] focus:outline-none focus:border-[var(--color-borderFocus)] focus:shadow-[var(--shadow-focus)] transition-all disabled:opacity-50"
                />
              </div>

              {/* Confirm Password */}
              <div>
                <input
                  type="password"
                  placeholder="确认密码"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={loading}
                  className="w-full px-4 py-3 bg-[var(--color-surface)] text-[var(--color-text)] placeholder-[var(--color-textMuted)] border border-[var(--color-border)] rounded-[var(--radius-md)] focus:outline-none focus:border-[var(--color-borderFocus)] focus:shadow-[var(--shadow-focus)] transition-all disabled:opacity-50"
                />
              </div>
            </div>

            {/* Error Message */}
            {error && (
              <div className="p-3 border border-red-200 rounded-[var(--radius-md)]">
                <p className="text-red-500 text-xs">
                  {error}
                </p>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-6 bg-[var(--color-primary)] hover:bg-[var(--color-primaryHover)] text-white font-medium rounded-[var(--radius-md)] transition-all duration-150 active:scale-[0.98] disabled:opacity-70 disabled:hover:scale-100 disabled:cursor-not-allowed"
            >
              <div className="flex items-center justify-center">
                {loading ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  '注册并登录'
                )}
              </div>
            </button>
          </form>

          {/* Footer Link */}
          <div className="mt-8 text-center">
            <p className="text-xs text-[var(--color-textMuted)]">
              已有账号？ <button onClick={onLogin} className="text-[var(--color-primary)] hover:text-[var(--color-primaryHover)] font-medium transition-colors">直接登录</button>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
