export type OverlayRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OmniboxSuggestionKind = 'url' | 'search' | 'tab' | 'history';

export type OmniboxSuggestion = {
  id: string;
  kind: OmniboxSuggestionKind;
  url: string;
  label: string;
  displayValue?: string; // What shows in the Omnibox input when selected
  meta?: string;
  score: number;
  lastVisited?: number;
};

export type OmniboxOverlayPayload = {
  rect: OverlayRect;
  suggestions: OmniboxSuggestion[];
  selectedIndex: number;
};

export type TooltipPayload = {
  text: string;
  rect: OverlayRect;
  placement?: 'bottom';
  offset?: number;
};

export type UserMenuPayload = {
  rect: OverlayRect;
  user: {
    id: string;
    username: string;
  };
};

export const SUGGESTION_KIND_LABELS: Record<OmniboxSuggestionKind, string> = {
  url: '访问',
  search: '搜索',
  tab: '标签页',
  history: '历史',
};

export const SUGGESTION_PANEL_GAP = 6;
