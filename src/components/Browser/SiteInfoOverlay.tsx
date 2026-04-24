import React from 'react';
import type { SiteInfoOverlayPayload } from './omniboxTypes';
import { useI18n } from '@/settings/browserPreferences';

type Props = {
  payload: SiteInfoOverlayPayload;
  viewport: { width: number; height: number };
  onClose: () => void;
};

function formatDate(value?: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '—';
  const millis = value > 10_000_000_000 ? value : value * 1000;
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(millis));
}

function getMixedContentLabel(
  mixedContent: 'none' | 'displayed' | 'ran' | 'unknown' | undefined,
  t: ReturnType<typeof useI18n>['t'],
) {
  if (mixedContent === 'displayed') return t('siteInfo.mixedDisplayed');
  if (mixedContent === 'ran') return t('siteInfo.mixedRan');
  if (mixedContent === 'unknown') return t('siteInfo.mixedUnknown');
  return t('siteInfo.mixedNone');
}

export function resolveSiteInfoOverlayBounds(
  payload: SiteInfoOverlayPayload,
  viewport: { width: number; height: number },
) {
  const desiredWidth = Math.min(440, Math.max(360, payload.rect.width || 440));
  const desiredHeight = Math.min(viewport.height - 24, Math.max(360, payload.rect.height || 520));
  const margin = 12;
  const maxX = Math.max(margin, viewport.width - desiredWidth - margin);
  const maxY = Math.max(margin, viewport.height - desiredHeight - margin);

  return {
    x: Math.min(Math.max(payload.rect.x, margin), maxX),
    y: Math.min(Math.max(payload.rect.y, margin), maxY),
    width: desiredWidth,
    height: desiredHeight,
  };
}

const Row: React.FC<{ label: string; value?: string }> = ({ label, value }) => (
  <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-3 text-[12px] leading-[1.4]">
    <div className="text-[var(--text-faint)]">{label}</div>
    <div className="min-w-0 break-words text-[var(--text)]">{value}</div>
  </div>
);

export const SiteInfoOverlay: React.FC<Props> = ({ payload, viewport, onClose }) => {
  const { t } = useI18n();
  const bounds = resolveSiteInfoOverlayBounds(payload, viewport);
  const info = payload.securityInfo;
  const title = info?.state === 'secure'
    ? t('siteInfo.titleSecure')
    : info?.state === 'insecure'
      ? t('siteInfo.titleInsecure')
      : info?.state === 'internal'
        ? t('siteInfo.titleInternal')
        : t('siteInfo.titleNeutral');
  const accent = info?.state === 'secure'
    ? '#137333'
    : info?.state === 'insecure'
      ? '#b42318'
      : '#475467';
  const headerSummary = info?.state === 'secure'
    ? ''
    : info?.summary || t('siteInfo.summaryUnavailable');
  const rows = [
    { label: t('siteInfo.labelSite'), value: payload.title || payload.url },
    { label: t('siteInfo.labelIssuedTo'), value: info?.subjectName },
    { label: t('siteInfo.labelIssuedBy'), value: info?.issuer },
    { label: t('siteInfo.labelValidFrom'), value: typeof info?.validFrom === 'number' ? formatDate(info.validFrom) : undefined },
    { label: t('siteInfo.labelValidTo'), value: typeof info?.validTo === 'number' ? formatDate(info.validTo) : undefined },
    { label: t('siteInfo.labelProtocol'), value: info?.protocol },
    { label: t('siteInfo.labelCipher'), value: info?.cipher },
    { label: t('siteInfo.labelMixedContent'), value: info?.mixedContent ? getMixedContentLabel(info.mixedContent, t) : undefined },
  ].filter((row, index) => index === 0 || Boolean(row.value));

  return (
    <div className="absolute inset-0 z-[140] pointer-events-auto" onMouseDown={onClose}>
      <div
        className="absolute overflow-hidden rounded-[18px] border bg-[color-mix(in_srgb,var(--surface)_94%,white_6%)] shadow-[0_20px_50px_rgba(15,23,42,0.20)] backdrop-blur-xl"
        style={{
          left: bounds.x,
          top: bounds.y,
          width: bounds.width,
          maxHeight: bounds.height,
          borderColor: 'var(--line)',
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="border-b px-4 py-3" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold" style={{ color: accent }}>{title}</div>
            </div>
            <button
              type="button"
              className="rounded-full border-none bg-transparent p-1 text-[var(--text-faint)] shadow-none outline-none transition-colors hover:bg-[var(--surface-soft)] focus:outline-none focus:ring-0"
              onClick={onClose}
            >
              <svg className="h-[16px] w-[16px]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
          {headerSummary ? (
            <div className="mt-2 text-[13px] leading-[1.45] text-[var(--text-soft)]">
              {headerSummary}
            </div>
          ) : null}
        </div>

        <div
          className="space-y-4 overflow-y-auto px-4 py-4"
          style={{ maxHeight: Math.max(180, bounds.height - 132) }}
        >
          {rows.map((row) => (
            <Row key={row.label} label={row.label} value={row.value} />
          ))}

          {info?.issues?.length ? (
            <div className="space-y-2">
              <div className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-faint)]">
                {t('siteInfo.labelIssues')}
              </div>
              {info.issues.map((issue, index) => (
                <div
                  key={`${issue.title}-${index}`}
                  className="rounded-[12px] border px-3 py-2"
                  style={{
                    borderColor: issue.severity === 'insecure'
                      ? 'color-mix(in_srgb,#ef4444_35%,var(--line)_65%)'
                      : 'var(--line)',
                    background: 'color-mix(in_srgb,var(--surface-soft)_88%,white_12%)',
                  }}
                >
                  <div className="text-[13px] font-medium text-[var(--text)]">{issue.title}</div>
                  {issue.summary ? (
                    <div className="mt-1 text-[12px] leading-[1.45] text-[var(--text-soft)]">{issue.summary}</div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
