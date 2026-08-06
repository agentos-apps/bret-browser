import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Tab } from './types';
import type { TabSecurityLevel } from './types';
import type { OmniboxOverlayPayload, OmniboxSuggestion } from './omniboxTypes';
import { BookmarkStarButton } from './BookmarkStarButton';
import { useI18n } from '@/settings/browserPreferences';
import { getInternalPageIconUrl } from '../../../shared/internalPageIcons';

const MAX_SUGGESTIONS = 6;
const MAX_HISTORY_ENTRIES = 500;
const TLD_COMPLETIONS = ['.com', '.cn', '.net'];
const SUGGESTION_ROW_HEIGHT = 48; // Standard chrome-like height
const SUGGESTION_PANEL_GAP = 6;
const SUGGESTION_PANEL_PADDING = 8; // Reduced vertical padding
const NEW_TAB_FOCUS_RETRY_DELAYS = [0, 24, 80, 160, 280, 420, 640] as const;
const SEARCH_ENGINE_URLS = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  baidu: 'https://www.baidu.com/s?wd=',
} as const;
const SEARCH_ENGINE_LABELS = {
  google: 'Google',
  bing: 'Bing',
  baidu: '百度',
} as const;

const GlobeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]">
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3a15.5 15.5 0 0 1 0 18" />
    <path d="M12 3a15.5 15.5 0 0 0 0 18" />
    <path d="M5.2 7.5h13.6" />
    <path d="M5.2 16.5h13.6" />
  </svg>
);

const LockIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]">
    <rect x="4.5" y="8.5" width="11" height="8" rx="2.2" />
    <path d="M7 8.5V6.8a3 3 0 0 1 6 0v1.7" />
  </svg>
);

const NotSecureIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]">
    <circle cx="10" cy="10" r="7" />
    <path d="M10 6.4v4.2" />
    <circle cx="10" cy="13.8" r=".7" fill="currentColor" stroke="none" />
  </svg>
);

const OmniboxSecurityIcon: React.FC<{ securityLevel?: TabSecurityLevel; url?: string; favicon?: string }> = ({ securityLevel, url, favicon }) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [favicon, url]);

  const internalPageIcon = getInternalPageIconUrl(url);
  const preferredInternalIcon = typeof favicon === 'string' && favicon.trim()
    ? favicon.trim()
    : internalPageIcon;
  if (internalPageIcon) {
    if (preferredInternalIcon && !hasError) {
      return (
        <img
          src={preferredInternalIcon}
          className="w-[18px] h-[18px] flex-shrink-0"
          alt=""
          aria-hidden="true"
          onError={() => {
            if (preferredInternalIcon !== internalPageIcon) {
              setHasError(true);
            }
          }}
        />
      );
    }

    return <img src={internalPageIcon} className="w-[18px] h-[18px] flex-shrink-0" alt="" aria-hidden="true" />;
  }

  if (securityLevel === 'secure') {
    return (
      <span className="text-[#137333]">
        <LockIcon />
      </span>
    );
  }

  if (securityLevel === 'insecure') {
    return (
      <span className="text-[var(--text-faint)]">
        <NotSecureIcon />
      </span>
    );
  }

  return (
    <span className="text-[var(--text-faint)]">
      <GlobeIcon />
    </span>
  );
};

type SearchEngineKey = keyof typeof SEARCH_ENGINE_URLS;

type HistoryEntry = {
  id?: string;
  url: string;
  title: string;
  favicon?: string;
  lastVisited: number;
  visitCount: number;
};

const stripHttp = (url: string) => url.replace(/^https?:\/\//i, '');

const isNewTabUrl = (url: string) =>
  /\/new-tab\.html(?:$|[?#])/i.test(url) || /^bret:\/\/newtab(?:$|[/?#])/i.test(url);

const isLikelyUrl = (value: string) => {
  if (/^https?:\/\//i.test(value) || /^file:\/\//i.test(value) || /^bret:\/\//i.test(value)) return true;
  if (/\s/.test(value)) return false;
  if (value.includes('.')) return true;
  if (/^localhost(:\d+)?(\/|$)/i.test(value)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(value)) return true;
  return false;
};

const normalizeUrl = (value: string) => {
  if (/^https?:\/\//i.test(value) || /^file:\/\//i.test(value) || /^bret:\/\//i.test(value)) return value;
  return `https://${value}`;
};

const toSearchUrl = (query: string, searchEngine: SearchEngineKey) =>
  `${SEARCH_ENGINE_URLS[searchEngine]}${encodeURIComponent(query)}`;

const normalizeHistoryEntries = (input: unknown): HistoryEntry[] => {
  if (!Array.isArray(input)) return [];
  const normalized: HistoryEntry[] = [];
  input.forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as Record<string, unknown>;
    const url = typeof item.url === 'string' ? item.url : '';
    if (!url) return;
    const title = typeof item.title === 'string' && item.title.trim()
      ? item.title
      : stripHttp(url);
    normalized.push({
      id: typeof item.id === 'string' ? item.id : undefined,
      url,
      title,
      favicon: typeof item.favicon === 'string' ? item.favicon : undefined,
      lastVisited: typeof item.lastVisited === 'number' ? item.lastVisited : 0,
      visitCount: typeof item.visitCount === 'number' ? item.visitCount : 0,
    });
  });
  return normalized.slice(0, MAX_HISTORY_ENTRIES);
};

// Adjusted Scoring for Priority: Search > History/Tabs
const getMatchScore = (inputLower: string, url: string, title?: string) => {
  if (!inputLower) return 0;
  const urlLower = stripHttp(url).toLowerCase();
  
  // Exact or Prefix Match on URL
  if (urlLower === inputLower || urlLower.startsWith(inputLower)) return 600;
  
  // Prefix Match on Title
  if (title?.toLowerCase().startsWith(inputLower)) return 500;
  
  // Substring Match
  if (urlLower.includes(inputLower)) return 300;
  if (title?.toLowerCase().includes(inputLower)) return 250;
  
  return 0;
};

type OmniboxProps = {
  tabs: Tab[];
  activeTab: Tab | null;
  onNavigate: (url: string) => void;
  canToggleBookmark?: boolean;
  isBookmarked?: boolean;
  onToggleBookmark?: () => void;
};

export const Omnibox: React.FC<OmniboxProps> = ({
  tabs,
  activeTab,
  onNavigate,
  canToggleBookmark = false,
  isBookmarked = false,
  onToggleBookmark,
}) => {
  const { t } = useI18n();
  const [urlInput, setUrlInput] = useState('');
  const [userQuery, setUserQuery] = useState(''); // Store original user input
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [searchEngine, setSearchEngine] = useState<SearchEngineKey>('google');
  const [isFocused, setIsFocused] = useState(false);
  const [suspendOverlayForEditMenu, setSuspendOverlayForEditMenu] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const blurTimeoutRef = useRef<number | null>(null);
  const focusRetryTimeoutRef = useRef<number | null>(null);
  const focusRetryTokenRef = useRef(0);
  const isComposingRef = useRef(false);
  const compositionEndTimeoutRef = useRef<number | null>(null);
  const activeTabRef = useRef<Tab | null>(activeTab);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const securityButtonRef = useRef<HTMLButtonElement>(null);

  const clearCompositionState = useCallback(() => {
    if (compositionEndTimeoutRef.current !== null) {
      window.clearTimeout(compositionEndTimeoutRef.current);
      compositionEndTimeoutRef.current = null;
    }
    isComposingRef.current = false;
  }, []);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const clearFocusRetry = useCallback(() => {
    if (focusRetryTimeoutRef.current !== null) {
      window.clearTimeout(focusRetryTimeoutRef.current);
      focusRetryTimeoutRef.current = null;
    }
  }, []);

  const requestNewTabFocus = useCallback(() => {
    focusRetryTokenRef.current += 1;
    const currentToken = focusRetryTokenRef.current;
    clearFocusRetry();

    const tryFocus = (attempt: number) => {
      if (focusRetryTokenRef.current !== currentToken) return;

      const latestActiveTab = activeTabRef.current;
      if (!latestActiveTab || !isNewTabUrl(latestActiveTab.url)) {
        clearFocusRetry();
        return;
      }

      const input = inputRef.current;
      if (!input) return;

      if (document.activeElement !== input) {
        window.browserAPI?.focusTopView?.();
        window.focus();
        input.focus({ preventScroll: true });
        input.select();
      }

      if (document.activeElement === input) {
        setIsFocused(true);
      }

      const nextAttempt = attempt + 1;
      if (nextAttempt >= NEW_TAB_FOCUS_RETRY_DELAYS.length) return;
      focusRetryTimeoutRef.current = window.setTimeout(
        () => tryFocus(nextAttempt),
        NEW_TAB_FOCUS_RETRY_DELAYS[nextAttempt],
      );
    };

    tryFocus(0);
  }, [clearFocusRetry]);

  const focusOmnibox = useCallback(() => {
    focusRetryTokenRef.current += 1;
    clearFocusRetry();
    const input = inputRef.current;
    if (!input) return;
    window.browserAPI?.focusTopView?.();
    window.focus();
    input.focus({ preventScroll: true });
    input.select();
    setIsFocused(true);
  }, [clearFocusRetry]);

  useEffect(() => {
    if (!activeTab || isFocused) return;
    const val = isNewTabUrl(activeTab.url) ? '' : activeTab.url;
    setUrlInput(val);
    setUserQuery(val);
  }, [activeTab?.id, activeTab?.url, isFocused]);

  useEffect(() => {
    if (!activeTab || !isNewTabUrl(activeTab.url)) {
      focusRetryTokenRef.current += 1;
      clearFocusRetry();
      setIsFocused(false);
      setSelectedIndex(-1);
      return;
    }
    requestNewTabFocus();
    return () => {
      focusRetryTokenRef.current += 1;
      clearFocusRetry();
    };
  }, [activeTab?.id, activeTab?.url, clearFocusRetry, requestNewTabFocus]);

  useEffect(() => {
    const removeNewTabLoad = window.shellEventAPI.onNewTabDidFinishLoad((payload) => {
      if (!activeTab || !isNewTabUrl(activeTab.url)) return;
      if (typeof payload?.id === 'number' && payload.id !== activeTab.id) return;
      requestNewTabFocus();
    });
    return () => {
      removeNewTabLoad();
    };
  }, [activeTab?.id, activeTab?.url, requestNewTabFocus]);

  useEffect(() => {
    return () => {
      clearFocusRetry();
      if (blurTimeoutRef.current !== null) {
        window.clearTimeout(blurTimeoutRef.current);
      }
    };
  }, [clearFocusRetry]);

  useEffect(() => {
    const removeHistoryUpdate = window.shellEventAPI.onHistoryUpdate((records: unknown) => {
      setHistoryEntries(normalizeHistoryEntries(records));
    });

    const removeSettingsUpdate = window.shellEventAPI.onSettingsUpdate((settings) => {
      const engine = settings?.searchEngine;
      if (engine === 'google' || engine === 'bing' || engine === 'baidu') {
        setSearchEngine(engine);
      }
    });

    window.shellEventAPI.requestHistorySync();
    window.shellEventAPI.requestSettingsSync();

    return () => {
      removeHistoryUpdate();
      removeSettingsUpdate();
    };
  }, []);

  // Suggestion logic uses `userQuery` instead of `urlInput` to generate suggestions
  const suggestions = useMemo(() => {
    if (!isFocused) return [];

    const input = userQuery.trim();
    const inputLower = input.toLowerCase();
    const candidates: OmniboxSuggestion[] = [];
    const showScheme = /^https?:\/\//i.test(input) || /^file:\/\//i.test(input);

    if (input) {
      // 1. Likely URL (Direct Visit) - Priority 1 (1000)
      if (isLikelyUrl(input)) {
        const normalized = normalizeUrl(input);
        const label = showScheme ? normalized : stripHttp(normalized);
        candidates.push({
          id: `url:${normalized}`,
          kind: 'url',
          url: normalized,
          label,
          displayValue: label,
          meta: t('omnibox.directAccess'),
          score: 1000,
        });
      }

      // 2. Search - Priority 2 (800)
      candidates.push({
        id: `search:${input}`,
        kind: 'search',
        url: toSearchUrl(input, searchEngine),
        label: t('omnibox.searchLabel', { query: input }),
        displayValue: input, // Show only search query in input
        meta: t('omnibox.searchMeta', { engine: SEARCH_ENGINE_LABELS[searchEngine] }),
        score: 800,
      });

      // 3. Domain Completions - Priority 4 (50)
      if (!/\s/.test(input) && !input.includes('.')) {
        TLD_COMPLETIONS.forEach((tld, index) => {
          const host = `${input}${tld}`;
          const normalizedHost = normalizeUrl(host);
          candidates.push({
            id: `url:${normalizedHost}`,
            kind: 'url',
            url: normalizedHost,
            label: showScheme ? normalizedHost : host,
            displayValue: showScheme ? normalizedHost : host,
            meta: t('omnibox.domainCompletion'),
            score: 50 - index,
          });
        });
      }

      // 4. Tabs & History - Priority 3 (250 - 600)
      tabs.forEach((tab) => {
        if (isNewTabUrl(tab.url)) return;
        const score = getMatchScore(inputLower, tab.url, tab.title);
        if (score === 0) return;
        const displayUrl = stripHttp(tab.url);
        candidates.push({
          id: `tab:${tab.id}`,
          kind: 'tab',
          url: tab.url,
          label: tab.title || displayUrl,
          displayValue: displayUrl,
          meta: tab.title ? displayUrl : undefined,
          favicon: tab.favicon,
          score: score + 1,
        });
      });

      historyEntries.forEach((entry) => {
        if (isNewTabUrl(entry.url)) return;
        const score = getMatchScore(inputLower, entry.url, entry.title);
        if (score === 0) return;
        const displayUrl = stripHttp(entry.url);
        candidates.push({
          id: `history:${entry.url}`,
          kind: 'history',
          url: entry.url,
          label: entry.title || displayUrl,
          displayValue: displayUrl,
          meta: entry.title ? displayUrl : undefined,
          favicon: entry.favicon,
          score,
          lastVisited: entry.lastVisited,
        });
      });
    }

    candidates.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      return (b.lastVisited || 0) - (a.lastVisited || 0);
    });

    const seen = new Set<string>();
    const results: OmniboxSuggestion[] = [];
    for (const item of candidates) {
      if (!seen.has(item.url)) {
        seen.add(item.url);
        results.push(item);
        if (results.length >= MAX_SUGGESTIONS) break;
      }
    }

    return results;
  }, [historyEntries, isFocused, searchEngine, t, tabs, userQuery]);

  // Auto-fill effect using displayValue
  useEffect(() => {
    if (selectedIndex >= 0 && suggestions[selectedIndex]) {
      const item = suggestions[selectedIndex];
      setUrlInput(item.displayValue || item.url);
    } else if (selectedIndex === -1) {
      setUrlInput(userQuery);
    }
  }, [selectedIndex, suggestions, userQuery]);

  const inlineSuggestion = useMemo(() => {
    if (!isFocused || selectedIndex >= 0) return null;
    if (!userQuery.trim()) return null;

    const candidate =
      suggestions.find((suggestion) => suggestion.kind === 'url') ||
      suggestions.find((suggestion) => suggestion.kind === 'history') ||
      suggestions.find((suggestion) => suggestion.kind === 'tab') ||
      null;

    if (!candidate) return null;

    const input = userQuery;
    const inputLower = input.toLowerCase();
    const showScheme = /^https?:\/\//i.test(input) || /^file:\/\//i.test(input);
    const displayValue = showScheme ? candidate.url : stripHttp(candidate.url);
    const displayLower = displayValue.toLowerCase();

    if (!displayLower.startsWith(inputLower) || displayValue.length <= input.length) return null;

    return {
      completion: displayValue.slice(input.length),
      acceptValue: displayValue,
    };
  }, [suggestions, userQuery, isFocused, selectedIndex]);

  const isPanelVisible = isFocused && suggestions.length > 0 && !suspendOverlayForEditMenu;

  const buildOverlayPayload = useCallback(
    (rect: { x: number; y: number; width: number; height: number }): OmniboxOverlayPayload => {
      return {
        rect,
        suggestions,
        selectedIndex,
      };
    },
    [selectedIndex, suggestions],
  );

  const pushOverlay = useCallback(() => {
    if (!isPanelVisible) {
      window.browserAPI?.hideOmnibox();
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    
    const panelHeight =
      suggestions.length * SUGGESTION_ROW_HEIGHT + SUGGESTION_PANEL_PADDING * 2;
      
    const contentBounds = {
      x: Math.round(rect.x),
      y: Math.round(rect.y + rect.height + SUGGESTION_PANEL_GAP),
      width: Math.round(rect.width),
      height: Math.round(panelHeight),
    };

    const payload = buildOverlayPayload(contentBounds);
    window.browserAPI?.showOmnibox(payload);
  }, [buildOverlayPayload, isPanelVisible, suggestions.length]);

  useLayoutEffect(() => {
    pushOverlay();
  }, [pushOverlay]);

  useEffect(() => {
    if (!isPanelVisible) return;
    const handleResize = () => pushOverlay();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isPanelVisible, pushOverlay]);

  useEffect(() => {
    return () => {
      clearCompositionState();
      window.browserAPI?.hideOmnibox();
    };
  }, [clearCompositionState]);

  useEffect(() => {
    window.browserAPI?.hideSiteInfo();
  }, [activeTab?.id, activeTab?.url]);

  const resolveNavigationUrl = (input: string) => {
    const value = input.trim();
    if (!value) return null;
    if (isLikelyUrl(value)) return normalizeUrl(value);
    return toSearchUrl(value, searchEngine);
  };

  const handleOpenSiteInfo = useCallback(() => {
    const rect = securityButtonRef.current?.getBoundingClientRect();
    if (!rect || !activeTab) return;
    window.browserAPI?.showSiteInfo({
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.bottom + 8),
        width: 440,
        height: 520,
      },
      title: activeTab.title || stripHttp(activeTab.url),
      url: activeTab.url,
      securityLevel: activeTab.securityLevel,
      securityInfo: activeTab.securityInfo,
    });
  }, [activeTab]);

  const closePanel = useCallback((blurInput: boolean) => {
    clearCompositionState();
    setIsFocused(false);
    setSuspendOverlayForEditMenu(false);
    setSelectedIndex(-1);
    if (blurInput) {
      inputRef.current?.blur();
    }
    window.browserAPI?.hideOmnibox();
  }, [clearCompositionState]);

  const commitNavigation = useCallback((targetUrl: string) => {
    onNavigate(targetUrl);
    closePanel(true);
  }, [closePanel, onNavigate]);

  const handleInputFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (blurTimeoutRef.current !== null) {
      window.clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
    setIsFocused(true);
    e.target.select();
  };

  const handleInputBlur = () => {
    clearCompositionState();
    if (blurTimeoutRef.current !== null) {
      window.clearTimeout(blurTimeoutRef.current);
    }
    blurTimeoutRef.current = window.setTimeout(() => {
      closePanel(false);
    }, 120);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setUrlInput(val);
    setUserQuery(val);
    setSelectedIndex(-1);
    setIsFocused(true);
  };

  const handleNavigate = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || isComposingRef.current || e.nativeEvent.keyCode === 229) {
      return;
    }

    if (e.key === 'ArrowDown') {
      if (!suggestions.length) return;
      e.preventDefault();
      setSelectedIndex((prev) => {
        if (prev === suggestions.length - 1) return 0;
        return prev + 1;
      });
      return;
    }
    if (e.key === 'ArrowUp') {
      if (!suggestions.length) return;
      e.preventDefault();
      setSelectedIndex((prev) => {
        if (prev <= 0) return suggestions.length - 1;
        return prev - 1;
      });
      return;
    }
    if (e.key === 'Tab') {
      if (inlineSuggestion?.completion) {
        e.preventDefault();
        const val = inlineSuggestion.acceptValue;
        setUrlInput(val);
        setUserQuery(val);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setUrlInput(userQuery); // Revert
      closePanel(true);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const selected = selectedIndex >= 0 ? suggestions[selectedIndex] : null;
      const targetUrl = selected ? selected.url : resolveNavigationUrl(urlInput);
      if (targetUrl) {
        commitNavigation(targetUrl);
      }
    }
  };

  const handleCopySelection = useCallback(async () => {
    const input = inputRef.current;
    if (!input) return;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? 0;
    if (end <= start) return;
    const selectedText = input.value.slice(start, end);
    if (!selectedText) return;
    await navigator.clipboard.writeText(selectedText);
    window.browserAPI?.hideOmniboxEditMenu();
  }, []);

  const handlePasteClipboard = useCallback(async () => {
    const input = inputRef.current;
    if (!input) return;
    const clipboardText = await navigator.clipboard.readText();
    const selectionStart = input.selectionStart ?? input.value.length;
    const selectionEnd = input.selectionEnd ?? selectionStart;
    const nextValue = `${input.value.slice(0, selectionStart)}${clipboardText}${input.value.slice(selectionEnd)}`;
    setUrlInput(nextValue);
    setUserQuery(nextValue);
    window.requestAnimationFrame(() => {
      const caret = selectionStart + clipboardText.length;
      input.focus({ preventScroll: true });
      input.setSelectionRange(caret, caret);
    });
    window.browserAPI?.hideOmniboxEditMenu();
  }, []);

  useEffect(() => {
    const removeClose = window.shellEventAPI.onOmniboxRequestClose(() => {
      closePanel(true);
    });
    const removeSelect = window.shellEventAPI.onOmniboxSelect((payload) => {
      if (payload?.url) {
        setUrlInput(payload.url);
        commitNavigation(payload.url);
      } else {
        closePanel(true);
      }
    });
    const removeEditAction = window.shellEventAPI.onOmniboxEditAction((payload) => {
      if (payload?.action === 'copy') {
        void handleCopySelection();
        return;
      }
      if (payload?.action === 'paste') {
        void handlePasteClipboard();
      }
    });
    const removeEditMenuShow = window.shellEventAPI.onOmniboxEditMenuShow(() => {
      setSuspendOverlayForEditMenu(true);
    });
    const removeEditMenuHide = window.shellEventAPI.onOmniboxEditMenuHide(() => {
      setSuspendOverlayForEditMenu(false);
    });
    const removeFocus = window.shellEventAPI.onOmniboxFocus(() => {
      focusOmnibox();
    });
    return () => {
      removeClose();
      removeSelect();
      removeEditAction();
      removeEditMenuShow();
      removeEditMenuHide();
      removeFocus();
    };
  }, [closePanel, commitNavigation, focusOmnibox, handleCopySelection, handlePasteClipboard]);

  return (
    <div
      ref={containerRef}
      className="flex-1 h-[40px] rounded-[12px] flex items-center px-[14px] relative group no-drag border transition-all"
      style={{
        background: 'color-mix(in srgb, var(--surface) 82%, transparent 18%)',
        borderColor: 'var(--line)',
        boxShadow: 'inset 0 1px 0 color-mix(in srgb, white 16%, transparent 84%)',
      }}
    >
      <button
        ref={securityButtonRef}
        type="button"
        className="mr-[10px] shrink-0 rounded-[8px] border-none bg-transparent p-[2px] text-[var(--text-faint)] opacity-80 shadow-none outline-none transition-opacity hover:opacity-100 focus:outline-none focus:ring-0"
        onMouseDown={(event) => event.preventDefault()}
        onClick={handleOpenSiteInfo}
        title={t('omnibox.secureConnection')}
      >
        <OmniboxSecurityIcon securityLevel={activeTab?.securityLevel} url={activeTab?.url} favicon={activeTab?.favicon} />
      </button>

      <div className="relative flex-1 h-full">
        {inlineSuggestion?.completion && (
          <div className="absolute inset-0 flex items-center text-[14px] text-[var(--color-textMuted)] pointer-events-none truncate">
            <span className="text-transparent">{urlInput}</span>
            <span>{inlineSuggestion.completion}</span>
          </div>
        )}

        <input
          ref={inputRef}
          className="relative z-10 w-full h-full bg-transparent border-none outline-none 
          text-[var(--text)] text-[14px] truncate select-text placeholder:text-[var(--text-faint)] focus:border-transparent focus:shadow-none"
          value={urlInput}
          onChange={handleInputChange}
          onCompositionStart={() => {
            clearCompositionState();
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            compositionEndTimeoutRef.current = window.setTimeout(() => {
              isComposingRef.current = false;
              compositionEndTimeoutRef.current = null;
            }, 0);
          }}
          onKeyDown={handleNavigate}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          onContextMenu={(event) => {
            event.preventDefault();
            const input = inputRef.current;
            const start = input?.selectionStart ?? 0;
            const end = input?.selectionEnd ?? 0;
            setSuspendOverlayForEditMenu(true);
            window.browserAPI?.hideOmnibox();
            window.browserAPI?.showOmniboxEditMenu({
              rect: {
                x: event.clientX,
                y: event.clientY,
                width: 148,
                height: 78,
              },
              canCopy: end > start,
            });
          }}
          placeholder={t('omnibox.placeholder')}
        />
      </div>

      <BookmarkStarButton
        active={isBookmarked}
        disabled={!canToggleBookmark}
        onClick={() => onToggleBookmark?.()}
      />
    </div>
  );
};
