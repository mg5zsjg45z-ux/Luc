#!/usr/bin/env bash
# Asserts that a built .deb's desktop entry launches the spaceless /usr/bin link.
# patches/app-builder-lib+*.patch replaces electron-builder's quoted
# "/opt/Super Productivity/superproductivity" Exec, which xdg-open discards as a
# handler, so superproductivity:// URLs opened the browser (#11117). A failed or
# dropped patch still builds green, so CI checks the payload.
set -euo pipefail

DEB_FILE="${1:?usage: assert-deb-desktop-exec.sh <file.deb>}"
EXPECTED='Exec=/usr/bin/luc %U'

if [ "$(dpkg-deb -f "$DEB_FILE" Package)" != luc ]; then
  echo '::error::.deb package must be named luc'
  exit 1
fi

DESKTOP=$(dpkg-deb --fsys-tarfile "$DEB_FILE" \
  | tar -xO ./usr/share/applications/luc.desktop)
printf '%s\n' "$DESKTOP" | grep -xF "$EXPECTED" >/dev/null || {
  echo "::error::.deb desktop entry lacks '$EXPECTED' -- the app-builder-lib patch was not applied (#11117)"
  exit 1
}
printf '%s\n' "$DESKTOP" | grep -xF 'Name=Luc' >/dev/null || {
  echo '::error::.deb desktop entry must display Luc'
  exit 1
}

PAYLOAD=$(dpkg-deb --fsys-tarfile "$DEB_FILE" | tar -tf -)
for REQUIRED in ./opt/Luc/luc ./opt/Luc/luc-bin; do
  printf '%s\n' "$PAYLOAD" | grep -xF "$REQUIRED" >/dev/null || {
    echo "::error::.deb lacks $REQUIRED"
    exit 1
  }
done
