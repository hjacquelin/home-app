import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import type { Topic } from '../domain/workflow.ts';

export type Navigate = (path: string, savedTopic?: Topic) => void;

export function PageLink({
  href,
  navigate,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; navigate: Navigate }) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }

  return <a {...props} href={href} onClick={follow} />;
}
