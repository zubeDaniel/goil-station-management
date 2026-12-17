const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { supabaseAdmin, createAuthClient } = require('../config/supabase');
const { authenticate, forgetUser } = require('../middleware/auth');
const { passwordProblem } = require('../lib/password');

const FIFTEEN_MIN = 15 * 60 * 1000;
const tooMany = { error: 'Too many attempts. Wait 15 minutes and try again.' };
const emailOf = (req) => (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '');

// Only FAILED attempts count, so a busy station signing in and out all day is
// never locked out. Two limits: one per address, and one per account so that
// guesses against a single person can't be spread over many addresses.
const perAddress = rateLimit({
  windowMs: FIFTEEN_MIN, limit: 10, skipSuccessfulRequests: true,
  standardHeaders: true, legacyHeaders: false, message: tooMany,
});
const perAccount = rateLimit({
  windowMs: FIFTEEN_MIN, limit: 20, skipSuccessfulRequests: true,
  standardHeaders: false, legacyHeaders: false, message: tooMany,
  keyGenerator: (req) => `account:${emailOf(req)}`,
});
const refreshLimiter = rateLimit({ windowMs: FIFTEEN_MIN, limit: 60, standardHeaders: true, legacyHeaders: false, message: tooMany });
const passwordLimiter = rateLimit({
  windowMs: FIFTEEN_MIN, limit: 5, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: tooMany,
  keyGenerator: (req) => `password:${req.user.id}`,
});

const loadUser = (id) => supabaseAdmin.from('users').select('id, email, name, role').eq('id', id).maybeSingle();

const sessionBody = (session, user) => ({
  token: session.access_token,
  refresh_token: session.refresh_token,
  expires_at: session.expires_at,
  user,
});

// POST /api/auth/login
router.post('/login', perAddress, perAccount, async (req, res) => {
  try {
    const email = emailOf(req);
    const { password } = req.body || {};
    if (!email || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Enter your email and password.' });
    }

    const { data, error } = await createAuthClient().auth.signInWithPassword({ email, password });
    if (error) {
      // Supabase says different things for a wrong password, an unconfirmed
      // address and a blocked account. Repeating them tells a stranger which
      // emails exist, so there is one answer for all of them.
      if (!error.status || error.status >= 500) {
        console.error('Sign-in service error:', error.message);
        return res.status(503).json({ error: 'The sign-in service is not responding. Try again in a moment.' });
      }
      return res.status(401).json({ error: 'That email and password do not match. Check both and try again.' });
    }

    const { data: user, error: userError } = await loadUser(data.user.id);
    if (userError || !user) return res.status(401).json({ error: 'This account is not set up for the station. Ask an admin to add you.' });

    // Not worth holding up the sign-in for.
    supabaseAdmin.from('users').update({ last_login: new Date().toISOString() }).eq('id', user.id).then(() => {}, () => {});

    res.json(sessionBody(data.session, user));
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Sign-in failed. Try again in a moment.' });
  }
});

// POST /api/auth/refresh: swaps a refresh token for a new session. Tokens last an
// hour; without this everyone was signed out mid-entry and lost what they had typed.
router.post('/refresh', refreshLimiter, async (req, res) => {
  try {
    const { refresh_token } = req.body || {};
    if (typeof refresh_token !== 'string' || !refresh_token) return res.status(400).json({ error: 'refresh_token is required' });

    const { data, error } = await createAuthClient().auth.refreshSession({ refresh_token });
    if (error || !data?.session) {
      if (error && (!error.status || error.status >= 500)) return res.status(503).json({ error: 'The sign-in service is not responding.' });
      return res.status(401).json({ error: 'Your session has ended. Sign in again.' });
    }
    const { data: user, error: userError } = await loadUser(data.user.id);
    if (userError) return res.status(503).json({ error: 'The server could not check your account. Try again in a moment.' });
    if (!user) return res.status(401).json({ error: 'This account is not set up for the station.' });
    res.json(sessionBody(data.session, user));
  } catch (err) {
    console.error('Refresh error:', err.message);
    res.status(500).json({ error: 'Could not renew your session.' });
  }
});

// POST /api/auth/logout
router.post('/logout', authenticate, async (req, res) => {
  try {
    // Revokes the session on the server through the Admin API. Scope 'global' ends
    // every session for this account: attendant accounts are used on shared phones,
    // so a leftover session elsewhere should not outlive a sign-out. The trade-off
    // is that one account open on two devices is signed out of both.
    forgetUser(req.user.id);
    await supabaseAdmin.auth.admin.signOut(req.token, 'global');
    forgetUser(req.user.id);
    res.json({ message: 'Signed out' });
  } catch (err) {
    console.error('Logout error:', err.message);
    res.status(500).json({ error: 'Sign-out did not finish. Close your browser to be safe.' });
  }
});

// POST /api/auth/password: change your own password (the current one is required).
router.post('/password', authenticate, passwordLimiter, async (req, res) => {
  try {
    const { current_password, new_password } = req.body || {};
    if (typeof current_password !== 'string' || !current_password) return res.status(400).json({ error: 'Enter your current password.' });
    const problem = passwordProblem(new_password);
    if (problem) return res.status(400).json({ error: problem });
    if (new_password === current_password) return res.status(400).json({ error: 'The new password must be different from the current one.' });

    const { error: checkError } = await createAuthClient().auth.signInWithPassword({ email: req.user.email, password: current_password });
    if (checkError) return res.status(400).json({ error: 'The current password is not right.' });

    const { error } = await supabaseAdmin.auth.admin.updateUserById(req.user.id, { password: new_password });
    if (error) return res.status(400).json({ error: 'That password was not accepted. Choose a different one.' });
    res.json({ message: 'Password changed' });
  } catch (err) {
    console.error('Password change error:', err.message);
    res.status(500).json({ error: 'Could not change the password.' });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
