/**
 * ToolTestPanel 组件 - 工具测试面板
 */

import React, { useMemo, useState } from 'react';
import type { ActionResult } from '@/type/ai-chat';

type ToolOption = {
  name: string;
  label: string;
  defaultArgs: Record<string, any>;
};

const TOOL_OPTIONS: ToolOption[] = [
  { name: 'readPage', label: '读取页面', defaultArgs: {} },
  { name: 'elementAction', label: '元素操作', defaultArgs: { action: 'click', id: '@e1' } },
  { name: 'navigate', label: '导航', defaultArgs: { action: 'to', url: 'https://example.com' } },
  { name: 'tabsManage', label: '标签页', defaultArgs: { action: 'list' } },
  { name: 'keyboard', label: '键盘', defaultArgs: { action: 'press', key: 'Enter' } },
  { name: 'pageAction', label: '页面操作', defaultArgs: { action: 'scroll', direction: 'down', amount: 600 } },
  { name: 'capturePage', label: '截图', defaultArgs: {} },
  { name: 'pageInfo', label: '页面信息', defaultArgs: {} },
  { name: 'evaluate', label: '执行脚本', defaultArgs: { script: 'return document.title;' } },
  { name: 'browser_navigate', label: '脚本导航', defaultArgs: { url: 'https://example.com' } },
  { name: 'browser_navigate_back', label: '脚本后退', defaultArgs: {} },
  { name: 'browser_navigate_forward', label: '脚本前进', defaultArgs: {} },
  { name: 'browser_scroll', label: '脚本滚动', defaultArgs: { direction: 'down', amount: 600 } },
  { name: 'browser_click', label: '脚本点击', defaultArgs: { id: '@e1' } },
  { name: 'browser_type', label: '脚本输入', defaultArgs: { id: '@e1', text: '测试' } },
  { name: 'browser_select', label: '脚本选择', defaultArgs: { id: '@e1', value: 'option1' } },
  { name: 'browser_select_option', label: '脚本选择(别名)', defaultArgs: { id: '@e1', value: 'option1' } },
  { name: 'browser_press_key', label: '脚本按键', defaultArgs: { key: 'Enter' } },
  { name: 'browser_drag', label: '脚本拖拽', defaultArgs: { fromId: '@e1', toId: '@e2' } },
  { name: 'browser_file_upload', label: '脚本上传文件', defaultArgs: { id: '@e1', file_paths: ['/path/to/file'] } },
  { name: 'browser_fill_form', label: '脚本填写表单', defaultArgs: { fields: [{ id: '@e1', action: 'input', value: '测试' }] } },
  { name: 'browser_extract', label: '脚本提取', defaultArgs: { id: '@e1' } },
  { name: 'browser_snapshot', label: '脚本快照', defaultArgs: {} },
  { name: 'browser_get_page_info', label: '脚本页面信息', defaultArgs: {} },
  { name: 'browser_wait_for', label: '脚本等待', defaultArgs: { id: '@e1', timeoutMs: 10000 } },
  { name: 'browser_take_screenshot', label: '脚本截图', defaultArgs: {} },
  { name: 'browser_evaluate', label: '脚本执行', defaultArgs: { script: 'return document.title;' } },
  { name: 'browser_resize', label: '脚本调整窗口', defaultArgs: { width: 1200, height: 800 } },
  { name: 'browser_close', label: '脚本关闭页面', defaultArgs: {} },
  { name: 'browser_tabs', label: '脚本标签页', defaultArgs: { action: 'list' } },
  { name: 'browser_handle_dialog', label: '脚本对话框', defaultArgs: { action: 'accept' } },
  { name: 'browser_console_messages', label: '脚本控制台', defaultArgs: { limit: 20 } },
  { name: 'browser_network_requests', label: '脚本网络请求', defaultArgs: { limit: 20 } },
  { name: 'fileops', label: '文件操作', defaultArgs: { action: 'list', path: '.' } },
  { name: 'bark', label: 'Bark 推送', defaultArgs: { key: '', title: '测试', body: '测试消息' } },
  { name: 'git', label: 'Git 执行', defaultArgs: { command: 'status' } },
  { name: 'pyexec', label: 'Python 执行', defaultArgs: { code: "print('ok')" } },
  { name: 'webfetch', label: '网页抓取', defaultArgs: { url: 'https://example.com', format: 'markdown' } },
  { name: 'scriptList', label: '脚本列表', defaultArgs: {} },
  { name: 'scriptGet', label: '脚本详情', defaultArgs: { id: '' } },
  { name: 'scriptUpsert', label: '脚本保存', defaultArgs: { name: '示例脚本', script: 'return document.title;' } },
  { name: 'scriptDelete', label: '脚本删除', defaultArgs: { id: '' } },
  { name: 'scriptImport', label: '脚本导入', defaultArgs: { path: '/path/to/script.json' } },
];

const prettyJson = (value: unknown) => {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

export const ToolTestPanel: React.FC = () => {
  const [toolName, setToolName] = useState<string>(TOOL_OPTIONS[0].name);
  const [argsText, setArgsText] = useState<string>(prettyJson(TOOL_OPTIONS[0].defaultArgs));
  const [resultText, setResultText] = useState<string>('');
  const [errorText, setErrorText] = useState<string>('');
  const [isRunning, setIsRunning] = useState(false);

  const currentTool = useMemo(() => TOOL_OPTIONS.find((tool) => tool.name === toolName), [toolName]);

  const handleToolChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value;
    setToolName(next);
    const template = TOOL_OPTIONS.find((tool) => tool.name === next)?.defaultArgs ?? {};
    setArgsText(prettyJson(template));
    setErrorText('');
    setResultText('');
  };

  const handleExecute = async () => {
    setErrorText('');
    setResultText('');
    let parsedArgs: Record<string, any> = {};
    if (argsText.trim()) {
      try {
        parsedArgs = JSON.parse(argsText);
      } catch (error) {
        setErrorText('参数 JSON 解析失败，请检查格式。');
        return;
      }
    }

    setIsRunning(true);
    try {
      if (toolName === 'readPage') {
        const page = await window.agentAPI.readPage();
        if (!page) {
          setErrorText('readPage 返回为空。');
          return;
        }
        setResultText(prettyJson(page));
        return;
      }
      const result: ActionResult = await window.agentAPI.executeTool({ name: toolName, args: parsedArgs });
      setResultText(prettyJson(result));
      if (!result.success) {
        setErrorText(result.error?.message || '工具执行失败。');
      }
    } catch (error: any) {
      setErrorText(error?.message || '工具执行异常。');
    } finally {
      setIsRunning(false);
    }
  };

  const handleReadPage = async () => {
    setErrorText('');
    setResultText('');
    setIsRunning(true);
    try {
      const page = await window.agentAPI.readPage();
      if (!page) {
        setErrorText('readPage 返回为空。');
        return;
      }
      setResultText(prettyJson(page));
    } catch (error: any) {
      setErrorText(error?.message || 'readPage 失败。');
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="lk-tooltest-pane">
      <div className="lk-tooltest-header">
        <span className="lk-tooltest-title">工具测试</span>
        <div className="lk-tooltest-actions">
          <button className="lk-tooltest-btn" onClick={() => setResultText('')} disabled={isRunning}>
            清空输出
          </button>
        </div>
      </div>
      <div className="lk-tooltest-body">
        <div className="lk-tooltest-row">
          <label className="lk-tooltest-label">工具</label>
          <select className="lk-tooltest-select" value={toolName} onChange={handleToolChange} disabled={isRunning}>
            {TOOL_OPTIONS.map((tool) => (
              <option key={tool.name} value={tool.name}>
                {tool.label} ({tool.name})
              </option>
            ))}
          </select>
          <div className="lk-tooltest-hint">
            {currentTool ? `${currentTool.label}：必要参数请手动修改 JSON。` : '请选择工具。'}
          </div>
        </div>
        <div className="lk-tooltest-row">
          <label className="lk-tooltest-label">参数 (JSON)</label>
          <textarea
            className="lk-tooltest-textarea"
            value={argsText}
            onChange={(event) => setArgsText(event.target.value)}
            rows={6}
            spellCheck={false}
          />
        </div>
        <div className="lk-tooltest-row lk-tooltest-actions-row">
          <button className="lk-tooltest-primary" onClick={handleExecute} disabled={isRunning}>
            {isRunning ? '执行中...' : '执行工具'}
          </button>
          <button className="lk-tooltest-btn" onClick={handleReadPage} disabled={isRunning}>
            先执行 readPage
          </button>
        </div>
        {errorText && <div className="lk-tooltest-error">{errorText}</div>}
        <div className="lk-tooltest-row">
          <label className="lk-tooltest-label">输出</label>
          <pre className="lk-tooltest-output">{resultText || '暂无输出'}</pre>
        </div>
      </div>
    </div>
  );
};

export default ToolTestPanel;
