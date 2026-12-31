// Protocollo binario server -> telefono. Un numero estratto e' UN byte (1-90);
// i codici da 100 in su sono messaggi con un contenuto. Gli interi variabili
// sono LEB128: un byte fino a 127, due fino a 16383.
export const OP = { PONG: 100, YOU: 101, GONE: 102, STATE: 103, CARDS: 104, WIN: 105, PHASE: 106, TOTALS: 107 };

export function decode(buf) {
  const b = new Uint8Array(buf);
  let i = 1;
  const op = b[0];
  const int = () => { let v = 0, s = 1, x; do { x = b[i++]; v += (x & 127) * s; s *= 128; } while (x > 127); return v; };
  const code = () => (b[i++] << 8) | b[i++];
  const text = (n) => new TextDecoder().decode(b.subarray(i, (i += n)));
  const win = () => {
    const prize = b[i++], winners = [];
    for (let n = b[i++]; n--;) winners.push({ code: code(), row: b[i++], amount: int(), num: code(), name: text(b[i++]) });
    return { prize, winners };
  };
  const totals = () => ({ active: b[i++], sold: int(), price: int(), share: [...b.subarray(i, (i += 5))], amounts: [0, 0, 0, 0, 0].map(int) });

  if (op <= 90) return { op: 0, n: op };
  if (op === OP.YOU) {
    const token = [...b.subarray(i, (i += 16))].map((x) => x.toString(16).padStart(2, '0')).join('');
    return { op, token, num: code(), id: text(5), name: text(b.length - i) };
  }
  if (op === OP.STATE) {
    const s = { op, phase: b[i++], gid: int(), ...totals() };
    s.drawn = [...b.subarray(i + 1, (i += 1 + b[i]))];
    s.wins = [];
    for (let n = b[i++]; n--;) s.wins.push(win());
    return s;
  }
  if (op === OP.CARDS) {
    const cards = [];
    while (i < b.length) cards.push({ code: code(), n: [...b.subarray(i, (i += 15))] });
    return { op, cards };
  }
  if (op === OP.WIN) return { op, ...win() };
  if (op === OP.PHASE) return { op, phase: b[i] };
  if (op === OP.TOTALS) return { op, ...totals() };
  return { op };
}
