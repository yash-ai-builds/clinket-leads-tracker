import { useCallback, useState, type ReactNode } from 'react';

export function useTooltip() {
  const [tt, setTt] = useState<{ x: number; y: number; content: ReactNode } | null>(null);
  const show = useCallback((e: React.MouseEvent, content: ReactNode) => setTt({ x: e.clientX, y: e.clientY, content }), []);
  const hide = useCallback(() => setTt(null), []);
  const node = tt ? (
    <div
      className="tt"
      style={{
        left: Math.min(tt.x + 14, window.innerWidth - 290),
        top: Math.min(tt.y + 14, window.innerHeight - 120),
      }}
    >
      {tt.content}
    </div>
  ) : null;
  return { node, show, hide };
}
