#!/usr/bin/env node
const { execFileSync } = require('node:child_process');

function classify(file) {
  if (/(?:^|\/)(?:\.DS_Store|Thumbs\.db)$|\.(?:bak|orig|rej)$/i.test(file)) {
    return 'local backup or temporary file';
  }
  if (/^src\/assets\/(?:test-plugin\.zip|create-test-plugin-zip\.js|example-plugin-exec-action\.js)$/.test(file)) {
    return 'test or example in production assets';
  }
  if (/^(?:node_modules|\.tmp|coverage|dist|test-results|playwright-report)\//.test(file)) {
    return 'generated artifact';
  }
  return null;
}

function findViolations(files) {
  return files.flatMap((file) => {
    const reason = classify(file);
    return reason ? [{ file, reason }] : [];
  });
}

function main(args) {
  const base = args[0] === '--base' && args.length === 2 ? args[1] : null;
  if (args.length && !base) throw new Error('Usage: node tools/audit-hygiene.js [--base COMMIT]');
  if (base && !/^[a-f0-9]{40}$/i.test(base)) throw new Error('Expected a full Git commit SHA');
  const gitArgs = base
    ? ['diff', '--name-only', '--diff-filter=ACMRT', '--no-renames', '-z', base, 'HEAD', '--']
    : ['ls-files', '-z'];
  const files = execFileSync('git', gitArgs, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    .split('\0').filter(Boolean);
  const violations = findViolations(files);
  for (const { file, reason } of violations) console.error(JSON.stringify(file) + ': ' + reason);
  console.log('Repository hygiene: ' + files.length + ' paths checked; ' + violations.length + ' findings.');
  // Full inventory is advisory; PR mode prevents newly introduced or modified residues.
  if (base && violations.length) process.exitCode = 1;
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { classify, findViolations };
