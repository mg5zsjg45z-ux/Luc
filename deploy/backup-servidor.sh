#!/bin/bash
# Instala o backup diario do banco do Luc (SuperSync) e faz um backup agora.
# Rode como root, no servidor (luc-sync):
#   curl -sL raw.githubusercontent.com/mg5zsjg45z-ux/Luc/main/deploy/backup-servidor.sh|bash
# Nao apaga nenhum dado do usuario: so le o banco e guarda copias.
set -euo pipefail

PASTA=/var/backups/luc
BIN=/usr/local/bin/luc-backup
mkdir -p "$PASTA"
chmod 700 "$PASTA"

# O programa de backup fica gravado no servidor (nao depende da internet).
cat > "$BIN" <<'BACKUP'
#!/bin/bash
set -euo pipefail
umask 077
PASTA=/var/backups/luc
SRV=/opt/luc-sync/packages/super-sync-server
GUARDAR_DIAS=14
MINIMO_COPIAS=3
mkdir -p "$PASTA"

pega() { grep -E "^$1=" "$SRV/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }
USUARIO=$(pega POSTGRES_USER); USUARIO=${USUARIO:-supersync}
BANCO=$(pega POSTGRES_DB); BANCO=${BANCO:-supersync}

DATA=$(date +%Y%m%d_%H%M%S)
ARQ="$PASTA/luc_$DATA.sql.gz"
trap 'rm -f "$ARQ.tmp"' EXIT

docker exec supersync-postgres pg_dump -U "$USUARIO" "$BANCO" | gzip > "$ARQ.tmp"

# So aceita a copia se estiver completa.
gzip -t "$ARQ.tmp"
if ! zcat "$ARQ.tmp" | tail -5 | grep -q "PostgreSQL database dump complete"; then
  echo "ERRO: o backup saiu incompleto. Nada foi apagado." >&2
  exit 1
fi
if [ "$(stat -c %s "$ARQ.tmp")" -lt 1000 ]; then
  echo "ERRO: o backup saiu pequeno demais. Nada foi apagado." >&2
  exit 1
fi
mv "$ARQ.tmp" "$ARQ"
echo "Backup feito: $ARQ ($(du -h "$ARQ" | cut -f1))"

# Remove so copias antigas de backup, e nunca deixa menos de $MINIMO_COPIAS.
TOTAL=$(ls "$PASTA"/luc_*.sql.gz | wc -l)
if [ "$TOTAL" -gt "$MINIMO_COPIAS" ]; then
  find "$PASTA" -name 'luc_*.sql.gz' -mtime +"$GUARDAR_DIAS" -print0 |
    while IFS= read -r -d '' f; do
      if [ "$(ls "$PASTA"/luc_*.sql.gz | wc -l)" -gt "$MINIMO_COPIAS" ]; then rm -f -- "$f"; fi
    done
fi
BACKUP
chmod 755 "$BIN"

# Todo dia as 03:30 (hora do servidor). flock evita dois ao mesmo tempo.
cat > /etc/cron.d/luc-backup <<CRON
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 3 * * * root flock -n /run/luc-backup.lock $BIN >> /var/log/luc-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/luc-backup

echo "==> Fazendo um backup agora..."
"$BIN"
echo
echo "==> Pronto! Backup diario ligado (03:30). Copias em $PASTA, guarda 14 dias."
ls -lh "$PASTA"
