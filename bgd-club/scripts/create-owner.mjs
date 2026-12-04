// Usage: npm run db:create-owner -- "Full Name" email@example.com "StrongPassword"
import pg from 'pg';
import bcrypt from 'bcryptjs';

const [name, email, password] = process.argv.slice(2);
if (!name || !email || !password) {
  console.error('Usage: npm run db:create-owner -- "Full Name" email@example.com "StrongPassword"');
  process.exit(1);
}
if (password.length < 10) { console.error('Use a password of at least 10 characters.'); process.exit(1); }
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
await client.connect();
try {
  const hash = await bcrypt.hash(password, 12);
  await client.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, lower($2), $3, 'OWNER')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'OWNER', active = TRUE`,
    [name, email, hash]
  );
  console.log(`Owner account ready: ${email.toLowerCase()}`);
} finally {
  await client.end();
}
