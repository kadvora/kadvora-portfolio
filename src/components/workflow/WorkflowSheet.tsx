import { useId, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';

interface Props {
  dialogRef: RefObject<HTMLDialogElement | null>;
  title: string;
  closeLabel: string;
  children: ReactNode;
}

export function WorkflowSheet({ dialogRef, title, closeLabel, children }: Props) {
  const titleId = useId();
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-workflow-sheet
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none flex-col rounded-none border-0 border-[var(--border-strong)] bg-[var(--surface)] p-0 pt-[env(safe-area-inset-top)] text-[var(--fg)] shadow-[var(--shadow-floating)] backdrop:bg-[var(--backdrop-scrim)] open:flex sm:m-auto sm:h-auto sm:max-h-[85dvh] sm:w-full sm:max-w-xl sm:rounded-2xl sm:border sm:pt-0"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2">
        <h3 id={titleId} className="font-display text-lg font-bold leading-tight">{title}</h3>
        <button
          type="button"
          aria-label={closeLabel}
          onClick={() => dialogRef.current?.close()}
          className="grid min-h-11 min-w-11 place-items-center rounded-lg hover:bg-[var(--elevated)]"
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </dialog>
  );
}
