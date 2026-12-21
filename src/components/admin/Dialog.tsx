import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function KadvoraMark({ className = 'adm-brand-mark' }: { className?: string }) {
  return (
    <img className={className} width={32} height={32} src="/brand/kadvora-mark-dark.svg" alt="" />
  );
}

interface AccessibleDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  preventClose?: boolean;
  variant?: 'default' | 'reader';
  footer?: ReactNode;
  children: ReactNode;
}

export function AccessibleDialog({
  open,
  title,
  subtitle,
  onClose,
  preventClose = false,
  variant = 'default',
  footer,
  children,
}: AccessibleDialogProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      className={`adm-dialog${variant === 'reader' ? ' adm-dialog--reader' : ''}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!preventClose) onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current && !preventClose) {
          onClose();
        }
      }}
    >
      <div className="adm-dialog-head">
        <div>
          <h2 id={titleId} className="adm-dialog-title">
            {title}
          </h2>
          {subtitle ? <p className="adm-dialog-sub">{subtitle}</p> : null}
        </div>
        <button
          type="button"
          className="adm-btn adm-btn--ghost adm-btn--icon"
          onClick={onClose}
          disabled={preventClose}
          aria-label="Cerrar diálogo"
        >
          <X size={18} />
        </button>
      </div>
      <div className="adm-dialog-body">{children}</div>
      {footer ? <div className="adm-dialog-foot">{footer}</div> : null}
    </dialog>
  );
}
