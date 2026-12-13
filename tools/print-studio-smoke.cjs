// Real Electron PDF rendering, with synthetic content only. Run under Xvfb in CI.
const { app } = require('electron');
const assert = require('node:assert/strict');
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
    const html = renderPrintDocument(days, options);
    const win = await createPrintStudioWindow(html);
    try {
      const data = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
      assert.ok(data.subarray(0, 5).toString() === '%PDF-');
      assert.ok(data.length > 1000);
      const pageCount = (data.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
      assert.ok(pageCount >= 1 && pageCount < 100, template + ': unexpected page count ' + pageCount);
      console.log(template + ': PDF generated (' + pageCount + ' pages)');
    } finally {
      win.destroy();
    }
  }
  app.exit(0);
}).catch((error) => {
  console.error(error.message);
  app.exit(1);
});
