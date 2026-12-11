require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const http     = require('http');
const express  = require('express');
const cors     = require('cors');
const connectDB = require('./config/db');
const { attachSignaling } = require('./socket');
const { clientOrigins } = require('./config/origins');

const app = express();

connectDB();

// ── Static media ──────────────────────────────────────────────────────────────
const MEDIA_DIR = process.env.MEDIA_DIR || require('path').join(__dirname, 'media');
app.use('/media', express.static(MEDIA_DIR));

app.disable('x-powered-by');
// Behind a proxy (e.g. Render) set TRUST_PROXY=1 so rate limits see real client IPs.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// Basic hardening headers for every API response.
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  next();
});

app.use(cors({ origin: clientOrigins(), exposedHeaders: ['X-Auth-Error', 'Retry-After'] }));
// The payment webhook is signed over the exact bytes sent, so keep them.
app.use(express.json({
  limit: '1mb',
  verify: (req, res, buf) => { if (req.originalUrl.startsWith('/api/orders/payment/webhook')) req.rawBody = buf },
}));

// Reads the Bearer token (if any) into req.auth for every route below.
app.use(require('./middleware/auth').authenticate);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/gallery',        require('./routes/gallery'));
app.use('/api/products',       require('./routes/products'));
app.use('/api/media',          require('./routes/media'));
app.use('/api/students',       require('./routes/students'));
app.use('/api/admissions',     require('./routes/admissions'));
app.use('/api/password',       require('./routes/password'));
app.use('/api/teachers',       require('./routes/teachers'));
app.use('/api/announcements',  require('./routes/announcements'));
app.use('/api/map-locations',  require('./routes/mapLocations'));
app.use('/api/school-profile', require('./routes/schoolProfile'));
app.use('/api/posts',          require('./routes/pagePosts'));
app.use('/api/orders',         require('./routes/orders'));
app.use('/api/portal/assess',  require('./routes/teacherAssess'));  // before /api/portal
app.use('/api/portal',         require('./routes/teacherPortal'));
app.use('/api/classes',        require('./routes/classes'));
app.use('/api/campus-highlights', require('./routes/campusHighlights'));
app.use('/api/library',        require('./routes/library'));
app.use('/api/syllabus',       require('./routes/syllabus'));
app.use('/api/portal/syllabus', require('./routes/teacherSyllabus'));
app.use('/api/portal/media',    require('./routes/teacherMedia'));
app.use('/api/subjects',       require('./routes/subjects'));
app.use('/api/messages',       require('./routes/messages'));
app.use('/api/reports',        require('./routes/reports'));
app.use('/api/house',          require('./routes/houseStudent'));
app.use('/api/conferences',    require('./routes/conferences'));
app.use('/api/settings',       require('./routes/settings'));
// ── Admin portal family ───────────────────────────────────────────────────────
app.use('/api/admin',             require('./routes/adminPortal'));
// Phase 2: specific sub-paths BEFORE house router (house has /:id wildcard)
app.use('/api/approvals',         require('./routes/approvals'));
app.use('/api/admin/approvals',   require('./routes/approvals'));
const { studentClearanceRouter, adminClearanceRouter } = require('./routes/clearance');
app.use('/api/students',          studentClearanceRouter);
app.use('/api/admin/clearance',   adminClearanceRouter);
// Phase 3: remaining portals
app.use('/api/admin/academics',   require('./routes/adminAcademics'));
app.use('/api/admin/data',        require('./routes/adminData'));
app.use('/api/admin/domestic',    require('./routes/adminDomestic'));
app.use('/api/admin/chapel',      require('./routes/adminChapel'));
app.use('/api/admin/library',     require('./routes/adminLibrary'));
app.use('/api/admin/club',        require('./routes/adminClub'));
app.use('/api/admin/media',       require('./routes/adminMedia'));
app.use('/api/admin/pta',         require('./routes/adminPta'));
app.use('/api/admin/records',     require('./routes/adminRecords'));
app.use('/api/admin/files',       require('./routes/adminFiles'));
app.use('/api/admin/management',  require('./routes/adminManagement'));
app.use('/api/admin/accounts',    require('./routes/adminAccounts'));
app.use('/api/admin/placements',  require('./routes/adminPlacements'));
// House LAST — its /:id wildcard must not swallow any of the above
app.use('/api/admin/house-ops',   require('./routes/houseOps'));
app.use('/api/admin/house',       require('./routes/adminHouse'));

app.get('/', (req, res) => res.json({ message: 'Motown API running' }));

// Health check: Render pings this to confirm the service is up.
app.get('/healthz', (req, res) => {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.json({ status: 'ok', db: states[require('mongoose').connection.readyState] || 'unknown' });
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
const server = http.createServer(app);
attachSignaling(server);
server.listen(PORT, () =>
  console.log(`Server running on http://localhost:${PORT}`)
);

// Online payments that were started but never finished give their stock back
// after an hour (utils/orders.js). Demo/cash orders are left for the PTA Office.
const { releaseAbandonedOrders } = require('./utils/orders');
const { paymentConfig } = require('./utils/payments');
console.log(`[payments] provider: ${paymentConfig().provider}`);
setInterval(() => {
  if (require('mongoose').connection.readyState !== 1) return;
  releaseAbandonedOrders(60)
    .then((n) => n && console.log(`[orders] released ${n} unpaid online order(s)`))
    .catch((err) => console.error('[orders] release failed', err.message));
}, 10 * 60 * 1000).unref();

// Scheduled announcements notify people when their publish time arrives.
require('./utils/announce').startAnnounceSweep();

// Graceful error: port already in use — print clear message instead of crashing
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[ERROR] Port ${PORT} is already in use.`);
    console.error(`Run this in PowerShell to free it:`);
    console.error(`  Get-NetTCPConnection -LocalPort ${PORT} | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }\n`);
  } else {
    console.error('[ERROR]', err.message);
  }
  process.exit(1);
});

// Graceful shutdown on Ctrl+C / nodemon restart
process.on('SIGTERM', () => { server.close(); process.exit(0); });
process.on('SIGINT',  () => { server.close(); process.exit(0); });
