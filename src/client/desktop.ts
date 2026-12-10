// The desktop window (docs/architecture/desktop-client.md 4.5): the window host defines
// `window.__oanDesktop` before the page's scripts run, and takes messages through
// `window.ipc.postMessage`. In a browser neither exists and every function here does nothing.

export type DisplayMode = 'maximized' | 'window' | 'fullscreen';

/** the order the settings row cycles through */
export const DISPLAY_MODES: readonly DisplayMode[] = ['maximized', 'window', 'fullscreen'];

interface HostWindow {
  __oanDesktop?: { display?: string };
  ipc?: { postMessage(message: string): void };
}

function hostWindow(): HostWindow {
  return (typeof window === 'undefined' ? {} : window) as unknown as HostWindow;
}

/** true when the page runs in the desktop window */
export function inDesktopWindow(): boolean {
  const w = hostWindow();
  return !!w.__oanDesktop && typeof w.ipc?.postMessage === 'function';
}

function send(message: object): void {
  if (inDesktopWindow()) hostWindow().ipc!.postMessage(JSON.stringify(message));
}

/** the window's current mode (the host keeps it up to date) */
export function displayMode(): DisplayMode {
  const d = hostWindow().__oanDesktop?.display;
  return (DISPLAY_MODES as readonly string[]).includes(d ?? '') ? d as DisplayMode : 'maximized';
}

/** change the window's mode; the host remembers it */
export function setDisplayMode(mode: DisplayMode): void {
  send({ t: 'display', mode });
  const d = hostWindow().__oanDesktop;
  if (d) d.display = mode;
}

/** the next mode after `mode` in DISPLAY_MODES */
export function nextDisplayMode(mode: DisplayMode): DisplayMode {
  return DISPLAY_MODES[(DISPLAY_MODES.indexOf(mode) + 1) % DISPLAY_MODES.length];
}

/** tell the host whether a game runs, so it asks before the window closes */
export function hostInGame(on: boolean): void { send({ t: 'inGame', on }); }

/** the game's own quit button: close the window */
export function hostQuit(): void { send({ t: 'quit' }); }

/** F11 and Alt+Enter switch between full screen and the window (the web view's own keys are off);
 *  the mouse's back and forward buttons do nothing */
export function installDesktopKeys(): void {
  if (!inDesktopWindow()) return;
  window.addEventListener('keydown', e => {
    if (e.key === 'F11' || (e.key === 'Enter' && e.altKey)) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) send({ t: 'toggleFullscreen' });
    }
  }, true);
  // the mouse's back and forward buttons must never navigate away from the game
  const noHistory = (e: MouseEvent) => { if (e.button === 3 || e.button === 4) e.preventDefault(); };
  window.addEventListener('mousedown', noHistory, true);
  window.addEventListener('mouseup', noHistory, true);
}
