import { useEffect } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { startNextProfile } from '../lib/setup';
import { useStore } from '../lib/store';

/** One confirmation at a time, bottom centre, with Undo when the action can be undone. */
export default function Toast() {
  const toast = useStore((s) => s.toast);
  const set = useStore((s) => s.set);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => useStore.getState().toast?.id === toast.id && set({ toast: null }), toast.next ? 9000 : 6000);
    return () => clearTimeout(t);
  }, [toast, set]);
  if (!toast) return null;
  return (
    <div className="toast" role="status">
      <span>{toast.msg}</span>
      {toast.undo && (
        <button
          className="link-btn"
          onClick={() => {
            toast.undo!();
            set({ toast: null });
          }}
        >
          Undo
        </button>
      )}
      {toast.next && (
        <button
          className="btn sm lime"
          onClick={() => {
            set({ toast: null });
            startNextProfile(useStore.getState().selected);
          }}
        >
          Next profile <ArrowRight size={13} />
        </button>
      )}
      <button className="ghost" aria-label="Close" onClick={() => set({ toast: null })}>
        <X size={14} />
      </button>
    </div>
  );
}
