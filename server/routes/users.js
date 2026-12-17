const express = require('express');
const router = express.Router();
// Uses req.supabaseAdmin (per-request, actor-attributed) attached by the auth middleware — see middleware/auth.js
const { authenticate, adminOnly, adminOrManager, forgetUser } = require('../middleware/auth');
const { passwordProblem } = require('../lib/password');

const ROLES = ['admin', 'manager', 'viewer'];
const { dbError, fetchAll, today, isRealDate, text } = require('../lib/db');

// GET /api/users
router.get('/', authenticate, adminOrManager, async (req, res) => {
  try {
    const { data, error } = await req.supabaseAdmin
      .from('users')
      .select('id, email, name, role, created_at, last_login')
      .order('name');
    if (error) return dbError(res, error);

    // Whether someone is blocked lives in Supabase Auth, not in the users table.
    // If it can't be read the list still loads, just without that label.
    const blocked = new Set();
    const { data: authList, error: listError } = await req.supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (!listError) {
      (authList?.users || []).forEach(u => { if (u.banned_until && Date.parse(u.banned_until) > Date.now()) blocked.add(u.id); });
    }
    res.json((data || []).map(u => ({ ...u, blocked: blocked.has(u.id) })));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// POST /api/users
router.post('/', authenticate, adminOrManager, async (req, res) => {
  try {
    const { password, role } = req.body;
    const email = text(req.body.email, 254)?.toLowerCase();
    const name = text(req.body.name, 120);

    if (!email || !name || !password || !role) {
      return res.status(400).json({ error: 'email, name, password, and role are required' });
    }

    if (!ROLES.includes(role)) return res.status(400).json({ error: 'role must be admin, manager or viewer' });
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });

    // Manager cannot create admin accounts
    if (req.user.role === 'manager' && role === 'admin') {
      return res.status(403).json({ error: 'Managers cannot create Admin accounts' });
    }

    // Create auth user
    const { data: authData, error: authError } = await req.supabaseAdmin.auth.admin.createUser({
      email, password,
      email_confirm: true,
      user_metadata: { name, role }
    });

    if (authError) {
      const taken = /already|exists|registered/i.test(authError.message || '');
      if (!taken) console.error('Create user failed:', authError.message);
      return res.status(taken ? 409 : 400).json({ error: taken ? 'Someone already has an account with that email.' : 'The account could not be created. Check the email address.' });
    }

    // Update role in users table (trigger creates the row with viewer default).
    // If this fails, we're left with a live Auth account whose users row is
    // stuck at role='viewer' with a name derived from their email — a
    // low-privilege ghost account, silently wrong. Roll the Auth account
    // back rather than leaving that half-created state around; this is the
    // mirror image of the orphan-cleanup already done on the delete path.
    const { data, error } = await req.supabaseAdmin
      .from('users')
      .update({ name, role })
      .eq('id', authData.user.id)
      .select()
      .single();

    if (error) {
      const { error: rollbackError } = await req.supabaseAdmin.auth.admin.deleteUser(authData.user.id);
      if (rollbackError) {
        console.error('Failed to roll back orphaned auth account', authData.user.id, rollbackError.message);
        return res.status(500).json({
          error: `User creation failed and automatic cleanup also failed. An orphaned account (${email}) may exist — an Admin should check User Management and remove it manually if present.`
        });
      }
      return dbError(res, error);
    }

    res.status(201).json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// PUT /api/users/:id
router.put('/:id', authenticate, adminOrManager, async (req, res) => {
  try {
    const { role } = req.body;
    const name = text(req.body.name, 120);
    if (role !== undefined && !ROLES.includes(role)) return res.status(400).json({ error: 'role must be admin, manager or viewer' });
    if (name === '') return res.status(400).json({ error: 'Name is required' });

    // Get target user. Error explicitly captured and checked — .single()
    // throws when the ID doesn't exist, and swallowing that silently here
    // meant a nonexistent-user PUT fell through to the final UPDATE's own
    // .single() failure instead, surfacing as a raw 500 with a leaked
    // Postgres message rather than a clean 404. No security implication
    // (the request still failed either way, before touching any data) —
    // this is a correctness/consistency fix, not a vulnerability fix.
    const { data: target, error: targetError } = await req.supabaseAdmin
      .from('users')
      .select('role')
      .eq('id', req.params.id)
      .single();

    if (targetError || !target) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Nobody can change their own role — prevents accidental self-demotion/lockout
    if (req.params.id === req.user.id && role && role !== req.user.role) {
      return res.status(403).json({ error: 'You cannot change your own role' });
    }

    // Manager cannot touch admin accounts or elevate to admin
    if (req.user.role === 'manager') {
      if (target?.role === 'admin' || role === 'admin') {
        return res.status(403).json({ error: 'Managers cannot modify Admin accounts or assign Admin role' });
      }
    }

    const { data, error } = await req.supabaseAdmin
      .from('users')
      .update({ name, role })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) return dbError(res, error);
    forgetUser(req.params.id); // the new role applies from their next click
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user' });
  }
});

// PUT /api/users/:id/access (admin only): block or restore sign-in.
// Deleting is impossible for anyone who has ever recorded something, because the
// audit log points at them, so this is how access is removed when someone leaves.
router.put('/:id/access', authenticate, adminOnly, async (req, res) => {
  try {
    const { blocked } = req.body;
    if (typeof blocked !== 'boolean') return res.status(400).json({ error: 'blocked must be true or false' });
    if (req.params.id === req.user.id) return res.status(403).json({ error: 'You cannot block your own account' });
    const { error } = await req.supabaseAdmin.auth.admin.updateUserById(req.params.id, { ban_duration: blocked ? '876000h' : 'none' });
    if (error) {
      console.error('Access change failed:', error.message);
      return res.status(error.status === 404 ? 404 : 500).json({ error: error.status === 404 ? 'User not found' : 'Access could not be changed.' });
    }
    forgetUser(req.params.id);
    res.json({ id: req.params.id, blocked });
  } catch (err) {
    res.status(500).json({ error: 'Failed to change access' });
  }
});

// PUT /api/users/:id/password (admin only): set a new password for someone locked out.
router.put('/:id/password', authenticate, adminOnly, async (req, res) => {
  try {
    if (req.params.id === req.user.id) return res.status(400).json({ error: 'Use "Change password" in your own account menu.' });
    const problem = passwordProblem(req.body.password);
    if (problem) return res.status(400).json({ error: problem });
    const { error } = await req.supabaseAdmin.auth.admin.updateUserById(req.params.id, { password: req.body.password });
    if (error) return res.status(400).json({ error: 'That password was not accepted. Choose a different one.' });
    forgetUser(req.params.id);
    res.json({ message: 'Password set' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to set the password' });
  }
});

// DELETE /api/users/:id — Admin only
router.delete('/:id', authenticate, adminOnly, async (req, res) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(403).json({ error: 'You cannot delete your own account' });
    }

    // Ask first. The audit log keeps a link to everyone who has changed anything,
    // and the delete would fail half way with an unexplained database error.
    const { data: history, error: historyError } = await req.supabaseAdmin
      .from('audit_log').select('id').eq('changed_by', req.params.id).limit(1);
    if (historyError) return dbError(res, historyError);
    if (history && history.length) {
      return res.status(409).json({ error: 'This person has records in the audit log, so the account has to stay. Block their access instead.' });
    }

    const { error: authError } = await req.supabaseAdmin.auth.admin.deleteUser(req.params.id);

    // If the auth account is already gone (e.g. a previous delete attempt removed
    // it but left this database row behind), don't treat that as fatal — proceed
    // to clean up the leftover row instead of erroring on every retry forever.
    if (authError && !/not.?found|does not exist/i.test(authError.message || '')) {
      console.error('Delete user failed:', authError.message);
      return res.status(409).json({ error: 'This account is linked to station records and cannot be deleted. Block their access instead.' });
    }

    const { error: deleteError } = await req.supabaseAdmin
      .from('users')
      .delete()
      .eq('id', req.params.id);

    if (deleteError) return dbError(res, deleteError);
    forgetUser(req.params.id);
    res.json({ message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

module.exports = router;