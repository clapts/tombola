const app = $('#app');
const AUTO = 0, CLICK = 1, MANUAL = 2;
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };

// Le viste sono testa, CUT, centro, CUT, piede: scorre solo il centro.
const CUT = 'cut', middle = h('div.scroll');
const toTop = () => { middle.scrollTop = 0; };

let g = null, people = new Map();
let code = get('master'), tab = 'vendita', pick = 0, rolled = 0, scanner = null, linked = location.hash.slice(1);

const net = connect({
  open: () => { g = null; code ? login() : render(); },
  alive: () => cmd('ping'),
  message(data) {
    if (typeof data !== 'string') { // un byte: numero estratto senza vincite
      g.drawn.push(new Uint8Array(data)[0]);
      pick = 0;
      return render();
    }
    const m = JSON.parse(data);
    if (m.t === 'no') { set('master', null); code = null; g = null; render(); return toast(m.e, true); }
    if (m.t === 'e') return toast(m.e, true);
    if (m.t === 'all') { g = m.g; people = new Map(m.p.map((p) => [p[0], p])); set('master', code); openLinked(); }
    if (m.t === 'g') { if (m.g.drawn.length !== g.drawn.length) pick = 0; if (m.g.phase !== g.phase) toTop(); g = m.g; }
    if (m.t === 'p') { people.set(m.p[0], m.p); openLinked(); }
    if (m.t === 'x') people.delete(m.id);
    if (m.t === 'pot') { g.sold = m.sold; g.amounts = m.amounts; }
    render();
  },
});
const cmd = (a, more) => { if (!net.send(JSON.stringify({ a, ...more }))) toast('Connessione assente, riprova fra un attimo', true); };
const login = () => cmd('login', { code });
const conf = (c) => cmd('config', c);

// Aperto dalla fotocamera del telefono: l'indirizzo contiene gia' il giocatore.
function openLinked() {
  if (!linked || !people.has(linked)) return;
  const id = linked;
  linked = '';
  history.replaceState(null, '', location.pathname);
  sell(id);
}

// --- accesso ---

function loginView() {
  const input = h('input.field', { inputmode: 'numeric', autocomplete: 'off', maxlength: 6, placeholder: '000000', 'aria-label': 'Codice di 6 cifre' });
  const go = (e) => { e?.preventDefault(); code = input.value.trim(); if (code.length === 6) login(); };
  input.oninput = () => input.value.length === 6 && go();
  return h('form.login', { onsubmit: go }, h('h1', null, 'Codice del master'), input, h('button.go', null, 'Entra'));
}

const rulesNow = () => rulesSheet({ ...g.config, sold: g.sold, amounts: g.amounts });

// --- vendita ---

function lobby() {
  const list = [...people.values()].reverse().sort((a, b) => (a[2] > 0) - (b[2] > 0));
  return [
    h('div.stats', null,
      h('div', null, h('b', null, String(g.sold)), 'cartelle'),
      h('div', null, h('b', null, euro(g.sold * g.config.price)), 'montepremi'),
      h('div', null, h('b', null, String(people.size)), 'giocatori'), infoButton(rulesNow)),
    h('div.tabs', null, [['vendita', 'Giocatori'], ['regole', 'Regole e premi']].map(([k, t]) =>
      h('button', { 'aria-pressed': String(tab === k), onclick() { tab = k; render(); toTop(); } }, t))),
    CUT,
    ...(tab === 'regole' ? rules() : [
      list.length
        ? h('ul.people', null, list.map(([id, name, n, on, num]) => h('li', null,
          h('button', { cls: n ? '' : 'wait', onclick: () => sell(id) }, h('span', null, name, ' ', tag(num)), !on && h('small', null, 'scollegato'), h('b', null, n ? plural(n) : 'Dai cartelle')))))
        : h('p.hint', null, `Chi apre ${location.host} e scrive il nome appare qui.`),
    ]),
    CUT,
    h('div.dock', null,
      h('button.go', { onclick: scan }, 'Scansiona QR'),
      h('button.plain', { onclick: askStart, disabled: !g.sold }, 'Inizia')),
  ];
}

function stepper(value, down, up, label) {
  return h('div.step', null,
    h('button', { onclick: down, 'aria-label': `${label}: meno` }, '−'), h('output', null, value),
    h('button', { onclick: up, 'aria-label': `${label}: più` }, '+'));
}

function rules() {
  const { price, active, share } = g.config;
  const sum = share.reduce((s, v, i) => s + (active[i] ? v : 0), 0);
  return [
    h('section', null,
      h('div.rule', null, h('span', null, h('b', null, 'Prezzo di una cartella')),
        stepper(euro(price), () => conf({ price: Math.max(0, price - 10) }), () => conf({ price: price + 10 }), 'Prezzo')),
      PRIZES.map((name, i) => h('div.rule', { cls: active[i] ? '' : 'no' },
        h('button.check', { role: 'checkbox', 'aria-checked': String(active[i]), 'aria-label': name,
          onclick: () => conf({ active: active.map((v, k) => (k === i ? !v : v)) }) }, h('i.sw')),
        h('span', null, h('b', null, name), h('small', null, active[i] ? euro(g.amounts[i]) : 'non si gioca')),
        active[i] && stepper(`${share[i]}%`,
          () => conf({ share: share.map((v, k) => (k === i ? Math.max(0, v - 5) : v)) }),
          () => conf({ share: share.map((v, k) => (k === i ? Math.min(100, v + 5) : v)) }), name)))),
    sum !== 100 && h('p.hint', null, `Le percentuali fanno ${sum}%. Il montepremi viene comunque diviso tutto, in proporzione.`),
    h('button.plain', { disabled: g.standard, onclick() { cmd('defaults'); toast('Prezzo, premi e percentuali predefiniti'); } }, 'Torna ai valori predefiniti'),
    h('h2', null, 'Estrazione'), ...modes(),
  ];
}

function modes() {
  const { mode, secs } = g.config;
  return [
    h('div.seg', null, [[AUTO, 'Automatica'], [CLICK, 'A ogni tocco'], [MANUAL, 'Col sacchetto']].map(([m, t]) =>
      h('button', { 'aria-pressed': String(mode === m), onclick: () => conf({ mode: m }) }, t))),
    mode === AUTO && h('div.rule', null, h('span', null, h('b', null, 'Un numero ogni')),
      stepper(`${secs} s`, () => conf({ secs: secs - 1 }), () => conf({ secs: secs + 1 }), 'Secondi')),
    h('p.hint', null, ['Il sito estrae da solo e si ferma a ogni vincita.', 'Il sito estrae un numero ogni volta che premi.', 'Estrai tu dal sacchetto e tocchi il numero sul tabellone.'][mode]),
  ].filter(Boolean);
}

function sell(id) {
  const p = people.get(id);
  if (!p) return toast('Questo QR non è di un giocatore collegato', true);
  const [, name, was, , num] = p;
  if (g.phase !== LOBBY) return toast('Partita in corso: le cartelle si danno nella prossima', true);
  let n = was || 1;
  const go = h('button.go', { onclick() { cmd('cards', { id, n, was }); closeSheet(); toast(`${name} #${num}: ${n ? plural(n) : 'nessuna cartella'}`); } });
  const grid = h('div.many');
  const draw = () => {
    grid.replaceChildren(...Array.from({ length: 12 }, (_, i) =>
      h('button', { 'aria-pressed': String(n === i + 1), onclick() { n = i + 1; draw(); } }, String(i + 1))));
    go.textContent = n === was ? `Ha già ${plural(n)}` : `${was ? 'Porta a' : 'Dai'} ${plural(n)}, ${euro(n * g.config.price)}`;
    go.disabled = n === was;
  };
  draw();
  sheet(h('h1', null, name, ' ', tag(num)), h('p', null, was ? `Adesso ha ${plural(was)}. Quante in tutto?` : 'Quante cartelle vuole?'), grid, go,
    was ? h('button.plain', { onclick() { cmd('cards', { id, n: 0, was }); closeSheet(); } }, 'Togli tutte le cartelle')
      : h('button.plain', { onclick() { cmd('remove', { id }); closeSheet(); } }, 'Rimuovi giocatore'));
}

function askStart() {
  const without = [...people.values()].filter((p) => !p[2]).length;
  sheet(h('h1', null, 'Si parte?'),
    h('p', null, `${plural(g.sold)}, montepremi ${euro(g.sold * g.config.price)}. Dopo l'inizio non si danno più cartelle.`),
    h('div.money', null, PRIZES.map((t, i) => g.config.active[i] && h('div', null, t, h('b', null, euro(g.amounts[i]))))),
    without > 0 && h('p', null, without === 1 ? 'Un giocatore è ancora senza cartelle.' : `${without} giocatori sono ancora senza cartelle.`),
    h('button.go', { onclick() { cmd('start'); closeSheet(); toTop(); } }, 'Inizia la partita'),
    h('button.plain', { onclick: closeSheet }, 'Aspetta'));
}

// --- scanner ---

async function scan() {
  const video = h('video', { playsinline: true, muted: true });
  video.muted = true;
  const stop = () => { scanner = null; view.remove(); video.srcObject?.getTracks().forEach((t) => t.stop()); };
  const view = h('div.scan', null, video, h('h2', null, 'Inquadra il QR del giocatore'), h('div.frame'), h('button.plain', { onclick: stop }, 'Chiudi'));
  scanner = view;
  document.body.append(view);
  try {
    if (!navigator.mediaDevices) throw new Error('https');
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
    if (scanner !== view) return s.getTracks().forEach((t) => t.stop());
    video.srcObject = s;
    await video.play();
  } catch (e) {
    stop();
    return toast(e.message === 'https' ? 'La fotocamera funziona solo in https. Tocca il nome nella lista.'
      : 'Fotocamera non disponibile: dai il permesso al browser, o tocca il nome nella lista.', true);
  }
  let read;
  try { read = await reader(); } catch { stop(); return toast('Lettore QR non caricato, riprova', true); }
  let bad = '';
  while (scanner === view) {
    const text = await read(video).catch(() => null);
    if (scanner !== view) return;
    const id = text && /#([A-Z2-9]{5})$/.exec(text)?.[1];
    if (id && people.has(id)) { navigator.vibrate?.(50); stop(); return sell(id); }
    if (text && text !== bad) { bad = text; toast('Questo QR non è di un giocatore della tombola', true); }
    await new Promise((r) => setTimeout(r, 90));
  }
}

let readerReady;
const reader = () => (readerReady ??= makeReader().catch((e) => { readerReady = null; throw e; }));
async function makeReader() {
  // Lettore del telefono se c'e' (Android), altrimenti jsQR (iPhone).
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats().catch(() => [])).includes('qr_code')) {
    const d = new BarcodeDetector({ formats: ['qr_code'] });
    return async (v) => (await d.detect(v))[0]?.rawValue;
  }
  await new Promise((ok, no) => { const s = h('script', { src: '/jsqr.js' }); s.onload = ok; s.onerror = no; document.head.append(s); });
  const cv = h('canvas'), c = cv.getContext('2d', { willReadFrequently: true });
  return async (v) => {
    const side = Math.min(v.videoWidth, v.videoHeight);
    if (!side) return null;
    const out = (cv.width = cv.height = Math.min(480, side));
    c.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, out, out);
    return jsQR(c.getImageData(0, 0, out, out).data, out, out, { inversionAttempts: 'dontInvert' })?.data;
  };
}

// --- partita ---

function playing() {
  const d = g.drawn, last = d.at(-1), { mode, active } = g.config;
  const won = new Set(g.wins.map((w) => w.prize)), next = active.findIndex((on, i) => on && !won.has(i));
  const w = g.wins.at(-1), paused = g.phase === PAUSED;
  const picking = mode === MANUAL && !paused;
  const roll = rolled !== d.length;
  rolled = d.length;
  const i = d.length;
  return [
    h('div.now', null,
      last ? h('div.ball', { cls: roll ? 'roll' : '' }, h('span', null, String(last))) : h('h1', null, picking ? 'Tocca il primo numero' : 'Pronti a estrarre'),
      last && h('div.past', null, d.slice(-4, -1).reverse().map((n) => h('span', null, String(n)))),
      last && h('button.out-n', { onclick: () => outBoard(g.drawn) }, h('b', null, String(d.length)), d.length === 1 ? 'uscito' : 'usciti'),
      infoButton(rulesNow)),
    h('div.money', null, PRIZES.map((t, k) => active[k] && h('div', { cls: won.has(k) ? 'done' : k === next ? 'next' : '' }, t, h('b', null, euro(g.amounts[k]))))),
    CUT,
    paused && w && h('div.winner', null, h('h1', null, `${PRIZES[w.prize]}!`),
      w.winners.map((x) => [h('p', null, `${x.name} #${x.num}, cartella ${x.code}, ${euro(x.amount)}`),
        w.winners.length < 5 && cardView({ code: x.code, n: x.card }, { marked: (n) => d.includes(n), wonRows: x.row === 3 ? [0, 1, 2] : [x.row] })])),
    boardView(d, (n) => (picking && !d.includes(n) ? { cls: n === pick ? 'pick' : '', onclick() { pick = pick === n ? 0 : n; render(); } } : {})),
    mode === MANUAL && last && h('button.plain', { onclick: () => cmd('undo', { i }) }, `Annulla il ${last}`),
    ...modes(),
    g.wins.length > 0 && h('h2', null, 'Vincite'), g.wins.length > 0 && winsView(g.wins),
    CUT,
    h('div.dock', null, ...(
      g.over ? [h('button.go', { onclick: () => { cmd('end'); toTop(); } }, 'Termina partita')]
        : paused ? [h('button.go', { onclick: () => { cmd('resume'); toTop(); } }, 'Riprendi')]
          : mode === AUTO ? [h('button.go', { onclick: () => cmd('pause') }, 'Pausa')]
            : mode === CLICK ? [h('button.go', { onclick: () => cmd('draw', { i }) }, 'Estrai')]
              : [h('button.go', { disabled: !pick, onclick: () => cmd('number', { i, n: pick }) }, pick ? `Segna il ${pick}` : 'Tocca il numero')]),
      !g.over && h('button.plain', { onclick: askEnd }, 'Termina')),
  ];
}

const askEnd = () => sheet(h('h1', null, 'Termini adesso?'), h('p', null, 'I premi non ancora usciti restano senza vincitore.'),
  h('button.go', { onclick() { cmd('end'); closeSheet(); toTop(); } }, 'Termina partita'), h('button.plain', { onclick: closeSheet }, 'Continua a giocare'));

function ended() {
  const again = (keep) => () => { closeSheet(); cmd('again', { gid: g.gid, keep }); tab = 'vendita'; toTop(); };
  return [
    h('h1', null, 'Partita finita'),
    h('div.stats', null,
      h('div', null, h('b', null, String(g.sold)), 'cartelle'),
      h('div', null, h('b', null, euro(g.sold * g.config.price)), 'montepremi'),
      h('div', null, h('b', null, String(g.drawn.length)), 'numeri usciti')),
    CUT,
    g.wins.length ? winsView(g.wins) : h('p', null, 'Nessuna vincita in questa partita.'),
    CUT,
    h('div.dock', null, h('button.go', { onclick: () => sheet(
      h('h1', null, 'Nuova partita'), h('p', null, 'Le cartelle cambiano sempre. I giocatori restano collegati.'),
      h('button.go', { onclick: again(true) }, 'Stesso numero di cartelle a tutti'),
      h('button.plain', { onclick: again(false) }, 'Ricomincia da zero cartelle')) }, 'Nuova partita')),
  ];
}

function render() {
  if (!g) { if (!code && !app.querySelector('form')) app.replaceChildren(loginView()); return; }
  if (g.phase !== LOBBY && scanner) scanner.querySelector('button').click();
  const view = g.phase === LOBBY ? lobby() : g.phase === ENDED ? ended() : playing();
  if (g.saved === false) view.unshift(h('p.hint', null, 'Attenzione: il server non riesce a salvare su disco. Se si riavvia, la partita si perde.'));
  refreshOut(g.drawn);
  const [head, body, foot] = view.flat(9).filter(Boolean).reduce((z, el) => { el === CUT ? z.push([]) : z.at(-1).push(el); return z; }, [[]]);
  middle.replaceChildren(...body);
  if (middle.parentNode === app) {
    while (app.firstChild !== middle) app.firstChild.remove();
    while (app.lastChild !== middle) app.lastChild.remove();
    middle.before(...head);
    middle.after(...foot);
  } else app.replaceChildren(...head, middle, ...foot);
}
if (!code) render();
