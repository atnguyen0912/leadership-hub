/**
 * Read-only books check - see server/utils/booksCheck.js. Never writes.
 *
 *   DB_PATH=/data/leadership.db node server/scripts/books-check.js
 *   DB_PATH=/data/leadership.db node server/scripts/books-check.js --json
 */
const database = require('../database');
const { runBooksCheck } = require('../utils/booksCheck');

const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toFixed(2);

async function main() {
  await database.initialize();
  await new Promise((r) => setTimeout(r, 3000)); // let migrations land
  const report = await runBooksCheck();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`\nBooks check  ${report.checkedAt}`);
  console.log(`${report.counts.error} errors, ${report.counts.warning} warnings, ${report.counts.info} notes\n`);
  for (const f of report.findings) {
    console.log(`[${f.severity.toUpperCase()}] ${f.title}${f.amount ? `  (${money(f.amount)})` : ''}`);
    console.log(`    ${f.detail}`);
    for (const i of f.items.slice(0, 20)) console.log(`      - ${i}`);
    if (f.items.length > 20) console.log(`      ... and ${f.items.length - 20} more`);
    console.log('');
  }
}

main().then(() => process.exit(0)).catch((err) => {
  console.error('Books check failed:', err.message);
  process.exit(1);
});
