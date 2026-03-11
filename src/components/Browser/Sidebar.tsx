import React, { useState, useRef } from 'react';
import { ChatUI } from '../AIChat';
import '@/components/AIChat/chat.css';

interface SidebarProps {
  width: number;
  isOpen: boolean;
  onResize: (width: number) => void;
  maxWidth?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({ width, isOpen, onResize, maxWidth }) => {
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef<number>(0);
  const startWidthRef = useRef<number>(0);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isOpen) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    startXRef.current = e.screenX;
    startWidthRef.current = width;
    document.body.style.cursor = 'col-resize';
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const deltaX = startXRef.current - e.screenX;
    const limit = maxWidth ?? window.innerWidth * 0.5;
    const newWidth = Math.max(340, Math.min(limit, startWidthRef.current + deltaX));
    onResize(newWidth);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    document.body.style.cursor = 'default';
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="flex h-full box-border relative overflow-hidden"
      style={{ width: isOpen ? '100%' : 0 }}
    >
      {isOpen && (
        <div
          className="absolute left-0 top-0 bottom-0 w-[10px] z-20 touch-none"
          onPointerDown={startResize}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div className="absolute left-0 top-0 bottom-0 w-[2px] bg-[rgba(31,111,235,0.16)] hover:bg-[var(--primary)] transition-colors" />
        </div>
      )}

      <div
        className="flex flex-col h-full transition-opacity duration-150 pl-2 pr-3 pt-3 pb-3 w-full"
        style={{ opacity: isOpen ? 1 : 0, pointerEvents: isOpen ? 'auto' : 'none' }}
      >
        <div className="flex-1 min-h-0 rounded-[28px] overflow-hidden bret-glass-panel">
          <ChatUI />
        </div>
      </div>
    </div>
  );
};
