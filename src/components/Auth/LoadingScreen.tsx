import React from 'react'

export const LoadingScreen: React.FC = () => {
  return (
    <div className="w-full h-screen flex items-center justify-center bg-white relative overflow-hidden">
      {/* Background Decorative Elements */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[60%] h-[60%] bg-blue-50 rounded-full blur-[120px] opacity-60" />
      
      <div className="text-center relative z-10 animate-fade-in">
        {/* Modern Spinner */}
        <div className="relative w-16 h-16 mx-auto mb-8">
          <div className="absolute inset-0 border-4 border-gray-50 rounded-full" />
          <div className="absolute inset-0 border-4 border-transparent border-t-blue-500 rounded-full animate-spin shadow-[0_0_15px_rgba(59,130,246,0.1)]" />
        </div>
        
        <div className="space-y-3">
          <h3 className="text-gray-900 text-lg font-bold tracking-tight">
            正在启动 Bret
          </h3>
          <p className="text-gray-400 text-sm animate-pulse font-medium">
            检查认证状态...
          </p>
        </div>
      </div>
    </div>
  )
}