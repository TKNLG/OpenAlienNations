// Wiki: nation switch and search. No libraries, nothing is loaded from other sites.
(() => {
  const up = window.UP, SITE = window.SITE, html = document.documentElement;
  const mark = () => document.querySelectorAll('[data-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.set === html.dataset.nation)));
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-set]');
    if (!b) return;
    html.dataset.nation = b.dataset.set;
    try { localStorage.setItem('nation', b.dataset.set); } catch { /* private mode */ }
    mark();
    if (b.dataset.go) location.href = up + b.dataset.go;
  });
  mark();
  document.querySelectorAll('[data-lang]').forEach(a => a.addEventListener('click', () => {
    a.hash = location.hash; // the same place on the page
    try { localStorage.setItem('lang', a.dataset.lang); } catch { /* private mode */ } // only a choice is remembered, not a visit
  }));
  // a link to another nation's research entry shows that nation
  const hash = /^#(amazons|pimmons|sajiki)-/.exec(location.hash);
  if (hash) { html.dataset.nation = hash[1]; mark(); document.querySelector(location.hash)?.scrollIntoView(); }
  addEventListener('hashchange', () => { const h = /^#(amazons|pimmons|sajiki)-/.exec(location.hash); if (h) { html.dataset.nation = h[1]; mark(); document.querySelector(location.hash)?.scrollIntoView(); } });

  const input = document.querySelector('.search input'), box = document.querySelector('.results');
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
  let index = null, sel = 0;
  let loading = null;
  const load = () => loading ??= fetch(up + 'search.json').then(r => r.json())
    .then(list => { index = list.map(e => ({ ...e, ft: fold(e.t), fw: fold(e.w) })); });
  const score = (e, words) => {
    let s = 0;
    for (const w of words) {
      if (e.ft.startsWith(w)) s += 12; else if (e.ft.includes(w)) s += 8;
      else if (new RegExp('(^|[^a-z0-9])' + w.replace(/[^a-z0-9]/g, '\\$&')).test(e.fw)) s += 5;
      else if (e.fw.includes(w)) s += 2; else return 0;
    }
    return s + ({ b: 1, u: 1, p: 1, h: 1 }[e.c] ?? 0);
  };
  async function show() {
    await load();
    const q = fold(input.value.trim()); // read after loading: the player may have typed on
    if (q.length < 2) { box.hidden = true; return; }
    const words = q.split(/\s+/);
    const seen = new Set();
    const hits = index.map(e => [score(e, words), e]).filter(h => h[0]).sort((a, b) => b[0] - a[0])
      .map(h => h[1]).filter(e => { const k = e.p.replace(/#(amazons|pimmons|sajiki)/, '#') ; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
    sel = 0;
    box.replaceChildren(...(hits.length ? hits.map((e, i) => {
      const a = document.createElement('a'); a.href = up + e.p; a.setAttribute('aria-selected', i === 0);
      const im = document.createElement(e.i ? 'img' : 'span'); if (e.i) { im.src = SITE + e.i; im.alt = ''; }
      const d = document.createElement('div'); d.textContent = e.t;
      const sm = document.createElement('small'); sm.textContent = e.n ? e.k + ': ' + e.n : e.k; d.append(sm); a.append(im, d); return a;
    }) : [Object.assign(document.createElement('p'), { textContent: window.NONE })]));
    box.hidden = false;
  }
  input.addEventListener('input', show);
  input.addEventListener('focus', () => { load(); if (input.value) show(); });
  input.addEventListener('keydown', e => {
    const links = [...box.querySelectorAll('a')];
    if (e.key === 'Escape') { box.hidden = true; input.blur(); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && links.length) {
      e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : links.length - 1)) % links.length;
      links.forEach((l, i) => l.setAttribute('aria-selected', i === sel)); links[sel].scrollIntoView({ block: 'nearest' });
    }
  });
  document.querySelector('.search').addEventListener('submit', e => { e.preventDefault(); box.querySelectorAll('a')[sel]?.click(); });
  document.addEventListener('click', e => { if (!box.contains(e.target) && !e.target.closest('.search')) box.hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === '/' && document.activeElement !== input) { e.preventDefault(); input.focus(); } });
})();
