import { sanitizePreset } from './print-presets';

describe('Print Studio presets', () => {
  it('keeps only allowlisted preferences and never persists dates or projects', () => {
    const preset = sanitizePreset({
      template: 'daily', date: '2028-01-01', projectId: 'private', paper: 'bad',
      style: '<style>', marginMm: 99, notebookDays: 1000000,
    }, 'daily');
    expect(preset?.paper).toBe('A4');
    expect(preset?.style).toBe('minimal');
    expect(preset?.marginMm).toBe(12);
    expect(preset?.notebookDays).toBe(30);
    expect(preset && 'date' in preset).toBeFalse();
    expect(preset && 'projectId' in preset).toBeFalse();
    expect(sanitizePreset({ template: 'invalid' }, 'daily')).toBeUndefined();
  });
});
