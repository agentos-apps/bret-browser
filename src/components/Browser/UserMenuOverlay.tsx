import React, { useEffect, useMemo } from 'react';
import type { UserMenuPayload } from './omniboxTypes';

interface UserMenuOverlayProps {
  payload: UserMenuPayload | null;
  onClose: () => void;
}

export const UserMenuOverlay: React.FC<UserMenuOverlayProps> = ({ payload, onClose }) => {
  // 监听点击外部关闭菜单
  useEffect(() => {
    if (!payload) return;

    const handleClickOutside = (event: MouseEvent) => {
      // 如果点击的不是菜单内部，则关闭菜单
      const target = event.target as HTMLElement;
      if (!target.closest('[data-usermenu-overlay]')) {
        onClose();
      }
    };

    // 延迟添加监听器，避免立即触发
    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [payload, onClose]);

  // 监听 ESC 键关闭菜单
  useEffect(() => {
    if (!payload) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [payload, onClose]);

  // 计算菜单位置（使用 payload 中的相对位置）
  const menuStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!payload) return undefined;

    // payload.rect 是相对于 overlay view 的位置
    return {
      position: 'absolute',
      left: payload.rect.x,
      top: payload.rect.y,
    };
  }, [payload]);

  const handleLogout = () => {
    window.authAPI?.logout();
    onClose();
  };

  const handleMenuItemClick = (action: () => void) => {
    onClose();
    action();
  };

  if (!payload) return null;

  return (
    <div
      data-usermenu-overlay
      className="absolute mr-2 min-w-[220px] bg-white rounded-lg shadow-[0_2px_10px_rgba(0,0,0,0.15)] py-2 z-50"
      style={{
        ...menuStyle,
        border: '1px solid #e8eaed',
      }}
    >
      {/* 用户信息区 */}
      <div className="px-4 py-3 border-b border-[#e8eaed]">
        <div className="text-[13px] font-medium text-[#3c4043] truncate">
          {payload.user.username}
        </div>
      </div>

      {/* 菜单项 */}
      <div className="py-1">
        <button
          className="w-full px-4 py-3 text-left text-[13px] text-[#3c4043] hover:bg-[#f1f3f4] active:bg-[#e8eaed] transition-colors duration-100 cursor-pointer"
          onClick={() =>
            handleMenuItemClick(() => {
              // TODO: 实现浏览器设置功能
              console.log('打开浏览器设置');
            })
          }
        >
          浏览器设置
        </button>
        <button
          className="w-full px-4 py-3 text-left text-[13px] text-[#3c4043] hover:bg-[#f1f3f4] active:bg-[#e8eaed] transition-colors duration-100 cursor-pointer"
          onClick={() =>
            handleMenuItemClick(() => {
              // TODO: 实现下载管理功能
              console.log('打开下载管理');
            })
          }
        >
          下载管理
        </button>
        <button
          className="w-full px-4 py-3 text-left text-[13px] text-[#3c4043] hover:bg-[#f1f3f4] active:bg-[#e8eaed] transition-colors duration-100 cursor-pointer"
          onClick={() =>
            handleMenuItemClick(() => {
              // TODO: 实现历史记录功能
              console.log('打开历史记录');
            })
          }
        >
          历史记录
        </button>
      </div>

      {/* 分隔线 */}
      <div className="h-[1px] bg-[#e8eaed] my-1" />

      {/* 登出按钮 */}
      <div className="py-1">
        <button
          className="w-full px-4 py-3 text-left text-[13px] text-[#3c4043] hover:bg-[#f1f3f4] active:bg-[#e8eaed] transition-colors duration-100 cursor-pointer"
          onClick={handleLogout}
        >
          登出
        </button>
      </div>
    </div>
  );
};
