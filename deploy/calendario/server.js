// Luc: mini servico do calendario. Sem dependencias (so Node).
//  PUT /cal/enviar   (Authorization: Bearer <codigo>)  -> guarda o .ics
//  GET /cal/<segredo>.ics                              -> entrega o .ics (iPhone assina)
// <segredo> = primeiros 32 hex do SHA-256 do codigo.
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const KEY = process.env.LUC_CAL_KEY || '';
const FILE = '/data/luc.ics';
const MAX = 2 * 1024 * 1024;
if (KEY.length < 16) {
  console.error('LUC_CAL_KEY ausente/curto');
  process.exit(1);
}
const SECRET = crypto.createHash('sha256').update(KEY).digest('hex').slice(0, 32);
const same = (a, b) => {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'PUT, OPTIONS',
};
http
  .createServer((req, res) => {
    const url = (req.url || '').split('?')[0];
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end();
    } else if (req.method === 'PUT' && url === '/cal/enviar') {
      const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!same(auth, KEY)) {
        res.writeHead(401, cors).end('nao autorizado');
        return;
      }
      let size = 0;
      const parts = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX) {
          res.writeHead(413, cors).end('grande demais');
          req.destroy();
        } else parts.push(c);
      });
      req.on('end', () => {
        const body = Buffer.concat(parts).toString('utf8');
        if (!body.startsWith('BEGIN:VCALENDAR')) {
          res.writeHead(400, cors).end('nao e iCal');
          return;
        }
        fs.writeFileSync(FILE + '.tmp', body);
        fs.renameSync(FILE + '.tmp', FILE);
        res.writeHead(200, cors).end('ok');
      });
    } else if (req.method === 'GET' && url === `/cal/${SECRET}.ics`) {
      let data =
        'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Luc//PT\r\nEND:VCALENDAR\r\n';
      try {
        data = fs.readFileSync(FILE, 'utf8');
      } catch {}
      res.writeHead(200, {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    } else {
      res.writeHead(404).end();
    }
  })
  .listen(1901, '0.0.0.0');
