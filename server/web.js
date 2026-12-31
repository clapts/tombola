// File statici: ogni pagina e' un solo HTML con CSS e JS dentro, compresso
// una volta all'avvio e tenuto in memoria.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-generator';

const root = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)));
const pub = (f) => root('public/' + f).toString();
const script = (...files) => files.map(pub).join('\n').replace(/^import .*$/gm, '').replace(/^export /gm, '');

// Impronta delle pagine: un telefono con una pagina vecchia non capirebbe i messaggi nuovi.
export const BUILD = createHash('sha1')
  .update(['proto.js', 'common.js', 'player.js', 'master.js', 'common.css', 'player.css', 'master.css', 'player.html', 'master.html'].map(pub).join('\0'))
  .digest('hex').slice(0, 8);

function asset(body, type, cache, compress = true) {
  body = Buffer.from(body);
  return {
    type, cache, body,
    etag: '"' + createHash('sha1').update(body).digest('base64url').slice(0, 16) + '"',
    br: compress && brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }),
    gzip: compress && gzipSync(body, { level: 9 }),
  };
}
const page = (name, ...js) => asset(
  pub(name + '.html')
    .replace('/*css*/', () => pub('common.css') + pub(name + '.css'))
    .replace('/*js*/', () => `const BUILD = '${BUILD}';\n` + script(...js)),
  'text/html; charset=utf-8', 'no-cache');

const FOREVER = 'public, max-age=31536000, immutable';
const font = (w) => asset(root(`node_modules/@fontsource/sansita/files/sansita-latin-${w}-normal.woff2`), 'font/woff2', FOREVER, false);

const files = {
  '/': page('player', 'proto.js', 'common.js', 'player.js'),
  '/master': page('master', 'proto.js', 'common.js', 'master.js'),
  '/f/400.woff2': font(400),
  '/f/800.woff2': font(800),
  '/jsqr.js': asset(root('node_modules/jsqr/dist/jsQR.js'), 'text/javascript', 'public, max-age=86400'),
  '/icon.svg': asset(pub('icon.svg'), 'image/svg+xml', 'public, max-age=86400'),
};

const qrCache = new Map();
function qr(url) {
  let hit = qrCache.get(url);
  if (!hit) {
    const q = qrcode(0, 'M');
    q.addData(url);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (q.isDark(y, x)) {
          let w = 1;
          while (x + w < n && q.isDark(y, x + w)) w++;
          d += `M${x} ${y}h${w}v1h-${w}z`;
          x += w;
        }
    hit = asset(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges"><path fill="#fff" d="M-3-3h${n + 6}v${n + 6}H-3z"/><path d="${d}"/></svg>`,
      'image/svg+xml', 'private, max-age=86400');
    if (qrCache.size > 2000) qrCache.clear();
    qrCache.set(url, hit);
  }
  return hit;
}

export function handler(hasPlayer, health) {
  return (req, res) => {
    const path = req.url.split('?')[0].replace(/(.)\/$/, '$1');
    if (path === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(health()));
    }
    let f = Object.hasOwn(files, path) && files[path];
    const m = /^\/qr\/([A-Z2-9]{5})\.svg$/.exec(path);
    if (m && hasPlayer(m[1])) {
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0];
      const base = process.env.PUBLIC_URL || `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
      f = qr(`${base.replace(/\/$/, '')}/master#${m[1]}`);
    }
    if (!f || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Pagina non trovata');
    }
    const head = { 'content-type': f.type, 'cache-control': f.cache, etag: f.etag, vary: 'accept-encoding', 'x-content-type-options': 'nosniff' };
    if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, head); return res.end(); }
    const accept = req.headers['accept-encoding'] || '';
    const enc = f.br && /\bbr\b/.test(accept) ? 'br' : f.gzip && /\bgzip\b/.test(accept) ? 'gzip' : null;
    const body = enc ? f[enc] : f.body;
    if (enc) head['content-encoding'] = enc;
    head['content-length'] = body.length;
    res.writeHead(200, head);
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}
