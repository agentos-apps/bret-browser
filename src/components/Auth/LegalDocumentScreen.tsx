import React from 'react'

interface LegalDocumentScreenProps {
  title: string
  summary: string
  onBack: () => void
  children: React.ReactNode
}

export const LegalDocumentScreen: React.FC<LegalDocumentScreenProps> = ({ title, summary, onBack, children }) => {
  return (
    <div className="w-full h-screen flex flex-col relative overflow-hidden bret-app-shell">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-[-8%] top-[-10%] h-72 w-72 rounded-full bg-[rgba(31,111,235,0.1)] blur-3xl" />
        <div className="absolute right-[-10%] bottom-[-18%] h-80 w-80 rounded-full bg-[rgba(18,128,92,0.08)] blur-3xl" />
      </div>

      <div className="h-16 flex items-center px-6 relative z-20" style={{ WebkitAppRegion: 'drag' } as any}>
        <button
          onClick={onBack}
          className="flex items-center space-x-2 text-[var(--text-faint)] hover:text-[var(--text)] transition-colors border-none bg-transparent"
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          <span className="text-lg">←</span>
          <span className="text-sm">返回</span>
        </button>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col px-6 pb-8" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div
          className="mx-auto flex min-h-0 flex-1 w-full max-w-[760px] flex-col max-h-[calc(100vh-100px)] overflow-y-auto overscroll-contain rounded-[30px] px-8 py-8"
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          <div className="mb-6 border-b border-[var(--line)]/80 pb-5">
            <h1 className="text-[28px] font-semibold text-[var(--text)] tracking-[-0.04em]">{title}</h1>
            <p className="mt-3 text-sm leading-6 text-[var(--text-soft)]">{summary}</p>
          </div>

          <div
            className="min-h-0 flex-1 pr-2 text-sm leading-7 text-[var(--text)]"
            style={{ WebkitAppRegion: 'no-drag' } as any}
          >
            <div className="space-y-6">{children}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
