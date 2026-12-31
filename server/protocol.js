// Codifica dei messaggi letti da public/proto.js.
import { OP } from '../public/proto.js';

const int = (v) => { const o = []; do { o.push((v % 128) | (v > 127 ? 128 : 0)); v = Math.floor(v / 128); } while (v); return o; };
const code = (c) => [c >> 8, c & 255];
const text = (s) => { const b = Buffer.from(s); return [b.length, ...b]; };
const win = (w) => {
  const list = w.winners.slice(0, 200);
  return [w.prize, list.length, ...list.flatMap((x) => [...code(x.code), x.row, ...int(x.amount), ...code(x.num), ...text(x.name)])];
};
const totals = (g) => [
  g.config.active.reduce((m, on, i) => m | (on << i), 0),
  ...int(g.sold), ...int(g.config.price), ...g.config.share, ...g.amounts().flatMap(int),
];

export const encode = {
  number: (n) => Buffer.from([n]),
  pong: () => Buffer.from([OP.PONG]),
  gone: () => Buffer.from([OP.GONE]),
  you: (p) => Buffer.concat([Buffer.from([OP.YOU]), Buffer.from(p.token, 'hex'), Buffer.from(code(p.num)), Buffer.from(p.id + p.name)]),
  state: (g) => Buffer.from([OP.STATE, g.phase, ...int(g.gid), ...totals(g), g.drawn.length, ...g.drawn, g.wins.length, ...g.wins.flatMap(win)]),
  cards: (p) => Buffer.from([OP.CARDS, ...p.cards.flatMap((c) => [...code(c.code), ...c.n])]),
  win: (w) => Buffer.from([OP.WIN, ...win(w)]),
  phase: (g) => Buffer.from([OP.PHASE, g.phase]),
  totals: (g) => Buffer.from([OP.TOTALS, ...totals(g)]),
};
