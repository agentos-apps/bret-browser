import React from 'react'
import logoBg from '@/assets/images/logo_bg.png'

interface WelcomeScreenProps {
  onLogin: () => void
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onLogin }) => {
  return (
    <div
      className="w-full h-screen flex flex-col items-center justify-center bg-white overflow-hidden relative"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      {/* Background Decorative Elements - Soft Light Theme */}
      <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-blue-50 rounded-full blur-[120px] opacity-60" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-purple-50 rounded-full blur-[120px] opacity-60" />

      <div className="text-center max-w-sm px-8 relative z-10 flex flex-col items-center">
        {/* Logo Section */}
        <div className="mb-10 animate-zoom-in">
          <div className="relative inline-block">
            <div className="absolute inset-0  blur-2xl opacity-10 rounded-full" />
            <div className="w-24 h-24 mx-auto rounded-[2rem] bg-gradient-to-br flex items-center justify-center shadow-2xl shadow-blue-500/20 relative border border-white overflow-hidden">
              <img
                src={logoBg}
                alt="Bret Browser Logo"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Title & Tagline */}
        <div className="space-y-3 mb-12 animate-slide-up [animation-delay:150ms]">
          <h1 className="text-3xl font-bold text-gray-900 tracking-tight">
            Bret Browser
          </h1>
          <p className="text-gray-500 text-base leading-relaxed">
            AI 驱动的下一代智能浏览器
          </p>
        </div>

        {/* Feature List (Subtle Card) */}
        <div className="space-y-4 mb-12 text-left bg-gray-50 p-6 rounded-2xl border border-gray-100 shadow-sm animate-slide-up [animation-delay:300ms] w-full">
          <div className="flex items-start space-x-3">
            <div className="w-5 h-5 rounded-full bg-blue-500/10 flex items-center justify-center mt-0.5">
              <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />
            </div>
            <p className="text-sm text-gray-700 font-medium">深度集成的 AI 助手，随处可用</p>
          </div>
          <div className="flex items-start space-x-3">
            <div className="w-5 h-5 rounded-full bg-purple-500/10 flex items-center justify-center mt-0.5">
              <div className="w-1.5 h-1.5 rounded-full bg-purple-600" />
            </div>
            <p className="text-sm text-gray-700 font-medium">自动化操作，让 AI 替您完成任务</p>
          </div>
        </div>

        {/* Login Button */}
        <button
          onClick={onLogin}
          className="group w-full py-4 px-6 bg-gray-900 text-white font-semibold rounded-xl transition-all duration-300 hover:bg-gray-800 hover:shadow-xl hover:shadow-gray-200 hover:scale-[1.02] active:scale-[0.98] animate-slide-up [animation-delay:450ms]"
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          立即登录
        </button>

        <p className="mt-8 text-xs text-gray-400 animate-fade-in [animation-delay:600ms]">
          登录即表示您同意我们的服务条款和隐私政策
        </p>
      </div>
    </div>
  )
}