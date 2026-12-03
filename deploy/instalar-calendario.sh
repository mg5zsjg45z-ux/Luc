#!/bin/bash
# Instala o mini servico de calendario do Luc ao lado do servidor de sincronizacao.
# Rode como root, no servidor onde o SuperSync ja esta instalado.
set -euo pipefail
DIR=/opt/luc-cal
CADDYDIR=/opt/luc-sync/packages/super-sync-server
mkdir -p "$DIR"
curl -fsSL https://raw.githubusercontent.com/mg5zsjg45z-ux/Luc/main/deploy/calendario/server.js -o "$DIR/server.js"
if [ ! -f "$DIR/codigo" ]; then
  tr -dc 'a-z0-9' </dev/urandom | head -c 20 > "$DIR/codigo"
  chmod 600 "$DIR/codigo"
fi
CODIGO=$(cat "$DIR/codigo")
docker rm -f luc-cal >/dev/null 2>&1 || true
docker run -d --name luc-cal --restart unless-stopped \
  --network super-sync-server_internal \
  -v "$DIR":/data -e LUC_CAL_KEY="$CODIGO" \
  node:22-alpine node /data/server.js >/dev/null

cd "$CADDYDIR"
if ! grep -q "luc-cal" Caddyfile; then
  # Escreve no mesmo arquivo (sem trocar o arquivo) para o Caddy enxergar.
  awk '/reverse_proxy supersync:1900/ && !d { print "    handle /cal/* {\n        reverse_proxy luc-cal:1901\n    }\n"; d=1 } { print }' Caddyfile > /tmp/Caddyfile.novo
  cat /tmp/Caddyfile.novo > Caddyfile
  git update-index --assume-unchanged Caddyfile 2>/dev/null || true
fi
docker exec supersync-caddy caddy reload --config /etc/caddy/Caddyfile

echo
echo "==> Pronto! Seu codigo do calendario (digite no Luc):"
echo "    $CODIGO"
