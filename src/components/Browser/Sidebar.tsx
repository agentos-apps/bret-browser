import React, { useState, useEffect, useRef } from 'react';
import { ChatUI } from '../AIChat';
import '../AIChat/styles/chat.css';

interface SidebarProps {
  width: number;
  isOpen: boolean;
  onResize: (width: number) => void;
  activeTabId?: number | null;
}

export const Sidebar: React.FC<SidebarProps> = ({ width, isOpen, onResize, activeTabId }) => {
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef<number>(0);
  const startWidthRef = useRef<number>(0);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const deltaX = startXRef.current - e.clientX; // Dragging left increases width
      const maxWidth = window.innerWidth * 0.5; // 最大宽度为窗口的 50%
      const newWidth = Math.max(200, Math.min(maxWidth, startWidthRef.current + deltaX));
      onResize(newWidth);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      document.body.style.cursor = 'default';
    };

    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, onResize]);

  const startResize = (e: React.MouseEvent) => {
    setIsDragging(true);
    startXRef.current = e.clientX;
    startWidthRef.current = width;
    document.body.style.cursor = 'col-resize';
  };

  if (!isOpen) return null;

  return (
    <div 
      className="flex h-full box-border bg-white relative"
      style={{ width, borderLeft: '1px solid #dbdcdd' }}
    >
      {/* Resize Handle */}
      <div 
        className="absolute left-0 top-0 bottom-0 w-[4px] cursor-col-resize hover:bg-blue-400 z-10 transition-colors"
        onMouseDown={startResize}
      />

      {/* Chat UI */}
      <div className="flex flex-col w-full h-full">
        <ChatUI activeTabId={activeTabId} />
      </div>
    </div>
  );
};
