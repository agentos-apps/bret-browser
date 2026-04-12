/**
 * AI Chat 常量定义
 */

// 语言标签映射
export const languageMap: Record<string, string> = {
  'javascript': 'JavaScript',
  'js': 'JavaScript',
  'typescript': 'TypeScript',
  'ts': 'TypeScript',
  'python': 'Python',
  'py': 'Python',
  'java': 'Java',
  'cpp': 'C++',
  'c': 'C',
  'go': 'Go',
  'rust': 'Rust',
  'html': 'HTML',
  'css': 'CSS',
  'json': 'JSON',
  'bash': 'Bash',
  'shell': 'Shell',
  'sql': 'SQL',
};

// 工具名称标签映射
export const toolNameLabels: Record<string, string> = {
  snapshot: '页面快照',
  elementAction: '元素操作',
  navigate: '页面导航',
  tabs: '标签页',
  keyboard: '键盘',
  pageAction: '页面操作',
  visualAction: '视觉操作',
  takeScreenshot: '页面截图',
  evaluate: '脚本执行',
  drag: '脚本拖拽',
  fileUpload: '上传文件',
  fillForm: '填写表单',
  getPageInfo: '页面信息',
  extract: '数据提取',
  waitFor: '等待条件',
  resize: '调整窗口',
  close: '关闭页面',
  handleDialog: '处理对话框',
  consoleMessages: '控制台消息',
  networkRequests: '网络请求',
  downloadRecords: '下载记录',
  scriptRun: '脚本执行',
  scriptList: '脚本列表',
  scriptGet: '脚本详情',
  scriptUpsert: '脚本保存',
  scriptDelete: '脚本删除',
  scriptImport: '脚本导入',
  navigateToUrl: '打开网页',
  searchWeb: '网页搜索',
  fileops: '文件操作',
  bark: 'Bark 推送',
  git: 'Git 执行',
  pyexec: 'Python 执行',
  webfetch: '网页抓取',
};

// 动作标签映射
export const actionLabels: Record<string, string> = {
  click: '点击',
  input: '输入',
  select: '选择',
  focus: '聚焦',
  blur: '失焦',
  hover: '悬停',
  scrollIntoView: '滚动到可见',
  to: '前往',
  list: '列表',
  new: '新建',
  close: '关闭',
  switch: '切换',
  type: '输入',
  wait: '等待',
  scroll: '滚动',
  highlight: '高亮',
  back: '后退',
  forward: '前进',
  refresh: '刷新',
  reload: '刷新',
  press: '按下',
  down: '按下',
  up: '抬起',
  shortcut: '快捷键',
};

// 方向标签映射
export const directionLabels: Record<string, string> = {
  up: '向上',
  down: '向下',
  left: '向左',
  right: '向右',
};
