#!/bin/bash
# Confere e aplica as atualizacoes pendentes do banco do Luc e reinicia o servidor.
# Rode como root, no servidor (luc-sync):
#   curl -sL raw.githubusercontent.com/mg5zsjg45z-ux/Luc/main/deploy/corrigir-migracoes.sh|bash
# Faz backup antes e para se falhar. So acrescenta tabelas/colunas, nunca apaga dados.
set -euo pipefail
SRV=/opt/luc-sync/packages/super-sync-server
cd "$SRV"

echo "==> 1/4 Backup (se falhar, nada e alterado)..."
/usr/local/bin/luc-backup

FILES="-f docker-compose.yml"
[ -f docker-compose.monitoring.yml ] && FILES="$FILES -f docker-compose.monitoring.yml"
FILES="$FILES -f docker-compose.build.yml"

echo "==> 2/4 Atualizacoes do banco que ja foram aplicadas (ultimas 3):"
docker exec supersync-postgres sh -c 'psql -U "${POSTGRES_USER:-supersync}" -d "${POSTGRES_DB:-supersync}" -Atc "select migration_name, coalesce(finished_at::text,'"'"'NAO TERMINOU'"'"') from _prisma_migrations order by started_at desc limit 3"' || true

echo "==> 3/4 Aplicando as atualizacoes pendentes do banco..."
docker compose $FILES run --rm --no-deps -e RUN_MIGRATIONS_ON_STARTUP=false supersync sh scripts/migrate-deploy.sh

echo "==> 4/4 Reiniciando o servidor..."
RUN_MIGRATIONS_ON_STARTUP=true docker compose $FILES up -d --no-deps --force-recreate supersync
DOMINIO=$(grep -E '^DOMAIN=' .env | head -1 | cut -d= -f2- | tr -d "\"'")
for i in $(seq 1 40); do
  curl -fsS "https://$DOMINIO/health" >/dev/null 2>&1 && break
  sleep 3
done
CODIGO=$(curl -s -o /dev/null -w '%{http_code}' -X POST "https://$DOMINIO/api/login/magic-link" \
  -H 'content-type: application/json' -d '{"email":"teste-nao-existe@example.com"}')
if [ "$CODIGO" = "200" ]; then
  echo "==> Pronto! O login por link no e-mail voltou a funcionar."
else
  echo "==> O login ainda responde $CODIGO. Rode o diagnostico-login.sh e me mande a saida."
  exit 1
fi
