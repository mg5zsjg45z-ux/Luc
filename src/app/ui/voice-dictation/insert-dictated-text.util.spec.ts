import { insertDictatedText } from './insert-dictated-text.util';

describe('insertDictatedText', () => {
  it('inserts at the cursor with a separating space', () => {
    const r = insertDictatedText('Aula de anatomia', 16, 16, 'revisar nervos.');
    expect(r.text).toBe('Aula de anatomia revisar nervos.');
    expect(r.selectionStart).toBe(r.text.length);
  });

  it('does not add a space at the start or after a newline', () => {
    expect(insertDictatedText('', 0, 0, 'olá').text).toBe('olá');
    expect(insertDictatedText('a\n', 2, 2, 'b').text).toBe('a\nb');
  });

  it('replaces the selection and keeps the text after it', () => {
    const r = insertDictatedText('um XXX dois', 3, 6, 'e');
    expect(r.text).toBe('um e dois');
  });

  it('ignores empty dictation', () => {
    const r = insertDictatedText('abc', 1, 2, '  ');
    expect(r).toEqual({ text: 'abc', selectionStart: 1, selectionEnd: 2 });
  });
});
