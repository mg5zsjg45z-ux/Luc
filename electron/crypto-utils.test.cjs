const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');

const { timingSafeEqualLenient } = require('./crypto-utils.ts');

test('timingSafeEqualLenient: buffers iguais', () => {
  assert.equal(
    timingSafeEqualLenient(Buffer.from('segredo'), Buffer.from('segredo')),
    true,
  );
});

test('timingSafeEqualLenient: conteúdo diferente com o mesmo tamanho', () => {
  assert.equal(
    timingSafeEqualLenient(Buffer.from('segredo'), Buffer.from('segredx')),
    false,
  );
});

test('timingSafeEqualLenient: tamanhos diferentes devolve false sem lançar erro', () => {
  assert.equal(timingSafeEqualLenient(Buffer.from('abc'), Buffer.from('abcd')), false);
  assert.equal(timingSafeEqualLenient(Buffer.alloc(0), Buffer.from('a')), false);
  assert.equal(timingSafeEqualLenient(Buffer.from('a'), Buffer.alloc(0)), false);
});

test('timingSafeEqualLenient: dois buffers vazios são iguais', () => {
  assert.equal(timingSafeEqualLenient(Buffer.alloc(0), Buffer.alloc(0)), true);
});
