import React, { useRef } from 'react';
import type { UserMenuPayload } from './omniboxTypes';

interface UserMenuButtonProps {
  user?: { id: string; username: string } | null;
}

export const UserMenuButton: React.FC<UserMenuButtonProps> = ({ user }) => {
  const buttonRef = useRef<HTMLButtonElement>(null);

  // 如果没有用户信息，不显示按钮
  if (!user) {
    return null;
  }

  // 获取用户名首字母（支持中英文）
  const getInitial = (username: string) => {
    return username.charAt(0).toUpperCase();
  };

  const handleClick = () => {
    if (!buttonRef.current) return;

    // 获取按钮位置
    const rect = buttonRef.current.getBoundingClientRect();

    // 菜单尺寸（估算）
    const menuWidth = 220;
    const menuHeight = 280; // 用户信息 + 3个菜单项 + 登出按钮
    const menuGap = 4;

    // 计算菜单位置（按钮下方，右对齐）
    const menuX = rect.x + rect.width - menuWidth;
    const menuY = rect.y + rect.height + menuGap;

    // 设置 overlay 边界（包含阴影边距）
    const shadowMargin = 20;
    const overlayBounds = {
      x: Math.round(menuX - shadowMargin),
      y: Math.round(menuY - shadowMargin),
      width: Math.round(menuWidth + shadowMargin * 2),
      height: Math.round(menuHeight + shadowMargin * 2),
    };

    // 设置 overlay 为可交互并设置边界
    window.browserAPI?.setOverlayBounds(overlayBounds);
    window.browserAPI?.setOverlayInteractive(true);

    // 构建 payload（菜单内容的相对位置）
    const payload: UserMenuPayload = {
      rect: {
        x: shadowMargin,
        y: shadowMargin,
        width: menuWidth,
        height: menuHeight,
      },
      user: {
        id: user.id,
        username: user.username,
      },
    };

    // 发送 IPC 消息显示用户菜单
    window.browserAPI?.showUserMenu(payload);
  };

  return (
    <div className="relative no-drag ml-2 flex items-center">
      <button
        ref={buttonRef}
        className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 hover:from-blue-600 hover:to-blue-800 text-white text-[12px] font-semibold flex items-center justify-center cursor-pointer transition-all duration-200 shadow-sm hover:shadow-md ring-1 ring-white/20"
        onClick={handleClick}
        aria-label="用户菜单"
      >
        {getInitial(user.username)}
      </button>
    </div>
  );
};
