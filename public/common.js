const PRIZES = ['Ambo', 'Terno', 'Quaterna', 'Cinquina', 'Tombola'];
const LOBBY = 0, RUNNING = 1, PAUSED = 2, ENDED = 3;
const $ = (s) => document.querySelector(s);
const euro = (c) => (c / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const tag = (num) => h('i.num', null, `#${num}`);
const plural = (n) => (n === 1 ? '1 cartella' : `${n} cartelle`);

function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el[k] = v;
    else if (k === 'cls') v.split(' ').forEach((c) => c && el.classList.add(c));
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}

const XS = ['M7 9Q24 21 43 42', 'M42 7Q27 23 8 43', 'M9 7Q22 27 42 43', 'M43 10Q23 22 7 41', 'M6 12Q26 24 44 39', 'M40 6Q26 26 10 44'];
function cross(n, fresh) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 50 50');
  s.setAttribute('preserveAspectRatio', 'none');
  s.setAttribute('class', fresh ? 'x fresh' : 'x');
  for (const d of [XS[(n % 3) * 2], XS[(n % 3) * 2 + 1]]) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}

/** Disegna una cartella: 15 numeri, 5 per riga; la colonna si ricava dalla decina. */
function cardView(card, { marked = () => false, fresh, tags = [], wonRows = [], onTap, tint = card.code } = {}) {
  const grid = h('div.grid');
  for (let r = 0; r < 3; r++) {
    const cells = Array(9).fill(0);
    for (const n of card.n.slice(r * 5, r * 5 + 5)) cells[n === 90 ? 8 : Math.floor(n / 10)] = n;
    for (const n of cells) {
      if (!n) { grid.append(h('i')); continue; }
      const on = marked(n);
      const cls = wonRows.includes(r) ? 'won' : '';
      const el = onTap
        ? h('button', { cls, onclick: () => onTap(n), 'aria-pressed': String(on), 'aria-label': String(n) }, String(n))
        : h('span', { cls }, String(n));
      el.dataset.n = n;
      if (on) el.append(cross(n, fresh === n));
      grid.append(el);
    }
  }
  return h('section.card', { cls: 'c' + (tint % 6), 'aria-label': `Cartella ${card.code}` },
    h('header', null, 'Cartella ', h('b', null, String(card.code)), h('div.tags', null, tags.map((t) => h('span', null, t)))), grid);
}

// i = posizione nell'estrazione: due numeri di fila non hanno mai lo stesso colore.
const hue = (i) => 'b' + (i % 7);
const ballView = (d, i, cls = '') => h('div.ball', { cls: `${hue(i)} ${cls}` }, h('span', null, String(d[i])));
const pastView = (d, n) => h('div.past', { 'aria-label': 'Numeri precedenti' }, d.map((_, i) => i).slice(-n - 1, -1).reverse().map((i) => ballView(d, i)));

const boardView = (drawn, props = () => ({})) => {
  const out = new Map(drawn.map((n, i) => [n, i])), last = drawn.at(-1);
  return h('div.board', null, Array.from({ length: 90 }, (_, i) => {
    const n = i + 1, p = props(n);
    return h(p.onclick ? 'button' : 'span', { ...p, cls: `${out.has(n) ? 'out ' + hue(out.get(n)) : ''} ${n === last ? 'last' : ''} ${p.cls || ''}` }, String(n));
  }));
};

const winsView = (wins, isMine = () => false) => h('ul.wins', null, wins.flatMap((w) => w.winners.map((x) =>
  h('li', { cls: isMine(x) ? 'mine' : '' }, h('b', null, PRIZES[w.prize]), h('span.name', null, x.name), h('em', null, euro(x.amount)),
    h('small', null, `#${x.num}, cartella ${x.code}`)))));

const infoButton = (onclick) => h('button.info', { onclick, 'aria-label': 'Regole della partita' }, h('span', null, '!'));

/** Le regole di questa partita, uguali per giocatori e master. */
function rulesSheet({ price, sold, active, share, amounts }) {
  const sum = share.reduce((s, v, i) => s + (active[i] ? v : 0), 0);
  const last = active.lastIndexOf(true);
  const pct = (i) => (sum ? (share[i] / sum) * 100 : i === last ? 100 : 0).toLocaleString('it-IT', { maximumFractionDigits: 1 });
  const off = PRIZES.filter((_, i) => !active[i]);
  sheet(h('h1', null, 'Regole'),
    h('div.facts', null,
      h('div', null, h('b', null, euro(price)), 'a cartella'),
      h('div', null, h('b', null, String(sold)), 'in gioco'),
      h('div', null, h('b', null, euro(price * sold)), 'montepremi')),
    h('ul.split', null, PRIZES.map((t, i) => active[i] && h('li', null, h('b', null, t), h('span', null, `${pct(i)}%`), h('em', null, euro(amounts[i]))))),
    h('ul.law', null,
      off.length > 0 && h('li', null, `In questa partita non si gioca: ${off.join(', ').toLowerCase()}.`),
      h('li', null, 'Ogni premio esce una volta sola. Vince chi lo completa per primo su una riga.'),
      active.slice(0, 4).some(Boolean) && h('li', null, `Una riga paga una volta sola. ${active[4] ? 'Poi vale solo per la tombola, cioè tutti i 15 numeri.' : 'Dopo aver vinto non vale più.'}`),
      h('li', null, 'Se più persone vincono con lo stesso numero, il premio si divide.'),
      active[4] && h('li', null, 'Un premio rimasto senza vincitore si aggiunge alla tombola.')),
    h('button.plain', { onclick: closeSheet }, 'Chiudi'));
}

/** Tabella dei numeri usciti: si chiude toccando ovunque, si aggiorna se arriva un numero. */
function outBoard(drawn) {
  closeSheet();
  const veil = h('div.veil.mid', { onclick: closeSheet }, h('div.pop', { role: 'dialog', 'aria-label': 'Numeri usciti' }));
  document.body.append(veil);
  refreshOut(drawn);
}
function refreshOut(drawn) {
  $('.pop')?.replaceChildren(h('b', null, drawn.length === 1 ? '1 numero uscito' : `${drawn.length} numeri usciti`), boardView(drawn));
}

function sheet(...kids) {
  closeSheet();
  const veil = h('div.veil', { onclick: (e) => { if (e.target === veil) closeSheet(); } }, h('div.sheet', { role: 'dialog' }, kids));
  document.body.append(veil);
  return veil;
}
function closeSheet() { document.querySelectorAll('.veil').forEach((v) => v.remove()); }

let toastTimer;
function toast(text, bad) {
  document.querySelector('.toast')?.remove();
  const t = h('div.toast', { cls: bad ? 'bad' : '', role: 'status' }, text);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), bad ? 4000 : 2200);
}

if (!CSS.supports('height', '100dvh')) {
  const fit = () => document.documentElement.style.setProperty('--h', innerHeight + 'px');
  addEventListener('resize', fit);
  fit();
}

/** Connessione che si riapre da sola, anche quando il telefono torna dallo standby. */
function connect({ open, message, alive }) {
  let ws, wait = 400, retry, lost, probe;
  const start = () => {
    clearTimeout(retry);
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws?v=' + BUILD);
    const me = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { wait = 400; clearTimeout(lost); lost = 0; $('.off')?.remove(); open(ws); };
    ws.onmessage = (e) => { clearTimeout(probe); probe = 0; message(e.data); };
    ws.onclose = (e) => {
      if (me !== ws) return;
      // Il sito e' stato aggiornato: ricarica, una volta sola per versione.
      if (e.code === 4000 && e.reason) try {
        if (sessionStorage.getItem('build') !== e.reason) { sessionStorage.setItem('build', e.reason); return location.reload(); }
      } catch {}
      lost ||= setTimeout(() => { if (!$('.off')) document.body.append(h('div.off', { role: 'status' }, 'Connessione persa, mi ricollego')); }, 1500);
      // Attesa con un po' di caso: se cade il server non tornano tutti insieme.
      retry = setTimeout(start, wait + Math.random() * wait);
      wait = Math.min(5000, wait * 1.7);
    };
  };
  const restart = () => { const old = ws; ws = null; try { old.close(); } catch {} wait = 400; start(); };
  const wake = () => {
    if (document.hidden) return;
    if (ws.readyState > 1) return restart();
    if (ws.readyState === 1 && alive && !probe) { alive(ws); probe = setTimeout(() => { probe = 0; restart(); }, 2500); }
  };
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  addEventListener('pageshow', (e) => e.persisted && wake());
  start();
  return { send: (d) => ws?.readyState === 1 && (ws.send(d), true) };
}

// Schermo acceso durante la partita.
let lock;
async function stayAwake() {
  if (document.hidden || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', stayAwake);
document.addEventListener('click', stayAwake);
