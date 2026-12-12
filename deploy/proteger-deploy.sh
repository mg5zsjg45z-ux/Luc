#!/bin/bash
# Faz o scripts/deploy.sh original se recusar a rodar neste servidor (ele apagaria
# a verificacao em duas etapas e o login novo). Rode como root, no servidor (luc-sync).
set -euo pipefail
cd /opt/luc-sync
git fetch --depth 1 https://github.com/mg5zsjg45z-ux/Luc.git main
git checkout FETCH_HEAD -- packages/super-sync-server/scripts/deploy.sh
touch packages/super-sync-server/.luc-servidor
echo "Pronto. O deploy.sh original agora recusa rodar e mostra o comando certo."
