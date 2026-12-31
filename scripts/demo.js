// Festa finta: ~30 giocatori veri dal punto di vista del server, due master che
// danno le cartelle in parallelo e una partita intera. Ogni telefono controlla
// da solo le proprie vincite e le confronta con quelle annunciate dal server.
//
//   npm run demo                      partita completa in locale, misura i pacchetti
//   npm run demo -- --resta           solo i giocatori: la partita la conduci tu da /master
//   npm run demo -- --giocatori 300   prova di carico
//   npm run demo -- --url https://tombola.ddone.it
import WebSocket from 'ws';
import { parseArgs } from 'node:util';
import { OP, decode } from '../public/proto.js';

const { values: a } = parseArgs({ options: {
  url: { type: 'string', default: `http://localhost:${process.env.PORT || 3000}` },
  codice: { type: 'string', default: process.env.MASTER_CODE || '' },
  giocatori: { type: 'string', default: '30' },
  pausa: { type: 'string', default: '15' },
  resta: { type: 'boolean', default: false },
} });
const N = Number(a.giocatori), wsUrl = a.url.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws?v=demo';
const NAMES = 'Giulia Marco Sofia Luca Chiara Matteo Nonna Pina Francesca Davide Elena Paolo Martina Simone Zio Gino Alice Andrea Sara Lorenzo Valentina Federico Anna Stefano Laura Riccardo Marta Nicola Silvia Tommaso Irene Pietro'
  .replace('Nonna Pina', 'Nonna_Pina').replace('Zio Gino', 'Zio_Gino').split(' ').map((n) => n.replace('_', ' '));
const PRIZES = ['Ambo', 'Terno', 'Quaterna', 'Cinquina', 'Tombola'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 20000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('Tempo scaduto: ' + what); await sleep(3); } };

// Su 30: 18 con una cartella, 8 con due, 3 con tre e uno con cinque.
const wants = Array.from({ length: N }, (_, i) => { const k = i % 30; return k === 29 ? 5 : k >= 26 ? 3 : k >= 18 ? 2 : 1; });

class Phone {
  constructor(i) {
    this.name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (Math.floor(i / NAMES.length) + 1) : '');
    this.cards = []; this.drawn = []; this.wins = []; this.frames = {}; this.at = 0;
    this.ws = new WebSocket(wsUrl, { perMessageDeflate: false });
    this.ws.binaryType = 'arraybuffer';
    this.ws.on('open', () => { this.base = this.ws._socket.bytesRead; this.ws.send(new Uint8Array([1, ...Buffer.from(this.name)])); });
    this.ws.on('error', (e) => { console.error(`${this.name}: ${e.message}`); process.exit(1); });
    this.ws.on('message', (d) => {
      const m = decode(d), k = m.op || 'numero';
      (this.frames[k] ??= []).push(d.byteLength);
      if (m.op === 0) { this.drawn.push(m.n); this.at = performance.now(); }
      if (m.op === OP.YOU) this.id = m.id;
      if (m.op === OP.STATE) Object.assign(this, { drawn: m.drawn, wins: m.wins, phase: m.phase });
      if (m.op === OP.CARDS) this.cards = m.cards;
      if (m.op === OP.WIN) this.wins.push(m);
      if (m.op === OP.PHASE) this.phase = m.phase;
    });
  }
  get read() { return this.ws._socket.bytesRead - this.base; }
}

function master() {
  const ws = new WebSocket(wsUrl), m = { ws, people: new Map(), errors: [] };
  m.cmd = (x, more) => ws.send(JSON.stringify({ a: x, ...more }));
  ws.on('open', () => m.cmd('login', { code: a.codice }));
  ws.on('message', (d, bin) => {
    if (bin) return m.g.drawn.push(d[0]);
    const x = JSON.parse(d);
    if (x.t === 'no') { console.error(`Master rifiutato: ${x.e}`); process.exit(1); }
    if (x.t === 'e') m.errors.push(x.e);
    if (x.g) m.g = x.g;
    if (x.t === 'all') m.people = new Map(x.p.map((p) => [p[0], p]));
    if (x.t === 'p') m.people.set(x.p[0], x.p);
  });
  return m;
}

/** Vincitori ricalcolati da zero, senza usare il codice del server. */
function referee(cards, drawn, active) {
  const seen = new Set(), burnt = new Set(), wins = [], done = new Set();
  for (const n of drawn) {
    seen.add(n);
    for (let p = 0; p < 4; p++) {
      if (!active[p] || done.has(p)) continue;
      const w = [];
      for (const c of cards) for (let r = 0; r < 3; r++) {
        const row = c.n.slice(r * 5, r * 5 + 5);
        if (!burnt.has(`${c.code}/${r}`) && row.filter((x) => seen.has(x)).length === p + 2) w.push(`${c.code}/${r}`);
      }
      if (w.length) { done.add(p); w.forEach((x) => burnt.add(x)); wins.push(`${p}:${w.sort()}`); }
    }
    const t = cards.filter((c) => c.n.every((x) => seen.has(x)));
    if (active[4] && t.length) { wins.push(`4:${t.map((c) => `${c.code}/3`).sort()}`); break; }
  }
  return wins;
}

const phones = [];
for (let i = 0; i < N; i++) { phones.push(new Phone(i)); if (i % 25 === 24) await sleep(20); }
await until(() => phones.every((p) => p.id), 'ingresso dei giocatori');
const [m1, m2] = [master(), master()];
await until(() => m1.g && m2.g && phones.every((p) => m1.people.has(p.id)), 'ingresso dei master');
console.log(`${N} giocatori collegati a ${a.url}`);
if (m1.g.phase !== 0) { console.error('C\'e\' gia\' una partita in corso: terminala e premi Nuova partita.'); process.exit(1); }

phones.forEach((p, i) => (i % 2 ? m1 : m2).cmd('cards', { id: p.id, n: wants[i], was: 0 }));
await until(() => phones.every((p, i) => p.cards.length === wants[i]), 'consegna delle cartelle');
await sleep(1200);
const mix = Object.entries(Object.groupBy(wants, (n) => n)).map(([n, l]) => `${l.length} con ${n}`).join(', ');
console.log(`Cartelle: ${wants.reduce((x, y) => x + y)} (${mix}), date da due master in parallelo`);

if (a.resta) {
  console.log(`I giocatori restano collegati. Conduci da ${a.url}/master, Ctrl+C per finire.`);
} else {
  const g0 = m1.g, before = phones.map((p) => p.read), cpu = process.cpuUsage(), delays = [];
  m1.cmd('config', { mode: 1 });
  m1.cmd('start');
  await until(() => m1.g.phase === 1, 'inizio');
  while (!m1.g.over) {
    const i = m1.g.drawn.length, t = performance.now();
    m1.cmd('draw', { i }); m2.cmd('draw', { i }); // i due master premono insieme: deve uscire un numero solo
    await until(() => phones.every((p) => p.drawn.length === i + 1) && m1.g.drawn.length === i + 1 && m2.g.drawn.length === i + 1, `numero ${i + 1}`);
    delays.push(Math.max(...phones.map((p) => p.at)) - t);
    await sleep(Number(a.pausa));
    if (m1.g.over) break;
    if (m1.g.phase === 2) { m1.cmd('resume'); await until(() => m1.g.phase === 1, 'ripresa'); }
  }
  m1.cmd('end');
  await until(() => phones.every((p) => p.phase === 3), 'fine');

  const all = [...m1.people.keys()].length === N ? phones.flatMap((p) => p.cards) : null;
  const told = m1.g.wins.map((w) => `${w.prize}:${w.winners.map((x) => `${x.code}/${x.row}`).sort()}`);
  if (all) {
    const mine = referee(all, m1.g.drawn, m1.g.config.active);
    if (JSON.stringify(mine) !== JSON.stringify(told)) { console.error('VINCITE DIVERSE', mine, told); process.exit(1); }
  }
  const same = phones.every((p) => JSON.stringify(p.drawn) === JSON.stringify(m1.g.drawn) && p.wins.length === told.length);
  if (!same) { console.error('Un telefono ha perso dei messaggi'); process.exit(1); }
  const paid = m1.g.wins.flatMap((w) => w.winners).reduce((s, x) => s + x.amount, 0);

  console.log(`\nPartita finita in ${m1.g.drawn.length} numeri`);
  for (const w of m1.g.wins) for (const x of w.winners) console.log(`  ${PRIZES[w.prize].padEnd(9)} ${x.name.padEnd(14)} cartella ${x.code}  ${(x.amount / 100).toFixed(2)} euro`);
  console.log(`  Totale premi ${(paid / 100).toFixed(2)} su montepremi ${((m1.g.sold * m1.g.config.price) / 100).toFixed(2)}`);
  console.log(all ? '  Vincite ricalcolate da un arbitro indipendente: uguali' : '  Arbitro saltato: ci sono anche altri giocatori');

  const label = { numero: 'numero estratto', 101: 'identita', 103: 'stato completo', 104: 'cartelle', 105: 'vincita', 106: 'pausa/ripresa', 107: 'totali vendita' };
  const sum = {};
  for (const p of phones) for (const [k, l] of Object.entries(p.frames)) (sum[k] ??= []).push(...l);
  console.log('\nByte di contenuto per messaggio (min / medio / max)');
  for (const [k, l] of Object.entries(sum)) console.log(`  ${(label[k] || k).padEnd(16)} ${Math.min(...l)} / ${(l.reduce((x, y) => x + y) / l.length).toFixed(1)} / ${Math.max(...l)}`);
  const game = phones.map((p, i) => p.read - before[i]), tot = phones.map((p) => p.read);
  const avg = (l) => l.reduce((x, y) => x + y) / l.length;
  delays.sort((x, y) => x - y);
  console.log(`\nByte WebSocket ricevuti da un telefono: ${avg(game).toFixed(0)} per tutta la partita, ${avg(tot).toFixed(0)} con ingresso e cartelle`);
  console.log(`Tutti i telefoni insieme: ${(tot.reduce((x, y) => x + y) / 1024).toFixed(1)} KB`);
  console.log(`Dal tocco del master all'ultimo telefono: mediana ${delays[delays.length >> 1].toFixed(1)} ms, massimo ${delays.at(-1).toFixed(1)} ms`);
  phones.forEach((p) => m1.cmd('remove', { id: p.id }));
  await sleep(100);
  m1.cmd('again', { gid: g0.gid, keep: false });
  await sleep(500);
  process.exit(0);
}
