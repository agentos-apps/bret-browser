import React, { useEffect, useRef, useState } from 'react';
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

  useEffect(() => {
    if (!isDragging) {
      document.body.style.removeProperty('cursor');
      return;
    }

    document.body.style.cursor = 'col-resize';
    return () => {
      document.body.style.removeProperty('cursor');
    };
  }, [isDragging]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isOpen) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    startXRef.current = e.screenX;
    startWidthRef.current = width;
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
          className="group absolute left-0 top-0 bottom-0 z-20 w-4 -translate-x-1/2 touch-none cursor-col-resize"
          onPointerDown={startResize}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div className="absolute left-1/2 top-0 bottom-0 w-[2px] -translate-x-1/2 bg-[rgba(31,111,235,0.16)] transition-colors group-hover:bg-[var(--primary)] group-active:bg-[var(--primary)]" />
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
