import { useEffect, useId, useRef, type ReactNode } from 'react';

// Diálogo modal próprio (no lugar do confirm()/alert() nativos do navegador,
// que não seguem a identidade visual, não dão pra estilizar e no celular
// aparecem como um pop-up genérico do sistema). Overlay simples em vez de
// <dialog>.showModal(): funciona igual em todo navegador e no jsdom dos testes.
//
// Acessibilidade: role="dialog" + aria-modal, foco vai para o primeiro botão
// ao abrir e volta para quem abriu ao fechar, Esc fecha, Tab fica preso
// dentro do diálogo, e a página atrás não rola enquanto ele está aberto.

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  // botões do rodapé (o chamador decide rótulos, cores e estado de "ocupado")
  actions?: ReactNode;
  // "drawer": gaveta lateral alta (detalhe de uma denúncia), tela cheia no celular
  variant?: 'default' | 'drawer';
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  actions,
  variant = 'default',
}: DialogProps) {
  const titleId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  // ref para o onClose não reexecutar o efeito de abertura a cada render do
  // pai (atualizada depois do render, nunca durante)
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;

    const opener = document.activeElement as HTMLElement | null;
    const box = boxRef.current;
    const focusables = () => Array.from(box?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    // primeiro campo de formulário, se houver; senão o primeiro botão
    const first = focusables().find((el) => el.tagName !== 'BUTTON') ?? focusables()[0];
    first?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstItem) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault();
        firstItem.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      opener?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={
        variant === 'drawer' ? 'dialog-backdrop dialog-backdrop--drawer' : 'dialog-backdrop'
      }
      onMouseDown={() => closeRef.current()}
    >
      <div
        ref={boxRef}
        className={variant === 'drawer' ? 'dialog dialog--drawer' : 'dialog'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="dialog__title">
          {title}
        </h2>
        <div className="dialog__body">{children}</div>
        {actions && <div className="dialog__actions">{actions}</div>}
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  // ação destrutiva (remover): botão vermelho
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

// Pergunta de sim/não — substitui window.confirm().
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Aguarde…' : confirmLabel}
          </button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
