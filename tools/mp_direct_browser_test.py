#!/usr/bin/env python3
"""Direct and LAN play of the desktop build (docs/architecture/desktop-client.md 5.4a) through the
real menus: two desktop backends, each on its own game folder and config folder, as two players
on one PC. Anna hosts on the first backend (a password-protected session, the add-on toggle
optional); Bert finds the session in the LAN list of the second backend (or types the address with
"direct"), fails with a wrong password, joins with the right one; both pick a race, the host sets
the third race to "Computer" and starts; both play for a while; state hashes must agree.

With "faded" Anna first opens an add-on session: Bert, without add-on data, must see it faded and
be told why; Anna then leaves and opens the session to play. With "lost" Anna's backend is ended
while both wait in the lobby: Bert must be told that the connection to the host was lost. With
"shared" both backends use one config folder, as two windows of one player do (`--multi`).
In-game endings (each replaces the long play): "guestquit" Bert leaves through the game menu and
Anna is told (#194) and plays on; "hostquit" Anna leaves and Bert is told that the session ended
(#195) and lands in the main menu; "hostkill" the same with Anna's backend ended; "desync" Bert's
world draws one extra random number: the server resyncs both (Anna's world goes to Bert), both
are told once, both save a report (each world from just before the resync, compared with
tools/desync-diff.ts), and the hashes agree again afterwards; "resynchidden" the same while
Bert's page gets no frames (minimised): the resync must not wait for him to look; "resyncslow"
the same with Anna's world held back for 4 s: Bert sees the box "Spielstände werden abgeglichen"
with the time and only "Spiel beenden"; "hidden" Bert's
page gets no frames for 20 s (as a hidden tab or a minimised window) and Anna must not wait.
The waiting box (a page that stops sending while its connection stays open): "stall" Bert stops
for 8 s, both see who they wait for, then Bert sends again and the game goes on in sync;
"stallgone" Bert stops, then leaves through the box (Anna's box gives way to #194);
"stalllost" Anna stops, then her backend ends (Bert's box gives way to #195); "stallnotice"
Anna's resync notice is open when Bert stops, and the waiting box comes only after its OK;
"stalldrop" Bert stops, after 10 s Anna's box offers Entfernen: Bert is dropped (Anna #194,
plays on; Bert #195, main menu); "stallhost" Anna (the desktop host) stops for 12 s: Bert is
not offered Entfernen, and the game goes on when she sends again.

Run `node build.mjs` first. German game data.
Usage: mp_direct_browser_test.py <host game folder> <joiner game folder> <out-prefix> [seconds]
                                 [addon] [direct] [faded] [lost] [shared]
                                 [guestquit|hostquit|hostkill|desync|resynchidden|resyncslow|hidden|stall|stallgone|stalllost|stallnotice|stalldrop|stallhost]"""
import json, os, re, subprocess, sys, tempfile, threading
from playwright.sync_api import sync_playwright

host_game, join_game, out = sys.argv[1:4]
SECONDS = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4].isdigit() else 60
FLAGS = sys.argv[4:]
ADDON, DIRECT, FADED, LOST, SHARED = (f in FLAGS for f in ('addon', 'direct', 'faded', 'lost', 'shared'))
ENDING = next((f for f in FLAGS if f in ('guestquit', 'hostquit', 'hostkill', 'desync', 'resynchidden', 'resyncslow', 'hidden', 'stall', 'stallgone', 'stalllost', 'stallnotice', 'stalldrop', 'stallhost')), None)
SHARED_CFG = tempfile.mkdtemp(prefix='oan-shared-') if SHARED else None
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']

# client coordinates of a front-end widget (topmost interactive widget at that point)
FIND = '''([kind, key]) => {
  const fe = window.anMenu.fe, ws = (fe.box ?? fe.current).widgets;
  const match = w => kind === 'text' ? w.text === key : kind === 'name' ? w.name === key : kind === 'list' ? w.lines !== undefined && w.onPick : kind === 'edit' ? w.maxLen !== undefined : false;
  const w = ws.find(match);
  if (!w) return null;
  const top = (x, y) => { for (let i = ws.length - 1; i >= 0; i--) if (ws[i].interactive && ws[i].hit(x, y)) return ws[i]; return null; };
  const c = document.querySelector('#frontend canvas').getBoundingClientRect(), s = c.width / 800;
  const at = (x, y) => ({ x: c.left + (x + 0.5) * s, y: c.top + (y + 0.5) * s });
  const r = w.rect;
  if (kind === 'list') return at(r.x1 + 30, r.y1 + (key - w.top) * w.lineH + Math.floor(w.lineH / 2));
  const cx = (r.x1 + r.x2) >> 1, cy = (r.y1 + r.y2) >> 1;
  if (top(cx, cy) === w) return at(cx, cy);
  for (let y = r.y1; y <= r.y2; y += 3) for (let x = r.x1; x <= r.x2; x += 3) if (top(x, y) === w) return at(x, y);
  return null;
}'''


def click(pg, kind, key, wait=400):
    pt = None
    for _ in range(50):
        pt = pg.evaluate(FIND, [kind, key])
        if pt: break
        pg.wait_for_timeout(100)
    if not pt:
        raise RuntimeError(f'widget {kind} {key!r} not found; screen: ' + str(texts(pg)))
    pg.mouse.move(pt['x'], pt['y']); pg.wait_for_timeout(60)
    pg.mouse.click(pt['x'], pt['y']); pg.wait_for_timeout(wait)


def texts(pg):
    return pg.evaluate('''() => { const fe = window.anMenu.fe, s = fe.box ?? fe.current;
        return s ? s.widgets.map(w => w.text ?? w.name ?? (w.lines ? '[list:' + w.lines.map(l => (l.faded ? '~' : '') + l.text).join(' | ') + ']' : w.constructor.name)) : null; }''')


def wait_texts(pg, cond, what, ms=15000):
    for _ in range(ms // 200):
        t = texts(pg)
        if t and cond(t): return t
        pg.wait_for_timeout(200)
    raise RuntimeError(f'{what}: screen {texts(pg)}')


procs = []


def backend(game, name):
    """a desktop backend on `game` with its own config folder; returns its launch URL"""
    cfg = SHARED_CFG or tempfile.mkdtemp(prefix=f'oan-{name}-')
    env = dict(os.environ, XDG_CONFIG_HOME=cfg, APPDATA=cfg, HOME=cfg, AN_LANG='de')
    p = subprocess.Popen(['node', 'dist/server.mjs', '--desktop', '--game', game], cwd=REPO, env=env,
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    procs.append(p)
    ready, url, lines = threading.Event(), {}, []
    def pump():
        for line in p.stdout:
            lines.append(line.rstrip())
            if line.startswith('OAN_READY '):
                url['u'] = json.loads(line[len('OAN_READY '):])['url']; ready.set()
            elif not line.startswith('OAN_'):
                print(f'[{name}] {line.rstrip()}')
    threading.Thread(target=pump, daemon=True).start()
    if not ready.wait(60): raise SystemExit(f'{name}: no OAN_READY; output: {lines}')
    return url['u']


addon_on = False   # the world parameters keep the add-on toggle between sessions


def new_session(a, addon):
    global addon_on
    click(a, 'text', 'Neu', 800)
    if addon != addon_on:
        click(a, 'text', 'Weltparameter')
        click(a, 'text', 'Ja' if addon_on else 'Nein')  # the "Addon:" toggle
        click(a, 'text', 'Zurück')
        addon_on = addon
    click(a, 'text', 'Weiter')
    # the field keeps the password of the session before (keys clear the page's hidden input too)
    wait_texts(a, lambda t: t[0] == 'Passwort (optional)', 'Anna: no password screen')
    a.keyboard.press('Control+A'); a.keyboard.press('Backspace')
    a.evaluate('() => { const e = window.anMenu.fe.current.widgets.find(w => w.maxLen !== undefined); e.value = ""; }')
    a.keyboard.type('geheim'); a.wait_for_timeout(300)
    a.keyboard.press('Enter'); a.wait_for_timeout(800)


try:
    urls = [backend(host_game, 'Anna'), backend(join_game, 'Bert')]
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS)
        logs, pages = [], []
        for name, url in zip(('Anna', 'Bert'), urls):
            pg = br.new_context(viewport={'width': 1000, 'height': 750}).new_page()
            pg.on('console', lambda m, n=name: logs.append(f'{n} {m.type}: {m.text}') if m.type in ('error', 'warning') and 'Failed to load resource' not in m.text else None)
            pg.on('pageerror', lambda e, n=name: logs.append(f'{n} pageerror: {e}'))
            pg.goto(url)
            pg.wait_for_function('window.anMenu && window.anMenu.fe.current', timeout=120000)
            pg.wait_for_timeout(500)
            click(pg, 'text', 'Klassisch')
            click(pg, 'text', 'Mehrspielermodus')
            pg.keyboard.type(name); pg.keyboard.press('Enter'); pg.wait_for_timeout(800)
            pg.screenshot(path=f'{out}-{name.lower()}-connection.png')
            pages.append(pg)
        a, b = pages

        # Anna hosts from the LAN list ("Neu" there hosts on her own backend)
        click(a, 'list', 1, 1500)
        if FADED:
            new_session(a, True)
            click(a, 'name', 'SA_B', 1000)
            click(b, 'list', 1, 1500)
            t = wait_texts(b, lambda t: any('~' in x for x in t if x.startswith('[list:')), 'Bert sees no faded line')
            print('Bert LAN list with the add-on session:', t)
            b.screenshot(path=f'{out}-faded.png')
            click(b, 'list', 0, 600)
            print('Bert clicks it:', texts(b))
            b.screenshot(path=f'{out}-faded-why.png')
            click(b, 'text', 'OK')
            click(b, 'text', 'Zurück', 600)
            # Anna leaves the lobby: the session ends; back in the LAN list she opens the real one
            click(a, 'text', 'Zurück', 1000)
            print('Anna after leaving:', texts(a))
            if 'Neu' not in texts(a):
                click(a, 'text', 'Zurück', 600)
                click(a, 'list', 1, 1500)
        new_session(a, ADDON)
        click(a, 'name', 'SA_B', 1000)
        a.wait_for_timeout(1500)
        print('Anna lobby:', texts(a))
        a.screenshot(path=f'{out}-host-lobby.png')

        # Bert: the LAN list (or the address), a wrong password, then the right one
        if DIRECT:
            click(b, 'list', 2, 800)
            b.evaluate('() => { const e = window.anMenu.fe.current.widgets.find(w => w.maxLen !== undefined); e.value = ""; }')
            b.keyboard.type('127.0.0.1'); b.keyboard.press('Enter')
            wait_texts(b, lambda t: any(x.startswith('[list:') and x != '[list:]' for x in t), 'Bert: no session from the host')
        else:
            click(b, 'list', 1, 1500)
            wait_texts(b, lambda t: any(x.startswith('[list:') and x != '[list:]' for x in t), 'Bert: empty LAN list')
        print('Bert sessions:', texts(b))
        b.screenshot(path=f'{out}-sessions.png')
        click(b, 'list', 0, 1500)
        b.keyboard.type('falsch'); b.keyboard.press('Enter'); b.wait_for_timeout(1000)
        print('Bert wrong password:', texts(b))
        click(b, 'text', 'OK')
        b.keyboard.press('Control+A'); b.keyboard.press('Backspace')
        b.evaluate('() => { const e = window.anMenu.fe.current.widgets.find(w => w.maxLen !== undefined); e.value = ""; }')
        b.keyboard.type('geheim'); b.keyboard.press('Enter'); b.wait_for_timeout(1200)
        print('Bert after join:', texts(b))
        click(b, 'name', 'AZ', 1000)

        click(a, 'text', 'Leer', 800)
        a.keyboard.type('Hallo Bert!'); a.keyboard.press('Enter'); a.wait_for_timeout(600)
        print('Anna lobby:', texts(a))
        print('Bert lobby:', texts(b))
        b.screenshot(path=f'{out}-guest-lobby.png')
        if LOST:
            procs[0].kill()
            t = wait_texts(b, lambda t: t[0] == 'MESSAGEBOX', 'Bert was not told', 10000)
            print('Bert after the host went away:', t)
            b.screenshot(path=f'{out}-lost.png')
            click(b, 'text', 'OK', 600)
            print('Bert then:', texts(b))
            ok = 'Die Verbindung zum Gastgeber wurde getrennt' in t and texts(b)[0] == 'Wähle die Session'
            print('PASS' if ok else 'FAIL')
            br.close()
            raise SystemExit(0 if ok else 1)
        click(a, 'text', 'Spiel starten', 500)

        for pg in pages:
            pg.wait_for_function("window.anGame && window.anGame.world && window.anGame.multiplayer", timeout=180000)
        print('started')
        for i, pg in enumerate(pages):
            print(pg.evaluate('''(i) => { const g = window.anGame, w = g.world;
                const own = w.entities.filter(e => e.kind === 0 && (e.oid >>> 16) === g.player);
                const races = [0, 1, 2].map(r => w.entities.filter(e => e.alive && e.kind !== 2 && (e.oid >>> 16) === r).length);
                if (!own.length) return 'player ' + g.player + ' has no units';
                const u = own[0];
                const n = g.debugOrderAll(Math.floor(u.x/256) + 6 - i*12, Math.floor(u.y/256) + 3);
                return 'player ' + g.player + ' (slot ' + g.lockstep.slot + ') ordered ' + n + ' units; objects per race ' + races + '; addon ' + w.addon + '; size ' + w.size; }''', i))
        for pg in pages:
            pg.evaluate('''() => { const g = window.anGame; window.__hashes = {}; const step = g.lockstep.step.bind(g.lockstep);
                g.lockstep.step = () => { const r = step(); const w = g.world; if (r && w.tick % 40 === 0) window.__hashes[w.tick] = w.hash(); return r; }; }''')
        if ENDING:
            a.wait_for_timeout(8000)
            tick = lambda pg: pg.evaluate('() => window.anGame.world ? window.anGame.world.tick : -1')
            def quit_game(pg):
                pg.keyboard.press('Escape'); pg.wait_for_timeout(600)
                click(pg, 'text', 'Spiel beenden', 600)
                click(pg, 'text', 'Ja', 1000)
            box = lambda pg, who: wait_texts(pg, lambda t: t[0] == 'MESSAGEBOX', f'{who} was not told', 15000)
            # the notice after a resync (the box shown while it holds the game says "werden abgeglichen")
            told = lambda pg, who: wait_texts(pg, lambda t: t[0] == 'MESSAGEBOX' and 'wurden abgeglichen' in t[1], f'{who} was not told of the resync', 20000)
            if ENDING == 'guestquit':
                quit_game(b)
                t = box(a, 'Anna'); print('Anna told:', t); a.screenshot(path=f'{out}-guestquit.png')
                click(a, 'text', 'OK', 500)
                t0 = tick(a); a.wait_for_timeout(2000); t1 = tick(a)
                print('Anna plays on:', t0, '->', t1, '; Bert:', texts(b)[:3])
                ok = 'Spieler Bert hat das Spiel verlassen!' in t and t1 > t0 and 'Mehrspielermodus' in texts(b)
            elif ENDING in ('hostquit', 'hostkill'):
                if ENDING == 'hostquit': quit_game(a)
                else: procs[0].kill()
                t = box(b, 'Bert'); print('Bert told:', t); b.screenshot(path=f'{out}-{ENDING}.png')
                click(b, 'text', 'OK', 800)
                print('Bert then:', texts(b)[:4])
                ok = 'Der Server hat die Session beendet!' in t and 'Mehrspielermodus' in texts(b)
                if ENDING == 'hostquit': print('Anna:', texts(a)[:4]); ok = ok and 'Mehrspielermodus' in texts(a)
            elif ENDING.startswith('stall'):
                # a page that stops sending (frozen, its connection open); its batches wait in a queue
                stop = lambda pg: pg.evaluate('() => { const l = window.anGame.lockstep; window.__q = []; l.__send = l.send; l.send = m => window.__q.push(m); }')
                resume = lambda pg: pg.evaluate('() => { const l = window.anGame.lockstep; l.send = l.__send; for (const m of window.__q) l.send(m); }')
                boxtext = lambda pg: (texts(pg) or [None, None])[1] if (texts(pg) or [None])[0] == 'MESSAGEBOX' else None
                if ENDING == 'stall':
                    stop(b); a.wait_for_timeout(5000)
                    ta, tb = texts(a), texts(b); print('Anna:', ta, '\nBert:', tb); a.screenshot(path=f'{out}-stall.png')
                    a.wait_for_timeout(3000); ta2 = boxtext(a); print('Anna 3 s later:', ta2)
                    resume(b); a.wait_for_timeout(2000)
                    after = [boxtext(a), boxtext(b)]; print('after Bert sends again:', after)
                    t0 = tick(a); a.wait_for_timeout(3000); t1 = tick(a)
                    ha, hb = (pg.evaluate('() => window.__hashes') for pg in (a, b))
                    common = sorted(set(ha) & set(hb), key=int); same = [k for k in common if ha[k] == hb[k]]
                    print('Anna plays on:', t0, '->', t1, f'; hash checkpoints in common: {len(common)}, identical: {len(same)}')
                    ok = (ta and ta[1].startswith('Warte auf Bert (0:0') and ta[2] == 'Spiel beenden' and tb and tb[1].startswith('Warte auf den Gastgeber')
                          and ta2 and ta2.startswith('Warte auf Bert (0:') and ta2 != ta[1] and after == [None, None] and t1 - t0 >= 20
                          and len(common) >= 3 and len(same) == len(common))
                elif ENDING == 'stallgone':
                    stop(b); a.wait_for_timeout(5000); print('Anna:', boxtext(a), '; Bert:', boxtext(b))
                    click(b, 'text', 'Spiel beenden', 600); click(b, 'text', 'Ja', 1000)
                    t = wait_texts(a, lambda t: t[0] == 'MESSAGEBOX' and 'verlassen' in t[1], 'Anna was not told', 15000)
                    print('Anna told:', t); click(a, 'text', 'OK', 500)
                    t0 = tick(a); a.wait_for_timeout(2000); t1 = tick(a)
                    print('Anna plays on:', t0, '->', t1, '; box:', boxtext(a), '; Bert:', (texts(b) or [])[:2])
                    ok = 'Spieler Bert hat das Spiel verlassen!' in t and t1 > t0 and boxtext(a) is None and 'Mehrspielermodus' in texts(b)
                elif ENDING == 'stalldrop':
                    stop(b); a.wait_for_timeout(6000); t6 = texts(a); print('Anna after 6 s:', t6)
                    a.wait_for_timeout(5500); t11 = texts(a); print('Anna after 11.5 s:', t11, '; Bert:', texts(b)); a.screenshot(path=f'{out}-stalldrop.png')
                    click(a, 'text', 'Entfernen', 500)
                    t = wait_texts(a, lambda t: t[0] == 'MESSAGEBOX' and 'verlassen' in t[1], 'Anna was not told', 15000)
                    print('Anna told:', t); click(a, 'text', 'OK', 500)
                    t0 = tick(a); a.wait_for_timeout(2000); t1 = tick(a); print('Anna plays on:', t0, '->', t1)
                    tb = wait_texts(b, lambda t: t[0] == 'MESSAGEBOX' and 'Session' in t[1], 'Bert was not told', 15000)
                    print('Bert told:', tb); click(b, 'text', 'OK', 800)
                    ok = 'Entfernen' not in t6 and t11[2:4] == ['Entfernen', 'Spiel beenden'] and 'Spieler Bert hat das Spiel verlassen!' in t and t1 > t0 \
                        and 'Der Server hat die Session beendet!' in tb and 'Mehrspielermodus' in texts(b)
                elif ENDING == 'stallhost':
                    stop(a); b.wait_for_timeout(12000); tb = texts(b); print('Bert after 12 s:', tb)
                    resume(a); b.wait_for_timeout(2500); after = [boxtext(a), boxtext(b)]; print('after Anna sends again:', after)
                    ok = tb and tb[1].startswith('Warte auf Anna (0:1') and tb[2:] == ['Spiel beenden'] and after == [None, None]
                elif ENDING == 'stalllost':
                    stop(a); b.wait_for_timeout(5000); tb = boxtext(b); print('Bert:', tb)
                    procs[0].kill()
                    t = wait_texts(b, lambda t: t[0] == 'MESSAGEBOX' and 'Session' in t[1], 'Bert was not told', 15000)
                    print('Bert told:', t); click(b, 'text', 'OK', 800); print('Bert then:', (texts(b) or [])[:3])
                    ok = tb and tb.startswith('Warte auf Anna') and 'Der Server hat die Session beendet!' in t and 'Mehrspielermodus' in texts(b)
                else:
                    b.evaluate('() => window.anGame.world.rand.next()')
                    told(a, 'Anna'); told(b, 'Bert'); click(b, 'text', 'OK', 300)
                    stop(b); a.wait_for_timeout(6000); t1 = boxtext(a); print('Anna, 6 s after Bert stopped:', t1)
                    click(a, 'text', 'OK', 1200); t2 = boxtext(a); print('after OK:', t2)
                    ok = t1 and 'wurden abgeglichen' in t1 and t2 and t2.startswith('Warte auf Bert')
            elif ENDING == 'hidden':
                # no more frames for Bert: requestAnimationFrame does nothing, as in a hidden page
                b.evaluate('() => { window.__raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0; }')
                # control: without the fallback (Game.pump) Bert stands still and Anna waits
                b.evaluate('() => { const g = window.anGame; g.__pump = g.pump; g.pump = () => {}; }')
                c0 = [tick(a), tick(b)]; a.wait_for_timeout(6000); c1 = [tick(a), tick(b)]
                cwait = a.evaluate('() => { const s = window.anGame.stall(); return s ? s.ms : 0; }')
                print('control, 6 s without frames and without the fallback: Anna', c0[0], '->', c1[0], ', Bert', c0[1], '->', c1[1], '; Anna waiting (ms):', round(cwait))
                b.evaluate('() => { const g = window.anGame; g.pump = g.__pump; }')
                a.wait_for_timeout(1500)
                t0 = [tick(a), tick(b)]
                worst = 0
                for _ in range(20):
                    a.wait_for_timeout(1000)
                    worst = max(worst, a.evaluate('() => { const s = window.anGame.stall(); return s ? s.ms : 0; }'))
                t1 = [tick(a), tick(b)]
                print('ticks over 20 s without frames for Bert: Anna', t0[0], '->', t1[0], ', Bert', t0[1], '->', t1[1], '; longest wait of Anna (ms):', round(worst))
                print('boxes:', (texts(a) or [])[:2], (texts(b) or [])[:2])
                b.evaluate('() => { window.requestAnimationFrame = window.__raf; requestAnimationFrame(t => window.anGame.frame(t)); }')
                a.wait_for_timeout(3000)
                ha, hb = (pg.evaluate('() => window.__hashes') for pg in (a, b))
                common = sorted(set(ha) & set(hb), key=int)
                same = [k for k in common if ha[k] == hb[k]]
                print(f'hash checkpoints in common: {len(common)}, identical: {len(same)}')
                ok = c1[1] - c0[1] < 10 and cwait > 3000 \
                    and t1[0] - t0[0] >= 150 and t1[1] - t0[1] >= 150 and worst < 3000 and len(common) >= 4 and len(same) == len(common)
            else:
                # desync / resynchidden: Bert's world draws one extra random number
                if ENDING == 'resynchidden':
                    b.evaluate('() => { window.__raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0; }')
                    a.wait_for_timeout(1000)
                if ENDING == 'resyncslow':
                    # Anna (the source) keeps her world's parts back
                    a.evaluate('() => { const l = window.anGame.lockstep; window.__held = []; l.__send = l.send; l.send = m => { if (m.t === "state") window.__held.push(m); else l.__send(m); }; }')
                b.evaluate('() => window.anGame.world.rand.next()')
                hold = None
                if ENDING == 'resyncslow':
                    wait_texts(b, lambda t: t[0] == 'MESSAGEBOX' and 'werden abgeglichen' in t[1], 'Bert got no hold box', 15000)
                    b.wait_for_timeout(1500); hold = texts(b); print('Bert while held:', hold); b.screenshot(path=f'{out}-hold.png')
                    a.evaluate('() => { const l = window.anGame.lockstep; l.send = l.__send; for (const m of window.__held) l.send(m); }')
                if ENDING == 'resynchidden':
                    # Bert's page stays without frames until the resync is done on both sides
                    rs = None
                    for _ in range(60):
                        a.wait_for_timeout(250)
                        rs = [pg.evaluate('() => window.anGame.lockstep.resyncs') for pg in (a, b)]
                        if rs == [1, 1]: break
                    print('resyncs with Bert hidden:', rs, '; ticks', tick(a), tick(b))
                    b.evaluate('() => { window.requestAnimationFrame = window.__raf; requestAnimationFrame(t => window.anGame.frame(t)); }')
                ta, tb = told(a, 'Anna'), told(b, 'Bert'); print('told:', ta, tb); a.screenshot(path=f'{out}-resync.png')
                # both save a report (each world from just before the resync), then they are compared
                files = []
                for pg, who in ((a, 'anna'), (b, 'bert')):
                    with pg.expect_download(timeout=40000) as dl:
                        click(pg, 'text', 'Bericht speichern', 300)
                    path = f'{out}-{who}-{dl.value.suggested_filename}'; dl.value.save_as(path); files.append(path)
                    print(who, 'saved', dl.value.suggested_filename, '; box:', (texts(pg) or [None, ''])[1].split(chr(10))[-1])
                a.screenshot(path=f'{out}-resync-saved.png')
                diff = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', 'tools/desync-diff.ts', *files, '12'], cwd=REPO, capture_output=True, text=True).stdout
                print(diff)
                for pg in (a, b):
                    if (texts(pg) or [None])[0] == 'MESSAGEBOX': click(pg, 'text', 'OK', 300)
                b.wait_for_timeout(1500); b.screenshot(path=f'{out}-bert-after.png')
                # afterwards the games agree again (a checkpoint every 4 s at normal speed)
                a.wait_for_timeout(16000)
                print('ticks', tick(a), tick(b))
                info = [pg.evaluate('() => { const l = window.anGame.lockstep; return { resyncs: l.resyncs, failed: l.resyncFailed, log: l.log.resyncs, desync: l.desync }; }') for pg in (a, b)]
                print('resync state:', info)
                stop_tick = info[0]['log'][0]['tick'] if info[0]['log'] else 10**9
                ha, hb = (pg.evaluate('() => window.__hashes') for pg in (a, b))
                after = sorted((k for k in set(ha) & set(hb) if int(k) > stop_tick), key=int)
                same = [k for k in after if ha[k] == hb[k]]
                print(f'stop tick {stop_tick}; hash checkpoints after it: {len(after)}, identical: {len(same)}')
                ok = all('wurden abgeglichen' in x[1] for x in (ta, tb)) and 'FIRST DIFFERENT HASH' in diff and 'agreed)' in diff \
                    and 'commands: identical' in diff and re.search(r'differing parts: \w', diff) and 'resyncs (A): after tick' in diff \
                    and all(x['resyncs'] == 1 and x['failed'] == 0 and x['desync'] is None for x in info) \
                    and info[0]['log'] == info[1]['log'] and info[0]['log'][0]['from'] == 0 and len(after) >= 3 and len(same) == len(after) \
                    and (ENDING != 'resyncslow' or (hold and hold[1].startswith('Spielstände werden abgeglichen ... (0:0') and hold[2:] == ['Spiel beenden']))
            for l in logs: print(l)
            print('PASS' if ok else 'FAIL')
            br.close()
            raise SystemExit(0 if ok else 1)
        a.wait_for_timeout(SECONDS * 1000)
        states = [pg.evaluate('''() => { const g = window.anGame, w = g.world, ls = g.lockstep;
            const races = [0, 1, 2].map(r => w.entities.filter(e => e.alive && e.kind !== 2 && (e.oid >>> 16) === r).length);
            return { tick: w.tick, desync: ls.desync, races, hashes: window.__hashes }; }''') for pg in pages]
        common = sorted(set(states[0]['hashes']) & set(states[1]['hashes']), key=int)
        same = [t for t in common if states[0]['hashes'][t] == states[1]['hashes'][t]]
        print('ticks', [s['tick'] for s in states], 'desync', [s['desync'] for s in states])
        print('objects per race', [s['races'] for s in states])
        print(f'hash checkpoints in common: {len(common)}, identical: {len(same)}, last common tick {common[-1] if common else None}')
        a.screenshot(path=f'{out}-game-a.png'); b.screenshot(path=f'{out}-game-b.png')
        for l in logs: print(l)
        br.close()
        ok = len(common) >= 3 and len(same) == len(common) and not any(s['desync'] for s in states)
        print('PASS' if ok else 'FAIL')
finally:
    for p in procs:
        try: p.stdin.close(); p.wait(5)
        except Exception: p.kill()
