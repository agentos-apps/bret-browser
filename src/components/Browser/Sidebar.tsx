import React, { useState, useEffect, useRef } from 'react';

interface SidebarProps {
  width: number;
  isOpen: boolean;
  onResize: (width: number) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ width, isOpen, onResize }) => {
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
      className="flex h-full box-border bg-white  relative"
      style={{ width, borderLeft: '1px solid #dbdcdd' }}
    >
      {/* Resize Handle */}
      <div 
        className="absolute left-0 top-0 bottom-0 w-[4px] cursor-col-resize hover:bg-blue-400 z-10 transition-colors"
        onMouseDown={startResize}
      />

      <div className="flex flex-col w-full h-full">
        {/* Header */}
        <div className="h-[40px] border-b flex items-center px-4 justify-between bg-gray-50">
          <span className="font-semibold text-sm text-gray-700">LiteAgent</span>
        </div>

        {/* Content (Chat Placeholder) */}
        <div className="flex-1 p-4 overflow-y-auto bg-gray-50">
           <div className="flex flex-col space-y-4">
             <div className="bg-white p-3 rounded-lg shadow-sm text-sm border">
               Hello! I am your browsing assistant. How can I help you today?
             </div>
           </div>
        </div>

        {/* Input Area */}
        <div className="p-3 border-t bg-white">
          <input 
            type="text" 
            className="w-full border border-gray-200 border-solid box-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="Ask something..."
          />
        </div>
      </div>
    </div>
  );
};
