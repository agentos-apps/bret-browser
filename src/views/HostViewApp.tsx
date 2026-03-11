import React, { useState, useEffect } from 'react'
import { LoadingScreen } from '../components/Auth/LoadingScreen'
import { WelcomeScreen } from '../components/Auth/WelcomeScreen'
import { LoginForm } from '../components/Auth/LoginForm'
import { RegisterForm } from '../components/Auth/RegisterForm'
import { TermsOfServiceScreen } from '../components/Auth/TermsOfServiceScreen'
import { PrivacyPolicyScreen } from '../components/Auth/PrivacyPolicyScreen'

type AuthState =
  | 'loading'
  | 'welcome'
  | 'login'
  | 'register'
  | 'terms'
  | 'privacy'
  | 'authenticated'

interface User {
  id: string
  username: string
}

export const HostViewApp: React.FC = () => {
  const [authState, setAuthState] = useState<AuthState>('loading')
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    // 监听认证状态变化
    const unsubscribe = window.authAPI.onStateChanged((_, data) => {
      if (data.state === 'authenticated') {
        setAuthState('authenticated')
        setUser(data.user || null)
      } else if (data.state === 'need_login') {
        setAuthState('welcome')
      } else if (data.state === 'error') {
        // 网络错误,暂时显示 welcome (可后续改进为错误页)
        setAuthState('welcome')
      }
    })

    return () => {
      unsubscribe()
    }
  }, [])

  // 状态驱动渲染
  if (authState === 'loading') {
    return <LoadingScreen />
  }

  if (authState === 'welcome') {
    return (
      <WelcomeScreen
        onLogin={() => setAuthState('login')}
        onOpenTerms={() => setAuthState('terms')}
        onOpenPrivacy={() => setAuthState('privacy')}
      />
    )
  }

  if (authState === 'login') {
    return <LoginForm 
      onBack={() => setAuthState('welcome')} 
      onRegister={() => setAuthState('register')}
    />
  }

  if (authState === 'register') {
    return <RegisterForm 
      onBack={() => setAuthState('welcome')} 
      onLogin={() => setAuthState('login')}
    />
  }

  if (authState === 'terms') {
    return <TermsOfServiceScreen onBack={() => setAuthState('welcome')} />
  }

  if (authState === 'privacy') {
    return <PrivacyPolicyScreen onBack={() => setAuthState('welcome')} />
  }

  return <div className="w-screen h-screen bg-transparent bret-app-shell" />
}
