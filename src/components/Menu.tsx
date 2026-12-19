import { useEffect, useRef, useState, type ReactNode } from 'react';

type Props = {
  label: ReactNode;
  className?: string;
  title?: string;
  width?: number;
  children: (close: () => void) => ReactNode;
};

/** A button that opens a small menu. Closes on an outside click or Escape; opens upwards near the bottom of the screen. */
export default function Menu({ label, className = 'btn sm', title, width = 210, children }: Props) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ up: false, right: false });
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span className="menu" ref={box} onClick={(e) => e.stopPropagation()}>
      <button
        className={className}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          const r = box.current!.getBoundingClientRect();
          setPlace({ up: window.innerHeight - r.bottom < 260 && r.top > 260, right: window.innerWidth - r.left < width + 20 });
          setOpen(!open);
        }}
      >
        {label}
      </button>
      {open && (
        <span className={`menu-pop ${place.up ? 'up' : ''} ${place.right ? 'right' : ''}`} role="menu" style={{ width }}>
          {children(() => setOpen(false))}
        </span>
      )}
    </span>
  );
}
