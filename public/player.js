import { OP, decode } from './proto.js';

const app = $('#app');
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};

let me = null, game = null, cards = [];
let marks = new Set();      // croci messe a mano: "codice:numero"
let auto = store.get('auto'); // null = decide il numero di cartelle
let showQr = false, fresh = 0, rolled = 0;

const bytes = (op, text) => new Uint8Array([op, ...new TextEncoder().encode(text)]);
const isAuto = () => (auto == null ? cards.length > 2 : auto === '1');
const buzz = (p) => { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); };
const mine = (x) => cards.some((c) => c.code === x.code);

function loadMarks() {
  let m = null;
  try { m = JSON.parse(store.get('marks')); } catch {}
  marks = new Set(m && m.g === game.gid ? m.m : []);
}
const saveMarks = () => store.set('marks', JSON.stringify({ g: game.gid, m: [...marks] }));

const net = connect({
  open(ws) {
    const t = store.get('token');
    if (t) ws.send(new Uint8Array([2, ...t.match(/../g).map((x) => parseInt(x, 16))]));
    else { me = null; render(); }
  },
  alive: (ws) => ws.send(new Uint8Array([4])),
  message(data) {
    const m = decode(data);
    switch (m.op) {
      case 0:
        game.drawn.push(m.n);
        fresh = m.n;
        if (isAuto() && cards.some((c) => c.n.includes(m.n))) buzz(25);
        break;
      case OP.YOU: me = m; store.set('token', m.token); break;
      case OP.GONE: me = null; cards = []; store.set('token', null); break;
      case OP.STATE:
        if (m.phase === RUNNING || (game && game.gid !== m.gid)) { document.querySelector('.party')?.remove(); closeSheet(); }
        game = m; fresh = 0; loadMarks();
        break;
      case OP.CARDS:
        if (m.cards.length > cards.length) { showQr = false; buzz(60); }
        cards = m.cards;
        celebrate();
        break;
      case OP.WIN:
        game.wins.push(m);
        game.phase = PAUSED;
        render();
        return celebrate();
      case OP.PHASE:
        game.phase = m.phase;
        if (m.phase === RUNNING) document.querySelector('.party')?.remove();
        break;
      case OP.TOTALS: Object.assign(game, m); break;
      default: return;
    }
    render();
  },
});

function join() {
  const input = h('input.field', { name: 'nome', placeholder: 'Il tuo nome', maxlength: 18, autocomplete: 'given-name', enterkeyhint: 'go', 'aria-label': 'Il tuo nome' });
  input.value = me?.name || '';
  return h('form.hello', { onsubmit(e) {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return input.focus();
    if (!net.send(bytes(me ? 3 : 1, name))) toast('Connessione assente, riprova fra un attimo', true);
    input.blur();
    editing = false;
  } },
  h('div.fan', { 'aria-hidden': 'true' },
    cardView({ code: 2026, n: [4, 21, 47, 63, 88, 12, 33, 50, 71, 85, 9, 25, 58, 77, 90] }, { marked: (n) => [47, 90, 12].includes(n) }),
    cardView({ code: 1231, n: [7, 16, 31, 54, 72, 23, 48, 60, 79, 81, 2, 19, 36, 65, 87] }, { marked: (n) => [31, 54, 72, 60].includes(n) })),
  h('h1', null, me ? 'Cambia nome' : 'Giochiamo a tombola'),
  input, h('button.go', null, me ? 'Salva' : 'Entra'));
}
let editing = false;

function ticket() {
  const late = game.phase !== LOBBY;
  return h('div.ticket', null,
    h('h1', null, me.name, ' ', tag(me.num)),
    h('img.qr', { src: `/qr/${me.id}.svg`, alt: 'Il tuo codice QR' }),
    h('p', null, late ? 'La partita è già iniziata. Tieni il codice pronto per la prossima.' : 'Fai scansionare questo codice per ricevere le cartelle.'),
    cards.length
      ? h('button.go', { onclick() { showQr = false; render(); } }, 'Torna alle cartelle')
      : h('button.link', { onclick() { editing = true; render(); } }, 'Cambia nome'));
}

const rulesNow = () => rulesSheet({ ...game, active: PRIZES.map((_, i) => !!(game.active & (1 << i))) });

// Nome e codice restano sempre in alto: due persone con lo stesso nome si distinguono da qui.
const who = () => h('div.who', null, h('b', null, me.name), tag(me.num), infoButton(rulesNow));

function top() {
  const d = game.drawn, last = d.at(-1);
  if (!last) return h('div.top', null, h('div', { style: 'flex:1' },
    h('h2', null, game.phase === LOBBY ? 'Si parte tra poco' : 'Si comincia!'),
    h('p', null, `${plural(game.sold)} in gioco`)));
  const ball = h('div.ball', { cls: rolled !== d.length && fresh ? 'roll' : '', 'aria-live': 'polite' }, h('span', null, String(last)));
  rolled = d.length;
  return h('div.top', null, ball, h('div.past', { 'aria-label': 'Numeri precedenti' }, d.slice(-5, -1).reverse().map((n) => h('span', null, String(n)))),
    h('button.out-n', { onclick: () => outBoard(game.drawn) }, h('b', null, String(d.length)), d.length === 1 ? 'uscito' : 'usciti'));
}

function prizes() {
  const won = new Set(game.wins.map((w) => w.prize));
  const on = [0, 1, 2, 3, 4].filter((i) => game.active & (1 << i));
  const now = on.find((i) => !won.has(i));
  return h('div.prizes', null, on.map((i) => h('div', { cls: won.has(i) ? 'done' : i === now ? 'now' : '' }, PRIZES[i], h('b', null, euro(game.amounts[i])))));
}

// Durante la pausa l'annuncio prende il posto dei tasti: cosi' le cartelle non si spostano.
function news() {
  const w = game.wins.at(-1);
  if (!w) return h('div.news', null, h('b', null, 'Partita in pausa'));
  const n = w.winners.length, shown = n > 3 ? 2 : n;
  return h('div.news', { role: 'status' }, h('b', null, `${PRIZES[w.prize]}!`), h('div', null,
    w.winners.slice(0, shown).map((x) => h('div', null, `${mine(x) ? 'Hai vinto tu' : `${x.name} #${x.num}`}, cartella ${x.code}, ${euro(x.amount)}`)),
    n > shown && h('div', null, `e altri ${n - shown}`)));
}

function toggle(card, n) {
  const k = `${card.code}:${n}`;
  marks.has(k) ? marks.delete(k) : marks.add(k);
  fresh = n;
  saveMarks();
  render();
  fresh = 0;
}

// Le cartelle si disegnano una volta e poi si aggiornano sul posto: un numero in
// arrivo non sposta lo scorrimento e non fa perdere un tocco a meta'.
let list = null, drawnFor = null;
function cardList() {
  if (drawnFor !== cards) {
    drawnFor = cards;
    list = h('div.cards.scroll', { cls: cards.length === 1 ? 'few one' : cards.length === 2 ? 'few two' : '' },
      cards.map((c, i) => cardView(c, { tint: cards[0].code + i, onTap: (n) => toggle(c, n) })));
  }
  const a = isAuto(), out = new Set(game.drawn);
  cards.forEach((c, i) => {
    const el = list.children[i];
    const won = game.wins.flatMap((w) => w.winners.filter((x) => x.code === c.code).map((x) => ({ prize: w.prize, row: x.row })));
    const rows = won.flatMap((w) => (w.row === 3 ? [0, 1, 2] : [w.row]));
    el.querySelector('.tags').replaceChildren(...won.map((w) => h('span', null, PRIZES[w.prize])));
    for (const b of el.querySelectorAll('button')) {
      const n = +b.dataset.n, on = marks.has(`${c.code}:${n}`) || (a && out.has(n)), x = b.querySelector('.x');
      b.classList.toggle('won', rows.includes(Math.floor(c.n.indexOf(n) / 5)));
      if (on === !!x) continue;
      b.setAttribute('aria-pressed', String(on));
      x ? x.remove() : b.append(cross(n, fresh === n));
    }
  });
  return list;
}

function bar() {
  const a = isAuto();
  return h('div.bar', null,
    h('button.plain.auto', { role: 'switch', 'aria-checked': String(a), onclick() {
      // Spegnendo l'automatico le croci gia' messe restano.
      if (a) { for (const c of cards) for (const n of c.n) if (game.drawn.includes(n)) marks.add(`${c.code}:${n}`); saveMarks(); }
      auto = a ? '0' : '1';
      store.set('auto', auto);
      render();
    } }, 'Segna da solo', h('i.sw')),
    game.phase === LOBBY
      ? h('button.plain', { onclick() { showQr = true; render(); } }, 'Mostra QR')
      : h('button.plain', { onclick: () => outBoard(game.drawn) }, 'Tabellone'));
}

function summary() {
  const total = game.wins.flatMap((w) => w.winners).filter(mine).reduce((s, x) => s + x.amount, 0);
  return h('div.hello', null,
    h('h1', null, total ? `Hai vinto ${euro(total)}` : 'Partita finita'),
    game.wins.length ? winsView(game.wins, mine) : h('p', null, 'Nessuna vincita in questa partita.'),
    h('p', null, 'Resta qui: la prossima partita appare da sola.'));
}

function render() {
  if (editing && document.activeElement?.tagName === 'INPUT') return; // non cancellare quello che sta scrivendo
  const play = me && game && cards.length && !showQr && !editing && game.phase !== ENDED;
  app.className = play ? 'play' : '';
  if (!me) { if (!app.querySelector('form') && !store.get('token')) app.replaceChildren(join()); return; }
  if (!game) return;
  if (editing) return app.replaceChildren(join());
  refreshOut(game.drawn);
  const corner = infoButton(rulesNow);
  corner.classList.add('corner');
  if (game.phase === ENDED && cards.length) return app.replaceChildren(who(), summary());
  if (!play) return app.replaceChildren(ticket(), corner);
  const body = cardList(), foot = game.phase === PAUSED ? news() : bar();
  if (body.parentNode === app) {
    while (app.firstChild !== body) app.firstChild.remove();
    while (app.lastChild !== body) app.lastChild.remove();
    body.before(who(), top(), prizes());
    body.after(foot);
  } else app.replaceChildren(who(), top(), prizes(), body, foot);
  fresh = 0;
}

function celebrate() {
  const w = game?.wins.at(-1);
  if (!w || game.phase !== PAUSED) return;
  const won = w.winners.filter(mine), key = [game.gid, w.prize, game.drawn.length, game.drawn.at(-1)].join(':');
  if (!won.length || store.get('seen') === key) return;
  document.querySelector('.party')?.remove();
  closeSheet();
  const out = new Set(game.drawn);
  const close = () => { store.set('seen', key); party.remove(); };
  const canvas = h('canvas');
  const party = h('div.party', { role: 'alertdialog', 'aria-label': PRIZES[w.prize] }, canvas,
    h('h1', null, `${PRIZES[w.prize]}!`),
    h('div.sum', null, euro(won.reduce((s, x) => s + x.amount, 0))),
    w.winners.length > 1 && h('p', null, `Premio diviso in ${w.winners.length}`),
    won.slice(0, 2).map((x) => cardView(cards.find((c) => c.code === x.code), { marked: (n) => out.has(n), wonRows: x.row === 3 ? [0, 1, 2] : [x.row] })),
    h('button.go', { onclick: close }, 'Torna al gioco'));
  document.body.append(party);
  buzz([120, 60, 120, 60, 300]);
  confetti(canvas);
}

function confetti(cv) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const W = (cv.width = innerWidth), H = (cv.height = innerHeight), c = cv.getContext('2d');
  const col = ['#e3203b', '#0f5b46', '#fff', '#93c6ea', '#1b2350', '#ff9fb4'];
  const bits = Array.from({ length: 90 }, (_, i) => ({ x: Math.random() * W, y: -Math.random() * H * 0.8, s: 7 + Math.random() * 9, v: 2.5 + Math.random() * 3.5, a: Math.random() * 6, r: Math.random() * 0.2 - 0.1, c: col[i % 6] }));
  let before = performance.now();
  (function frame(t) {
    if (!cv.isConnected) return;
    const dt = Math.min(3, Math.max(0, (t - before) / 16.7)); before = t;
    c.clearRect(0, 0, W, H);
    let alive = false;
    for (const b of bits) {
      b.y += b.v * dt; b.a += b.r * dt; b.x += Math.sin(b.a) * dt;
      if (b.y > H + 20) continue;
      alive = true;
      c.save(); c.translate(b.x, b.y); c.rotate(b.a); c.fillStyle = b.c; c.fillRect(-b.s / 2, -b.s / 3, b.s, b.s * 0.66); c.restore();
    }
    if (alive) requestAnimationFrame(frame);
  })(before);
}

if (!store.get('token')) render();
