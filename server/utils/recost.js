// Ledger note posted when past $0 sales are re-costed at the last priced lot
// (server/scripts/backfill-unlotted-cogs.js). Session History reads it back to
// show each session's profit before and after the restatement.
const RECOST_LEDGER_NOTE = 'Re-costed $0 sales at last priced lot';

module.exports = { RECOST_LEDGER_NOTE };
