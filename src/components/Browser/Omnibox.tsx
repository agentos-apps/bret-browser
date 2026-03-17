import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Tab } from './types';
import type { OmniboxOverlayPayload, OmniboxSuggestion } from './omniboxTypes';

// Local Assets
import imgPadlock from '../../assets/images/padlock.svg';
import imgLogo from '../../assets/images/logo.png';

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

type SearchEngineKey = keyof typeof SEARCH_ENGINE_URLS;

type HistoryEntry = {
  id?: string;
  url: string;
  title: string;
  lastVisited: number;
  visitCount: number;
};

const stripHttp = (url: string) => url.replace(/^https?:\/\//i, '');

const isNewTabUrl = (url: string) =>
  /\/new-tab\.html(?:$|[?#])/i.test(url) || /^bret:\/\/newtab(?:$|[/?#])/i.test(url);

const isInternalUrl = (url: string) =>
  url.startsWith('bret://') || /\/new-tab\.html(?:$|[?#])/i.test(url);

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
};

export const Omnibox: React.FC<OmniboxProps> = ({ tabs, activeTab, onNavigate }) => {
  const [urlInput, setUrlInput] = useState('');
  const [userQuery, setUserQuery] = useState(''); // Store original user input
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [searchEngine, setSearchEngine] = useState<SearchEngineKey>('google');
  const [isFocused, setIsFocused] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const blurTimeoutRef = useRef<number | null>(null);
  const focusRetryTimeoutRef = useRef<number | null>(null);
  const focusRetryTokenRef = useRef(0);
  const activeTabRef = useRef<Tab | null>(activeTab);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
    if (activeTab) {
      const val = isNewTabUrl(activeTab.url) ? '' : activeTab.url;
      setUrlInput(val);
      setUserQuery(val);
    }
  }, [activeTab]);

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
          meta: '直接访问',
          score: 1000,
        });
      }

      // 2. Search - Priority 2 (800)
      candidates.push({
        id: `search:${input}`,
        kind: 'search',
        url: toSearchUrl(input, searchEngine),
        label: `搜索“${input}”`,
        displayValue: input, // Show only search query in input
        meta: `${SEARCH_ENGINE_LABELS[searchEngine]} 搜索`,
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
            meta: '补全域名',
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
  }, [userQuery, tabs, historyEntries, isFocused, searchEngine]);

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

  const isPanelVisible = isFocused && suggestions.length > 0;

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
      window.browserAPI?.hideOmnibox();
    };
  }, []);

  const resolveNavigationUrl = (input: string) => {
    const value = input.trim();
    if (!value) return null;
    if (isLikelyUrl(value)) return normalizeUrl(value);
    return toSearchUrl(value, searchEngine);
  };

  const closePanel = useCallback((blurInput: boolean) => {
    setIsFocused(false);
    setSelectedIndex(-1);
    if (blurInput) {
      inputRef.current?.blur();
    }
    window.browserAPI?.hideOmnibox();
  }, []);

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
    const removeFocus = window.shellEventAPI.onOmniboxFocus(() => {
      focusOmnibox();
    });
    return () => {
      removeClose();
      removeSelect();
      removeFocus();
    };
  }, [closePanel, commitNavigation, focusOmnibox]);

  return (
    <div
      ref={containerRef}
      className="flex-1 h-[40px] bg-white/76 rounded-[16px] flex items-center px-[14px] relative group no-drag border border-[rgba(215,221,234,0.9)]
       focus-within:bg-white focus-within:border-[var(--primary)] transition-all shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]"
    >
      {activeTab && isInternalUrl(activeTab.url) ? (
        <img src={imgLogo} className="w-[14px] h-[14px] mr-[8px] opacity-80" alt="Bret" />
      ) : (
        <img src={imgPadlock} className="w-[9px] h-[11px] mr-[12px] opacity-60" alt="安全连接" />
      )}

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
          onKeyDown={handleNavigate}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          placeholder="搜索或输入网址"
        />
      </div>
    </div>
  );
};
