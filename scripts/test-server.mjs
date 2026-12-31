// Starts the built site and the Worker on a throwaway local database filled with tests/fixtures.sql.
// Used by Playwright's webServer; never touches the development or production database.
import { execSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const STATE = '.wrangler/test-state';
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

rmSync(STATE, { recursive: true, force: true });
run('npx vite build --logLevel warn');
run(`npx wrangler d1 migrations apply DB --local --persist-to ${STATE}`);
run(`npx wrangler d1 execute DB --local --persist-to ${STATE} --file tests/fixtures.sql`);

const server = spawn(
  'npx',
  ['wrangler', 'dev', '--port', '8788', '--persist-to', STATE, '--var', 'DEV_LOGIN:1', '--var', 'DEV_REFRESH:0', '--var', 'OFFLINE:1', '--var', 'INGEST_SECRET:test-ingest-secret', '--var', 'APP_URL:http://localhost:8788', '--var', 'MODERATORS:dev:mod'],
  { stdio: 'inherit' },
);
const stop = () => server.kill('SIGTERM');
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
server.on('exit', (code) => process.exit(code ?? 0));
