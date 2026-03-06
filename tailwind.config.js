/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // 基础色板
        bg: '#FFFFFF',
        surface: '#FFFFFF',
        surfaceAlt: '#F8F9FA',
        surfaceHover: '#F1F3F5',
        // 文字
        text: '#212121',
        textSecondary: '#6C757D',
        textMuted: '#ADB5BD',
        // 强调色 - 经典蓝
        primary: '#228BE6',
        primaryHover: '#1C7ED6',
        primaryLight: '#E7F5FF',
        accent: '#12B886',
        // 边框
        border: '#DEE2E6',
        borderFocus: '#228BE6',
        // 层级颜色
        shell: '#FFFFFF',
        content: '#FFFFFF',
        tool: '#F8F9FA',
      },
      borderRadius: {
        sm: '4px',
        md: '6px',
        lg: '8px',
      },
      boxShadow: {
        sm: 'none',
        md: '0 1px 3px rgba(0,0,0,0.04)',
        lg: '0 2px 8px rgba(0,0,0,0.06)',
        focus: '0 0 0 2px rgba(34,139,230,0.2)',
      },
      spacing: {
        '1': '4px',
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '6': '24px',
        '8': '32px',
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'slide-up': {
          '0%': { transform: 'translateY(20px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        'zoom-in': {
          '0%': { transform: 'scale(0.95)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        'shake': {
          '0%, 100%': { transform: 'translateX(0)' },
          '25%': { transform: 'translateX(-5px)' },
          '75%': { transform: 'translateX(5px)' },
        }
      },
      animation: {
        'fade-in': 'fade-in 0.6s ease-out forwards',
        'slide-up': 'slide-up 0.7s ease-out forwards',
        'zoom-in': 'zoom-in 0.6s ease-out forwards',
        'shake': 'shake 0.3s ease-in-out',
      }
    },
  },
  corePlugins: {
    preflight: true,
  },
  plugins: [],
}
