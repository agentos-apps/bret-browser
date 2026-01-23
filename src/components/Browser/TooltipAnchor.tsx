import React, { useCallback, useRef } from 'react';
import { useTooltip } from './TooltipContext';

type TooltipAnchorProps = {
  label: string;
  className?: string;
  children: React.ReactNode;
};

export const TooltipAnchor: React.FC<TooltipAnchorProps> = ({ label, className, children }) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tooltip = useTooltip();

  const showTooltip = useCallback(() => {
    if (!tooltip) return;
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const containerRect = tooltip.getContainerRect();
    if (!containerRect) return;
    const offset = 8;
    tooltip.showTooltip({
      text: label,
      x: rect.x - containerRect.x + rect.width / 2,
      y: rect.y - containerRect.y + rect.height + offset,
    });
  }, [label, tooltip]);

  const hideTooltip = useCallback(() => {
    tooltip?.hideTooltip();
  }, [tooltip]);

  return (
    <span
      ref={anchorRef}
      className={`inline-flex no-drag ${className ?? ''}`}
      onMouseEnter={showTooltip}
      onMouseLeave={hideTooltip}
      onFocus={showTooltip}
      onBlur={hideTooltip}
    >
      {children}
    </span>
  );
};
