import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSeries } from '../server/cards.js';
import { Game, PAUSED, ENDED, RUNNING, LOBBY } from '../server/game.js';

const col = (n) => (n === 90 ? 8 : Math.floor(n / 10));

test('ogni serie ha 6 cartelle valide che coprono 1-90', () => {
  for (let k = 0; k < 3000; k++) {
    const s = makeSeries();
    assert.equal(s.length, 6);
    assert.deepEqual(s.flat().sort((a, b) => a - b), Array.from({ length: 90 }, (_, i) => i + 1));
    for (const c of s) {
      assert.equal(c.length, 15);
      const perCol = Array(9).fill(0), last = Array(9).fill(0);
      for (let r = 0; r < 3; r++) {
        const row = c.slice(r * 5, r * 5 + 5);
        assert.equal(new Set(row.map(col)).size, 5, 'una sola casella per colonna in ogni riga');
        assert.deepEqual(row, [...row].sort((a, b) => a - b));
        for (const n of row) { perCol[col(n)]++; assert.ok(n > last[col(n)]); last[col(n)] = n; }
      }
      assert.ok(perCol.every((x) => x >= 1 && x <= 3));
    }
  }
});

test('le costanti delle disposizioni sono esatte (conteggio completo)', () => {
  const subsets = { 1: [[0], [1], [2]], 2: [[0, 1], [0, 2], [1, 2]], 3: [[0, 1, 2]] };
  const count = (cols, s = [0, 0, 0]) => {
    if (!cols.length) return s.every((x) => x === 5) ? 1 : 0;
    return subsets[cols[0]].reduce((t, sub) => {
      const n = [...s]; sub.forEach((r) => n[r]++);
      return t + count(cols.slice(1), n);
    }, 0);
  };
  const mk = (b) => [...Array(b).fill(3), ...Array(6 - 2 * b).fill(2), ...Array(3 + b).fill(1)];
  assert.deepEqual([0, 1, 2, 3].map((b) => count(mk(b))), [1710, 639, 240, 90]);
});

test('estrazione uniforme (chi quadro sul primo numero)', () => {
  const N = 90000, f = Array(91).fill(0);
  const g = new Game(); g.addPlayer('x'); g.setCards([...g.players.keys()][0], 1);
  for (let i = 0; i < N; i++) { g.drawn = []; g.rebuild(); g.phase = RUNNING; f[g.draw().n]++; }
  const chi = f.slice(1).reduce((s, x) => s + (x - N / 90) ** 2 / (N / 90), 0);
  assert.ok(chi < 160, `chi2=${chi}`); // 89 gradi di liberta', p < 0.00001
});

function setup(rows, cfg = {}) {
  const g = new Game();
  Object.assign(g.config, cfg);
  rows.forEach((n, i) => {
    const p = g.addPlayer('P' + i);
    p.cards = [{ code: 1000 + i, n }];
  });
  g.rebuild(); g.start();
  return g;
}
const A = [1, 11, 21, 31, 41, 2, 12, 22, 51, 61, 3, 13, 71, 81, 90];
const B = [4, 14, 24, 34, 44, 5, 15, 25, 55, 65, 6, 16, 75, 85, 89];
const play = (g, ...ns) => ns.map((n) => { g.resume(); return g.draw(n); }).at(-1);

test('la riga che fa ambo non puo fare terno, le altre si', () => {
  const g = setup([A, B]);
  assert.equal(play(g, 1, 11).win[0].prize, 0);
  assert.equal(g.phase, PAUSED);
  assert.throws(() => g.draw(21), /pausa/);
  assert.equal(play(g, 21).win.length, 0, 'terno sulla stessa riga non vale');
  assert.equal(play(g, 31).win.length, 0);
  assert.equal(play(g, 41).win.length, 0, 'e nemmeno cinquina');
  const w = play(g, 4, 14, 24).win;
  assert.deepEqual([w[0].prize, w[0].winners[0].name, w[0].winners[0].row], [1, 'P1', 0]);
});

test('parimerito divide il premio e la tombola prende i premi non assegnati', () => {
  const g = setup([A, [...A]], { price: 55 });
  const w = play(g, 1, 11).win[0];
  assert.equal(w.winners.length, 2);
  assert.equal(w.winners[0].amount + w.winners[1].amount, g.amounts()[0]);
  play(g, ...A.filter((n) => n !== 1 && n !== 11));
  assert.ok(g.over);
  assert.throws(() => g.resume(), /termina/);
  g.end();
  assert.equal(g.phase, ENDED);
  const paid = g.wins.flatMap((x) => x.winners).reduce((s, x) => s + x.amount, 0);
  assert.equal(paid, 110, 'il totale pagato e il montepremi');
  assert.ok(!g.wins.some((x) => x.prize === 3), 'nessuna riga libera per la cinquina');
});

test('i premi spenti non escono e la loro quota passa agli altri', () => {
  const g = setup([A], { active: [false, false, false, true, true] });
  assert.equal(play(g, 1, 11, 21, 31).win.length, 0);
  assert.equal(play(g, 41).win[0].prize, 3);
  const a = g.amounts();
  assert.deepEqual(a.slice(0, 3), [0, 0, 0]);
  assert.equal(a[3] + a[4], 50);
});

test('annulla ricalcola le vincite, il salvataggio le conserva', () => {
  const g = setup([A, B]);
  play(g, 1, 11);
  const again = new Game(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(again.wins, g.wins);
  g.undo();
  assert.equal(g.wins.length, 0);
  assert.equal(g.phase, RUNNING);
  assert.equal(play(g, 21).win[0].prize, 0);
});

test('nuova partita: stesse quantita ma cartelle e codici nuovi', () => {
  const g = new Game();
  const p = g.addPlayer('  Marco\n '); g.setCards(p.id, 5);
  assert.equal(p.name, 'Marco');
  assert.equal(new Set(p.cards.flatMap((c) => c.n)).size, 75, 'stessa serie: nessun numero ripetuto');
  const old = JSON.stringify(p.cards);
  g.start(); assert.throws(() => g.setCards(p.id, 6));
  g.newGame(true);
  assert.equal(g.phase, LOBBY);
  assert.equal(p.cards.length, 5);
  assert.notEqual(JSON.stringify(p.cards), old);
  g.newGame(false);
  assert.equal(p.cards.length, 0);
});

test('valori predefiniti: ogni premio vale piu del precedente e il reset li riporta', () => {
  const g = new Game(); g.setCards(g.addPlayer('x').id, 10);
  assert.ok(g.standard);
  assert.deepEqual(g.amounts(), [50, 75, 100, 125, 150]);
  g.configure({ price: 100, active: [false, true, true, true, true], share: [0, 5, 5, 5, 85], mode: 0, secs: 9 });
  assert.ok(!g.standard);
  g.resetRules();
  assert.ok(g.standard);
  assert.deepEqual([g.config.mode, g.config.secs], [0, 9], 'il tipo di estrazione non cambia');
  g.start();
  assert.throws(() => g.resetRules(), /prima di iniziare/);
});

test('un salvataggio vecchio prende le nuove quote, quelle scelte a mano restano', () => {
  const save = (share, v) => { const s = JSON.parse(JSON.stringify(new Game())); s.config.share = share; s.v = v; return new Game(s).config.share; };
  assert.deepEqual(save([10, 15, 20, 20, 35]), [10, 15, 20, 25, 30]);
  assert.deepEqual(save([5, 15, 20, 20, 40]), [5, 15, 20, 20, 40]);
  assert.deepEqual(save([10, 15, 20, 20, 35], 1), [10, 15, 20, 20, 35]);
});

test('ogni persona ha un codice suo di 4 cifre, diverso da ogni cartella', () => {
  const g = new Game();
  const ps = Array.from({ length: 300 }, () => g.addPlayer('K'));
  ps.forEach((p, i) => g.setCards(p.id, i % 5));
  g.newGame(true);
  const all = ps.flatMap((p) => [p.num, ...p.cards.map((c) => c.code)]);
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.every((c) => c >= 1000 && c <= 9999));
});

test('il codice resta dopo un riavvio e i giocatori gia salvati ne ricevono uno', () => {
  const g = new Game(), a = g.addPlayer('A'), b = g.addPlayer('B');
  const s = JSON.parse(JSON.stringify(g));
  delete s.players[1].num;
  const h = new Game(s);
  assert.equal(h.players.get(a.id).num, a.num);
  const n = h.players.get(b.id).num;
  assert.ok(n >= 1000 && n <= 9999 && n !== a.num);
});
