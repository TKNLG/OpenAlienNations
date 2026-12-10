// WebSocket connection to the OpenAlienNations server (lobby + lockstep relay).

import type { ClientMsg, ServerMsg } from '../net/protocol.ts';
import { BUILD_VERSION, PROTOCOL_VERSION, compatible } from '../net/version.ts';
import { t } from './i18n.ts';

/** why a game cannot be joined when the server's build differs (`server`: its version; older
 *  servers do not send one) */
export function versionText(server: string | undefined): string {
  return server
    ? t('Der Server hat Version {0}, dieses Spiel Version {1}. Alle Spieler brauchen dieselbe Version.', server, BUILD_VERSION)
    : t('Der Server hat eine ältere Version, dieses Spiel Version {0}. Alle Spieler brauchen dieselbe Version.', BUILD_VERSION);
}

export class NetClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<(m: ServerMsg) => void>();
  id = '';

  connect(name: string): Promise<void> {
    if (this.ws && this.ws.readyState <= 1) return Promise.resolve();
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => { this.hello(name); resolve(); };
      ws.onerror = () => reject(new Error(t('Keine Verbindung zum Server')));
      ws.onclose = () => { this.ws = null; };
      ws.onmessage = ev => {
        let m = JSON.parse(String(ev.data)) as ServerMsg;
        if (m.t === 'welcome') {
          this.id = m.id;
          // a server of another build (older ones send no version): the same answer as when the
          // server refuses this page
          if (!compatible(m)) { m = { t: 'error', code: 'version', version: m.version, message: '' }; ws.close(); }
        }
        for (const l of this.listeners) l(m);
      };
    });
  }

  /** introduces this player and this build (the server refuses other builds) */
  hello(name: string): void { this.send({ t: 'hello', name, version: BUILD_VERSION, proto: PROTOCOL_VERSION }); }

  send(m: ClientMsg): void { this.ws?.send(JSON.stringify(m)); }
  on(l: (m: ServerMsg) => void): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }
}
