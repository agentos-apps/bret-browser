import React, { useEffect, useRef, useState } from 'react';
import type { FindInPageOverlayPayload } from './omniboxTypes';

export function resolveFindInPageOverlayBounds(
  payload: FindInPageOverlayPayload,
  viewport: { width: number; height: number },
) {
  const viewportWidth = Math.max(Math.round(viewport.width || 0), 1);
  const viewportHeight = Math.max(Math.round(viewport.height || 0), 1);
  const width = Math.min(Math.max(Math.round(payload.rect.width), 1), viewportWidth);
  const height = Math.min(Math.max(Math.round(payload.rect.height), 1), viewportHeight);
  const x = Math.min(Math.max(Math.round(payload.rect.x), 0), Math.max(viewportWidth - width, 0));
  const y = Math.min(Math.max(Math.round(payload.rect.y), 0), Math.max(viewportHeight - height, 0));
  return { x, y, width, height };
}

type FindInPageOverlayProps = {
  payload: FindInPageOverlayPayload;
  viewport: { width: number; height: number };
  onQueryChange: (query: string) => void;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
};

const ChevronIcon = ({ direction }: { direction: 'up' | 'down' }) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-[16px] h-[16px]"
  >
    {direction === 'up' ? <path d="M5 12l5-5 5 5" /> : <path d="M5 8l5 5 5-5" />}
  </svg>
);

const CloseIcon = () => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    className="w-[16px] h-[16px]"
  >
    <path d="M5 5l10 10" />
    <path d="M15 5L5 15" />
  </svg>
);

export const FindInPageOverlay: React.FC<FindInPageOverlayProps> = ({
  payload,
  viewport,
  onQueryChange,
  onPrevious,
  onNext,
  onClose,
}) => {
  const [value, setValue] = useState(payload.query);
  const inputRef = useRef<HTMLInputElement>(null);
  const bounds = resolveFindInPageOverlayBounds(payload, viewport);
  const canNavigate = payload.query.trim().length > 0 && payload.matches > 0;

  useEffect(() => {
    setValue(payload.query);
  }, [payload.query]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  }, []);

  return (
    <div
      className="absolute z-20 pointer-events-auto rounded-[22px] border border-[color-mix(in_srgb,var(--surface-strong)_68%,white_12%)] bg-[color-mix(in_srgb,var(--surface)_96%,white_4%)] backdrop-blur-[22px]"
      style={{
        left: 0,
        top: 0,
        width: bounds.width,
        height: bounds.height,
      }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="flex h-full items-center gap-3 px-4">
        <input
          ref={inputRef}
          value={value}
          placeholder="在页面中查找"
          className="min-w-0 flex-1 border-none bg-transparent text-[14px] font-medium text-[var(--text)] outline-none ring-0 shadow-none rounded-none placeholder:text-[color-mix(in_srgb,var(--text-soft)_72%,transparent_28%)] focus:border-none focus:outline-none focus:ring-0 focus:shadow-none focus:rounded-none"
          onChange={(event) => {
            const nextValue = event.target.value;
            setValue(nextValue);
            onQueryChange(nextValue);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (event.shiftKey) {
                onPrevious();
                return;
              }
              onNext();
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            }
          }}
        />

        <div className="flex h-[28px] min-w-[58px] items-center justify-end border-l border-[var(--line)] pl-4 text-[13px] font-medium text-[var(--text-soft)]">
          {payload.activeMatchOrdinal}/{payload.matches}
        </div>

        <div className="flex items-center gap-1 text-[var(--text-soft)]">
          <button
            type="button"
            aria-label="查找上一个"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border-none bg-transparent transition-colors hover:bg-[var(--surface-soft)] disabled:cursor-not-allowed disabled:opacity-35"
            onClick={onPrevious}
            disabled={!canNavigate}
          >
            <ChevronIcon direction="up" />
          </button>
          <button
            type="button"
            aria-label="查找下一个"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border-none bg-transparent transition-colors hover:bg-[var(--surface-soft)] disabled:cursor-not-allowed disabled:opacity-35"
            onClick={onNext}
            disabled={!canNavigate}
          >
            <ChevronIcon direction="down" />
          </button>
          <button
            type="button"
            aria-label="关闭页面查找"
            className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-full border-none bg-transparent text-[var(--text)] transition-colors hover:bg-[var(--surface-soft)]"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>
      </div>
    </div>
  );
};
