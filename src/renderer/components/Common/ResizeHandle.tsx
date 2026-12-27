import React, { useEffect, useRef, useState } from 'react';

interface ResizeHandleProps {
  /** 'left' means dragging right increases size (sidebar/sftp/split-left); 'right' means dragging left increases size (AI panel) */
  direction?: 'left' | 'right';
  onDelta: (deltaPx: number) => void;
  onReset?: () => void;
  ariaLabel: string;
  style?: React.CSSProperties;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  direction = 'left',
  onDelta,
  onReset,
  ariaLabel,
  style,
}) => {
  const [dragging, setDragging] = useState(false);
  const lastXRef = useRef(0);
  const onDeltaRef = useRef(onDelta);
  onDeltaRef.current = onDelta;

  useEffect(() => {
    if (!dragging) return;

    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - lastXRef.current;
      lastXRef.current = e.clientX;
      if (dx !== 0) {
        onDeltaRef.current(direction === 'left' ? dx : -dx);
      }
    };

    const onUp = () => {
      setDragging(false);
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, direction]);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      tabIndex={0}
      className={`resize-handle ${dragging ? 'dragging' : ''}`}
      style={style}
      title="Glisser pour redimensionner (double-clic pour réinitialiser)"
      onMouseDown={(e) => {
        e.preventDefault();
        lastXRef.current = e.clientX;
        setDragging(true);
      }}
      onDoubleClick={() => onReset?.()}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onDelta(direction === 'left' ? -16 : 16);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onDelta(direction === 'left' ? 16 : -16);
        }
      }}
    />
  );
};
