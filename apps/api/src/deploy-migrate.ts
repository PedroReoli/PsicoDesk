// This entry point exists only in images that support deploy's backup guard.
// Older migration runners may ignore unrecognized flags and apply DDL.
if (process.argv.length !== 3) throw new Error('O deploy exige um modo explícito de migration.');
await import('./migrate.js');
