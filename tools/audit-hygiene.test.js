const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, findViolations } = require('./audit-hygiene');

test('reports observed backup and production fixture residues', () => {
  const files = ['packages/plugin-dev/sync-md/jest.config.js.bak', 'src/assets/test-plugin.zip',
    'src/assets/example-plugin-exec-action.js', 'src/assets/create-test-plugin-zip.js',
    'src/app/example.ts.orig', 'dist/browser/index.html', 'docs/.DS_Store'];
  assert.equal(findViolations(files).length, files.length);
});

test('keeps legitimate source, migration fixtures and packaging resources', () => {
  const files = ['src/app/op-log/backup/backup.service.ts', 'e2e/fixtures/test-plugin.zip',
    'src/app/features/archive/archive.service.ts', 'build/icons/512x512.png',
    'packages/plugin-dev/examples/example-plugin-exec-action.js',
    'src/assets/themes/velvet.css', 'android/gradle/wrapper/gradle-wrapper.jar'];
  assert.deepEqual(findViolations(files), []);
  assert.equal(classify('docs/plans/backup.md'), null);
});
