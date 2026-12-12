#!/bin/bash
# Atualiza o servidor SuperSync do Luc para a versao do repositorio
# (login com e-mail e senha, verificacao em duas etapas e correcoes).
# Rode como root, no servidor (luc-sync), DEPOIS do backup-servidor.sh:
#   curl -sL raw.githubusercontent.com/mg5zsjg45z-ux/Luc/main/deploy/atualizar-supersync.sh|bash
#
# Seguranca: faz um backup novo primeiro e PARA se ele falhar. Mantem o .env
# (CORS, e-mail, senhas), o Caddyfile (calendario) e os volumes do banco.
# Nunca usa "down -v" nem apaga volumes.
set -euo pipefail

REPO=/opt/luc-sync
SRV=$REPO/packages/super-sync-server
PASTA=/var/backups/luc
cd "$SRV"

if [ ! -x /usr/local/bin/luc-backup ]; then
  echo "ERRO: rode primeiro o backup-servidor.sh (o backup ainda nao esta instalado)." >&2
  exit 1
fi

echo "==> 1/6 Backup novo do banco (se falhar, nada e alterado)..."
/usr/local/bin/luc-backup

echo "==> 2/6 Guardando copia do .env e do Caddyfile..."
DATA=$(date +%Y%m%d_%H%M%S)
cp -p .env "$PASTA/env_$DATA.bak"
cp -p Caddyfile "$PASTA/Caddyfile_$DATA.bak"
chmod 600 "$PASTA/env_$DATA.bak"
# Guarda a imagem atual para poder voltar atras.
docker tag "$(docker inspect -f '{{.Image}}' supersync-server)" supersync:antes-"$DATA" 2>/dev/null || true

echo "==> 3/6 Baixando a versao nova do Luc..."
# Os caminhos abaixo sao a partir da raiz do repositorio.
cd "$REPO"
git fetch --depth 1 https://github.com/mg5zsjg45z-ux/Luc.git main
git checkout FETCH_HEAD -- \
  packages/super-sync-server \
  packages/shared-schema \
  packages/sync-core \
  package.json package-lock.json .dockerignore
# O Caddyfile do servidor tem o calendario: devolve o seu (mesmo arquivo, para o Caddy enxergar).
cd "$SRV"
cat "$PASTA/Caddyfile_$DATA.bak" > Caddyfile
# Confere que o .env continua com o CORS.
grep -q '^CORS_ORIGINS=.*luc-rko.pages.dev' .env || { echo "ERRO: CORS sumiu do .env; restaure $PASTA/env_$DATA.bak" >&2; exit 1; }

touch "$SRV/.luc-servidor"  # faz o scripts/deploy.sh original se recusar a rodar
FILES="-f docker-compose.yml"
[ -f docker-compose.monitoring.yml ] && FILES="$FILES -f docker-compose.monitoring.yml"
FILES="$FILES -f docker-compose.build.yml"

echo "==> 4/6 Montando o servidor novo (leva alguns minutos)..."
docker compose $FILES build

echo "==> 5/6 Trocando o servidor (o banco e atualizado sozinho, sem apagar nada)..."
# Mantem as migracoes ligadas nos dois comandos: o segundo "up" recria o container e,
# sem isso, interrompia/pulava a atualizacao do banco.
export RUN_MIGRATIONS_ON_STARTUP=true
docker compose $FILES up -d --no-deps supersync
docker compose $FILES up -d

DOMINIO=$(grep -E '^DOMAIN=' .env | head -1 | cut -d= -f2- | tr -d "\"'")
echo "==> 6/6 Esperando o servidor ligar..."
for i in $(seq 1 60); do
  if curl -fsS "https://$DOMINIO/health" >/dev/null 2>&1; then
    echo
    echo "==> Pronto! SuperSync atualizado e no ar."
    echo "    Backup de antes da troca: $(ls -t $PASTA/luc_*.sql.gz | head -1)"
    exit 0
  fi
  sleep 3
done
echo
echo "==> O servidor nao respondeu a tempo. Veja o motivo com: docker logs --tail 40 supersync-server"
echo "    Seus dados estao seguros no backup em $PASTA."
exit 1
