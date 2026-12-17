const crypto = require('crypto');
const { supabase, supabaseAdmin, createActorClient } = require('../config/supabase');

// Every request used to make two round trips to Supabase before doing any work
// (verify the token, then look up the role). A page that loads six things at once
// paid that twelve times. The answer is remembered for a few seconds; signing out,
// changing a role, blocking or deleting someone clears it straight away.
const TTL_MS = 20 * 1000;
const cache = new Map(); // sha256(token) -> { user, expires }
const keyOf = (token) => crypto.createHash('sha256').update(token).digest('hex');

function forgetUser(userId) {
  for (const [k, v] of cache) if (v.user.id === userId) cache.delete(k);
}

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Sign in to continue.' });
    }

    const token = authHeader.slice(7);
    const key = keyOf(token);
    const hit = cache.get(key);
    let userData = hit && hit.expires > Date.now() ? hit.user : null;

    if (!userData) {
      const { data: { user }, error } = await supabase.auth.getUser(token);
      // No status, or a 5xx, means Supabase could not be reached - not that the token is bad.
      if (error && (!error.status || error.status >= 500)) {
        return res.status(503).json({ error: 'The sign-in service is not responding. Try again in a moment.' });
      }
      if (error || !user) {
        cache.delete(key);
        return res.status(401).json({ error: 'Your session has ended. Sign in again.' });
      }

      const { data, error: userError } = await supabaseAdmin
        .from('users')
        .select('id, email, name, role')
        .eq('id', user.id)
        .maybeSingle();
      if (userError) {
        // The database being unreachable is not the person's fault: a 401 here would sign them out.
        console.error('Auth lookup failed:', userError.message);
        return res.status(503).json({ error: 'The server could not check your account. Try again in a moment.' });
      }
      if (!data) return res.status(401).json({ error: 'This account is not set up for the station.' });

      userData = data;
      if (cache.size > 500) cache.clear();
      cache.set(key, { user: userData, expires: Date.now() + TTL_MS });
    }

    req.user = userData;
    req.token = token;
    // Carries x-actor-id so audit_log_trigger() records who made the change.
    // Routes use req.supabaseAdmin, not the shared module-level client, for any write.
    req.supabaseAdmin = createActorClient(userData.id);
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Authentication error' });
  }
};

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
  }
  next();
};

const adminOnly = requireRole('admin');
const adminOrManager = requireRole('admin', 'manager');
const allRoles = requireRole('admin', 'manager', 'viewer');

module.exports = { authenticate, requireRole, adminOnly, adminOrManager, allRoles, forgetUser };
