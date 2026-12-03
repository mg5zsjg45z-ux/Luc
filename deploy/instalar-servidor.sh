#!/bin/bash
# Instala o servidor de contas/sincronizacao do Luc (SuperSync) num servidor Ubuntu.
# Rode como root. Pede os dados do e-mail (Brevo) de forma interativa.
set -euo pipefail
DOMINIO="sync.lucsync.org"

echo "==> Atualizando o servidor e instalando o Docker..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl git jq openssl ufw
if ! command -v docker >/dev/null; then
  # Instala o Docker pelo repositorio oficial (apt) com chave verificada,
  # em vez de baixar e executar um script direto da internet.
  . /etc/os-release
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi

echo "==> Liberando portas 22, 80 e 443..."
ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp
ufw --force enable

echo
read -r -p "Login SMTP do Brevo (algo@smtp-brevo.com): " SMTP_USER </dev/tty
read -r -s -p "Chave SMTP do Brevo (nao aparece ao colar): " SMTP_PASS </dev/tty; echo
read -r -p "Seu e-mail (o unico autorizado a criar conta): " MEU_EMAIL </dev/tty
read -r -p "E-mail remetente validado no Brevo (normalmente o mesmo acima): " REMETENTE </dev/tty

cd /opt
[ -d luc-sync ] || git clone --depth 50 https://github.com/super-productivity/super-productivity.git luc-sync
cd luc-sync/packages/super-sync-server
cp -n env.example .env

setenv() { # chave valor
  if grep -qE "^#? ?$1=" .env; then
    sed -i -E "s|^#? ?$1=.*|$1=$2|" .env
  else echo "$1=$2" >> .env; fi
}
setenv DOMAIN "$DOMINIO"
setenv PUBLIC_URL "https://$DOMINIO"
setenv WEBAUTHN_RP_ID "$DOMINIO"
setenv WEBAUTHN_ORIGIN "https://$DOMINIO"
setenv JWT_SECRET "$(openssl rand -base64 32)"
setenv POSTGRES_PASSWORD "$(openssl rand -hex 24)"
setenv ALLOWED_EMAILS "$MEU_EMAIL"
setenv SMTP_HOST "smtp-relay.brevo.com"
setenv SMTP_PORT "587"
setenv SMTP_SECURE "false"
setenv SMTP_USER "$SMTP_USER"
setenv SMTP_PASS "$SMTP_PASS"
setenv SMTP_FROM "\"Luc <$REMETENTE>\""
chmod 600 .env

./scripts/deploy.sh
echo
echo "==> Pronto! Teste: https://$DOMINIO/health"
