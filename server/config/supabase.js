const { createClient } = require('@supabase/supabase-js');

require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
  console.error('Missing Supabase environment variables: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are all required.');
  process.exit(1);
}

const stateless = { auth: { autoRefreshToken: false, persistSession: false } };

const supabase = createClient(supabaseUrl, supabaseAnonKey, stateless);
const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, stateless);

// Signing in stores the session on the client object that did it. Using one
// shared client would leave the last person's session sitting in server memory
// where the next request could pick it up, so every sign-in gets its own.
const createAuthClient = () => createClient(supabaseUrl, supabaseAnonKey, stateless);

// Service-role client carrying the acting user's ID as a header. PostgREST
// exposes request headers to Postgres via the `request.headers` GUC, which
// audit_log_trigger() reads to attribute a change to the person who made it,
// not the row's original creator. Routes use it as req.supabaseAdmin.
// Kept per user: building a client on every request was wasted work.
const actorClients = new Map();
function createActorClient(actorId) {
  const key = actorId || '';
  let client = actorClients.get(key);
  if (!client) {
    if (actorClients.size > 200) actorClients.clear();
    client = createClient(supabaseUrl, supabaseServiceKey, { ...stateless, global: { headers: { 'x-actor-id': key } } });
    actorClients.set(key, client);
  }
  return client;
}

module.exports = { supabase, supabaseAdmin, createAuthClient, createActorClient };
