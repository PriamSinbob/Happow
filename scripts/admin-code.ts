/**
 * A sign-in code for one email, printed here and never emailed: the way back in when no admin is
 * signed in to hand out codes (Admin → Codes needs one) and Supabase's own sender is over its
 * limit. Uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env (Supabase's admin
 * generate_link, the same call the Worker makes for Admin → Codes).
 *   pnpm admin:code you@example.org
 * The account must exist already. In the app: About → Sign in, the same email, then this code.
 * It works for the Email OTP expiry set in Supabase (24 hours, SETUP.md §1).
 */
import 'dotenv/config';
import { loadConfig } from '@happow/core';

const email = process.argv[2]?.trim().toLowerCase();
const base = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!email || !email.includes('@')) {
  console.error('Usage: pnpm admin:code you@example.org');
  process.exit(1);
}
if (!base || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env (see .env.example).');
  process.exit(1);
}

const res = await fetch(`${base}/auth/v1/admin/generate_link`, {
  method: 'POST',
  headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
  body: JSON.stringify({ type: 'magiclink', email, redirect_to: loadConfig().app.site.url }),
});
const body = (await res.json().catch(() => ({}))) as {
  email_otp?: string;
  properties?: { email_otp?: string };
  msg?: string;
  error_description?: string;
};
// GoTrue answers with the fields at the top level; some versions nest them in "properties".
const code = body.properties?.email_otp ?? body.email_otp;
if (!res.ok || !code) {
  const why = body.msg ?? body.error_description ?? `HTTP ${res.status}`;
  console.error(`No code: ${why}. Is ${email} an existing account?`);
  process.exit(1);
}
console.log(`Sign-in code for ${email}: ${code}`);
