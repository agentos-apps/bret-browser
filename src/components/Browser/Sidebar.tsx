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
  const effectiveWidth = isOpen ? width : 0;

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isOpen) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    startXRef.current = e.screenX; // Use screenX to be independent of view position changes
    startWidthRef.current = width;
    document.body.style.cursor = 'col-resize';
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const deltaX = startXRef.current - e.screenX; // Dragging left increases width (screenX decreases)
    const limit = maxWidth ?? window.innerWidth * 0.5;
    const newWidth = Math.max(200, Math.min(limit, startWidthRef.current + deltaX));
    onResize(newWidth);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    document.body.style.cursor = 'default';
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore capture release errors
    }
  };

  return (
    <div 
      className="flex h-full box-border bg-white relative overflow-hidden"
      style={{ width: isOpen ? '100%' : 0, borderLeft: isOpen ? '1px solid #dbdcdd' : 'none' }}
    >
      {/* Resize Handle */}
      {isOpen && (
        <div 
          className="absolute left-0 top-0 bottom-0 w-[4px] cursor-col-resize hover:bg-[#1a73e8] z-10 transition-colors touch-none"
          onPointerDown={startResize}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
      )}

      {/* Chat UI */}
      <div
        className="flex flex-col h-full transition-opacity duration-150"
        style={{ width: '100%', opacity: isOpen ? 1 : 0, pointerEvents: isOpen ? 'auto' : 'none' }}
      >
        <ChatUI />
      </div>
    </div>
  );
};
