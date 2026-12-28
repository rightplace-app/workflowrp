import React, { createContext, useContext, useRef, RefObject, useCallback, useState, useLayoutEffect } from 'react';

interface PortalContextValue {
  portalContainer: RefObject<HTMLDivElement | null>;
  /** Get position offset to convert viewport coords to portal-relative coords */
  getPositionOffset: () => { x: number; y: number };
}

const PortalContext = createContext<PortalContextValue | null>(null);

export function usePortalContainer(): HTMLElement {
  const context = useContext(PortalContext);
  // Fall back to document.body if context is not available (standalone usage)
  return context?.portalContainer?.current || document.body;
}

/**
 * Hook to get position offset for converting viewport coordinates to portal-relative coordinates.
 * Use this when positioning menus/modals that need to account for the portal container's position.
 */
export function usePortalPositionOffset(): { x: number; y: number } {
  const context = useContext(PortalContext);
  if (!context) {
    return { x: 0, y: 0 };
  }
  return context.getPositionOffset();
}

export function PortalProvider({ children }: { children: React.ReactNode }) {
  const portalContainer = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  // Calculate offset on mount and window resize
  useLayoutEffect(() => {
    const updateOffset = () => {
      if (wrapperRef.current) {
        const rect = wrapperRef.current.getBoundingClientRect();
        setOffset({ x: rect.left, y: rect.top });
      }
    };

    updateOffset();
    window.addEventListener('resize', updateOffset);
    window.addEventListener('scroll', updateOffset, true);

    // Use ResizeObserver for more reliable updates
    const observer = new ResizeObserver(updateOffset);
    if (wrapperRef.current) {
      observer.observe(wrapperRef.current);
    }

    return () => {
      window.removeEventListener('resize', updateOffset);
      window.removeEventListener('scroll', updateOffset, true);
      observer.disconnect();
    };
  }, []);

  const getPositionOffset = useCallback(() => {
    if (wrapperRef.current) {
      const rect = wrapperRef.current.getBoundingClientRect();
      return { x: rect.left, y: rect.top };
    }
    return offset;
  }, [offset]);

  return (
    <div ref={wrapperRef} style={{ position: 'relative', width: '100%', height: '100%' }}>
      <PortalContext.Provider value={{ portalContainer, getPositionOffset }}>
        {children}
        <div
          ref={portalContainer}
          className="comp-rp-portal-container"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: 10000,
            overflow: 'visible',
          }}
        />
      </PortalContext.Provider>
    </div>
  );
}
