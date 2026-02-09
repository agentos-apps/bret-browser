/**
 * Markdown 渲染处理
 */

import { marked } from 'marked';
import { getLanguageLabel } from '@/utils/formatters';

// 增强代码块
function enhanceCodeBlocks(html: string): string {
  return html.replace(
    /<pre><code(?:\s+class="language-(\w+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_match, language, code) => {
      const codeId = `code-${Math.random().toString(36).substr(2, 9)}`;
      const langLabel = language ? getLanguageLabel(language) : '';
      
      return `
        <div class="lk-code-block-wrapper">
          ${langLabel ? `<div class="lk-code-lang">${langLabel}</div>` : ''}
          <div class="lk-code-actions">
            <button class="lk-code-copy-btn" data-code-id="${codeId}" aria-label="复制代码" title="复制代码">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M17.5109 16.0054H15.9995C15.6421 16.0054 15.3525 15.7159 15.3525 15.3584C15.3525 15.0008 15.6423 14.7113 15.9995 14.7113H17.5109C17.656 14.7113 17.7738 14.5933 17.7738 14.4485V6.56237C17.7738 6.41764 17.6558 6.29956 17.5109 6.29956H9.62495C9.47989 6.29956 9.36214 6.41764 9.36214 6.56237V8.05671C9.36214 8.41443 9.07235 8.70372 8.71513 8.70372C8.3579 8.70372 8.06812 8.41426 8.06812 8.05671V6.56237C8.06812 5.7037 8.7666 5.00537 9.62512 5.00537H17.5111C18.3695 5.00537 19.0681 5.70353 19.0681 6.56237V14.4484C19.068 15.307 18.3693 16.0054 17.5109 16.0054Z" fill="currentColor"/>
                <path d="M14.5111 19.0054H6.62512C5.76677 19.0054 5.06812 18.3072 5.06812 17.4484V9.56237C5.06812 8.7037 5.7666 8.00537 6.62512 8.00537H14.5111C15.3695 8.00537 16.0681 8.70353 16.0681 9.56237V17.4484C16.068 18.3072 15.3695 19.0054 14.5111 19.0054ZM6.62512 9.29956C6.48006 9.29956 6.3623 9.41764 6.3623 9.56237V17.4484C6.3623 17.5931 6.48022 17.7112 6.62512 17.7112H14.5111C14.6562 17.7112 14.7739 17.5931 14.7739 17.4484V9.56237C14.7739 9.41764 14.656 9.29956 14.5111 9.29956H6.62512Z" fill="currentColor"/>
              </svg>
              <span class="lk-code-copy-text">复制</span>
            </button>
          </div>
          <pre><code class="${language ? `language-${language}` : ''}" data-code-id="${codeId}">${code}</code></pre>
        </div>
      `;
    }
  );
}

// 渲染 Markdown
export function renderMarkdown(content: string, role: string): string {
  if (role === 'assistant') {
    try {
      // 移除无效的 UTF-8 替换字符
      const sanitized = content.replace(/\uFFFD/g, '');
      const cleanedContent = sanitized.replace(/\n{3,}/g, '\n\n');
      let html = marked.parse(cleanedContent, {
        breaks: true,
        gfm: true,
      }) as string;
      
      html = html.replace(/<a\s+href=/gi, '<a target="_blank" rel="noopener noreferrer" href=');
      html = enhanceCodeBlocks(html);
      
      return html
        .replace(/<p>\s*<\/p>/g, '')
        .replace(/<p><\/p>/g, '')
        .trim();
    } catch (error) {
      console.error('Markdown 渲染错误:', error);
      return content.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  }
  return content.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
