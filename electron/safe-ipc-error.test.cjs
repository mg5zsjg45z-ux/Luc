const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');

const { getSafeErrorMeta, createSafeIpcError } = require('./safe-ipc-error.ts');

test('getSafeErrorMeta: Error comum devolve só o nome', () => {
  assert.deepEqual(getSafeErrorMeta(new TypeError('segredo')), {
    errorName: 'TypeError',
  });
});

test('getSafeErrorMeta: inclui o código quando é texto ou número', () => {
  const a = Object.assign(new Error('x'), { code: 'ENOENT' });
  assert.deepEqual(getSafeErrorMeta(a), { errorName: 'Error', errorCode: 'ENOENT' });
  assert.deepEqual(getSafeErrorMeta({ name: 'Custom', code: 42 }), {
    errorName: 'Custom',
    errorCode: 42,
  });
});

test('getSafeErrorMeta: ignora código de tipo inesperado e valores sem nome', () => {
  assert.deepEqual(getSafeErrorMeta({ name: 'N', code: { a: 1 } }), { errorName: 'N' });
  assert.deepEqual(getSafeErrorMeta('texto'), { errorName: 'UnknownError' });
  assert.deepEqual(getSafeErrorMeta(null), { errorName: 'UnknownError' });
  assert.deepEqual(getSafeErrorMeta({ name: 5 }), { errorName: 'UnknownError' });
});

test('createSafeIpcError: não vaza a mensagem original nem o stack', () => {
  const original = Object.assign(new Error('C:\\Users\\jonathan\\segredo.txt'), {
    code: 'EACCES',
  });
  const safe = createSafeIpcError('OPERACAO', original);
  assert.equal(safe.message, 'OPERACAO failed: Error (code: EACCES)');
  assert.equal(safe.code, 'EACCES');
  assert.equal(safe.stack, undefined);
  assert.ok(!JSON.stringify(safe.cause).includes('segredo'));
});

test('createSafeIpcError: sem código, sem trecho de código na mensagem', () => {
  const safe = createSafeIpcError('OP', new RangeError('x'));
  assert.equal(safe.message, 'OP failed: RangeError');
  assert.equal(safe.name, 'RangeError');
  assert.equal(safe.code, undefined);
});
