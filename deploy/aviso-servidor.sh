#!/bin/bash
# Liga o aviso por e-mail se o servidor do Luc cair (usa o Uptime Kuma que ja roda
# no servidor e o e-mail do Brevo que o Luc ja usa). Rode como root, no servidor:
#   curl -sL raw.githubusercontent.com/mg5zsjg45z-ux/Luc/main/deploy/aviso-servidor.sh|bash
# Pode rodar de novo sem duplicar. Nao mexe nos dados do Luc.
set -euo pipefail
SRV=/opt/luc-sync/packages/super-sync-server
SENHA_ARQ=/root/.luc-kuma-senha

pega() { grep -E "^$1=" "$SRV/.env" | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }
DOMINIO=$(pega DOMAIN)
PARA=$(pega ALLOWED_EMAILS | cut -d, -f1)
SMTP_HOST=$(pega SMTP_HOST); SMTP_PORT=$(pega SMTP_PORT)
SMTP_USER=$(pega SMTP_USER); SMTP_PASS=$(pega SMTP_PASS)
DE=$(grep -E '^SMTP_FROM=' "$SRV/.env" | tail -1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/')
[ -n "$DOMINIO" ] && [ -n "$PARA" ] && [ -n "$SMTP_HOST" ] || { echo "ERRO: faltam DOMAIN, ALLOWED_EMAILS ou SMTP_HOST no .env" >&2; exit 1; }
docker inspect -f '{{.State.Running}}' uptime-kuma | grep -q true || { echo "ERRO: o uptime-kuma nao esta rodando." >&2; exit 1; }

if [ ! -s "$SENHA_ARQ" ]; then
  (umask 077; tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24 > "$SENHA_ARQ")
fi
KUMA_SENHA=$(cat "$SENHA_ARQ")

docker exec -i \
  -e KUMA_SENHA="$KUMA_SENHA" -e URL="https://$DOMINIO/health" -e PARA="$PARA" \
  -e SMTP_HOST="$SMTP_HOST" -e SMTP_PORT="${SMTP_PORT:-587}" -e SMTP_USER="$SMTP_USER" \
  -e SMTP_PASS="$SMTP_PASS" -e DE="$DE" \
  uptime-kuma node - <<'JS'
const { io } = require('/app/node_modules/socket.io-client');
const e = process.env;
const s = io('http://127.0.0.1:3001');
const call = (ev, ...a) => new Promise((ok) => s.emit(ev, ...a, ok));
const falha = (m) => { console.error('ERRO: ' + m); process.exit(1); };
setTimeout(() => falha('tempo esgotado falando com o Uptime Kuma'), 60000);
s.on('connect_error', (x) => falha('nao conectou: ' + x.message));
let lista = null;
s.on('monitorList', (l) => { lista = l; });
s.on('connect', async () => {
  const precisa = await new Promise((ok) => s.emit('needSetup', ok));
  if (precisa) {
    const r = await call('setup', 'luc', e.KUMA_SENHA);
    if (!r.ok) falha('criar usuario: ' + r.msg);
  }
  const l = await call('login', { username: 'luc', password: e.KUMA_SENHA, token: '' });
  if (!l.ok) falha('login no Kuma: ' + l.msg + ' (a senha salva em /root/.luc-kuma-senha confere?)');
  await new Promise((ok) => setTimeout(ok, 2000));
  if (lista && Object.values(lista).some((m) => m.url === e.URL)) {
    console.log('Monitor ja existe; nada a fazer.'); process.exit(0);
  }
  const n = await call('addNotification', {
    name: 'E-mail Luc', type: 'smtp', isDefault: true, applyExisting: true,
    smtpHost: e.SMTP_HOST, smtpPort: Number(e.SMTP_PORT), smtpSecure: false,
    smtpUsername: e.SMTP_USER, smtpPassword: e.SMTP_PASS,
    smtpFrom: e.DE, smtpTo: e.PARA,
  }, null);
  if (!n.ok) falha('criar aviso por e-mail: ' + n.msg);
  const m = await call('add', {
    type: 'http', name: 'Luc sync', url: e.URL, method: 'GET',
    interval: 60, retryInterval: 60, resendInterval: 0, maxretries: 2,
    maxredirects: 10, accepted_statuscodes: ['200-299'], ignoreTls: false,
    upsideDown: false, expiryNotification: true, dns_resolve_type: 'A',
    dns_resolve_server: '1.1.1.1', proxyId: null, notificationIDList: { [n.id]: true },
  });
  if (!m.ok) falha('criar monitor: ' + m.msg);
  console.log('Monitor criado: avisa por e-mail se ' + e.URL + ' ficar fora do ar.');
  process.exit(0);
});
JS
echo
echo "==> Pronto. Senha do painel do Kuma (so se precisar): $SENHA_ARQ"
