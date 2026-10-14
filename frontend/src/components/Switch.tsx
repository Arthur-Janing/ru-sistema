import type { InputHTMLAttributes, ReactNode } from 'react';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  id: string;
  label: ReactNode;
  className?: string;
  // texto menor (cabeçalho de cada dia na grade da semana)
  compact?: boolean;
}

// Interruptor de deslizar (liga/desliga) — um checkbox de verdade por baixo,
// com role="switch": teclado, leitor de tela e testes (getByLabelText,
// .checked) funcionam como num checkbox; só o visual é o de deslizar.
export function Switch({ id, label, className, compact, ...rest }: Props) {
  const classes = ['switch', compact ? 'switch--compact' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <label className={classes} htmlFor={id}>
      <input id={id} type="checkbox" role="switch" className="switch__input" {...rest} />
      <span className="switch__track" aria-hidden="true">
        <span className="switch__thumb" />
      </span>
      <span className="switch__label">{label}</span>
    </label>
  );
}
