import React from 'react'

export const LoadingScreen: React.FC = () => {
  return (
    <div className="w-full h-screen flex items-center justify-center bg-white relative overflow-hidden">
      <div className="text-center relative z-10 animate-fade-in">
        {/* Minimal Spinner */}
        <div className="relative w-12 h-12 mx-auto mb-6">
          <div className="absolute inset-0 border border-[var(--color-border)] rounded-full" />
          <div className="absolute inset-0 border border-transparent border-t-[var(--color-primary)] rounded-full animate-spin" />
        </div>

        <div className="space-y-2">
          <h3 className="text-[var(--color-text)] text-base font-medium tracking-tight">
            正在启动 Bret
          </h3>
          <p className="text-[var(--color-textMuted)] text-sm animate-pulse">
            检查认证状态...
          </p>
        </div>
      </div>
    </div>
  )
}
