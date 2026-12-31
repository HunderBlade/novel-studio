import { useEffect } from 'react';
import { useConfirmStore } from '../store/confirmStore';

export function ConfirmDialog() {
  const current = useConfirmStore((s) => s.current);
  const close = useConfirmStore((s) => s.close);

  useEffect(() => {
    if (!current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        close(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, close]);

  if (!current) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => close(false)}
    >
      <div
        className="card w-full max-w-md p-5 flex flex-col gap-4 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-1.5">
          <h3 id="confirm-dialog-title" className="text-base font-semibold text-[var(--text-primary)]">
            {current.title}
          </h3>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{current.message}</p>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => close(false)}>
            {current.cancelLabel ?? 'Hủy'}
          </button>
          <button
            type="button"
            className={`btn ${current.danger ? 'btn-danger bg-[var(--error-bg)]' : 'btn-primary'}`}
            onClick={() => close(true)}
          >
            {current.confirmLabel ?? 'Xác nhận'}
          </button>
        </div>
      </div>
    </div>
  );
}
