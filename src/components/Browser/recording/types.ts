export type RecorderModeState = {
  extractMode: boolean;
  extractType: 'text' | 'html' | 'attribute';
  aiExtractMode: boolean;
  aiFormFillMode: boolean;
  currentActionText: string;
  currentActionTimestamp: number;
};

export type RecorderActionItem = {
  type?: string;
  timestamp?: number;
  selector?: string;
  xpath?: string;
  text?: string;
  value?: string;
  duration?: number;
  description?: string;
  variable_name?: string;
  file_names?: string[];
  js_code?: string;
  [key: string]: unknown;
};

export type ExecutePreviewState = {
  visible: boolean;
  loading: boolean;
  error: string;
  actionIndex: number;
  action: RecorderActionItem | null;
  result: unknown;
};
