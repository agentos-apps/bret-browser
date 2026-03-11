import React from 'react'

export const LoadingScreen: React.FC = () => {
  return (
    <div className="w-full h-screen flex items-center justify-center relative overflow-hidden bret-app-shell">
      <div className="absolute inset-0 pointer-events-none opacity-80">
        <div className="absolute left-[-10%] top-[-14%] h-72 w-72 rounded-full bg-[rgba(31,111,235,0.08)] blur-3xl" />
        <div className="absolute right-[-8%] bottom-[-12%] h-72 w-72 rounded-full bg-[rgba(18,128,92,0.08)] blur-3xl" />
      </div>

      <div className="text-center relative z-10 animate-fade-in px-8 py-10 rounded-[28px] bret-glass-panel min-w-[320px]">
        <div className="relative w-14 h-14 mx-auto mb-6">
          <div className="absolute inset-0 rounded-full border border-[var(--line)] bg-white/70" />
          <div className="absolute inset-[5px] rounded-full border-2 border-transparent border-t-[var(--primary)] border-r-[var(--primary)] animate-spin" />
        </div>

        <div className="space-y-2">
          <h3 className="text-[var(--text)] text-base font-semibold tracking-tight">正在启动 Bret</h3>
          <p className="text-[var(--text-soft)] text-sm animate-pulse">正在检查认证状态与本地工作区</p>
        </div>
      </div>
    </div>
  )
}
