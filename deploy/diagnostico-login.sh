#!/bin/bash
# Mostra so as linhas de erro do servidor do Luc (login/e-mail), sem segredos.
# Rode como root, no servidor:
#   curl -sL raw.githubusercontent.com/mg5zsjg45z-ux/Luc/main/deploy/diagnostico-login.sh|bash
# Nao altera nada.
SRV=/opt/luc-sync/packages/super-sync-server
echo "==> Erros recentes do servidor (ultimas 2 horas):"
docker logs --since 2h supersync-server 2>&1 \
  | grep -iE 'error|fail|prisma|smtp|magic|migrat|column|does not exist|EAUTH|ECONN|ETIMEDOUT' \
  | sed -E 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/<email>/g; s/(token|password|pass|secret|key)=[^ &"]+/\1=<oculto>/Ig; s/[A-Fa-f0-9]{32,}/<oculto>/g' \
  | tail -30
echo
echo "==> Estado das migracoes do banco (ultimas 5):"
docker exec supersync-postgres sh -c 'psql -U "${POSTGRES_USER:-supersync}" -d "${POSTGRES_DB:-supersync}" -Atc "select migration_name, coalesce(finished_at::text,'"'"'NAO TERMINOU'"'"') from _prisma_migrations order by started_at desc limit 5"' 2>&1 | tail -6
echo
echo "==> Colunas de login existem na tabela users?"
docker exec supersync-postgres sh -c 'psql -U "${POSTGRES_USER:-supersync}" -d "${POSTGRES_DB:-supersync}" -Atc "select column_name from information_schema.columns where table_name='"'"'users'"'"' order by 1"' 2>&1 | tr '\n' ' '; echo
echo
echo "==> Variaveis de e-mail definidas no .env (so se existem, sem valores):"
for v in SMTP_HOST SMTP_PORT SMTP_SECURE SMTP_USER SMTP_PASS SMTP_FROM PUBLIC_URL ALLOWED_EMAILS; do
  if grep -qE "^$v=.+" "$SRV/.env"; then echo "  $v: ok"; else echo "  $v: FALTANDO"; fi
done
