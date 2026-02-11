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
      className="w-full h-screen flex flex-col bg-white relative overflow-hidden text-gray-900"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      {/* Background Decorative Elements */}
      <div className="absolute top-[-10%] right-[-10%] w-[50%] h-[50%] bg-blue-50 rounded-full blur-[120px] opacity-60" />
      <div className="absolute bottom-[-10%] left-[-10%] w-[50%] h-[50%] bg-purple-50 rounded-full blur-[120px] opacity-60" />

      {/* Header with back button */}
      <div className="h-20 flex items-center px-6 relative z-20">
        <button
          onClick={onBack}
          className="flex items-center space-x-2 text-gray-400 hover:text-gray-900 transition-colors group"
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          <span className="text-xl group-hover:-translate-x-1 transition-transform">←</span>
          <span className="text-sm font-medium">返回</span>
        </button>
      </div>
      
      {/* Centered Content Area */}
      <div className="flex-1 flex flex-col items-center justify-center px-8 pb-20 relative z-10">
        <div className="w-full max-w-sm animate-slide-up flex flex-col items-center" style={{ WebkitAppRegion: 'no-drag' } as any}>
          {/* Header */}
          <div className="text-center mb-10 w-full">
            <h2 className="text-3xl font-bold text-gray-900 mb-3 tracking-tight">
              创建账号
            </h2>
            <p className="text-gray-500 text-sm">
              注册以开始使用 Bret 浏览器
            </p>
          </div>
          
          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5 w-full">
            <div className="space-y-4">
              {/* Username */}
              <div className="relative group">
                <input
                  type="text"
                  placeholder="用户名 / 邮箱"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                  className="w-full px-5 py-4 bg-gray-50 text-gray-900 placeholder-gray-400 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition-all disabled:opacity-50"
                  autoFocus
                />
              </div>
              
              {/* Password */}
              <div className="relative group">
                <input
                  type="password"
                  placeholder="密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  className="w-full px-5 py-4 bg-gray-50 text-gray-900 placeholder-gray-400 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition-all disabled:opacity-50"
                />
              </div>

               {/* Confirm Password */}
               <div className="relative group">
                <input
                  type="password"
                  placeholder="确认密码"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={loading}
                  className="w-full px-5 py-4 bg-gray-50 text-gray-900 placeholder-gray-400 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition-all disabled:opacity-50"
                />
              </div>
            </div>
            
            {/* Error Message */}
            {error && (
              <div className="p-4 bg-red-50 border border-red-100 rounded-xl animate-shake">
                <p className="text-red-500 text-xs flex items-center font-medium">
                  <span className="mr-2">⚠️</span> {error}
                </p>
              </div>
            )}
            
            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl transition-all duration-300 hover:shadow-lg hover:shadow-blue-500/20 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-70 disabled:hover:scale-100 disabled:cursor-not-allowed"
            >
              <div className="flex items-center justify-center">
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  '注册并登录'
                )}
              </div>
            </button>
          </form>
          
          {/* Footer Link */}
          <div className="mt-10 text-center">
            <p className="text-xs text-gray-400">
              已有账号？ <button onClick={onLogin} className="text-blue-600 hover:text-blue-700 font-semibold transition-colors">直接登录</button>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
