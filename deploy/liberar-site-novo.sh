#!/bin/bash
# Libera o site novo (luc-rko.pages.dev) no servidor de sincronizacao do Luc.
# Rode como root, no servidor (luc-sync): curl -sL <url deste arquivo> | bash
set -euo pipefail
cd /opt/luc-sync/packages/super-sync-server
sed -i '/^CORS_ORIGINS=/d' .env
echo 'CORS_ORIGINS=https://mg5zsjg45z-ux.github.io,https://luc-rko.pages.dev' >> .env
docker compose up -d
sleep 8
curl -si -X OPTIONS https://sync.lucsync.org/api/sync/ops \
  -H "Origin: https://luc-rko.pages.dev" \
  -H "Access-Control-Request-Method: POST" | grep -i allow-origin
