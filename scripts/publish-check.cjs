#!/usr/bin/env node
/**
 * Rebuild production when the catalogue has changed since the live build, batched.
 *
 *   node scripts/publish-check.cjs            report only
 *   node scripts/publish-check.cjs --trigger  POST $VERCEL_DEPLOY_HOOK_URL when a publish is due
 *
 * Read-only against the database (anon key). The deploy hook builds `main` (a normal production
 * build: sitemap, prerender, origin check), so nothing here can deploy unreviewed code.
 */
require('dotenv').config({ path: '.env.local', quiet: true });
require('dotenv').config({ quiet: true });
const { origin } = require('../src/lib/site.json');
const { readContentVersion, publishDecision } = require('./content-version.cjs');

async function main() {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Need VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY');

  const res = await fetch(`${origin}/build-info.json`, { cache: 'no-store' });
  const live = res.ok ? await res.json() : null;
  const db = await readContentVersion(url, key);
  const decision = publishDecision({ live, db, quietMinutes: Number(process.env.PUBLISH_QUIET_MINUTES || 20) });
  console.log(JSON.stringify({ decision, live, db }));

  if (decision !== 'publish' || !process.argv.includes('--trigger')) return;
  const hook = process.env.VERCEL_DEPLOY_HOOK_URL;
  if (!hook) {
    // Deploy hooks can only be created in the Vercel dashboard; until one is saved as a secret
    // this job can only report that production is stale.
    console.log('::warning::Production snapshot is stale but VERCEL_DEPLOY_HOOK_URL is not configured.');
    return;
  }
  const hookRes = await fetch(hook, { method: 'POST' });
  if (!hookRes.ok) throw new Error(`Deploy hook failed: ${hookRes.status}`);
  console.log('Triggered a production rebuild.');
}

main().catch(err => { console.error(err.message); process.exit(1); });
