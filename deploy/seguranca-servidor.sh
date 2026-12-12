#!/bin/bash
# Reforca a seguranca do servidor do Luc. Rode como root, no servidor (luc-sync):
#   curl -sL raw.githubusercontent.com/mg5zsjg45z-ux/Luc/main/deploy/seguranca-servidor.sh|bash
# Nao corta seu acesso: o Console web da DigitalOcean continua funcionando e a
# senha do SSH so e desligada se ja existir uma chave SSH cadastrada.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ufw fail2ban unattended-upgrades

echo "==> Firewall: so portas 22, 80 e 443"
ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp
ufw --force enable

echo "==> Protecao contra tentativas de senha (fail2ban)"
cat > /etc/fail2ban/jail.d/luc.local <<'J'
[sshd]
enabled = true
maxretry = 5
bantime = 1h
findtime = 10m
J
systemctl enable --now fail2ban
systemctl restart fail2ban

echo "==> Atualizacoes de seguranca automaticas do sistema"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'J'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
J
systemctl enable --now unattended-upgrades

echo "==> SSH so com chave"
if [ -s /root/.ssh/authorized_keys ] && grep -qE '^(ssh-|ecdsa-|sk-)' /root/.ssh/authorized_keys; then
  cat > /etc/ssh/sshd_config.d/00-luc.conf <<'J'
PasswordAuthentication no
KbdInteractiveAuthentication no
J
  if sshd -t; then
    systemctl reload ssh 2>/dev/null || systemctl reload sshd
    echo "    Senha do SSH desligada (a chave continua valendo)."
  else
    rm -f /etc/ssh/sshd_config.d/00-luc.conf
    echo "    Config invalida; mantive como estava."
  fi
else
  echo "    PULEI: nao ha chave SSH cadastrada, desligar a senha te trancaria fora."
fi

echo
echo "==> Portas abertas para fora (so 22, 80 e 443 devem aparecer; o banco nao):"
ss -tlnH | awk '{print $4}' | grep -vE '^(127\.|\[::1\])' | sort -u
ufw status | head -8
