// Creates an administrator account and prints a one-time link to set its password.
// Use it to create the first admin (after that, admins add people in the portal).
//
//   npm run create-admin -- --email you@slau.ac.ug --name "Nakato Sarah"
//   npm run create-admin -- --email you@slau.ac.ug --name "Nakato Sarah" --remote --origin https://portal.example.ac.ug
//
// Without --remote it writes to the local development database.

import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    remote: { type: 'boolean', default: false },
    origin: { type: 'string', default: 'http://localhost:5173' },
  },
});

const email = (values.email ?? '').trim().toLowerCase();
const name = (values.name ?? '').trim();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.length < 2) {
  console.error('Usage: npm run create-admin -- --email you@slau.ac.ug --name "Full Name" [--remote] [--origin https://…]');
  process.exit(1);
}

const sql = (s) => `'${s.replace(/'/g, "''")}'`;
const id = randomUUID();
const token = randomBytes(32).toString('base64url');
const tokenHash = createHash('sha256').update(token).digest('hex');
const now = new Date().toISOString();
const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

const statements = `
INSERT INTO users (id, email, display_name, role, status, created_at, updated_at)
  VALUES (${sql(id)}, ${sql(email)}, ${sql(name)}, 'admin', 'invited', ${sql(now)}, ${sql(now)});
INSERT INTO account_tokens (token_hash, user_id, purpose, created_at, expires_at)
  VALUES (${sql(tokenHash)}, ${sql(id)}, 'set_password', ${sql(now)}, ${sql(expires)});
INSERT INTO audit_log (actor_id, action, target_type, target_id, detail)
  VALUES (NULL, 'admin.create_cli', 'user', ${sql(id)}, ${sql(JSON.stringify({ email }))});
`;

const dir = mkdtempSync(join(tmpdir(), 'slau-admin-'));
const file = join(dir, 'create-admin.sql');
writeFileSync(file, statements);

// One command string (no user input in it: the file path comes from the OS temp folder).
const target = values.remote ? '--remote' : '--local';
const result = spawnSync(`npx wrangler d1 execute slau_portal ${target} --file "${file}" --yes`, {
  stdio: 'inherit',
  shell: true,
});
rmSync(dir, { recursive: true, force: true });

if (result.status !== 0) {
  console.error('\nCould not create the administrator. If the email is already used, sign in with it instead.');
  process.exit(result.status ?? 1);
}

console.log(`\nAdministrator created: ${name} <${email}>`);
console.log(`Open this link within 7 days to set the password (it works once):\n\n  ${values.origin}/set-password#token=${token}\n`);
