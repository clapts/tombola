// Regole e stato della partita. Nessun I/O: il server la usa e poi avvisa i telefoni.
import { randomInt, randomBytes } from 'node:crypto';
import { makeSeries, shuffle } from './cards.js';

export const PRIZES = ['Ambo', 'Terno', 'Quaterna', 'Cinquina', 'Tombola'];
export const LOBBY = 0, RUNNING = 1, PAUSED = 2, ENDED = 3;
export const AUTO = 0, CLICK = 1, MANUAL = 2;
export const MAX_CARDS = 12, MAX_PLAYERS = 1000, MAX_SOLD = 6000;

// Prezzo in centesimi, premi attivi e quote: ogni premio vale piu' del precedente.
const rules = () => ({ price: 50, active: [true, true, true, true, true], share: [10, 15, 20, 25, 30] });

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const err = (m) => { throw new GameError(m); };
export class GameError extends Error {}

export const cleanName = (s) =>
  [...String(s).normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, 18).join('').trim();

export class Game {
  constructor(saved) {
    this.gid = 1;
    this.phase = LOBBY;
    this.players = new Map();
    this.config = { ...rules(), mode: CLICK, secs: 6 };
    this.drawn = [];
    if (saved) {
      Object.assign(this, { gid: saved.gid, phase: saved.phase, config: saved.config, drawn: saved.drawn });
      // I salvataggi senza versione possono avere le vecchie quote predefinite.
      if (!saved.v && this.phase === LOBBY && String(this.config.share) === '10,15,20,20,35') this.config.share = rules().share;
      for (const p of saved.players) this.players.set(p.id, p);
      for (const p of saved.players) p.num ??= this.#freeCode();
    }
    this.byToken = new Map([...this.players.values()].map((p) => [p.token, p]));
    this.rebuild();
    // Dopo un riavvio la partita aspetta il master invece di ripartire da sola.
    if (this.phase === RUNNING) this.phase = PAUSED;
  }

  toJSON() {
    const { gid, phase, config, drawn } = this;
    return { v: 1, gid, phase, config, drawn, players: [...this.players.values()] };
  }

  // --- giocatori ---

  /** Codici di 4 cifre gia' presi. Persone e cartelle non ne hanno mai uno in comune. */
  #usedCodes() {
    const used = new Set();
    for (const p of this.players.values()) { used.add(p.num); for (const c of p.cards) used.add(c.code); }
    return used;
  }

  #freeCode(used = this.#usedCodes()) {
    let code;
    do code = randomInt(1000, 10000); while (used.has(code));
    used.add(code);
    return code;
  }

  addPlayer(rawName) {
    const name = cleanName(rawName) || err('Scrivi il tuo nome');
    if (this.players.size >= MAX_PLAYERS) err('Troppi giocatori collegati');
    let id;
    do id = Array.from({ length: 5 }, () => ID_CHARS[randomInt(ID_CHARS.length)]).join('');
    while (this.players.has(id));
    const p = { id, num: this.#freeCode(), token: randomBytes(16).toString('hex'), name, cards: [], spare: [] };
    this.players.set(id, p);
    this.byToken.set(p.token, p);
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id) || err('Giocatore non trovato');
    if (p.cards.length && (this.phase === RUNNING || this.phase === PAUSED))
      err('Ha cartelle in gioco: aspetta la fine della partita');
    this.players.delete(id);
    this.byToken.delete(p.token);
    this.rebuild();
    return p;
  }

  setCards(id, n) {
    if (this.phase !== LOBBY) err('La partita è già iniziata: le cartelle si danno nella prossima');
    const p = this.players.get(id) || err('Giocatore non trovato');
    if (!Number.isInteger(n) || n < 0 || n > MAX_CARDS) err(`Da 0 a ${MAX_CARDS} cartelle`);
    if (this.sold - p.cards.length + n > MAX_SOLD) err('Troppe cartelle in questa partita');
    this.#deal(p, n);
    this.rebuild();
    return p;
  }

  #deal(p, n) {
    const used = this.#usedCodes();
    p.cards.length = Math.min(p.cards.length, n);
    while (p.cards.length < n) {
      // Finche' si puo' le cartelle di una persona vengono dalla stessa serie,
      // quindi non hanno numeri in comune.
      if (!p.spare.length) p.spare = shuffle(makeSeries());
      p.cards.push({ code: this.#freeCode(used), n: p.spare.pop() });
    }
  }

  // --- montepremi ---

  get sold() {
    let n = 0;
    for (const p of this.players.values()) n += p.cards.length;
    return n;
  }

  /** Centesimi per ogni premio. Le quote dei premi spenti vanno agli altri in proporzione. */
  amounts() {
    const { active, share, price } = this.config;
    const pot = this.sold * price;
    let w = share.map((s, i) => (active[i] ? s : 0));
    const sum = w.reduce((a, b) => a + b, 0);
    const out = w.map((s) => (sum ? Math.floor((pot * s) / sum) : 0));
    out[active.lastIndexOf(true)] += pot - out.reduce((a, b) => a + b, 0);
    return out;
  }

  // --- partita ---

  configure(c) {
    const cur = this.config;
    if ([AUTO, CLICK, MANUAL].includes(c.mode)) cur.mode = c.mode;
    if (Number.isInteger(c.secs)) cur.secs = Math.min(30, Math.max(2, c.secs));
    if (!('price' in c || 'active' in c || 'share' in c)) return;
    if (this.phase !== LOBBY) err('Le regole si cambiano prima di iniziare');
    if (Number.isInteger(c.price)) cur.price = Math.min(10000, Math.max(0, c.price));
    if (Array.isArray(c.active) && c.active.length === 5) {
      if (!c.active.some(Boolean)) err('Serve almeno un premio attivo');
      cur.active = c.active.map(Boolean);
    }
    if (Array.isArray(c.share) && c.share.length === 5 && c.share.every((s) => Number.isInteger(s) && s >= 0 && s <= 100))
      cur.share = [...c.share];
  }

  /** Prezzo, premi attivi e quote sono quelli predefiniti? */
  get standard() {
    return Object.entries(rules()).every(([k, v]) => String(this.config[k]) === String(v));
  }

  resetRules() {
    if (this.phase !== LOBBY) err('Le regole si cambiano prima di iniziare');
    Object.assign(this.config, rules());
  }

  start() {
    if (this.phase !== LOBBY) err('La partita è già iniziata');
    if (!this.sold) err('Dai almeno una cartella prima di iniziare');
    this.phase = RUNNING;
  }

  pause() { if (this.phase === RUNNING) this.phase = PAUSED; }
  resume() {
    if (this.over) err('Premi usciti: termina la partita');
    if (this.phase === PAUSED) this.phase = RUNNING;
  }
  end() {
    if (this.phase === LOBBY) err('La partita non è iniziata');
    this.phase = ENDED;
  }

  /** Estrae un numero a caso, o segna quello indicato. Restituisce { n, win }. */
  draw(n) {
    if (this.phase === LOBBY) err('La partita non è iniziata');
    if (this.phase === ENDED) err('La partita è finita');
    if (this.over) err('Premi usciti: termina la partita');
    if (this.phase === PAUSED) err('Partita in pausa: premi Riprendi');
    if (n === undefined) {
      const out = new Set(this.drawn);
      const left = [];
      for (let i = 1; i <= 90; i++) if (!out.has(i)) left.push(i);
      n = left[randomInt(left.length)];
    } else {
      if (!Number.isInteger(n) || n < 1 || n > 90) err('Numero da 1 a 90');
      if (this.drawn.includes(n)) err(`Il ${n} è già uscito`);
    }
    this.drawn.push(n);
    const before = this.wins.length;
    this.#apply(n);
    const win = this.wins.length > before ? this.wins.slice(before) : [];
    if (win.length || this.over) this.phase = PAUSED;
    return { n, win };
  }

  /** Toglie l'ultimo numero (errore di inserimento) e ricalcola le vincite. */
  undo() {
    if (this.phase === LOBBY || this.phase === ENDED || !this.drawn.length) err('Nessun numero da annullare');
    this.drawn.pop();
    this.rebuild();
    this.phase = RUNNING;
  }

  newGame(keep) {
    this.gid++;
    this.phase = LOBBY;
    this.drawn = [];
    for (const p of this.players.values()) {
      const n = keep ? p.cards.length : 0;
      p.cards = [];
      p.spare = [];
      p.want = n;
    }
    for (const p of this.players.values()) { this.#deal(p, p.want); delete p.want; }
    this.rebuild();
  }

  /** Non c'e' piu' niente da vincere: resta solo da terminare la partita. */
  get over() {
    if (this.phase === LOBBY) return false;
    const { active } = this.config;
    if (this.drawn.length === 90) return true;
    if (active[4]) return this.wins.some((w) => w.prize === 4);
    return active.every((on, i) => !on || this.wins.some((w) => w.prize === i));
  }

  rebuild() {
    this.wins = [];
    this.index = Array.from({ length: 91 }, () => []);
    for (const p of this.players.values())
      for (const card of p.cards) {
        const t = { p, card, rows: [0, 0, 0], used: [false, false, false] };
        card.n.forEach((n, i) => this.index[n].push({ t, row: Math.floor(i / 5) }));
      }
    for (const n of this.drawn) this.#apply(n);
  }

  #apply(n) {
    const hit = this.index[n];
    for (const { t, row } of hit) t.rows[row]++;
    const { active } = this.config;
    const won = (i) => this.wins.some((w) => w.prize === i);

    for (let i = 0; i < 4; i++) {
      if (!active[i] || won(i)) continue;
      // Una riga che ha gia' vinto resta fuori: per lei conta solo la tombola.
      const rows = hit.filter(({ t, row }) => t.rows[row] === i + 2 && !t.used[row]);
      if (!rows.length) continue;
      for (const { t, row } of rows) t.used[row] = true;
      this.#award(i, rows, this.amounts()[i]);
    }
    if (active[4] && !won(4)) {
      const full = hit.filter(({ t }) => t.rows[0] + t.rows[1] + t.rows[2] === 15);
      if (full.length) {
        // I premi rimasti senza vincitore si sommano alla tombola.
        const a = this.amounts();
        const left = a.reduce((s, v, i) => s + (i === 4 || !won(i) ? v : 0), 0);
        this.#award(4, full.map(({ t }) => ({ t, row: 3 })), left);
      }
    }
  }

  #award(prize, rows, amount) {
    const each = Math.floor(amount / rows.length);
    let rest = amount - each * rows.length;
    this.wins.push({
      prize,
      winners: rows.map(({ t, row }) => ({
        id: t.p.id, num: t.p.num, name: t.p.name, code: t.card.code, row, card: t.card.n,
        amount: each + (rest-- > 0 ? 1 : 0),
      })),
    });
  }
}
