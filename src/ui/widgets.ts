import { WIZARD_THEMES } from '../constants';
import { WizardCharacterId } from '../types';
import { ICONS } from './icons';

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** Creates an element; text is always set as text, never parsed as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = ''
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export interface Choice<T> {
  value: T;
  label: string;
}

/** "‹ value ›" selector used for every match option. */
export function stepper<T>(
  label: string,
  choices: Choice<T>[],
  value: T,
  onChange: (value: T) => void,
  readOnly = false
): HTMLElement {
  const root = el('div', 'option');
  root.append(el('span', 'option-label', label));
  const index = Math.max(0, choices.findIndex((c) => c.value === value));
  if (readOnly) {
    root.append(el('span', 'option-fixed', choices[index].label));
    return root;
  }
  const box = el('div', 'stepper');
  const move = (d: number) => onChange(choices[(index + d + choices.length) % choices.length].value);
  const arrow = (icon: string, d: number, name: string) => {
    const b = el('button');
    b.type = 'button';
    b.innerHTML = icon;
    b.setAttribute('aria-label', `${label}: ${name}`);
    b.addEventListener('click', () => {
      move(d);
    });
    return b;
  };
  box.append(
    arrow(ICONS.back, -1, 'önceki'),
    el('span', '', choices[index].label),
    arrow(ICONS.next, 1, 'sonraki')
  );
  root.append(box);
  return root;
}

/** Re-renders a group of steppers while keeping keyboard focus on the same arrow. */
export function renderOptions(host: HTMLElement, items: HTMLElement[]): void {
  const focused = document.activeElement?.getAttribute('aria-label');
  const hadFocus = host.contains(document.activeElement);
  host.replaceChildren(...items);
  if (hadFocus && focused) {
    host.querySelector<HTMLElement>(`[aria-label="${CSS.escape(focused)}"]`)?.focus();
  }
}

export type SpriteSource = (id: WizardCharacterId) => HTMLImageElement | HTMLCanvasElement;

export function wizardSprite(source: SpriteSource, id: WizardCharacterId, height: number): HTMLCanvasElement {
  const c = el('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const img = source(id);
  // The built-in sprites carry wide empty margins for the staff glow; custom images are used whole
  const crop = img instanceof HTMLCanvasElement ? { x: 0.2, y: 0.09, w: 0.62, h: 0.83 } : { x: 0, y: 0, w: 1, h: 1 };
  const sw = img.width * crop.w;
  const sh = img.height * crop.h;
  c.height = Math.round(height * dpr);
  c.width = Math.round((c.height * sw) / sh);
  c.style.height = `${height}px`;
  c.getContext('2d')!.drawImage(img, img.width * crop.x, img.height * crop.y, sw, sh, 0, 0, c.width, c.height);
  return c;
}

export function wizardPicker(
  host: HTMLElement,
  source: SpriteSource,
  selected: WizardCharacterId,
  onPick: (id: WizardCharacterId) => void,
  taken: WizardCharacterId[] = []
): void {
  host.replaceChildren(
    ...(Object.keys(WIZARD_THEMES) as WizardCharacterId[]).map((id) => {
      const theme = WIZARD_THEMES[id];
      const b = el('button', 'wizard');
      b.type = 'button';
      b.style.setProperty('--wiz', theme.primary);
      b.setAttribute('aria-pressed', String(id === selected));
      b.dataset.wizard = id;
      b.disabled = taken.includes(id);
      b.append(wizardSprite(source, id, 72), el('span', '', b.disabled ? 'Alındı' : theme.name));
      b.addEventListener('click', () => onPick(id));
      return b;
    })
  );
}

export function toast(text: string, kind: 'info' | 'error' = 'info'): void {
  const t = el('div', `toast ${kind}`, text);
  $('toasts').append(t);
  setTimeout(() => t.remove(), 4200);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs https/localhost; LAN pages fall back to a selection copy
    const ta = el('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
