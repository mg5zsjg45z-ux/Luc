#!/bin/bash
# Atualiza o servidor de sincronizacao do Luc com a verificacao em duas etapas
# (codigo do Microsoft Authenticator). Rode como root, no servidor (luc-sync).
#
# IMPORTANTE: depois disso, NAO use ./scripts/deploy.sh (ele baixa a versao
# original e apaga esta atualizacao). Para atualizar de novo, rode este script.
set -euo pipefail

REPO=/opt/luc-sync
SRV=$REPO/packages/super-sync-server
cd "$REPO"

echo "==> Baixando os arquivos novos do Luc..."
git fetch --depth 1 https://github.com/mg5zsjg45z-ux/Luc.git main
# So os arquivos da verificacao em duas etapas. Nao mexe no .env, no Caddyfile
# nem no calendario.
git checkout FETCH_HEAD -- \
  packages/super-sync-server/prisma/schema.prisma \
  packages/super-sync-server/prisma/migrations/20261204000000_two_factor \
  packages/super-sync-server/src/api.ts \
  packages/super-sync-server/src/server.ts \
  packages/super-sync-server/src/pages.ts \
  packages/super-sync-server/src/qr.ts \
  packages/super-sync-server/src/totp.ts \
  packages/super-sync-server/src/two-factor.ts \
  packages/super-sync-server/src/two-factor.routes.ts \
  packages/super-sync-server/public/app.js \
  packages/super-sync-server/public/magic-login-confirm.js \
  packages/super-sync-server/public/two-factor.js \
  packages/super-sync-server/templates/index.template.html

cd "$SRV"
FILES="-f docker-compose.yml"
if [ -f docker-compose.monitoring.yml ]; then
  FILES="$FILES -f docker-compose.monitoring.yml"
fi
FILES="$FILES -f docker-compose.build.yml"

echo "==> Montando o servidor novo (leva alguns minutos)..."
docker compose $FILES build

echo "==> Trocando o servidor (o banco de dados novo e criado sozinho)..."
RUN_MIGRATIONS_ON_STARTUP=true docker compose $FILES up -d --no-deps supersync

DOMINIO=$(grep -E '^DOMAIN=' .env | head -1 | cut -d= -f2-)
echo "==> Esperando o servidor ligar..."
for i in $(seq 1 40); do
  if curl -fsS "https://$DOMINIO/health" >/dev/null 2>&1; then
    echo
    echo "==> Pronto! O servidor esta no ar com a verificacao em duas etapas."
    exit 0
  fi
  sleep 3
done
echo
echo "==> O servidor nao respondeu a tempo. Veja o motivo com:"
echo "    docker logs --tail 40 supersync-server"
exit 1
