import React, { useEffect, useRef, useState } from 'react';
import type { UserMenuPayload } from './omniboxTypes';

interface UserMenuButtonProps {
  user?: { id: string; username: string } | null;
}

export const UserMenuButton: React.FC<UserMenuButtonProps> = ({ user }) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);

  useEffect(() => {
    const removeShow = window.ipcRenderer.on('overlay:usermenu:show', () => {
      setIsMenuVisible(true);
    });
    const removeHide = window.ipcRenderer.on('overlay:usermenu:hide', () => {
      setIsMenuVisible(false);
    });

    return () => {
      removeShow();
      removeHide();
    };
  }, []);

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

    if (isMenuVisible) {
      window.browserAPI?.hideUserMenu();
      return;
    }

    // 获取按钮位置
    const rect = buttonRef.current.getBoundingClientRect();

    // 菜单尺寸（估算）
    const menuWidth = 248;
    const menuHeight = 360;
    const menuGap = 8;

    // 计算菜单位置（按钮下方，右对齐）
    const menuX = rect.x + rect.width - menuWidth;
    const menuY = rect.y + rect.height + menuGap;

    // 构建 payload（菜单内容在窗口内的绝对坐标）
    const payload: UserMenuPayload = {
      rect: {
        x: Math.round(menuX),
        y: Math.round(menuY),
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
        data-user-menu-button
        className="w-9 h-9 rounded-full bg-[linear-gradient(135deg,#1f6feb,#174bb4)] text-white text-[12px] font-semibold flex items-center justify-center cursor-pointer transition-all duration-200 shadow-[var(--shadow-sm)] hover:scale-[1.03] ring-2 ring-white/70 border-none"
        onMouseDown={(event) => event.stopPropagation()}
        onClick={handleClick}
        aria-label="用户菜单"
      >
        {getInitial(user.username)}
      </button>
    </div>
  );
};
