import type { ReactNode } from 'react';

export function ActionMenu({ label, className, children }: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <details className={className} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    }} onKeyDown={event => {
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }
    }}>
      <summary className="button">{label}</summary>
      <div className="action-list">{children}</div>
    </details>
  );
}
