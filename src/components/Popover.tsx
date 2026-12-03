import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A button that opens a floating panel; closes on outside click or Escape. */
export function Popover({
  label,
  title,
  children,
  align = 'left',
  className = '',
  active = false,
}: {
  label: ReactNode;
  title?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'left' | 'right';
  className?: string;
  active?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const close = () => setOpen(false);
  return (
    <div className={`pop ${className}`} ref={ref}>
      <button className={`tb${open || active ? ' on' : ''}`} onClick={() => setOpen((o) => !o)} title={title} aria-label={title} aria-expanded={open}>
        {label}
      </button>
      {open && <div className={`pop-panel ${align}`}>{typeof children === 'function' ? children(close) : children}</div>}
    </div>
  );
}
