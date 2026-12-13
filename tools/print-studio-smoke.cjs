// Real Electron PDF rendering, with synthetic content only. Run under Xvfb in CI.
const { app } = require('electron');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
require('ts-node/register/transpile-only');
const { createPrintStudioWindow, isPrintStudioHtml } = require('../electron/print-studio-window.ts');
const { getPrintDates, renderPrintDocument } = require('../src/app/features/print-studio/print-document.ts');

app.whenReady().then(async () => {
  assert.equal(isPrintStudioHtml('not html'), false);
  assert.equal(isPrintStudioHtml('<!doctype html>' + 'a'.repeat(1024 * 1024)), false);
  for (const template of ['daily', 'weekly', 'monthly', 'checklist', 'studies', 'habits', 'finance', 'nutrition', 'review', 'annual', 'projects', 'notes', 'notebook']) {
    const options = {
      template, date: '2028-02-13', mode: 'hybrid',
      paper: template === 'monthly' ? 'A5' : 'A4',
      orientation: template === 'daily' ? 'portrait' : 'landscape',
      style: 'editorial', includeCompleted: false, includeCalendar: true,
      firstDayOfWeek: 1, marginMm: 12,
    };
    const days = getPrintDates(options).map((date) => ({ date, entries: [] }));
    days[0].entries = Array.from({ length: 30 }, (_, i) => ({
      id: 'synthetic-' + i, title: 'Synthetic printable entry ' + i, kind: 'task',
    }));
    days[0].entries[29].title = 'A very long synthetic entry '.repeat(25) + 'TAIL_PRINT_MARKER';
    const supplement = {
      habits: [{ title: 'TAIL_PRINT_MARKER', target: 'Meta: 1', values: ['1'] }],
      nutrition: [{ label: 'Synthetic meal', rows: ['TAIL_PRINT_MARKER'] }],
      finance: ['TAIL_PRINT_MARKER'],
      projectTitle: 'Synthetic project',
    };
    const html = renderPrintDocument(days, options, supplement);
    const win = await createPrintStudioWindow(html);
    try {
      const data = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
      assert.ok(data.subarray(0, 5).toString() === '%PDF-');
      assert.ok(data.length > 1000);
      const pageCount = (data.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
      assert.ok(pageCount >= 1 && pageCount < 100, template + ': unexpected page count ' + pageCount);
      const extracted = execFileSync('pdftotext', ['-', '-'], { input: data, encoding: 'utf8' });
      const marker = template === 'notes' ? 'Folha 1' : 'TAIL_PRINT_MARKER';
      assert.ok(extracted.includes(marker), template + ': missing final content');
      const info = execFileSync('pdfinfo', ['-'], { input: data, encoding: 'utf8' });
      const size = info.match(/Page size:\s*([\d.]+) x ([\d.]+) pts/);
      assert.ok(size, template + ': missing page size');
      const expected = options.paper === 'A5' ? [420, 595] : [595, 842];
      const [w, h] = options.orientation === 'landscape' ? expected.slice().reverse() : expected;
      assert.ok(Math.abs(Number(size[1]) - w) < 4 && Math.abs(Number(size[2]) - h) < 4,
        template + ': unexpected paper dimensions ' + size[1] + ' x ' + size[2]);
      console.log(template + ': PDF generated (' + pageCount + ' pages), text and paper verified');
    } finally {
      win.destroy();
    }
  }
  app.exit(0);
}).catch((error) => {
  console.error(error.message);
  app.exit(1);
});
