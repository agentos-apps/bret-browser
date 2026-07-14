import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentPageContext, AgentSidebarResumeIntent } from '../../../shared/agentPageContext';

interface AgentSidebarFrameProps {
  width: number;
  isOpen: boolean;
  onResize: (width: number) => void;
  maxWidth?: number;
  theme?: 'light' | 'dark';
  language?: 'en' | 'zh-CN';
  activePageContext?: AgentPageContext | null;
  resumeIntent?: AgentSidebarResumeIntent | null;
}

export const AgentSidebarFrame: React.FC<AgentSidebarFrameProps> = ({ width, isOpen, onResize, maxWidth, theme, language, activePageContext, resumeIntent }) => {
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef<number>(0);
  const startWidthRef = useRef<number>(0);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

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

  useEffect(() => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;

    targetWindow.postMessage({
      type: 'bret:sidebar-settings:update',
      theme,
      language,
    }, window.location.origin);
    targetWindow.postMessage({
      type: 'bret:sidebar-context:update',
      open: isOpen,
      pageContext: activePageContext,
    }, window.location.origin);
    if (resumeIntent) {
      targetWindow.postMessage({
        type: 'bret:sidebar-resume',
        intent: resumeIntent,
      }, window.location.origin);
    }
  }, [theme, language, isOpen, activePageContext, resumeIntent]);

  const syncSettingsToFrame = () => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;

    targetWindow.postMessage({
      type: 'bret:sidebar-settings:update',
      theme,
      language,
    }, window.location.origin);
    targetWindow.postMessage({
      type: 'bret:sidebar-context:update',
      open: isOpen,
      pageContext: activePageContext,
    }, window.location.origin);
    if (resumeIntent) {
      targetWindow.postMessage({
        type: 'bret:sidebar-resume',
        intent: resumeIntent,
      }, window.location.origin);
    }
  };

  const frameSrc = useMemo(() => {
    return new URL('bret-agent.html?surface=sidebar', window.location.href).toString();
  }, []);

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isOpen) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    startXRef.current = event.screenX;
    startWidthRef.current = width;
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const deltaX = startXRef.current - event.screenX;
    const limit = maxWidth ?? window.innerWidth * 0.5;
    const nextWidth = Math.max(340, Math.min(limit, startWidthRef.current + deltaX));
    onResize(nextWidth);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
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
          <div className="absolute left-1/2 top-0 bottom-0 w-[2px] -translate-x-1/2 bg-[var(--line)] transition-colors group-hover:bg-[var(--line-strong)] group-active:bg-[var(--line-strong)]" />
        </div>
      )}

      <div
        className="flex flex-col h-full transition-opacity duration-150 w-full"
        style={{ opacity: isOpen ? 1 : 0, pointerEvents: isOpen ? 'auto' : 'none' }}
      >
        <div className="flex-1 min-h-0 overflow-hidden bg-transparent">
          <iframe
            ref={iframeRef}
            title="Bret Agent Sidebar"
            src={frameSrc}
            className="w-full h-full border-0 bg-transparent"
            onLoad={syncSettingsToFrame}
          />
        </div>
      </div>
    </div>
  );
};
