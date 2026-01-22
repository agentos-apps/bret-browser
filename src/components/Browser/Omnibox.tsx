import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Tab } from './BrowserLayout';

// Local Assets
import imgPadlock from '../../assets/images/padlock.svg';

const HISTORY_KEY = 'bret:omnibox:history';
const MAX_HISTORY = 60;
const MAX_SUGGESTIONS = 6;
const TLD_COMPLETIONS = ['.com', '.cn', '.net'];
const SUGGESTION_PANEL_GAP = 6;

type HistoryEntry = {
  url: string;
  title?: string;
  lastVisited: number;
};

type OmniboxSuggestionKind = 'url' | 'search' | 'tab' | 'history';

type OmniboxSuggestion = {
  id: string;
  kind: OmniboxSuggestionKind;
  url: string;
  label: string;
  meta?: string;
  score: number;
  lastVisited?: number;
};

const SUGGESTION_KIND_LABELS: Record<OmniboxSuggestionKind, string> = {
  url: '访问',
  search: '搜索',
  tab: '标签页',
  history: '历史',
};

const stripHttp = (url: string) => url.replace(/^https?:\/\//i, '');

const isNewTabUrl = (url: string) => url.endsWith('/new-tab.html');

const isLikelyUrl = (value: string) => {
  if (/^https?:\/\//i.test(value) || /^file:\/\//i.test(value)) return true;
  if (/\s/.test(value)) return false;
  if (value.includes('.')) return true;
  if (/^localhost(:\d+)?(\/|$)/i.test(value)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(value)) return true;
  return false;
};

const normalizeUrl = (value: string) => {
  if (/^https?:\/\//i.test(value) || /^file:\/\//i.test(value)) return value;
  return `https://${value}`;
};

const toSearchUrl = (query: string) => `https://www.google.com/search?q=${encodeURIComponent(query)}`;

const loadHistory = (): HistoryEntry[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry.url === 'string')
      .map((entry) => ({
        url: entry.url,
        title: typeof entry.title === 'string' ? entry.title : undefined,
        lastVisited: typeof entry.lastVisited === 'number' ? entry.lastVisited : 0,
      }))
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
};

const saveHistory = (entries: HistoryEntry[]) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage failures (private mode, quota, etc.)
  }
};

const upsertHistory = (entries: HistoryEntry[], url: string, title?: string) => {
  const now = Date.now();
  const existing = entries.find((entry) => entry.url === url);
  const next: HistoryEntry[] = [
    {
      url,
      title: title || existing?.title,
      lastVisited: now,
    },
    ...entries.filter((entry) => entry.url !== url),
  ];
  return next.slice(0, MAX_HISTORY);
};

const getMatchScore = (inputLower: string, url: string, title?: string) => {
  if (!inputLower) return 0;
  const urlLower = stripHttp(url).toLowerCase();
  let score = 0;
  if (urlLower.startsWith(inputLower)) score += 6;
  else if (urlLower.includes(inputLower)) score += 2;
  if (title) {
    const titleLower = title.toLowerCase();
    if (titleLower.startsWith(inputLower)) score += 3;
    else if (titleLower.includes(inputLower)) score += 1;
  }
  return score;
};

type OmniboxProps = {
  tabs: Tab[];
  activeTab: Tab | null;
  onNavigate: (url: string) => void;
  onExtraHeightChange?: (height: number) => void;
};

export const Omnibox: React.FC<OmniboxProps> = ({ tabs, activeTab, onNavigate, onExtraHeightChange }) => {
  const [urlInput, setUrlInput] = useState('');
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>(() => loadHistory());
  const [isFocused, setIsFocused] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const blurTimeoutRef = useRef<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeTab) {
      if (isNewTabUrl(activeTab.url)) {
        setUrlInput('');
      } else {
        setUrlInput(activeTab.url);
      }
    }
  }, [activeTab]);

  useEffect(() => {
    if (!activeTab || isNewTabUrl(activeTab.url)) return;
    setHistoryEntries((prev) => {
      const next = upsertHistory(prev, activeTab.url, activeTab.title);
      saveHistory(next);
      return next;
    });
  }, [activeTab?.url, activeTab?.title]);

  useEffect(() => {
    setSelectedIndex(-1);
  }, [urlInput]);

  useEffect(() => {
    return () => {
      if (blurTimeoutRef.current !== null) {
        window.clearTimeout(blurTimeoutRef.current);
      }
    };
  }, []);

  const suggestions = useMemo(() => {
    if (!isFocused) return [];

    const input = urlInput.trim();
    const inputLower = input.toLowerCase();
    const showScheme = /^https?:\/\//i.test(input) || /^file:\/\//i.test(input);
    const results: OmniboxSuggestion[] = [];
    const seen = new Set<string>();

    const pushSuggestion = (suggestion: OmniboxSuggestion) => {
      if (!suggestion.url) return;
      if (seen.has(suggestion.url)) return;
      seen.add(suggestion.url);
      results.push(suggestion);
    };

    if (input) {
      const likelyUrl = isLikelyUrl(input);
      const normalized = normalizeUrl(input);
      if (likelyUrl) {
        const label = showScheme ? normalized : stripHttp(normalized);
        pushSuggestion({
          id: `url:${normalized}`,
          kind: 'url',
          url: normalized,
          label,
          meta: '直接访问',
          score: 100,
        });
      } else if (!/\s/.test(input) && !input.includes('.')) {
        TLD_COMPLETIONS.forEach((tld, index) => {
          const host = `${input}${tld}`;
          const normalizedHost = normalizeUrl(host);
          pushSuggestion({
            id: `url:${normalizedHost}`,
            kind: 'url',
            url: normalizedHost,
            label: showScheme ? normalizedHost : host,
            meta: '补全域名',
            score: 90 - index,
          });
        });
      }

      pushSuggestion({
        id: `search:${input}`,
        kind: 'search',
        url: toSearchUrl(input),
        label: `搜索“${input}”`,
        meta: 'Google 搜索',
        score: likelyUrl ? 80 : 95,
      });
    }

    const extras: OmniboxSuggestion[] = [];

    if (input) {
      tabs.forEach((tab) => {
        if (isNewTabUrl(tab.url)) return;
        const score = getMatchScore(inputLower, tab.url, tab.title);
        if (score === 0) return;
        const displayUrl = stripHttp(tab.url);
        extras.push({
          id: `tab:${tab.id}`,
          kind: 'tab',
          url: tab.url,
          label: tab.title || displayUrl,
          meta: tab.title ? displayUrl : undefined,
          score: score + 2,
        });
      });
    }

    historyEntries.forEach((entry) => {
      if (isNewTabUrl(entry.url)) return;
      if (input) {
        const score = getMatchScore(inputLower, entry.url, entry.title);
        if (score === 0) return;
        const displayUrl = stripHttp(entry.url);
        extras.push({
          id: `history:${entry.url}`,
          kind: 'history',
          url: entry.url,
          label: entry.title || displayUrl,
          meta: entry.title ? displayUrl : undefined,
          score,
          lastVisited: entry.lastVisited,
        });
      } else {
        const displayUrl = stripHttp(entry.url);
        extras.push({
          id: `history:${entry.url}`,
          kind: 'history',
          url: entry.url,
          label: entry.title || displayUrl,
          meta: entry.title ? displayUrl : undefined,
          score: 1,
          lastVisited: entry.lastVisited,
        });
      }
    });

    extras.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      return (b.lastVisited || 0) - (a.lastVisited || 0);
    });

    extras.forEach(pushSuggestion);
    return results.slice(0, MAX_SUGGESTIONS);
  }, [urlInput, tabs, historyEntries, isFocused]);

  const inlineSuggestion = useMemo(() => {
    if (!isFocused) return null;
    if (!urlInput.trim()) return null;

    const candidate =
      suggestions.find((suggestion) => suggestion.kind === 'url') ||
      suggestions.find((suggestion) => suggestion.kind === 'history') ||
      suggestions.find((suggestion) => suggestion.kind === 'tab') ||
      null;

    if (!candidate) return null;

    const input = urlInput;
    const inputLower = input.toLowerCase();
    const showScheme = /^https?:\/\//i.test(input) || /^file:\/\//i.test(input);
    const displayValue = showScheme ? candidate.url : stripHttp(candidate.url);
    const displayLower = displayValue.toLowerCase();

    if (!displayLower.startsWith(inputLower) || displayValue.length <= input.length) return null;

    return {
      completion: displayValue.slice(input.length),
      acceptValue: displayValue,
    };
  }, [suggestions, urlInput, isFocused]);

  useLayoutEffect(() => {
    if (!onExtraHeightChange) return;
    if (!isFocused || suggestions.length === 0) {
      onExtraHeightChange(0);
      return;
    }
    const panelHeight = panelRef.current?.getBoundingClientRect().height ?? 0;
    onExtraHeightChange(panelHeight + SUGGESTION_PANEL_GAP);
  }, [onExtraHeightChange, isFocused, suggestions]);


  const resolveNavigationUrl = (input: string) => {
    const value = input.trim();
    if (!value) return null;
    if (isLikelyUrl(value)) return normalizeUrl(value);
    return toSearchUrl(value);
  };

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
      setIsFocused(false);
      setSelectedIndex(-1);
    }, 120);
  };

  const handleNavigate = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (!suggestions.length) return;
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
      return;
    }
    if (e.key === 'ArrowUp') {
      if (!suggestions.length) return;
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, -1));
      return;
    }
    if (e.key === 'Tab') {
      if (inlineSuggestion?.completion) {
        e.preventDefault();
        setUrlInput(inlineSuggestion.acceptValue);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const selected = selectedIndex >= 0 ? suggestions[selectedIndex] : null;
      const targetUrl = selected ? selected.url : resolveNavigationUrl(urlInput);
      if (targetUrl) {
        onNavigate(targetUrl);
      }
    }
  };

  return (
    <div className="flex-1 h-[28px] bg-[#f0f3f4] rounded-[14px] flex items-center px-[14px] relative group no-drag focus-within:bg-white focus-within:shadow-md transition-all">
      {/* Padlock */}
      <img src={imgPadlock} className="w-[8px] h-[10px] mr-[12px] opacity-60" alt="安全连接" />

      <div className="relative flex-1 h-full">
        {inlineSuggestion?.completion && (
          <div className="absolute inset-0 flex items-center text-[14px] text-[#9aa0a6] pointer-events-none truncate">
            <span className="text-transparent">{urlInput}</span>
            <span>{inlineSuggestion.completion}</span>
          </div>
        )}

        {/* URL Input */}
        <input
          className="relative z-10 w-full h-full bg-transparent border-none outline-none text-[#202124] text-[14px] truncate"
          value={urlInput}
          onChange={(e) => {
            setUrlInput(e.target.value);
            setIsFocused(true);
          }}
          onKeyDown={handleNavigate}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
        />
      </div>

      {isFocused && suggestions.length > 0 && (
        <div
          ref={panelRef}
          className="absolute left-0 right-0 top-full mt-[6px] bg-white border border-[#e0e0e0] rounded-[10px] shadow-lg overflow-hidden z-30 no-drag"
          onMouseDown={(e) => e.preventDefault()}
        >
          {suggestions.map((suggestion, index) => (
            <div
              key={suggestion.id}
              className={`flex items-center px-3 py-2 text-[13px] cursor-pointer ${
                index === selectedIndex ? 'bg-[#f1f3f4]' : 'hover:bg-[#f1f3f4]'
              }`}
              onMouseEnter={() => setSelectedIndex(index)}
              onClick={() => {
                onNavigate(suggestion.url);
                setSelectedIndex(-1);
                setIsFocused(false);
              }}
            >
              <div className="flex-1 min-w-0">
                <div className="text-[#202124] truncate">{suggestion.label}</div>
                {suggestion.meta && (
                  <div className="text-[#5f6368] text-[11px] truncate">{suggestion.meta}</div>
                )}
              </div>
              <div className="text-[#1a73e8] text-[11px] ml-2 whitespace-nowrap">
                {SUGGESTION_KIND_LABELS[suggestion.kind]}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
