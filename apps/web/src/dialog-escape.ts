import { openLayerCount } from './dismissable';

/**
 * Esc closes the top-most modal dialog, as in Notion — unless a menu or
 * popover is open, in which case Esc belongs to that (the dismissable stack
 * closes it). The dialog's own close control is used, so whatever the
 * dialog does on close (discarding drafts, refreshing) still happens.
 */
export function topDialogCloseControl(root: ParentNode = document): HTMLElement | null {
  // A backdrop's dialog: one marked role="dialog", else its first child
  // (some dialogs are plain <form>s).
  const backdrop = [...root.querySelectorAll<HTMLElement>('.dialog-backdrop')].at(-1);
  const dialog =
    backdrop?.querySelector<HTMLElement>('[role="dialog"]') ??
    (backdrop?.firstElementChild as HTMLElement | null) ??
    null;
  if (!dialog) return null;
  const candidates = [...dialog.querySelectorAll<HTMLElement>('button')].filter(
    (button) => !(button as HTMLButtonElement).disabled,
  );
  return (
    dialog.querySelector<HTMLElement>('.dialog-close') ??
    candidates.find((button) => /关闭|取消/.test(button.getAttribute('aria-label') ?? '')) ??
    candidates.find((button) => /^(关闭|取消)$/.test(button.textContent?.trim() ?? '')) ??
    null
  );
}

export function installDialogEscape(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (openLayerCount() > 0) return;
      const close = topDialogCloseControl();
      if (!close) return;
      event.preventDefault();
      close.click();
    },
    true,
  );
}
