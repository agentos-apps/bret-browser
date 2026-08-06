import React from 'react';
import type { OmniboxOverlayPayload } from './omniboxTypes';
import imgLogo from '@/assets/images/logo.png';

const SuggestionFavicon: React.FC<{ favicon?: string; alt?: string }> = ({ favicon, alt = '' }) => {
  const [hasError, setHasError] = React.useState(false);

  React.useEffect(() => {
    setHasError(false);
  }, [favicon]);

  if (!favicon || hasError) return null;

  return (
    <img
      src={favicon}
      className="w-4 h-4 rounded-[4px]"
      alt={alt}
      onError={() => setHasError(true)}
    />
  );
};

export function resolveOmniboxOverlayBounds(
  payload: OmniboxOverlayPayload,
  viewport: { width: number; height: number },
) {
  const viewportWidth = Math.max(Math.round(viewport.width || 0), 1);
  const viewportHeight = Math.max(Math.round(viewport.height || 0), 1);
  const width = Math.min(Math.max(Math.round(payload.rect.width), 1), viewportWidth);
  const height = Math.min(Math.max(payload.rect.height, 1), 360);
  const x = Math.min(Math.max(payload.rect.x, 0), Math.max(viewportWidth - width, 0));
  const y = Math.min(Math.max(payload.rect.y, 0), Math.max(viewportHeight - height, 0));

  return { x, y, width, height };
}

type OmniboxOverlayProps = {
  payload: OmniboxOverlayPayload;
  activeIndex: number;
  onHoverIndexChange: (index: number | null) => void;
  onSelectSuggestion: (url: string) => void;
  contained?: boolean;
  containerOrigin?: { x: number; y: number } | null;
};

export const OmniboxOverlay: React.FC<OmniboxOverlayProps> = ({
  payload,
  activeIndex,
  onHoverIndexChange,
  onSelectSuggestion,
  contained = false,
  containerOrigin = null,
}) => {
  const bounds = contained
    ? {
        x: 0,
        y: 0,
        width: Math.max(Math.round(payload.rect.width), 1),
        height: Math.min(Math.max(payload.rect.height, 1), 360),
      }
    : resolveOmniboxOverlayBounds(payload, {
        width: window.innerWidth,
        height: window.innerHeight,
      });

  return (
    <div
      className="absolute border rounded-[20px] overflow-hidden z-20 pointer-events-auto bg-[color-mix(in_srgb,var(--surface)_94%,transparent_6%)] border-[color-mix(in_srgb,var(--surface-strong)_70%,white_10%)] backdrop-blur-[22px]"
      style={{
        left: contained ? bounds.x - Math.round(containerOrigin?.x ?? 0) : bounds.x,
        top: contained ? bounds.y - Math.round(containerOrigin?.y ?? 0) : bounds.y,
        width: bounds.width,
        maxHeight: bounds.height,
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={() => onHoverIndexChange(null)}
    >
      <div className="max-h-[360px] overflow-y-auto">
        {payload.suggestions.map((suggestion, index) => (
          <div
            key={suggestion.id}
            className={`flex items-center px-4 h-[50px] cursor-pointer transition-colors duration-75 ${
              index === activeIndex ? 'bg-[var(--primary-soft)]' : 'hover:bg-[var(--surface-soft)]'
            }`}
            onMouseEnter={() => onHoverIndexChange(index)}
            onMouseMove={() => onHoverIndexChange(index)}
            onClick={() => onSelectSuggestion(suggestion.url)}
          >
            <div className="mr-3 text-[var(--text-soft)] flex-shrink-0">
              {suggestion.url.startsWith('bret://') ||
              /\/new-tab\.html/.test(suggestion.url) ? (
                <img src={imgLogo} className="w-4 h-4 opacity-80" alt="Bret" />
              ) : (
                <>
                  {(suggestion.kind === 'tab' || suggestion.kind === 'history') && suggestion.favicon ? (
                    <SuggestionFavicon favicon={suggestion.favicon} alt="" />
                  ) : null}
                  {(suggestion.kind === 'tab' || suggestion.kind === 'history') && suggestion.favicon ? null : (
                    <>
                  {suggestion.kind === 'search' && (
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
                    </svg>
                  )}
                  {suggestion.kind === 'url' && (
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z" />
                    </svg>
                  )}
                  {suggestion.kind === 'history' && (
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.97 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z" />
                    </svg>
                  )}
                  {suggestion.kind === 'tab' && (
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M21 3H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14zM19 7H5v10h14V7z" />
                    </svg>
                  )}
                    </>
                  )}
                </>
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-center">
              <div className="text-[var(--text)] text-[14px] truncate leading-tight">{suggestion.label}</div>
              {suggestion.meta && (
                <div className="text-[var(--text-soft)] text-[12px] truncate leading-tight mt-0.5">{suggestion.meta}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
