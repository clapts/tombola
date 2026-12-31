// Generazione delle cartelle.
//
// Come nelle tombole stampate, le cartelle nascono a serie di 6: ogni serie usa
// tutti i numeri da 1 a 90 una volta sola. Ogni cartella ha 3 righe da 5 numeri
// e in ognuna delle 9 colonne (1-9, 10-19, ... 80-90) da 1 a 3 numeri.
//
// Fra tutte le serie valide ne viene scelta una con probabilita' uniforme:
//   1. quanti numeri per colonna in ogni cartella: programmazione dinamica
//   2. in quali righe: estrazione con rifiuto
//   3. quali numeri: mescolata di Fisher-Yates
// La casualita' viene da crypto.randomInt (CSPRNG, senza distorsione da modulo).
import { randomInt } from 'node:crypto';

const COLS = [9, 10, 10, 10, 10, 10, 10, 10, 11];
const EXTRA = COLS.map((n) => n - 6); // un numero per cartella e' fisso, questi sono gli altri

// Disposizioni valide delle righe, per numero di colonne piene (da 3) in una cartella.
// LAYOUTS e' quasi geometrica, quindi R fa da peso approssimato e la correzione
// esatta e' un rifiuto che scatta di rado.
const LAYOUTS = [1710, 639, 240, 90];
const R = 0.375;
const WEIGHT = [1, 1 / 2, R / 6];

const uniform = () => randomInt(0, 2 ** 47) / 2 ** 47;

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const SPLITS = {};
for (const total of new Set(EXTRA)) {
  const out = [];
  const walk = (v, left) => {
    if (v.length === 6) return left === 0 && out.push(v);
    for (let e = 0; e <= Math.min(2, left); e++) walk([...v, e], left - e);
  };
  walk([], total);
  SPLITS[total] = out.map((v) => ({ v, w: v.reduce((p, e) => p * WEIGHT[e], 1) }));
}

const memo = new Map();
function ways(col, rem) {
  if (col === 9) return rem.every((r) => r === 0) ? 1 : 0;
  const key = col + ':' + [...rem].sort().join('');
  let t = memo.get(key);
  if (t === undefined) {
    t = 0;
    for (const { v, w } of SPLITS[EXTRA[col]]) {
      const next = rem.map((r, i) => r - v[i]);
      if (next.every((r) => r >= 0)) t += w * ways(col + 1, next);
    }
    memo.set(key, t);
  }
  return t;
}

function columnCounts() {
  for (;;) {
    let rem = [6, 6, 6, 6, 6, 6];
    const counts = rem.map(() => []);
    for (let col = 0; col < 9; col++) {
      let x = uniform() * ways(col, rem);
      let pick = null;
      for (const { v, w } of SPLITS[EXTRA[col]]) {
        const next = rem.map((r, i) => r - v[i]);
        if (next.some((r) => r < 0)) continue;
        const p = w * ways(col + 1, next);
        if (p === 0) continue;
        pick = { v, next };
        if ((x -= p) < 0) break;
      }
      pick.v.forEach((e, i) => counts[i].push(e + 1));
      rem = pick.next;
    }
    const keep = counts.reduce((p, c) => {
      const full = c.filter((n) => n === 3).length;
      return p * (LAYOUTS[full] / (LAYOUTS[0] * R ** full));
    }, 1);
    if (uniform() < keep) return counts;
  }
}

function rowsFor(counts) {
  for (;;) {
    const sum = [0, 0, 0];
    const cols = counts.map((c) => {
      const rows = shuffle([0, 1, 2]).slice(0, c).sort();
      rows.forEach((r) => sum[r]++);
      return rows;
    });
    if (sum.every((s) => s === 5)) return cols;
  }
}

/** Sei cartelle, ognuna un array di 15 numeri: 5 per riga, in ordine crescente. */
export function makeSeries() {
  const counts = columnCounts();
  const decks = COLS.map((size, c) =>
    shuffle(Array.from({ length: size }, (_, i) => (c === 0 ? i + 1 : c * 10 + i))));
  return counts.map((perCol) => {
    const rows = [[], [], []];
    rowsFor(perCol).forEach((rs, c) => {
      const nums = decks[c].splice(0, rs.length).sort((a, b) => a - b);
      rs.forEach((r, i) => rows[r].push(nums[i]));
    });
    return rows.flat();
  });
}
