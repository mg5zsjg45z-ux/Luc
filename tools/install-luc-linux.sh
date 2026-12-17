#!/usr/bin/env bash
# Compile Luc's Debian package (or install one already built) and safely replace
# an earlier Luc build whose Debian package inherited its old upstream name.
set -euo pipefail

die() { printf 'Luc: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || die 'Execute como usuário normal, não como root.'
ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"

if [ "$#" -gt 1 ]; then
  die 'Uso: bash tools/install-luc-linux.sh [arquivo.deb]'
fi

if [ "$#" -eq 1 ]; then
  case "$1" in
    /*) DEB="$1" ;;
    *) DEB="$(realpath -- "$1")" ;;
  esac
  [ -f "$DEB" ] || die "Instalador não encontrado: $DEB"
fi
cd "$ROOT"

if [ "$#" -eq 0 ]; then
  sudo apt-get update
  sudo apt-get install -y git curl xz-utils build-essential python3 pkg-config cargo libwayland-dev fakeroot

  case "$(dpkg --print-architecture)" in
    amd64) NODE_ARCH=x64 ;;
    arm64) NODE_ARCH=arm64 ;;
    *) die 'Arquitetura não suportada pelo instalador.' ;;
  esac
  NODE_VERSION="$(tr -d '[:space:]' < .nvmrc)"
  NODE_DIR="$(mktemp -d)"
  trap 'rm -rf -- "$NODE_DIR"' EXIT
  ARCHIVE="node-$NODE_VERSION-linux-$NODE_ARCH.tar.xz"
  NODE_URL="https://nodejs.org/dist/$NODE_VERSION"
  curl --fail --silent --show-error --location "$NODE_URL/$ARCHIVE" -o "$NODE_DIR/$ARCHIVE"
  curl --fail --silent --show-error --location "$NODE_URL/SHASUMS256.txt" -o "$NODE_DIR/SHASUMS256.txt"
  (cd "$NODE_DIR" && grep -F "  $ARCHIVE" SHASUMS256.txt | sha256sum -c -)
  tar -xJf "$NODE_DIR/$ARCHIVE" -C "$NODE_DIR"
  export PATH="$NODE_DIR/node-$NODE_VERSION-linux-$NODE_ARCH/bin:$PATH"

  # Match the repository's existing CI workaround without changing global git configuration.
  export GIT_CONFIG_COUNT=1
  export GIT_CONFIG_KEY_0=url.https://github.com/.insteadOf
  export GIT_CONFIG_VALUE_0=ssh://git@github.com/

  npm ci
  npm run buildFrontend:prod:es6
  npm run electron:build
  npx --no-install electron-builder --linux deb --publish never \
    -c.deb.artifactName=Luc-Setup.deb \
    "-c.extraMetadata.lucLinuxRevision=$(git rev-parse HEAD)"

  DEB="$ROOT/.tmp/app-builds/Luc-Setup.deb"
  bash tools/assert-deb-desktop-exec.sh "$DEB"
  # Preserve any older Luc-Setup.deb already downloaded by the user.
  VERSION="$(dpkg-deb -f "$DEB" Version)"
  SAVED="$HOME/Luc-$VERSION-$(dpkg --print-architecture).deb"
  if [ -e "$SAVED" ]; then
    SAVED="$(mktemp --suffix=.deb "$HOME/Luc-$VERSION-$(dpkg --print-architecture).XXXXXX")"
  fi
  cp -- "$DEB" "$SAVED"
  DEB="$SAVED"
fi

bash tools/assert-deb-desktop-exec.sh "$DEB"
[ "$(dpkg-deb -f "$DEB" Architecture)" = "$(dpkg --print-architecture)" ] \
  || die 'O instalador não corresponde à arquitetura deste computador.'

# Refuse to replace a different program with the name luc.
if dpkg-query -W -f='${Status}' luc 2>/dev/null | grep -F 'install ok installed' >/dev/null; then
  dpkg-query -L luc | grep -Fx '/opt/Luc/luc' >/dev/null \
    || die 'Já existe outro pacote chamado luc. Nenhum pacote foi removido.'
fi

# An existing Luc package may still be called superproductivity. Never remove
# the genuine upstream app (which lives at a different location).
OLD_LUC=0
if dpkg-query -W -f='${Status}' superproductivity 2>/dev/null | grep -F 'install ok installed' >/dev/null; then
  if dpkg-query -L superproductivity | grep -Fx '/opt/Luc/superproductivity' >/dev/null; then
    OLD_LUC=1
  fi
fi

# Do not copy active browser databases / replace files while Luc is running.
if pgrep -u "$(id -u)" -f '^/opt/Luc/(luc|superproductivity)(-bin)?( |$)' >/dev/null; then
  die 'Feche o Luc por completo (inclusive na bandeja) e execute novamente.'
fi

# Store the backup outside the app directory. Do not delete or rename profiles.
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
BACKUP="$(mktemp -d "$HOME/Luc-backup.XXXXXX")"
chmod 700 "$BACKUP"
for PROFILE in superProductivity superproductivity Luc luc; do
  if [ -d "$CONFIG_HOME/$PROFILE" ]; then
    cp -a -- "$CONFIG_HOME/$PROFILE" "$BACKUP/$PROFILE"
  fi
done
printf 'Backup dos perfis locais: %s\n' "$BACKUP"

# Resolve the new package's dependencies before removing the old Luc package.
sudo apt-get --simulate --no-remove --reinstall install "$DEB" >/dev/null
if [ "$OLD_LUC" -eq 1 ]; then
  sudo dpkg --remove superproductivity
fi
sudo apt-get install -y --no-remove --reinstall "$DEB"

# Remove only the temporary symlink previously suggested for Luc, never a real
# local executable or a symlink to a different application.
if [ -L /usr/local/bin/luc ]; then
  case "$(readlink /usr/local/bin/luc)" in
    /usr/bin/superproductivity|/opt/Luc/superproductivity)
      sudo rm -- /usr/local/bin/luc ;;
  esac
fi

[ -x /usr/bin/luc ] || die 'O pacote foi instalado, mas o lançador /usr/bin/luc não foi encontrado.'
printf '\nLuc instalado. Abra pelo menu de aplicativos ou execute luc.\nInstalador: %s\nBackup: %s\n' "$DEB" "$BACKUP"
