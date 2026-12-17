#!/usr/bin/env bash
# Installed with the Luc Debian package and invoked only via PolicyKit.
# Reverify a root-owned staging copy so the unprivileged download cannot
# be replaced during the authentication prompt or while APT reads it.
set -euo pipefail

die() { printf 'Luc update: %s\n' "$*" >&2; exit 1; }
[ "$(/usr/bin/id -u)" -eq 0 ] || die 'Administrative authorization is required.'
[ "$#" -eq 3 ] || die 'Expected installer, SHA-256 and version.'
SOURCE="$1"
SHA="$2"
VERSION="$3"
[[ "$SOURCE" = /* && -f "$SOURCE" ]] || die 'Invalid installer path.'
[[ "$SHA" =~ ^[0-9a-f]{64}$ ]] || die 'Invalid SHA-256.'
[[ "$VERSION" =~ ^[0-9]{1,8}\.[0-9]{1,8}\.[0-9]{1,8}$ ]] || die 'Invalid version.'
[ "$(/usr/bin/dpkg --print-architecture)" = amd64 ] || die 'Unsupported architecture.'

STAGE=$(/usr/bin/mktemp -d /tmp/luc-root-update.XXXXXX)
trap '/usr/bin/rm -rf -- "$STAGE"' EXIT
/usr/bin/chmod 700 "$STAGE"
DEB="$STAGE/Luc-Setup-amd64.deb"
/usr/bin/cp -- "$SOURCE" "$DEB"
printf '%s  %s\n' "$SHA" "$DEB" | /usr/bin/sha256sum --check --status \
  || die 'Checksum mismatch.'
[ "$(/usr/bin/dpkg-deb -f "$DEB" Package)" = luc ] || die 'Unexpected package.'
[ "$(/usr/bin/dpkg-deb -f "$DEB" Architecture)" = amd64 ] || die 'Unexpected architecture.'
[ "$(/usr/bin/dpkg-deb -f "$DEB" Version)" = "$VERSION" ] || die 'Unexpected version.'
INSTALLED=$(/usr/bin/dpkg-query -W -f='${Version}' luc)
if /usr/bin/dpkg --compare-versions "$VERSION" lt "$INSTALLED"; then
  die 'Refusing to downgrade Luc.'
fi
/usr/bin/apt-get --no-remove --reinstall -y install "$DEB"
