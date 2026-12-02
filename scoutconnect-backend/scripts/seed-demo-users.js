// scripts/seed-demo-users.js
// Creates three confirmed sign-in accounts (coach, scout, administrator) in YOUR Supabase project so a reviewer can
// try every role without registering by hand. Run it once, against a test project only:
//
//   cd scoutconnect-backend && npm run seed:demo
//
// It needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env. The server creates each person's profile (and the
// demo club) the first time they sign in, from the details stored here, exactly as it does for a normal registration.
require('dotenv').config();

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const PASSWORD = process.env.DEMO_PASSWORD || 'ScoutDemo#2026';

const ACCOUNTS = [
  {
    email: 'demo.coach@scoutconnect.test',
    user_metadata: {
      username: 'Demo Coach', role: 'Coach', phone: '+250788000001',
      newClubName: 'Demo Academy', newClubEntityType: 'Grassroots Academy', newClubRegion: 'Kigali',
      newClubContactEmail: 'info@demo-academy.test', newClubContactPhone: '+250788000002'
    }
  },
  {
    email: 'demo.scout@scoutconnect.test',
    user_metadata: { username: 'Demo Scout', role: 'Scout', phone: '+250788000003' }
  },
  {
    email: 'demo.admin@scoutconnect.test',
    // Administrator status can only come from app_metadata, which users cannot edit themselves.
    user_metadata: { username: 'Demo Admin', role: 'Scout' },
    app_metadata: { role: 'admin' }
  }
];

async function createUser(account) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
    },
    body: JSON.stringify({ ...account, password: PASSWORD, email_confirm: true })
  });
  if (response.ok) return 'created';
  const body = await response.json().catch(() => ({}));
  if (response.status === 422 && /already|registered|exists/i.test(JSON.stringify(body))) return 'already exists';
  throw new Error(`${response.status} ${JSON.stringify(body)}`);
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in scoutconnect-backend/.env first.');
    process.exit(1);
  }
  for (const account of ACCOUNTS) {
    try {
      console.log(`${account.email.padEnd(30)} ${await createUser(account)}`);
    } catch (error) {
      console.error(`${account.email.padEnd(30)} FAILED: ${error.message}`);
      process.exitCode = 1;
    }
  }
  console.log(`\nPassword for all three: ${PASSWORD}`);
}

main();
