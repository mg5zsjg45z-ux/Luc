import { isUpdateCheckPossible } from './is-update-check-possible.util';

describe('isUpdateCheckPossible', () => {
  it('o Luc nunca consulta as versões do projeto original', () => {
    expect(isUpdateCheckPossible()).toBe(false);
  });
});
