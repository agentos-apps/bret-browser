/**
 * 测试脚本执行功能
 * 用于验证 AgentExecutor 的脚本包装和错误处理是否正常工作
 */

// 测试案例 1: 简单表达式
const test1 = `
1 + 1
`;

// 测试案例 2: 带返回值的代码块
const test2 = `
const x = 10;
const y = 20;
return x + y;
`;

// 测试案例 3: 异步操作
const test3 = `
await new Promise(resolve => setTimeout(resolve, 100));
return 'async done';
`;

// 测试案例 4: DOM 操作
const test4 = `
const title = document.title;
const url = location.href;
return { title, url };
`;

// 测试案例 5: 带错误的脚本（用于测试错误捕获）
const test5 = `
const x = undefined;
return x.someProperty.thatDoesNotExist;
`;

// 测试案例 6: GitHub 仓库提取（简化版）
const test6 = `
const repos = [];
const links = document.querySelectorAll('a[href*="/"]');

// 限制只查看前10个链接，避免超时
for (let i = 0; i < Math.min(10, links.length); i++) {
  const link = links[i];
  const href = link.getAttribute('href');
  
  if (href && href.match(/^\\/[^\\/]+\\/[^\\/]+$/)) {
    repos.push({
      name: href.substring(1),
      text: link.textContent?.trim() || '',
      url: \`https://github.com\${href}\`
    });
  }
}

return {
  foundRepos: repos.length,
  repos: repos.slice(0, 5), // 只返回前5个
  pageTitle: document.title
};
`;

console.log('=== 测试脚本准备完成 ===\n');
console.log('你可以依次测试这些脚本：\n');
console.log('1. 简单表达式');
console.log('2. 带返回值的代码块');
console.log('3. 异步操作');
console.log('4. DOM 操作');
console.log('5. 错误捕获测试');
console.log('6. GitHub 仓库提取（简化版）\n');

// 导出测试用例
module.exports = { test1, test2, test3, test4, test5, test6 };
