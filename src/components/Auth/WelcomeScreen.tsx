import React from 'react'
import logoBg from '@/assets/images/logo_bg.png'

interface WelcomeScreenProps {
  onLogin: () => void
  onOpenTerms: () => void
  onOpenPrivacy: () => void
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onLogin, onOpenTerms, onOpenPrivacy }) => {
  return (
    <div
      className="w-full h-screen flex flex-col items-center justify-center overflow-hidden relative bret-app-shell"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-[-8%] top-[-10%] z-50 h-72 w-72 rounded-full bg-[rgba(31,111,235,0.12)] blur-3xl" />
        <div className="absolute right-[-10%] bottom-[-18%] z-50 h-80 w-80 rounded-full bg-[rgba(18,128,92,0.1)] blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-[500px] p-6">
        <div className="relative rounded-[34px] p-[1px] bg-[linear-gradient(180deg,rgba(255,255,255,0.92),rgba(255,255,255,0.48))] shadow-[var(--shadow-lg)]">
          <div className="text-center relative flex flex-col items-center rounded-[32px] px-8 py-6 bg-[linear-gradient(180deg,rgba(255,255,255,0.94),rgba(247,250,255,0.9)_72%,rgba(232,240,254,0.5)_100%)] backdrop-blur-[20px]">
            <div className="mb-10 animate-zoom-in">
              <div className="w-24 h-24 mx-auto rounded-[24px] border border-white/80 overflow-hidden shadow-[var(--shadow-sm)]">
                <img src={logoBg} alt="Bret Browser Logo" className="w-full h-full object-cover" />
              </div>
            </div>

            <div className="space-y-3 mb-12 animate-slide-up [animation-delay:150ms]">
              <h1 className="text-[32px] font-semibold text-[var(--text)] tracking-[-0.04em]">Bret Browser</h1>
            </div>

            <div className="space-y-3 mb-16 text-left p-5 py-3 rounded-[20px] animate-slide-up [animation-delay:300ms] w-full bg-white/62 border border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
              <div className="flex items-start space-x-3">
                <div className="mt-2 h-2 w-2 rounded-full bg-[var(--primary)]" />
                <p className="text-sm text-[var(--text)] leading-6">让 AI 接管琐事，把时间还给创造。</p>
              </div>
              <div className="flex items-start space-x-3">
                <div className="mt-2 h-2 w-2 rounded-full bg-[var(--accent)]" />
                <p className="text-sm text-[var(--text)] leading-6">一个界面串联全流程，简单而强大。</p>
              </div>
            </div>

            <button
              onClick={onLogin}
              className="w-full py-3.5 px-6 font-medium rounded-[16px] transition-all duration-150 animate-slide-up [animation-delay:450ms] bret-solid-button"
              style={{ WebkitAppRegion: 'no-drag' } as any}
            >
              立即登录
            </button>

            <div className="mt-[69px] w-full pt-5 bg-[linear-gradient(180deg,rgba(255,255,255,0),rgba(255,255,255,0.36))] rounded-b-[24px]">
              <p className="text-xs text-center text-[var(--text-soft)]/80 animate-fade-in [animation-delay:600ms]">
                登录即表示您同意我们的
                <button
                  type="button"
                  onClick={onOpenTerms}
                  className="mx-1 border-none bg-transparent p-0 text-[var(--primary)] hover:text-[var(--primary-hover)] transition-colors"
                  style={{ WebkitAppRegion: 'no-drag' } as any}
                >
                  服务条款
                </button>
                和
                <button
                  type="button"
                  onClick={onOpenPrivacy}
                  className="mx-1 border-none bg-transparent p-0 text-[var(--primary)] hover:text-[var(--primary-hover)] transition-colors"
                  style={{ WebkitAppRegion: 'no-drag' } as any}
                >
                  隐私政策
                </button>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
