import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

type TooltipState = {
  text: string;
  x: number;
  y: number;
};

type TooltipContextValue = {
  showTooltip: (payload: TooltipState) => void;
  hideTooltip: () => void;
  getContainerRect: () => DOMRect | null;
};

const TooltipContext = createContext<TooltipContextValue | null>(null);

export const TooltipProvider: React.FC<{
  containerRef: React.RefObject<HTMLElement>;
  children: React.ReactNode;
}> = ({ containerRef, children }) => {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const showTooltip = useCallback((payload: TooltipState) => {
    setTooltip(payload);
  }, []);

  const hideTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  const getContainerRect = useCallback(() => {
    return containerRef.current?.getBoundingClientRect() ?? null;
  }, [containerRef]);

  const value = useMemo(
    () => ({ showTooltip, hideTooltip, getContainerRect }),
    [showTooltip, hideTooltip, getContainerRect],
  );

  return (
    <TooltipContext.Provider value={value}>
      {children}
      {tooltip && (
        <div
          className="absolute z-40 px-1 py-1 text-[11px] text-gray-900 bg-[rgba(32, 33, 36, 0.04)] rounded shadow-lg pointer-events-none whitespace-nowrap no-drag"
          style={{ left: tooltip.x, top: tooltip.y, transform: 'translateX(-50%)' }}
        >
          {tooltip.text}
        </div>
      )}
    </TooltipContext.Provider>
  );
};

export const useTooltip = () => useContext(TooltipContext);
