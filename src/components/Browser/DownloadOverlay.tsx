import React, { useMemo } from 'react';
import { useI18n } from '@/settings/browserPreferences';
import type { DownloadsOverlayPayload } from './omniboxTypes';

const DOWNLOADS_OVERLAY_WIDTH = 360;
const DOWNLOADS_OVERLAY_MAX_HEIGHT = 440;

export function resolveDownloadsOverlayBounds(
  payload: DownloadsOverlayPayload,
  viewport: { width: number; height: number },
) {
  const viewportWidth = Math.max(viewport.width || 0, 1);
  const viewportHeight = Math.max(viewport.height || 0, 1);
  const width = Math.min(DOWNLOADS_OVERLAY_WIDTH, Math.max(viewportWidth - 24, 260));
  const desiredHeight = Math.max(payload.rect.height || 0, 112);
  const height = Math.min(Math.max(desiredHeight, 112), Math.min(DOWNLOADS_OVERLAY_MAX_HEIGHT, viewportHeight - 24));
  const x = Math.min(Math.max(payload.rect.x, 12), Math.max(viewportWidth - width - 12, 12));
  const y = Math.min(Math.max(payload.rect.y, 12), Math.max(viewportHeight - height - 12, 12));
  return { x, y, width, height };
}

type DownloadOverlayProps = {
  payload: DownloadsOverlayPayload | null;
  viewport: { width: number; height: number };
  onClose: () => void;
  onOpenDownloadsPage: () => void;
  onOpenFile: (id: string) => void;
  onShowInFolder: (id: string) => void;
};

function formatBytes(value: number, unknownLabel: string) {
  if (!Number.isFinite(value) || value <= 0) return unknownLabel;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let current = value;
  let index = 0;
  while (current >= 1024 && index < units.length - 1) {
    current /= 1024;
    index += 1;
  }
  const digits = current >= 100 || index === 0 ? 0 : current >= 10 ? 1 : 2;
  return `${current.toFixed(digits)} ${units[index]}`;
}

function StatusIcon({
  state,
  progress,
}: {
  state: 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted';
  progress: number | null;
}) {
  const progressRadius = 8;
  const progressCircumference = 2 * Math.PI * progressRadius;
  const progressOffset = progress === null
    ? progressCircumference * 0.35
    : progressCircumference * (1 - Math.max(0, Math.min(1, progress)));

  if (state === 'completed') {
    return (
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600" aria-hidden="true">
        <svg className="h-[15px] w-[15px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
    );
  }

  if (state === 'paused') {
    return (
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text-soft)]" aria-hidden="true">
        <svg className="h-[14px] w-[14px]" viewBox="0 0 24 24" fill="currentColor">
          <rect x="6" y="5" width="4" height="14" rx="1.2" />
          <rect x="14" y="5" width="4" height="14" rx="1.2" />
        </svg>
      </span>
    );
  }

  if (state === 'cancelled' || state === 'interrupted') {
    return (
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-500/12 text-rose-500" aria-hidden="true">
        <svg className="h-[14px] w-[14px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M7 7l10 10" />
          <path d="M17 7 7 17" />
        </svg>
      </span>
    );
  }

  return (
    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full text-sky-600" aria-hidden="true">
      <svg className="h-[18px] w-[18px] -rotate-90" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r={progressRadius} stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
        <circle
          cx="12"
          cy="12"
          r={progressRadius}
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeDasharray={progressCircumference}
          strokeDashoffset={progressOffset}
          className={progress === null ? 'animate-spin origin-center' : undefined}
        />
      </svg>
    </span>
  );
}

export const DownloadOverlay: React.FC<DownloadOverlayProps> = ({
  payload,
  viewport,
  onClose,
  onOpenDownloadsPage,
  onOpenFile,
  onShowInFolder,
}) => {
  const { t } = useI18n();

  const menuStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!payload) return undefined;
    const bounds = resolveDownloadsOverlayBounds(payload, viewport);
    return {
      position: 'absolute',
      left: bounds.x,
      top: bounds.y,
      width: bounds.width,
      maxHeight: bounds.height,
    };
  }, [payload, viewport]);

  if (!payload) return null;

  const recent = payload.state.recent;
  const unknownSizeLabel = t('downloadsBubble.unknownSize' as never);
  const allDownloadsLabel = t('downloadsBubble.allDownloads' as never);
  const showInFolderLabel = t('downloadsBubble.showInFolder' as never);

  return (
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="absolute isolate flex flex-col overflow-hidden rounded-[22px] border border-[color-mix(in_srgb,var(--surface-strong)_72%,white_10%)] bg-[color-mix(in_srgb,var(--surface)_95%,transparent_5%)] shadow-[0_20px_48px_rgba(15,23,42,0.24)] backdrop-blur-[22px]"
        style={menuStyle}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="min-h-0 overflow-y-auto py-2">
          {recent.length === 0 ? (
            <div className="mx-3 flex min-h-[120px] items-center justify-center rounded-[18px] border border-dashed border-[var(--line)] px-6 text-center text-[13px] text-[var(--text-soft)]">
              {t('downloadsBubble.empty' as never)}
            </div>
          ) : (
            <div>
              {recent.map((item) => {
                const isKnownSize = item.totalBytes > 0;
                const sizeLabel = isKnownSize
                  ? `${formatBytes(item.receivedBytes, unknownSizeLabel)} / ${formatBytes(item.totalBytes, unknownSizeLabel)}`
                  : formatBytes(item.receivedBytes, unknownSizeLabel);
                const fileExists = item.fileExists !== false;
                const canOpenFile = item.state === 'completed' && Boolean(item.savePath) && fileExists;
                const canShowInFolder = Boolean(item.folderExists || item.fileExists);
                const titleClassName = fileExists || !item.savePath
                  ? 'truncate text-[13px] font-medium text-[var(--text)]'
                  : 'truncate text-[13px] font-medium text-[color-mix(in_srgb,var(--text-soft)_82%,transparent_18%)] line-through';

                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-3 px-5 py-3 transition-colors ${canOpenFile ? 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--surface-soft)_72%,transparent_28%)]' : ''}`}
                    onClick={() => {
                      if (canOpenFile) {
                        onOpenFile(item.id);
                      }
                    }}
                  >
                    <div className="shrink-0">
                      <StatusIcon state={item.state} progress={item.progress} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={titleClassName}>{item.filename}</div>
                      <div className="mt-0.5 text-[12px] text-[var(--text-soft)]">{sizeLabel}</div>
                    </div>
                    <div className="shrink-0">
                      <button
                        type="button"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line)] text-[var(--text-soft)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-45"
                        title={showInFolderLabel}
                        aria-label={showInFolderLabel}
                        onClick={(event) => {
                          event.stopPropagation();
                          onShowInFolder(item.id);
                        }}
                        disabled={!canShowInFolder}
                      >
                        <svg className="h-[15px] w-[15px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z" />
                        </svg>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="border-t border-[color-mix(in_srgb,var(--line)_70%,transparent_30%)] px-4 py-2.5 text-center text-[13px] font-medium text-[var(--text-soft)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--text)] cursor-pointer"
          onClick={() => {
            onClose();
            onOpenDownloadsPage();
          }}
          role="button"
          aria-label={allDownloadsLabel}
          title={allDownloadsLabel}
        >
          {allDownloadsLabel}
        </div>
      </div>
    </div>
  );
};
