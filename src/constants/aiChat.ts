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
  browser_snapshot: '页面快照',
  browser_element_action: '元素操作',
  browser_get_page_info: '页面信息',
  browser_evaluate: '脚本执行',
  browser_navigate: '页面导航',
  browser_tabs: '标签页',
  browser_keyboard: '键盘',
  browser_page_action: '页面操作',
  browser_visual_action: '视觉操作',
  browser_take_screenshot: '页面截图',
  browser_drag: '脚本拖拽',
  browser_file_upload: '上传文件',
  browser_fill_form: '填写表单',
  browser_extract: '数据提取',
  browser_wait_for: '等待元素',
  browser_resize: '调整窗口',
  browser_close: '关闭页面',
  browser_handle_dialog: '处理对话框',
  browser_console_messages: '控制台消息',
  browser_network_requests: '网络请求',
  browser_script_list: '脚本列表',
  browser_script_get: '脚本详情',
  browser_script_upsert: '脚本保存',
  browser_script_delete: '脚本删除',
  browser_script_import: '脚本导入',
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
