import React from 'react'
import { useI18n } from '@/settings/browserPreferences'

type BookmarkStarButtonProps = {
  active: boolean
  disabled?: boolean
  onClick: () => void
}

export function BookmarkStarButton({ active, disabled, onClick }: BookmarkStarButtonProps) {
  const { t } = useI18n()

  return (
    <button
      type="button"
      disabled={disabled}
      className="w-[32px] h-[32px] ml-[6px] rounded-full flex items-center justify-center border-none outline-none shadow-none bg-transparent appearance-none hover:bg-[rgba(15,23,42,0.06)] disabled:opacity-45"
      title={active ? t('bookmark.remove') : t('bookmark.add')}
      onClick={onClick}
    >
      <svg width="21" height="21" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M8 1.5L9.88 5.31L14.08 5.92L11.04 8.88L11.76 13.06L8 11.08L4.24 13.06L4.96 8.88L1.92 5.92L6.12 5.31L8 1.5Z"
          fill={active ? '#f5b400' : '#98a2b3'}
        />
      </svg>
    </button>
  )
}
