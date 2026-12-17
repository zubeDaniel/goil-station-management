const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();
const isProd = process.env.NODE_ENV === 'production';

// Behind a host's proxy every request arrives from the proxy's address, so the
// login limiter below would lock the whole station out together. Set TRUST_PROXY
// to the number of proxies in front of the app (1 on Render, Railway, Fly...).
// It stays off by default because trusting the header with no proxy in front
// would let anyone choose their own address and walk past the limiter.
const trustProxy = parseInt(process.env.TRUST_PROXY || (isProd ? '1' : '0'), 10);
if (trustProxy > 0) app.set('trust proxy', trustProxy);

// This is a JSON API, so it never needs to load or be framed by anything.
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(compression());

// CLIENT_URL may list several origins separated by commas.
const origins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
app.use(cors({ origin: origins, maxAge: 86400 }));
app.use(express.json({ limit: '200kb' }));

// Station figures must not be kept by a shared phone's browser cache.
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// A very high ceiling: a full Excel import posts thousands of rows one by one.
app.use('/api', rateLimit({
  windowMs: 5 * 60 * 1000, limit: 6000, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many requests. Wait a few minutes and try again.' },
}));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/overview', require('./routes/overview'));
app.use('/api/setup', require('./routes/setup'));
app.use('/api/prices', require('./routes/prices'));
app.use('/api/attendants', require('./routes/attendants'));
app.use('/api/meter', require('./routes/meter'));
app.use('/api/tank-stock', require('./routes/tankstock'));
app.use('/api/deliveries', require('./routes/deliveries'));
app.use('/api/creditors', require('./routes/creditors'));
app.use('/api/sales', require('./routes/sales'));
app.use('/api/banking', require('./routes/banking'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/compliance', require('./routes/compliance'));
app.use('/api/shifts', require('./routes/shifts'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/users', require('./routes/users'));
app.use('/api/import', require('./routes/importData'));
app.use('/api/audit', require('./routes/audit'));
app.use('/api/suggestions', require('./routes/suggestions'));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Only errors raised by the request itself (bad JSON, body too large) are
// described to the caller; anything else is logged and kept private.
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err.stack);
  if (res.headersSent) return next(err);
  res.status(status).json({ error: status < 500 ? 'The request could not be read.' : 'Something went wrong on the server.' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`GOIL Station API running on port ${PORT}`);
});
