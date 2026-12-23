#!/usr/bin/env node
'use strict';
// Extrai um .deb já montado e confere o ícone instalado em TODOS os tamanhos.
// Olhar só os arquivos do projeto não basta: o .deb já saiu com o ícone antigo.
// Uso: node tools/assert-deb-luc-icons.js <arquivo.deb>
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { assertLucIcon } = require('./luc/check-luc-icon');

const REQUIRED = [16, 24, 32, 48, 64, 128, 256, 512];
const deb = process.argv[2];
assert.ok(deb, 'uso: assert-deb-luc-icons.js <arquivo.deb>');

const root = mkdtempSync(join(tmpdir(), 'luc-deb-icons-'));
try {
  execFileSync('dpkg-deb', ['-x', deb, root]);
  const hicolor = join(root, 'usr/share/icons/hicolor');
  const sizes = readdirSync(hicolor)
    .filter((dir) => existsSync(join(hicolor, dir, 'apps/luc.png')))
    .map((dir) => Number(dir.split('x')[0]))
    .sort((a, b) => a - b);
  for (const size of REQUIRED) {
    assert.ok(sizes.includes(size), `falta o ícone ${size}x${size} no .deb`);
  }
  for (const size of sizes) {
    const file = join(hicolor, `${size}x${size}`, 'apps/luc.png');
    assertLucIcon(readFileSync(file), size, `${size}x${size}/apps/luc.png`);
    console.log(`ok ${size}x${size}`);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
