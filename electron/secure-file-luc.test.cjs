const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
require('ts-node/register/transpile-only');

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron-log/main') return { warn: () => undefined };
  return originalLoad.call(this, request, parent, isMain);
};
const {
  readSecretFile,
  writeSecretFile,
  restrictSecretFileMode,
} = require('./secure-file.ts');

const isWin = process.platform === 'win32';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'luc-secure-'));

test('writeSecretFile + readSecretFile: ida e volta e sem arquivo temporário sobrando', () => {
  const dir = tmp();
  const file = path.join(dir, 'token');
  writeSecretFile(file, 'a'.repeat(64), 'teste');
  assert.equal(readSecretFile(file, /^[a-f0-9]{64}$/, 'teste'), 'a'.repeat(64));
  assert.deepEqual(fs.readdirSync(dir), ['token']);
  if (!isWin) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('writeSecretFile: sobrescreve o segredo anterior', () => {
  const dir = tmp();
  const file = path.join(dir, 'token');
  writeSecretFile(file, 'um', 'teste');
  writeSecretFile(file, 'dois', 'teste');
  assert.equal(fs.readFileSync(file, 'utf8'), 'dois');
});

test('readSecretFile: arquivo ausente ou fora do formato devolve undefined', () => {
  const dir = tmp();
  const file = path.join(dir, 'token');
  assert.equal(readSecretFile(file, /^x+$/, 'teste'), undefined);
  fs.writeFileSync(file, 'corrompido', { mode: 0o600 });
  assert.equal(readSecretFile(file, /^x+$/, 'teste'), undefined);
});

test('readSecretFile: aceita espaços e quebra de linha ao redor', () => {
  const dir = tmp();
  const file = path.join(dir, 'token');
  fs.writeFileSync(file, '  xxx\n', { mode: 0o600 });
  assert.equal(readSecretFile(file, /^x+$/, 'teste'), 'xxx');
});

test(
  'restrictSecretFileMode: corrige arquivo legível por outros',
  { skip: isWin },
  () => {
    const dir = tmp();
    const file = path.join(dir, 'token');
    fs.writeFileSync(file, 'x', { mode: 0o644 });
    fs.chmodSync(file, 0o644);
    assert.equal(restrictSecretFileMode(file, 'teste'), true);
    assert.equal(fs.statSync(file).mode & 0o077, 0);
  },
);

test('restrictSecretFileMode: arquivo inexistente falha fechado', { skip: isWin }, () => {
  assert.equal(restrictSecretFileMode(path.join(tmp(), 'nada'), 'teste'), false);
});

test('writeSecretFile: erro em pasta inexistente é lançado (nunca ativa token sem gravar)', () => {
  assert.throws(() => writeSecretFile(path.join(tmp(), 'sub', 'token'), 'x', 'teste'));
});
