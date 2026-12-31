import { bus } from '../core/bus';

function legacyCopy(value: string): boolean {
  const field = document.createElement('textarea');
  field.value = value;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;opacity:0';
  document.body.append(field);
  field.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  field.remove();
  return ok;
}

async function copy(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return legacyCopy(value);
  }
}

export function initCopyEmail(): void {
  const link = document.querySelector<HTMLAnchorElement>('#contact-email');
  const button = document.querySelector<HTMLButtonElement>('#copy-email');
  const label = button?.querySelector<HTMLElement>('.btn__label');
  const status = document.querySelector<HTMLElement>('#copy-status');
  if (!link || !button || !label || !status) return;
  const idle = label.textContent;
  let timer = 0;

  button.addEventListener('click', async () => {
    // Hold the width so the row does not jump when the label changes.
    button.style.minWidth = `${button.offsetWidth}px`;
    const ok = await copy(link.textContent?.trim() ?? '');
    button.focus({ preventScroll: true });
    label.textContent = ok ? 'Copied' : 'Not copied';
    status.textContent = ok ? 'Email address copied' : 'Copy failed. Select the address instead.';
    if (ok) bus.emit('contact:pulse');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      label.textContent = idle;
      status.textContent = '';
    }, 2400);
  });
}
