import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Game, GameError, cleanName, AUTO, LOBBY, RUNNING } from './game.js';
import { encode } from './protocol.js';
import { Store } from './store.js';
import { BUILD, handler } from './web.js';

const PORT = Number(process.env.PORT) || 3000;
const CODE = (process.env.MASTER_CODE || '').trim();
const store = new Store(process.env.DATA_DIR || './data');
const game = new Game(store.load());
store.save(game); // i codici assegnati al caricamento vanno fissati subito

const phones = new Map(); // id giocatore -> Set di connessioni (puo' avere piu' schede aperte)
const masters = new Set();

// --- invio ---

const send = (ws, data) => {
  if (ws.readyState !== 1) return;
  // Un telefono bloccato non deve riempire la memoria: ricollegandosi riceve lo stato intero.
  if (ws.bufferedAmount > 65536) return ws.terminate();
  ws.send(data);
};
const toPlayer = (id, data) => phones.get(id)?.forEach((ws) => send(ws, data));
const toPhones = (data) => { for (const set of phones.values()) for (const ws of set) send(ws, data); };
const toMasters = (obj) => {
  if (!masters.size) return;
  const s = JSON.stringify(obj);
  for (const ws of masters) send(ws, s);
};

const row = (p) => [p.id, p.name, p.cards.length, phones.has(p.id) ? 1 : 0, p.num];
const summary = () => ({
  gid: game.gid, phase: game.phase, over: game.over, config: game.config, standard: game.standard,
  sold: game.sold, amounts: game.amounts(), drawn: game.drawn, wins: game.wins, saved: store.ok,
});
const pushGame = () => toMasters({ t: 'g', g: summary() });
const pushPlayer = (p) => toMasters({ t: 'p', p: row(p) });
const pushAll = (ws) => send(ws, JSON.stringify({ t: 'all', g: summary(), p: [...game.players.values()].map(row) }));

// Durante la vendita i totali cambiano a ogni scansione: ai telefoni un solo avviso al secondo.
let totalsTimer = null;
const pushTotals = () => { totalsTimer ??= setTimeout(() => { totalsTimer = null; if (game.phase === LOBBY) toPhones(encode.totals(game)); }, 1000); };

// --- estrazione automatica ---

let timer = null;
function schedule() {
  clearTimeout(timer);
  timer = null;
  if (game.phase === RUNNING && game.config.mode === AUTO)
    timer = setTimeout(() => { drawNumber(); schedule(); }, game.config.secs * 1000);
}

function drawNumber(n) {
  const r = game.draw(n);
  toPhones(encode.number(r.n));
  r.win.forEach((w) => toPhones(encode.win(w)));
  // Senza vincite anche ai master basta il byte del numero.
  if (r.win.length || game.over) pushGame();
  else for (const ws of masters) send(ws, encode.number(r.n));
  store.save(game);
}

// --- comandi del master ---

const sameCode = (a) => {
  const h = (s) => createHash('sha256').update(String(s)).digest();
  return CODE !== '' && timingSafeEqual(h(a), h(CODE));
};

const commands = {
  cards({ id, n, was }) {
    const p = game.players.get(id);
    if (p && p.cards.length !== was) {
      pushPlayer(p);
      throw new GameError(`L'altro master ha appena dato ${p.cards.length} cartelle a ${p.name}`);
    }
    game.setCards(id, n);
    toPlayer(id, encode.cards(p));
    pushPlayer(p);
    pushTotals();
    toMasters({ t: 'pot', sold: game.sold, amounts: game.amounts() });
  },
  config(m) { game.configure(m); pushTotals(); pushGame(); },
  defaults() { game.resetRules(); pushTotals(); pushGame(); },
  start() { game.start(); toPhones(encode.state(game)); pushGame(); },
  // "i" e' quanti numeri vedeva chi ha premuto: un doppio tocco, o due master insieme, valgono uno.
  draw({ i }) { if (i === game.drawn.length) drawNumber(); },
  number({ i, n }) { if (i === game.drawn.length) drawNumber(n); },
  undo({ i }) { if (i === game.drawn.length) { game.undo(); toPhones(encode.state(game)); pushGame(); } },
  pause() { game.pause(); toPhones(encode.phase(game)); pushGame(); },
  resume() { game.resume(); toPhones(encode.phase(game)); pushGame(); },
  end() { game.end(); toPhones(encode.phase(game)); pushGame(); },
  again({ gid, keep }) {
    if (gid !== game.gid) return;
    game.newGame(!!keep);
    toPhones(encode.state(game));
    for (const p of game.players.values()) toPlayer(p.id, encode.cards(p));
    masters.forEach(pushAll);
  },
  remove({ id }) {
    game.removePlayer(id);
    toPlayer(id, encode.gone());
    phones.delete(id);
    toMasters({ t: 'x', id });
    pushGame();
    pushTotals();
  },
};

function onMaster(ws, raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m !== 'object') return;
  if (!masters.has(ws)) {
    if (m.a !== 'login') return;
    if (!CODE) return send(ws, '{"t":"no","e":"Sul server manca la variabile MASTER_CODE"}');
    if (sameCode(m.code)) { masters.add(ws); return pushAll(ws); }
    // Risposta lenta e pochi tentativi per connessione: provare a caso non conviene.
    ws.tries = (ws.tries || 0) + 1;
    return void setTimeout(() => { send(ws, '{"t":"no","e":"Codice sbagliato"}'); if (ws.tries >= 5) ws.close(); }, 1000);
  }
  if (m.a === 'ping') return send(ws, '{}');
  if (!Object.hasOwn(commands, m.a)) return;
  try {
    commands[m.a](m);
    if (m.a !== 'draw' && m.a !== 'number') store.save(game);
    if (m.a !== 'cards' && m.a !== 'remove') schedule();
  } catch (e) {
    if (!(e instanceof GameError)) console.error(e);
    send(ws, JSON.stringify({ t: 'e', e: e instanceof GameError ? e.message : 'Errore del server' }));
  }
}

// --- giocatori: [1,nome] entra, [2,token] ritorna, [3,nome] cambia nome, [4] ci sei? ---

function attach(ws, p) {
  ws.player = p;
  const first = !phones.has(p.id);
  if (first) phones.set(p.id, new Set());
  phones.get(p.id).add(ws);
  send(ws, encode.you(p));
  send(ws, encode.state(game));
  send(ws, encode.cards(p));
  if (first) pushPlayer(p);
}

function onPlayer(ws, raw) {
  const op = raw[0], rest = raw.subarray(1);
  try {
    if (op === 4) return send(ws, encode.pong());
    if (op === 1 && !ws.player) { attach(ws, game.addPlayer(rest.toString())); return store.save(game); }
    if (op === 2 && !ws.player) {
      const p = game.byToken.get(rest.toString('hex'));
      return p ? attach(ws, p) : send(ws, encode.gone());
    }
    if (op === 3 && ws.player && game.players.has(ws.player.id)) {
      const name = cleanName(rest.toString());
      if (!name) return;
      ws.player.name = name;
      toPlayer(ws.player.id, encode.you(ws.player));
      pushPlayer(ws.player);
      store.save(game);
    }
  } catch (e) {
    if (!(e instanceof GameError)) console.error(e);
  }
}

// --- rete ---

const http = createServer(handler((id) => game.players.has(id), () => ({
  ok: true, giocatori: game.players.size, collegati: phones.size, salvataggio: store.ok,
})));
const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 2048, perMessageDeflate: false });

wss.on('connection', (ws, req) => {
  // Pagina di una versione precedente: si chiude con 4000 e la pagina si ricarica da sola.
  const v = new URLSearchParams(req.url.split('?')[1]).get('v');
  if (v !== BUILD && v !== 'demo') return ws.close(4000, BUILD);
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  // Il master parla in testo (JSON), i telefoni in binario.
  ws.on('message', (raw, binary) => (binary ? onPlayer(ws, raw) : onMaster(ws, raw)));
  ws.on('close', () => {
    masters.delete(ws);
    const p = ws.player, set = p && phones.get(p.id);
    if (!set?.delete(ws) || set.size) return;
    phones.delete(p.id);
    if (game.players.has(p.id)) pushPlayer(p);
  });
});

// Tiene viva la connessione attraverso il proxy e chiude i telefoni spariti.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 30000).unref();

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
  store.flush(game);
  for (const ws of wss.clients) ws.close(1012);
  setTimeout(() => process.exit(0), 200);
});

http.listen(PORT, () => {
  console.log(`Tombola su http://localhost:${PORT} (master: /master)`);
  if (!CODE) console.warn('MASTER_CODE non impostato: nessuno puo\' entrare come master');
});
