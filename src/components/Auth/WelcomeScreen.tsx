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
      <div className="text-center max-w-sm px-8 relative z-10 flex flex-col items-center">
        {/* Logo Section - Minimal */}
        <div className="mb-10 animate-zoom-in">
          <div className="w-20 h-20 mx-auto rounded-[var(--radius-lg)] border border-[var(--color-border)] overflow-hidden">
            <img
              src={logoBg}
              alt="Bret Browser Logo"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Title & Tagline */}
        <div className="space-y-2 mb-10 animate-slide-up [animation-delay:150ms]">
          <h1 className="text-2xl font-semibold text-[var(--color-text)] tracking-tight">
            Bret Browser
          </h1>
          <p className="text-[var(--color-textSecondary)] text-sm">
            AI 驱动的下一代智能浏览器
          </p>
        </div>

        {/* Feature List - Minimal Card */}
        <div className="space-y-3 mb-10 text-left border border-[var(--color-border)] p-5 rounded-[var(--radius-md)] animate-slide-up [animation-delay:300ms] w-full">
          <div className="flex items-center space-x-3">
            <div className="w-1 h-1 rounded-full bg-[var(--color-primary)]" />
            <p className="text-sm text-[var(--color-text)]">深度集成的 AI 助手，随处可用</p>
          </div>
          <div className="flex items-center space-x-3">
            <div className="w-1 h-1 rounded-full bg-[var(--color-accent)]" />
            <p className="text-sm text-[var(--color-text)]">自动化操作，让 AI 替您完成任务</p>
          </div>
        </div>

        {/* Login Button - Primary Blue */}
        <button
          onClick={onLogin}
          className="w-full py-3 px-6 bg-[var(--color-primary)] text-white font-medium rounded-[var(--radius-md)] transition-all duration-150 hover:bg-[var(--color-primaryHover)] active:scale-[0.98] animate-slide-up [animation-delay:450ms]"
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          立即登录
        </button>

        <p className="mt-8 text-xs text-[var(--color-textMuted)] animate-fade-in [animation-delay:600ms]">
          登录即表示您同意我们的服务条款和隐私政策
        </p>
      </div>
    </div>
  )
}
