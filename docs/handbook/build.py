# Builds the Motown project handbook: HTML -> PDF (Chromium), two passes so
# the contents page carries real page numbers.
import json, re, html, subprocess, os, datetime
from pathlib import Path

HB = Path(__file__).parent
R = HB.parents[1]
inv = json.loads((HB / 'inventory.json').read_text())
files = {o['f']: o for o in json.loads((HB / 'files.json').read_text())}

# Routes registered in a loop (adminData.js addRoutes) show as /${path}: list
# them once per collection with the Data mode each needs.
for _f, _e in inv['endpoints'].items():
    _out = []
    for ep in _e['eps']:
        if '${path}' in ep['path'] and _f == 'adminData.js':
            for col, mode in (('students', 'student'), ('teachers', 'teacher')):
                _out.append({**ep, 'path': ep['path'].replace('${path}', col), 'guards': ep['guards'].replace('requireMode(kind)', f"requireMode('{mode}')")})
        else:
            _out.append(ep)
    _e['eps'] = _out
E = html.escape

# ── tiny HTML helpers ────────────────────────────────────────────────────────
TOC = []          # (level, number, title, id)
counters = [0, 0, 0]

def H(level, title):
    """Numbered heading; level 1 starts a new page."""
    counters[level - 1] += 1
    for i in range(level, 3):
        counters[i] = 0
    num = '.'.join(str(c) for c in counters[:level])
    hid = 'h-' + num.replace('.', '-')
    TOC.append((level, num, title, hid))
    tag = {1: 'h1', 2: 'h2', 3: 'h3'}[level]
    return f'<{tag} id="{hid}"><span class="num">{num}</span> {E(title)}</{tag}>'

def P(text):
    return f'<p>{text}</p>'

def UL(items, cls=''):
    return f'<ul class="{cls}">' + ''.join(f'<li>{i}</li>' for i in items) + '</ul>'

def OL(items):
    return '<ol>' + ''.join(f'<li>{i}</li>' for i in items) + '</ol>'

def T(headers, rows, cls='', widths=None):
    cg = ''
    if widths:
        cg = '<colgroup>' + ''.join(f'<col style="width:{w}">' for w in widths) + '</colgroup>'
    th = ''.join(f'<th>{h}</th>' for h in headers)
    tb = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<table class="{cls}">{cg}<thead><tr>{th}</tr></thead><tbody>{tb}</tbody></table>'

def CODE(text):
    return f'<pre>{E(text.strip())}</pre>'

def NOTE(text, kind='info'):
    label = {'info': 'Note', 'warn': 'Careful', 'tip': 'Tip'}[kind]
    return f'<div class="callout {kind}"><b>{label}</b> {text}</div>'

def c(x):
    return f'<code>{E(x)}</code>'

def fdesc(path, override=None):
    if override:
        return override
    d = files.get(path, {}).get('desc', '')
    return E(d) if d else ''

# ── access labels for API guards ─────────────────────────────────────────────
def access(guards):
    g = guards
    out = []
    for m in re.finditer(r"requireAdminPortal\(([^)]*)\)", g):
        ps = [x.strip(" '\"") for x in m.group(1).split(',') if x.strip()]
        out.append('Admin: ' + '/'.join(ps) + (' (+Mgmt)' if 'management' not in ps else ''))
    for m in re.finditer(r"requireUser\(([^)]*)\)", g):
        ks = [x.strip(" '\"") for x in re.split(r"[ ,]+", m.group(1)) if x.strip(" '\"")]
        out.append('/'.join(k.capitalize() for k in ks) if ks else 'Signed in')
    if 'requireAdminAny' in g: out.append('Any admin')
    if 'requireHouseOwn' in g: out.append('Housemaster (own house)')
    if 'requireHouseSenior' in g: out.append('Senior housemaster')
    if 'requireMode(' in g:
        m = re.search(r"requireMode\('(\w+)'\)", g)
        out.append(f'Data mode: {m.group(1)}' if m else 'Data mode: student for /students…, teacher for /teachers…')
    if 'mustBeSelf' in g: out.append('own account')
    if re.search(r'Limiter\b|limiter\b', g): out.append('rate-limited')
    if 'upload.' in g: out.append('file upload')
    if 'mediaOnly' in g: out.append('Admin: media (+Mgmt)')
    if 'accountsOnly' in g: out.append('Admin: accounts (+Mgmt)')
    return ', '.join(dict.fromkeys(out))

FILE_ACCESS_NOTE = {
    'adminFiles.js': 'Data (mode record) or Media, + Mgmt',
    'adminPlacements.js': 'Data (mode student) + Mgmt',
    'adminRecords.js': 'Data (mode record) + Mgmt',
    'houseOps.js': 'House or Domestic (+Mgmt); per-house checks inside',
}

def endpoint_rows():
    """[(mount prefix, file, [rows])] for every mounted router."""
    mounts = list(inv['mounts'])
    # clearance has two routers on two mount points
    mounts.insert([m['file'] for m in mounts].index('adminAcademics.js'), {'prefix': '/api/students', 'file': 'clearance.js#student'})
    mounts.insert([m['file'] for m in mounts].index('adminAcademics.js'), {'prefix': '/api/admin/clearance', 'file': 'clearance.js#admin'})
    seen = set()
    out = []
    for m in mounts:
        f = m['file']
        router = None
        if '#' in f:
            f, which = f.split('#'); router = 'studentClearanceRouter' if which == 'student' else 'adminClearanceRouter'
        key = (m['prefix'], f, router)
        if key in seen: continue
        seen.add(key)
        e = inv['endpoints'][f]
        file_guard = '; '.join(e['uses'])
        rows = []
        for ep in e['eps']:
            if router and ep['router'] != router: continue
            path = ep['path']
            if '${path}' in path:
                for p in ('gallery', 'posts'):
                    rows.append((ep['method'], m['prefix'] + path.replace('${path}', p), access(file_guard + ' ' + ep['guards'])))
                continue
            if '${kind}' in path:
                for k in ('like', 'save'):
                    rows.append((ep['method'], m['prefix'] + path.replace('${kind}', k), access(file_guard + ' ' + ep['guards'])))
                continue
            full = (m['prefix'].rstrip('/') + ('' if path == '/' else path)) or '/'
            rows.append((ep['method'], full, access(file_guard + ' ' + ep['guards']) or FILE_ACCESS_NOTE.get(f, '') or 'Public'))
        # reactions are added to the gallery and posts routers
        if f in ('gallery.js', 'pagePosts.js'):
            for ep in inv['endpoints']['reactions.js']['eps']:
                paths = [ep['path'].replace('${kind}', k) for k in ('like', 'save')] if '${kind}' in ep['path'] else [ep['path']]
                for pth in paths:
                    rows.append((ep['method'], m['prefix'] + pth, (access(ep['guards']) or 'Public') + ' · reactions.js'))
        for i, r in enumerate(rows):
            if not r[2]:
                rows[i] = (r[0], r[1], FILE_ACCESS_NOTE.get(f, 'Public'))
        out.append((m['prefix'], f, e, rows))
    return out

# ── models, grouped by the section headers in schema.js ──────────────────────
def model_sections():
    src = (R / 'backend/schema.js').read_text().split('\n')
    header = 'Other'
    found = {}
    for i, line in enumerate(src):
        mh = re.match(r'//\s*(\d+[a-z]?)\.\s+(.*)', line)
        if mh:
            header = mh.group(2).strip()
        mm = re.search(r"mongoose\.model\('(\w+)'", line)
        if mm:
            found[mm.group(1)] = header
    for f in (R / 'backend/models').iterdir():
        s = f.read_text()
        mm = re.search(r"mongoose\.model\('(\w+)'", s)
        if mm and mm.group(1) not in found:
            found[mm.group(1)] = f'models/{f.name}'
    return found

# ── file descriptions where the file's own header isn't a usable summary ─────
OVR = {
 # root / config
 '.github/workflows/ci.yml': 'GitHub Actions: frontend lint + build, backend tests (in-memory MongoDB). Runs on PRs and pushes to main / claude/**.',
 '.gitignore': 'Files git never stores (node_modules, dist, .env, seed-credentials.json…).',
 'README.md': 'Setup, seeds, checks, admission tokens, passwords, payments, known gaps.',
 'TODO.md': 'Old task checklist from the Gallery refactor. Safe to delete or keep as history.',
 'eslint.config.js': 'ESLint rules for the frontend (React hooks, react-refresh).',
 'index.html': 'HTML shell Vite serves; loads Nunito Sans and src/main.jsx.',
 'package.json': 'Frontend scripts/deps (Vite, React 19). Also has shortcuts to start/seed the backend.',
 'vite.config.js': 'Vite config (React plugin only).',
 'scripts/rename-boardwalk-images.cjs': 'One-off: renamed the campus photo files. Not needed again.',
 'assets/codeReport.txt': 'Old generated code report. Reference only.',
 'src/data json/core/shopping-product.json': 'Old static product list. Not imported anywhere.',
 # backend root
 'backend/index.js': 'API entry: env, DB connect, security headers, CORS, JSON body (raw body for webhook), auth, all route mounts, socket.io, abandoned-order sweeper.',
 'backend/socket.js': 'socket.io server: per-user rooms (user:<id>) for live events; Live Conference rooms (access check on join, presence, raise hand, room chat). Exports emitToUser / emitToRoom / isOnline / closeConference.',
 'backend/schema.js': 'All main Mongoose models (≈48) in one file, numbered sections. Money fields round to the pesewa.',
 'backend/package.json': 'Backend scripts: start, dev (nodemon), seed, test. Deps: express, mongoose, socket.io, cloudinary, multer, bcryptjs.',
 'backend/nodemon.json': 'Dev auto-restart: watches routes/models/config/middleware; ignores seeds and schema.js (restart by hand after schema edits).',
 'backend/.env.example': 'Every backend setting with comments. Copy to backend/.env.',
 'backend/config/db.js': 'Connects to MONGO_URI; exits the process if it can\'t.',
 'backend/config/cloudinary.js': 'Cloudinary SDK configured from CLOUDINARY_* env vars.',
 'backend/middleware/auth.js': 'Session tokens (v1.), tickets (t1.), authenticate, requireUser, mustBeSelf, rateLimit (MongoDB-backed), loginLimiter, socket auth.',
 'backend/middleware/adminAuth.js': 'Admin guards: requireAdminAny, requireAdminPortal(...portals) (Management passes all), requireHouseSenior, requireHouseOwn.',
 'backend/middleware/upload.js': 'multer → Cloudinary storage (folder motown/<folder>). Images/audio; PDFs only in library, syllabus, supplier-docs folders. 10 MB max.',
 'backend/models/Counter.js': 'Named atomic counters (applicant IDs).',
 'backend/models/GalleryImage.js': 'Legacy re-export used only by seed.js.',
 'backend/models/Product.js': 'Legacy re-export used only by seed.js.',
 'backend/models/Student.js': 'Re-exports Student from schema.js (kept for old imports).',
 'backend/models/OutboxMessage.js': 'Every token SMS/email (demo or real) with status.',
 'backend/models/PlacedStudent.js': 'Students posted by the placement system + their admission token and deliveries.',
 'backend/models/RateLimitHit.js': 'Rate-limit counters; TTL index deletes them when the window ends.',
 'backend/data/aboutContent.js': 'Default About-page content (used by seedAbout / fallback).',
 'backend/utils/aboutProfile.js': 'About page (SchoolProfile) shape and cleaner: drops unknown fields, caps lengths.',
 'backend/utils/applicantId.js': 'Next ACH-P-NNN applicant ID from an atomic counter (numeric max seed).',
 'backend/utils/conferences.js': 'Live conferences: who may create, audience rules, who may see / join / manage, join codes, time limits.',
 'backend/utils/curriculum.js': 'Programmes and subjects: 4 core + 4 electives per class; aliases match Subject names.',
 'backend/utils/notify.js': 'Sends admission tokens by SMS/email. demo = store in Outbox only; arkesel/hubtel/smtp are stubs.',
 'backend/utils/orders.js': 'Order status rules: cancel → restock once, no reopen, no cancel after Fulfilled; releaseAbandonedOrders().',
 'backend/utils/password.js': 'Password rules, temporary passwords, change tickets, resetToTemporary().',
 'backend/utils/payments.js': 'Paystack integration (initialize, verify, webhook signature) with demo fallback.',
 'backend/utils/placement.js': 'Token codes, index/phone/name normalising, CSV row parsing, assignToken().',
 'backend/utils/seedPassword.js': 'Random seed passwords; --reset-passwords flag handling.',
 'backend/utils/settingsSchema.js': 'Allowed user settings + defaults (server copy of src/config/settingsSchema.js).',
 'backend/utils/syllabus.js': 'Syllabus helpers shared by public, Teacher Portal and Academics routes: input cleaning, term/week maths, progress.',
 # frontend shell
 'src/main.jsx': 'Boot: attaches auth to fetch, applies saved settings before paint, wraps App in Router + Admin auth + Socket + Notch + Theme + Settings providers.',
 'src/App.jsx': 'All URL routes. Signed-in users at / are sent to their home. Admin pages wrapped in PortalGuard.',
 'src/App.css': 'Old Vite starter CSS (mostly unused).',
 'src/layout/Layout.jsx': 'App shell: Topbar, Sidebar, notch, load screen, message alerts; Suspense around the page; side-menu groups by session.',
 'src/routes/routes.js': 'Lazy imports for every page (code-splitting).',
 'src/routes/galleryImages.js': 'Built-in gallery/page items shown until real ones are uploaded.',
 'src/routes/shopProducts.js': 'Built-in shop products, categories and billboard slides (fallback).',
 'src/config/api.js': 'API base URL: VITE_API_URL or http://localhost:5000.',
 'src/config/searchConfig.js': 'Old topbar search helper. Not imported (unused).',
 'src/contexts/AdminAuthContext.jsx': 'Admin session (localStorage adminPortalSession): login(), logout(), apiFetch() with Bearer token.',
 'src/contexts/NotchContext.jsx': 'Text or tab buttons shown in the top notch.',
 'src/contexts/TopbarContext.jsx': 'Old topbar context. Not imported (unused).',
 'src/hooks/useAdminPortal.js': 'Admin page setup: notch title, side menu, search; returns the session or redirects.',
 # components
 'src/components/Badge.jsx': 'Interactive Achimota shield; keys open campus-highlight popups (data from /api/campus-highlights).',
 'src/components/BadgeIcon.jsx': 'Small static shield. Not imported (unused).',
 'src/components/Chatbox.jsx': 'Old placeholder chat box. Not imported (unused).',
 'src/components/GalleryModal.jsx': 'Full-screen gallery viewer: arrows, swipe on phones, preloading, zoom, likes, share, comments.',
 'src/components/ImageCard.jsx': 'Gallery card: reserves space by aspect ratio, fades in, like count; compact on narrow phones.',
 'src/components/LoadScreen.jsx': 'Badge splash on first load and when moving to another page (not when opening a photo; see config/pagePath.js).',
 'src/components/LoadingBadge.jsx': 'Animated shield used as a loader.',
 'src/components/LoadingFallback.jsx': 'Old Suspense fallback. Not imported (unused).',
 'src/components/Payment-portal.jsx': 'Practice payment dialog (MoMo/card → OTP → success) used in demo checkout. Takes no money.',
 'src/components/PostPortal.jsx': 'Rich-text composer (Write / Preview, formatting, images) for Page posts and announcements.',
 'src/components/ShareDialog.jsx': 'Share sheet: native share, copy link, social links; counts shares.',
 'src/components/Sidebar.jsx': 'Left navigation with collapsible groups.',
 'src/components/SignInButton.jsx': 'Top-right account button and menu.',
 'src/components/SignInGateModal.jsx': 'Asks a guest to sign in (student/teacher/admin) before liking, saving, borrowing…',
 'src/components/ThemeToggle.jsx': 'Theme switcher (light, dark, ocean, forest, sunset).',
 'src/components/Topbar.jsx': 'Top bar: menu, notch (title or tabs), search, account, theme.',
 'src/components/useImageRotator.js': 'Empty leftover hook. Not imported (unused).',
 'src/components/files/badge_keyData.js': 'Built-in text for the 8 shield keys (fallback for Badge).',
 'src/components/admin/FileLibrary.jsx': 'Cloudinary file browser/uploader for admins (/api/admin/files).',
 'src/components/chat/MessageList.jsx': 'Chat messages: grouping by day, replies, ticks, attachments, long-press actions.',
 'src/components/chat/VoiceNotePlayer.jsx': 'Plays voice notes with a drawn waveform.',
 'src/components/syllabus/TrackStudent.jsx': 'Student picks programme, form, class and 4 electives to follow completion.',
 'src/utils/masonry.js': 'Old masonry helper. Not imported (unused).',
 # pages
 'src/pages/Home.jsx': 'Guest landing page (shield + menu).',
 'src/pages/Library.jsx': 'Public library: Browse, Digital, Saved, My loans; borrow requests; uploads by students/teachers.',
 'src/pages/NotFound.jsx': '404 page.',
 'src/pages/SignOut.jsx': '"Signed out" confirmation page.',
 'src/pages/Log-in-pages/AdminLogin.jsx': 'Admin sign-in → portal home; forced new password after a reset; "Forgot password?" hint.',
 'src/pages/Log-in-pages/StudentLogin.jsx': 'Student sign-in; Forgot password (request to office); forced new password after reset.',
 'src/pages/Log-in-pages/TeacherLogin.jsx': 'Teacher sign-in; Forgot password; forced new password after reset.',
 'src/pages/Student/PlacementGate.jsx': 'Index number + surname + token form in front of the application.',
 'src/pages/Student/ProspectStudent.jsx': 'Online application, 9 stages (Biometric → Review). Needs a verified admission ticket; placement fields locked.',
 'src/pages/Student/Student.jsx': 'Student portal: Profile, Records, Status, House, Transcript, Clearance.',
 'src/pages/admin/Academics.jsx': 'Academics portal: Overview, Subjects, Completion, Lesson notes, Reports.',
 'src/pages/admin/Accounts.jsx': 'Accounts portal: Shop orders (payment/status, cancel with restock) and Fee debtors.',
 'src/pages/admin/Chapel/Aggrey-chapel.jsx': 'Chapel portal for Aggrey Chapel (wraps ChapelPortal).',
 'src/pages/admin/Chapel/Catholic.jsx': 'Chapel portal for the Catholic Chapel (wraps ChapelPortal).',
 'src/pages/admin/Chapel/ChapelPortal.jsx': 'Chapel services, attendance marking, absences and exemptions.',
 'src/pages/admin/Club.jsx': 'Club portal: members, activities (Management sees all clubs).',
 'src/pages/admin/Data/Placements.jsx': 'Placed students + admission tokens: list, filters, bulk generate/print/send, record modal.',
 'src/pages/admin/Data/Records.jsx': 'Records portal: Database editor, Files, Change log, Approvals.',
 'src/pages/admin/Data/Staff-data.jsx': 'Staff Data portal: teacher directory + password reset.',
 'src/pages/admin/Data/Student-data.jsx': 'Student Data portal: Students (directory + password reset) and Placements & tokens.',
 'src/pages/admin/Data/placements/OutboxTab.jsx': 'Shows every token SMS/email as the recipient sees it (demo).',
 'src/pages/admin/Data/records/DatabaseTab.jsx': 'Pick a collection, search, open a record in RecordEditor.',
 'src/pages/admin/Domestic.jsx': 'Domestic (DC) portal: Cases, From houses (referrals), Clearance, Houses, House logbooks.',
 'src/pages/admin/Library.jsx': 'Library admin: Requests, Loans, Overdue, Uploads, Catalogue.',
 'src/pages/admin/Media.jsx': 'Media portal: Submissions, Gallery, Page, Notices, Map, About, Badge, Files.',
 'src/pages/admin/PtaShop.jsx': 'PTA Shop admin: Products and Banners.',
 'src/pages/admin/academics/SubjectsAdmin.jsx': 'Subjects, topics and resources editor for Academics.',
 'src/pages/admin/media/AboutTab.jsx': 'Edits every About-page section.',
 'src/pages/admin/media/BadgeTab.jsx': 'Edits the 8 shield-key popups.',
 'src/pages/admin/media/GalleryTab.jsx': 'Gallery items: add, edit, publish, delete, comments.',
 'src/pages/admin/media/PostsTab.jsx': 'Page posts: add, edit, publish, delete, comments.',
 'src/pages/admin/media/SubmissionsTab.jsx': 'Teacher submissions waiting for Media review.',
 'src/pages/admin/pta/BannersTab.jsx': 'Shop billboard slides.',
 'src/pages/admin/pta/ProductsTab.jsx': 'Shop products, stock, supplier details and documents.',
 'src/pages/advanced/Chat.jsx': 'Chat: Inbox, Groups, Live Conference, Write Report. Voice/video call in the ⋮ menu are marked coming soon.',
 'src/pages/advanced/Library-Users.jsx': 'Old library page; route now redirects to /library. Unused.',
 'src/pages/advanced/Syllabus.jsx': 'Public syllabus: topics per subject/form, lesson notes, track completion.',
 'src/pages/core/About.jsx': 'About the school (content from /api/school-profile, fallback built in).',
 'src/pages/core/Checkout.jsx': 'Checkout: details, delivery, demo payment or Paystack redirect; Paystack return page.',
 'src/pages/core/Gallery.jsx': 'Public gallery: albums, search, Latest / Most liked, reading-order grid; /gallery/<id> opens a photo.',
 'src/pages/core/Map.jsx': 'Campus map (Leaflet): places, search, live location, walking routes.',
 'src/pages/core/PTA-shop.jsx': 'PTA shop: billboard, categories, cart → checkout.',
 'src/pages/core/Page.jsx': 'School news feed (Page posts) with reactions and comments.',
 'src/pages/core/files/galleryImages.js': 'Old copy of built-in gallery data. Not imported (unused).',
 'src/pages/core/files/pageImages.js': 'Old built-in page images. Not imported (unused).',
 'src/pages/core/files/shopProducts.js': 'Old copy of built-in shop data. Not imported (unused).',
 'src/pages/teacher/PartAssessment.jsx': 'Class assessment entry (scores, grades) for a teacher\'s classes.',
 'src/pages/teacher/PartMedia.jsx': 'Teacher submits Page posts / Gallery items for Media review.',
 'src/pages/teacher/teacher.jsx': 'Teacher portal: Assessment, Schedule, Lesson Notes, Track Completion, Page & Gallery, Profile; HOD: Timetable Builder, Department.',
}
UNUSED = {k for k, v in OVR.items() if 'unused' in v.lower() or 'Not imported' in v}

# ═════════════════════════════════════════════════════════════════════════════
# CONTENT
# ═════════════════════════════════════════════════════════════════════════════
S = []   # body sections (HTML strings)
add = S.append

n_eps = sum(len(r) for *_, r in endpoint_rows())
n_tests = sum(len(re.findall(r'^test\(', f.read_text(), re.M)) for f in (R / 'backend' / 'test').glob('*.test.js'))
models = model_sections()

# 1 ─ Overview
add(H(1, 'Project at a glance'))
add(P('Motown is the Achimota School web platform: a public website (gallery, news, map, shop, library, about) plus portals for students, teachers and eleven admin offices, with live chat and online admission.'))
add(T(['Part', 'What it is'], [
    ['Frontend', 'React 19 single-page app built with Vite. Folder ' + c('src/') + '. Runs in the browser.'],
    ['Backend', 'Node.js + Express REST API with socket.io for live events. Folder ' + c('backend/') + '.'],
    ['Database', 'MongoDB through Mongoose. ' + f'{len(inv["modelFields"])} models / collections.'],
    ['Files', 'Images, audio and PDFs on Cloudinary (folder ' + c('motown/…') + '). Old local files under ' + c('backend/media') + '.'],
    ['Payments', 'PTA Shop: demo (default) or Paystack (Mobile Money / card, GH₵).'],
    ['Messages', 'Admission-token SMS/email: demo Outbox until the school picks providers.'],
    ['Tests / CI', f'node:test + mongodb-memory-server ({n_tests} tests). GitHub Actions on every push to main / claude/** and PRs.'],
], widths=['18%', '82%']))
add(H(2, 'Size of the codebase'))
add(T(['Item', 'Count'], [
    ['API endpoints', str(n_eps)], ['Route files', str(len(inv['endpoints']))], ['Data models', str(len(inv['modelFields']))],
    ['Frontend pages (routes)', '40'], ['Source files (excl. images)', str(len(files))],
    ['Admin portals', '11 (house, academics, data×4 modes, domestic, chapel×2, library, club, media, management, accounts, pta)'],
], widths=['40%', '60%']))
add(H(2, 'Repository layout'))
add(CODE('''
Motown/
├─ index.html, vite.config.js, eslint.config.js, package.json   frontend tooling
├─ src/                     React app
│  ├─ main.jsx, App.jsx     boot + URL routes
│  ├─ layout/ components/ contexts/ hooks/ config/ services/ data/
│  ├─ pages/                one folder per area (core, admin, Student, teacher…)
│  └─ styles/               CSS, mirrors pages/components
├─ backend/
│  ├─ index.js, socket.js   server entry + realtime
│  ├─ schema.js, models/    Mongoose models
│  ├─ routes/               one file per API area
│  ├─ middleware/ utils/ config/ data/ scripts/
│  ├─ seed*.js, enrich*.js  demo / bootstrap data
│  └─ test/                 automated tests
└─ .github/workflows/ci.yml continuous integration
'''))
add(H(2, 'How to find anything (debug path)'))
add(OL([
    'Note the page URL → find it in the <b>Route map</b> (§5.2) → page file.',
    'In the browser DevTools → Network, find the failing ' + c('/api/...') + ' call.',
    'Match its prefix in the <b>API reference</b> (§4.3) → route file and who may call it.',
    'The route file\'s header comment lists each endpoint\'s body and rules.',
    'Data shape → <b>Database models</b> (§7). Then use the <b>Debugging guide</b> (§9).',
]))

# 2 ─ Running locally
add(H(1, 'Running it locally'))
add(H(2, 'Requirements'))
add(UL(['Node.js 20+ (CI uses 22) and npm.', 'MongoDB 7+ locally, or a MongoDB Atlas connection string.', 'Optional: Cloudinary account (uploads), Paystack test keys.']))
add(H(2, 'First run'))
add(CODE('''
git clone <repo-url> Motown && cd Motown
npm install                      # frontend
cd backend && npm install        # backend
cp .env.example .env             # then fill in MONGO_URI, AUTH_SECRET, CLOUDINARY_*
npm run dev                      # API on :5000 (nodemon)
cd .. && npm run dev             # site on :5173
'''))
add(UL([
    'Frontend talks to ' + c('VITE_API_URL') + ' (default ' + c('http://localhost:5000') + '). Put it in a root ' + c('.env') + ' if the API is elsewhere.',
    'Empty database with real accounts only: ' + c('cd backend && npm run create-admin') + ' (one headmaster login; see §2.4).',
    'Demo data: ' + c('cd backend && npm run seed') + '. Passwords for new accounts are random, printed once and saved to ' + c('backend/seed-credentials.json') + ' (git-ignored).',
    'nodemon does not watch ' + c('schema.js') + ': restart the API after editing models.',
]))
add(H(2, 'Everyday commands'))
add(T(['Command', 'Where', 'Does'], [
    [c('npm run dev'), 'root', 'Vite dev server with hot reload'],
    [c('npm run build'), 'root', 'Production build into ' + c('dist/')],
    [c('npm run lint'), 'root', 'ESLint (must stay at 0 errors)'],
    [c('npm run dev'), 'backend', 'API with auto-restart'],
    [c('npm start'), 'backend', 'API without auto-restart (production)'],
    [c('npm test'), 'backend', 'All backend tests (downloads a MongoDB binary the first time)'],
    [c('npm run seed'), 'backend', 'seedAll.js: full demo data set'],
    [c('npm run create-admin'), 'backend', 'createAdmin.js: first Management login on a fresh database (temporary password shown once); ' + c('--reset') + ' for a forgotten one'],
], widths=['26%', '14%', '60%']))
add(H(2, 'Starting with real accounts (no demo data)'))
add(OL([
    c('npm run create-admin -- --username headmaster --name "Headmaster"') + ' in ' + c('backend/') + '. Prints a temporary password once.',
    'Sign in at ' + c('/login/admin') + '; the first sign-in asks for a new password.',
    '<b>Admins</b> for every portal: Management → <i>New account</i> (portal + scope).',
    '<b>Teachers</b>: Data → Staff Data → <i>Add teacher</i>, or <i>Import</i> a CSV.',
    '<b>Students already at the school</b>: Data → Student Data → <i>Add student</i>, or <i>Import</i> a CSV. New intakes still come through Placements and Applications.',
    'Each new teacher/student signs in with their staff/student ID and a temporary password shown once to the office, then chooses their own.',
]))
add(H(2, 'Environment variables'))
ENV_DOC = {
 'MONGO_URI': ('yes', 'MongoDB connection string'),
 'AUTH_SECRET': ('prod', '32+ random chars; signs every session. Changing it signs everyone out'),
 'NODE_ENV': ('prod', 'Set to production: refuses to start without AUTH_SECRET'),
 'PORT': ('', 'API port (default 5000)'),
 'CLIENT_ORIGIN': ('prod', 'Site URL allowed by CORS/socket.io; base for links and Paystack return'),
 'TRUST_PROXY': ('prod', '1 behind a proxy/load balancer so rate limits see real IPs'),
 'CLOUDINARY_CLOUD_NAME': ('uploads', 'Cloudinary account'), 'CLOUDINARY_API_KEY': ('uploads', ''), 'CLOUDINARY_API_SECRET': ('uploads', ''),
 'MEDIA_DIR': ('', 'Folder served at /media (old local files). Default backend/media'),
 'SMS_PROVIDER': ('', 'demo (default) | arkesel | hubtel (stubs)'), 'EMAIL_PROVIDER': ('', 'demo (default) | smtp (stub)'),
 'APPLY_URL': ('', 'Link in token messages. Default CLIENT_ORIGIN/student/prospect'), 'SCHOOL_NAME': ('', 'Name in token messages'),
 'PAYMENT_PROVIDER': ('', 'demo (default) | paystack'), 'PAYSTACK_SECRET_KEY': ('paystack', 'sk_test_… or sk_live_…'),
 'PAYSTACK_CALLBACK_URL': ('', 'Default CLIENT_ORIGIN/pta-shop/checkout'), 'PAYSTACK_BASE_URL': ('', 'Tests only (fake Paystack)'),
 'SEED_STUDENT_PASSWORD': ('', 'Fixed password for seedStudentData.js demo student'),
 'VITE_API_URL': ('prod', 'Frontend build: the API address. Baked in at build time'),
}
add(T(['Variable', 'Needed', 'Meaning', 'Read in'], [
    [c(k), ENV_DOC.get(k, ('', ''))[0], ENV_DOC.get(k, ('', ''))[1], '<small>' + ', '.join(E(x) for x in v[:3]) + (f' +{len(v)-3}' if len(v) > 3 else '') + '</small>']
    for k, v in inv['env'].items()
], widths=['24%', '9%', '40%', '27%'], cls='small'))

# 3 ─ Architecture
add(H(1, 'Architecture'))
add(H(2, 'Request flow'))
add(CODE('''
Browser (React SPA, src/)
   │  fetch /api/...  + Authorization: Bearer <token>   (config/session.js adds it)
   ▼
Express (backend/index.js)
   security headers → CORS(CLIENT_ORIGIN) → JSON body → authenticate (req.auth)
   → route file (backend/routes/*) → guards → Mongoose model → MongoDB
   │                         └─ uploads → multer → Cloudinary
   └─ socket.io (backend/socket.js): user:<id> rooms, conference rooms
'''))
add(H(2, 'Accounts and sessions'))
add(UL([
    '<b>Three account kinds:</b> student (' + c('Student') + '), teacher (' + c('Teacher') + '), admin (' + c('AdminUser') + ', one per office).',
    '<b>Token</b> ' + c('v1.<payload>.<HMAC>') + ' signed with AUTH_SECRET. Lifetime: admin 12 h, teacher/student 7 days.',
    '<b>tokenVersion</b> on each account: a password change/reset bumps it, so every older token stops working (signs out other devices).',
    '<b>Client storage:</b> students/teachers in localStorage ' + c('signedInProfile') + ', admins in ' + c('adminPortalSession') + '.',
    '<b>Expired/invalid token:</b> API answers 401 with header ' + c('X-Auth-Error') + '; the client clears the session and shows "session expired".',
    '<b>Tickets</b> ' + c('t1.…') + ': short-lived signed payloads for one purpose: application ticket (12 h), password-change ticket (15 min).',
    '<b>mustChangePassword</b>: set by an office reset; sign-in then returns only a change ticket, never a session.',
]))
add(H(2, 'Guards (who may call what)'))
add(T(['Guard', 'File', 'Allows'], [
    [c('authenticate'), 'middleware/auth.js', 'Reads the token into req.auth on every request. Never blocks.'],
    [c("requireUser(...kinds)"), 'middleware/auth.js', 'Signed-in users of those kinds (none listed = any).'],
    [c('mustBeSelf({...})'), 'middleware/auth.js', 'IDs in params/body/query must be the caller\'s own. Admins pass.'],
    [c('requireAdminAny'), 'middleware/adminAuth.js', 'Any active admin account.'],
    [c("requireAdminPortal('x')"), 'middleware/adminAuth.js', 'Admins of portal x. <b>Management passes every portal guard.</b>'],
    [c('requireMode(m)'), 'routes/adminData.js', 'Data accounts whose scope.mode is m (or Management).'],
    [c('requireHouseOwn / Senior'), 'middleware/adminAuth.js', 'Own: any house account or Management. Senior: senior housemaster or Management.'],
    [c('rateLimit({...})'), 'middleware/auth.js', 'Counts per key in MongoDB (RateLimitHit, TTL). 429 + Retry-After.'],
], widths=['27%', '25%', '48%']))
add(H(2, 'Admin portals and scopes'))
add(T(['Portal', 'Home page', 'scope', 'Offices'], [
    ['management', '/management', '—', 'Headmaster: accounts, approvals, reports; can open every portal'],
    ['academics', '/admin/academics', '—', 'Subjects, completion, lesson notes'],
    ['data', '/admin/data/…', 'mode: student | teacher | infrastructure | record', 'Student Data (+placements), Staff Data, Infrastructure, Records'],
    ['house', '/admin/house', 'house, level: house | senior', 'Housemasters'],
    ['domestic', '/admin/domestic', '—', 'Disciplinary Committee, clearance'],
    ['chapel', '/admin/chapel/…', 'stream: Aggrey | Catholic', 'Chapels'],
    ['library', '/admin/library', '—', 'Library'], ['club', '/admin/club', 'club', 'One club each'],
    ['media', '/admin/media', '—', 'Public content'], ['accounts', '/admin/accounts', '—', 'Shop orders, fee debtors'],
    ['pta', '/admin/pta-shop', '—', 'Shop products, banners'],
], widths=['13%', '22%', '30%', '35%'], cls='small'))
add(UL(['Home pages: ' + c('src/config/adminRoutes.js') + '. Page access in the browser: ' + c('PortalGuard') + ' (same rules as the API).']))
add(H(2, 'Realtime events (socket.io)'))
add(UL([
    'Client connects with its token (' + c('SocketContext.jsx') + '), emits ' + c('identify') + ' → joins room ' + c('user:<id>') + '.',
    'Server pushes with ' + c('emitToUser(id, event, data)') + ': ' + ', '.join(c(x) for x in ['new-message', 'message-edited', 'messages-delivered', 'messages-read', 'peer-typing', 'group-added', 'group-updated', 'invite-updated', 'report-received', 'report-updated', 'exeat-updated', 'merit-awarded', 'house-notice', 'announcement', 'announcement-review', 'conferences-changed']) + '. Rooms ' + c('role:student') + ' / ' + c('role:teacher') + ' receive announcements as they go live (' + c('utils/announce.js') + ').',
    'Live Conference: ' + ', '.join(c(x) for x in ['join-room', 'room-joined', 'user-joined', 'hand-state', 'peer-hand-state', 'mic-state', 'peer-mic-state', 'chat-message', 'leave-room', 'user-left', 'signal-error', 'conference-ended']) + ' (presence, hands and chat; no audio/video yet).',
    'Behind a proxy, WebSockets must be allowed (Upgrade headers). One API instance only unless a socket.io adapter (e.g. Redis) is added.',
]))
add(H(2, 'Files and uploads'))
add(UL([
    'Uploads go through ' + c('middleware/upload.js') + ' straight to Cloudinary; the database stores the https URL.',
    'Admins browse files at ' + c('/api/admin/files') + ' (Records, Media, Management).',
    'Old ' + c('/media/…') + ' paths are served from MEDIA_DIR. ' + c('node backend/scripts/migrate-media.js') + ' moves them to Cloudinary and rewrites the URLs.',
    'Data saver setting asks Cloudinary for smaller images (' + c('src/config/imageQuality.js') + ').',
    'Badge key sounds are Cloudinary clips per key, with built-in notes as a fallback; Media → Files shows every folder, sounds included.',
]))
add(H(2, 'Settings'))
add(UL([
    'Preferences (theme, text size, notifications, library, gallery…) live in ' + c('SettingsContext') + '. Themes: Auto (follows the device), light, dark, ocean, forest, sunset; a guest\'s theme is kept on sign-in.',
    'Signed in: saved to the account (' + c('/api/settings') + ', model ' + c('UserSettings') + '). Guests: this device only.',
    'Allowed keys/defaults exist twice: ' + c('src/config/settingsSchema.js') + ' and ' + c('backend/utils/settingsSchema.js') + '. <b>Change both together.</b>',
]))

# 4 ─ Backend reference
add(H(1, 'Backend reference'))
add(H(2, 'Server, config, middleware, utilities'))
BACK_GROUPS = [
    ('Entry and config', ['backend/index.js', 'backend/socket.js', 'backend/schema.js', 'backend/config/db.js', 'backend/config/cloudinary.js', 'backend/package.json', 'backend/nodemon.json', 'backend/.env.example']),
    ('Middleware', sorted(f for f in files if f.startswith('backend/middleware/'))),
    ('Utilities', sorted(f for f in files if f.startswith('backend/utils/'))),
    ('Separate model files', sorted(f for f in files if f.startswith('backend/models/'))),
    ('Data and scripts', sorted(f for f in files if f.startswith('backend/data/') or f.startswith('backend/scripts/'))),
]
for title, fl in BACK_GROUPS:
    add(H(3, title))
    add(T(['File', 'Lines', 'Purpose'], [[c(f.replace('backend/', '')), str(files.get(f, {}).get('lines', '')), fdesc(f, OVR.get(f))] for f in fl], widths=['30%', '7%', '63%'], cls='small'))

add(H(2, 'Seed and data scripts'))
add(NOTE('Seeds are for demo/test databases. On the live server run only what the deployment checklist says. Some seeds <b>replace</b> data.', 'warn'))
SEED_NOTES = {
 'createAdmin.js': ('First Management login on an empty database; --reset gives it a new temporary password. Nothing else is created.', 'Safe (live use)'),
 'seedAll.js': ('Full demo data set (every collection). --append keeps existing data.', 'Replaces demo collections'),
 'seed.js': ('Legacy gallery/product seed (/media paths).', 'Legacy, avoid'),
 'seedAbout.js': ('About page content (SchoolProfile).', 'Safe (upsert)'),
 'seedAdminPortals.js': ('19 houses + housemaster logins; assigns students to houses.', 'Reassigns students'),
 'seedPhase3.js': ('Admin logins for the other portals.', 'Safe; passwords kept unless --reset-passwords'),
 'seedCampusHighlights.js': ('8 shield-key popups.', 'Safe (upsert)'),
 'seedCurriculum.js': ('Placeholder topic lists.', 'Safe (adds where missing)'),
 'seedLibrary.js': ('Sample library titles.', 'Safe (adds)'),
 'seedMessages.js': ('Deletes ALL chat messages.', 'DESTRUCTIVE'),
 'seedSampleClub.js': ('One sample club for the club login.', 'Safe'),
 'seedStudent.js': ('One test applicant.', 'Test only'),
 'seedStudentData.js': ('Full profile for demo student.', 'Test only'),
 'seedStudents.js': ('315 demo students (replaces ACH-S-* / STU*).', 'DESTRUCTIVE for students'),
 'seedTeacher.js': ('Subjects, classes, 105 teachers, timetables (replaces demo).', 'DESTRUCTIVE for teachers/classes'),
 'enrichStudents.js': ('Fills demo profile fields for ACH-S-* students.', 'Demo only'),
 'enrichTeachers.js': ('Fills demo profile fields for ACH-T-* teachers.', 'Demo only'),
}
add(T(['Script (backend/)', 'Does', 'Effect'], [[c(k), v[0], ('<b class="bad">' + v[1] + '</b>') if ('DESTRUCT' in v[1] or 'Reassign' in v[1] or 'Replaces' in v[1]) else v[1]] for k, v in SEED_NOTES.items()], widths=['26%', '50%', '24%'], cls='small'))

add(H(2, 'API reference'))
add(UL([
    'Every endpoint, grouped by mount point. Full path = prefix + path. Order in ' + c('index.js') + ' matters (more specific prefixes first).',
    '<b>Access</b>: Public = no sign-in. "Admin: x (+Mgmt)" = admins of portal x, and Management. "rate-limited" = 429 when exceeded.',
    'Request/response details are in each route file\'s header comment.',
]))
for prefix, f, e, rows in endpoint_rows():
    head = ' '.join(e['head'])
    head = re.sub(r'^[\w.]+\s+—\s+\S+\s*', '', head)
    add(f'<h4 class="api">{E(prefix)} <span>routes/{E(f)} · {len(rows)} endpoint{"s" if len(rows) != 1 else ""}</span></h4>')
    if head:
        add(f'<p class="api-desc">{E(head[:260])}</p>')
    add(T(['Method', 'Path', 'Access'], [[f'<span class="m m-{m.lower()}">{m}</span>', c(p), E(a)] for m, p, a in rows], widths=['10%', '52%', '38%'], cls='api'))

# 5 ─ Frontend reference
add(H(1, 'Frontend reference'))
add(H(2, 'Boot sequence'))
add(OL([
    c('index.html') + ' loads ' + c('src/main.jsx') + '.',
    c('installAuthFetch()') + ' wraps fetch: adds the Bearer token to API calls; handles X-Auth-Error.',
    'Saved settings applied to ' + c('<html>') + ' before first paint.',
    'Providers: Router → AdminAuth → Socket → Notch → Theme (next-themes) → Settings → ' + c('App') + '.',
    c('App.jsx') + ' routes → ' + c('Layout') + ' (Topbar, Sidebar, LoadScreen, MessageAlerts) → page (lazy-loaded chunk).',
]))
add(H(2, 'Route map'))
ROUTES = [
 ['/', 'Home', 'Public; signed-in users redirected to their home'], ['/gallery, /gallery/:photoId', 'core/Gallery', 'Public; the photo id opens it (share links)'], ['/page', 'core/Page', 'Public'],
 ['/about', 'core/About', 'Public'], ['/map', 'core/Map', 'Public'], ['/pta-shop', 'core/PTA-shop', 'Public'],
 ['/pta-shop/checkout', 'core/Checkout', 'Public (also Paystack return ?reference=)'], ['/library', 'Library', 'Public; actions need sign-in'],
 ['/announcement', 'advanced/Announcement', 'Public'], ['/syllabus', 'advanced/Syllabus', 'Public; tracking needs sign-in'],
 ['/chat', 'advanced/Chat', 'Signed in'], ['/library-users', '→ /library', 'Redirect'], ['/settings', 'Settings', 'Everyone'], ['/signout', 'SignOut', 'Everyone'],
 ['/login/student', 'Log-in-pages/StudentLogin', 'Public'], ['/login/teacher', 'Log-in-pages/TeacherLogin', 'Public'], ['/login/admin', 'Log-in-pages/AdminLogin', 'Public'],
 ['/student', 'Student/Student', 'Student'], ['/student/prospect', 'Student/ProspectStudent', 'Placed applicant with token'], ['/teacher', 'teacher/teacher', 'Teacher'],
 ['/management', 'Management', 'Admin: management'], ['/admin, /admin/academics', 'admin/Academics', 'Admin: academics'], ['/admin/club', 'admin/Club', 'Admin: club'],
 ['/admin/domestic', 'admin/Domestic', 'Admin: domestic'], ['/admin/house', 'admin/House', 'Admin: house'], ['/admin/library', 'admin/Library', 'Admin: library'],
 ['/admin/media', 'admin/Media', 'Admin: media'], ['/admin/pta-shop', 'admin/PtaShop', 'Admin: pta'], ['/admin/accounts', 'admin/Accounts', 'Admin: accounts'],
 ['/admin/chapel/aggrey-chapel', 'admin/Chapel/Aggrey-chapel', 'Admin: chapel'], ['/admin/chapel/catholic', 'admin/Chapel/Catholic', 'Admin: chapel'],
 ['/admin/data/student-data', 'admin/Data/Student-data', 'Data, mode student'], ['/admin/data/staff-data', 'admin/Data/Staff-data', 'Data, mode teacher'],
 ['/admin/data/infrastructure', 'admin/Data/Infrastructure', 'Data, mode infrastructure'], ['/admin/data/records', 'admin/Data/Records', 'Data, mode record'],
 ['*', 'NotFound', '404'],
]
add(T(['URL', 'Page (src/pages/…)', 'Who'], [[c(a), c(b), w] for a, b, w in ROUTES], widths=['33%', '37%', '30%'], cls='small'))
add(NOTE('Management can open every admin page. PortalGuard shows a clear message to anyone else.', 'info'))

def file_table(prefixes, exclude=()):
    fl = sorted(f for f in files if any(f.startswith(p) for p in prefixes) and not any(f.startswith(x) for x in exclude) and f.endswith(('.js', '.jsx', '.cjs', '.json')))
    rows = []
    for f in fl:
        d = fdesc(f, OVR.get(f)) or '—'
        tag = ' <span class="tag">unused</span>' if f in UNUSED else ''
        rows.append([c(f.replace('src/', '')), str(files[f]['lines']), d + tag])
    return T(['File (src/…)', 'Lines', 'Purpose'], rows, widths=['37%', '7%', '56%'], cls='small')

FRONT_GROUPS = [
    ('Shell, routes, contexts', ['src/main.jsx', 'src/App.jsx', 'src/layout/', 'src/routes/', 'src/contexts/']),
    ('Config, hooks, services, data, utils', ['src/config/', 'src/hooks/', 'src/services/', 'src/data/', 'src/utils/']),
    ('Shared components', ['src/components/']),
    ('Public pages and sign-in', ['src/pages/Home', 'src/pages/Library', 'src/pages/NotFound', 'src/pages/Settings', 'src/pages/SignOut', 'src/pages/Management', 'src/pages/core/', 'src/pages/advanced/', 'src/pages/Log-in-pages/']),
    ('Student and teacher portals', ['src/pages/Student/', 'src/pages/teacher/']),
    ('Admin portals', ['src/pages/admin/']),
]
for title, pf in FRONT_GROUPS:
    add(H(2, title))
    add(file_table(pf))

add(H(2, 'Styles'))
styles = sorted(f for f in files if f.startswith('src/styles/'))
add(UL([
    c('styles/global.css') + ': design tokens (colours, radius, fonts) and the 5 themes via ' + c('[data-theme]') + '. Change colours here first.',
    c('styles/SettingsConfig.css') + ': text size, contrast, motion settings applied to ' + c('<html>') + '.',
    c('styles/admin/AdminKit.css') + ': every admin component (ak-*). Admin pages should reuse it.',
    'Other files mirror their page/component path (e.g. ' + c('styles/core/Checkout.css') + ' ↔ ' + c('pages/core/Checkout.jsx') + ').',
]))
add('<div class="cols">' + ''.join(f'<div>{c(f.replace("src/styles/", ""))}</div>' for f in styles) + '</div>')

add(H(2, 'Browser storage keys'))
add(T(['Key', 'Where', 'Holds'], [
    [c('signedInProfile'), 'localStorage', 'Student/teacher session + profile (token inside)'],
    [c('adminPortalSession'), 'localStorage', 'Admin session (token, portal, scope)'],
    [c('authExpired'), 'sessionStorage', 'Flag to show "session expired" on the sign-in page'],
    [c('motownSettings.v2'), 'localStorage', 'Device copy of settings'],
    [c('achApplicationTicket'), 'sessionStorage', 'Verified admission ticket (this tab only)'],
    [c('teacherPortalPart / Tab, teacherAssessPick'), 'localStorage', 'Teacher portal position'],
    [c('admin*Tab, adminHouseSelected, adminRecordsCollection'), 'localStorage', 'Admin page sections'],
    [c('motown-library-favorites, syllabusProgram, chatRecentEmojis, mapToolDock.v1'), 'localStorage', 'Small UI preferences'],
], widths=['42%', '16%', '42%'], cls='small'))
add(P('Clearing site data in the browser signs the user out and resets these.'))

# 6 ─ UI components (screenshots)
IMG = HB / 'img'
def FIG(name, cap='', w=100):
    src = (IMG / (name + '.jpg')).as_uri()
    capt = f'<figcaption>{cap}</figcaption>' if cap else ''
    return f'<figure style="width:{w}%"><img src="{src}" alt="">{capt}</figure>'
def ROW(*figs):
    return '<div class="figrow">' + ''.join(figs) + '</div>'
def COMP(title, file, does, used=None, props=None):
    bits = [f'<div class="comp"><div class="comp-head"><b>{E(title)}</b> {c(file)}</div><ul>']
    bits.append(f'<li>{does}</li>')
    if props: bits.append(f'<li><b>Props:</b> {props}</li>')
    if used: bits.append(f'<li><b>Used by:</b> {used}</li>')
    bits.append('</ul></div>')
    return ''.join(bits)

add(H(1, 'UI components (with screenshots)'))
add(UL([
    'Shared pieces every page is built from. Change one here and every page that uses it changes.',
    'Colours come from theme tokens in ' + c('styles/global.css') + ', so every component follows the 5 themes. Never hard-code colours.',
    'To retake the screenshots: see ' + c('docs/handbook/screens/README.md') + '. The showcase page renders each component on its own.',
]))

add(H(2, 'App shell'))
add(FIG('s-home', 'Layout: floating top bar, page content and the floating section control (bottom right).'))
add(COMP('Layout', 'layout/Layout.jsx', 'Wraps every page: top bar, sidebar, load screen, message alerts. Picks the sidebar menu for the signed-in role.', 'App.jsx (every route)'))
add(FIG('s-topbar', 'Top bar'))
add(COMP('Topbar', 'components/Topbar.jsx', 'Menu button, theme button, page title "notch", search (pages that pass searchConfig) and the account button. On phones it collapses into the notch.', 'Layout', c('setIsOpen, searchConfig, conversationActions')))
add(ROW(FIG('s-sidebar-open', 'Sidebar open (guest menu)', 56), '<div style="width:44%">' + COMP('Sidebar', 'components/Sidebar.jsx', 'Slide-in navigation. Menu items come from ' + c('src/config') + ' per role (guest, student, teacher, each admin portal). Groups expand; badges show counts.', 'Layout', c('isOpen, setIsOpen, sideMenu, activeMenu')) + COMP('ThemeToggle / Tooltip', 'components/ThemeToggle.jsx, Tooltip.jsx', 'Theme picker (system, light, dark, ocean, forest, sunset). Tooltip draws its label in a portal so it is never clipped.', 'Topbar') + '</div>'))
add(ROW(FIG('c-themetoggle', 'ThemeToggle expanded', 60), FIG('c-tooltip', 'Tooltip on hover', 40)))
add(COMP('LoadScreen, MessageAlerts', 'components/LoadScreen.jsx, MessageAlerts.jsx', 'Badge splash while the first page loads; pop-up alerts on any page for new chat messages and for a decision on your announcement request (from socket.io).', 'Layout'))
add(ROW(FIG('s-sectionnav-open', 'SectionNav with its menu open (Student Data)', 100)))
add(COMP('SectionNav', 'components/admin/SectionNav.jsx', 'Floating "‹ Section ›" switcher at the bottom of portal pages. Arrows step through sections; the middle button opens a menu. Badges show items waiting.', '15 pages: every admin portal, Gallery, About, Map, Syllabus', c('tabs [{id,label,icon,badge}], value, onChange')))

add(H(2, 'AdminKit building blocks'))
add(P('One file, ' + c('components/admin/AdminKit.jsx') + ' (styles ' + c('styles/admin/AdminKit.css') + '), used by 52 files. Use these before writing new UI.'))
add(ROW(FIG('c-buttons', '', 62), FIG('c-pills', '', 38)))
add(T(['Component', 'Use', 'Key props'], [
    [c('Button'), 'All admin buttons', c("variant: primary | ghost | success | danger") + ', ' + c("size='sm'") + ', ' + c('block')],
    [c('Pill'), 'Status labels', c('tone: neutral | accent | success | warning | danger')],
], widths=['18%', '30%', '52%'], cls='small'))
add(ROW(FIG('c-notice', 'Notice: success, error, info', 52), FIG('c-tabs', 'Tabs with icons and counts', 48)))
add(T(['Component', 'Use', 'Key props'], [
    [c('Notice'), 'Result message at the top of a page (error is read out by screen readers)', c('notice {type, text}, onClose')],
    [c('Tabs'), 'Switch views inside a section', c('tabs [{id,label,icon,count}], value, onChange')],
    [c('TabPanel'), 'Slides tab content in from the side moved to', c('direction, key={tab}')],
], widths=['18%', '50%', '32%'], cls='small'))
add(ROW(FIG('c-toolbar', 'Toolbar + SearchInput', 50), FIG('c-stats', 'Stats (numbers count up)', 50)))
add(FIG('c-datatable', 'DataTable with Pill statuses. Below 720 px wide each row becomes a card.', 80))
add(T(['Component', 'Use', 'Key props'], [
    [c('Toolbar') + ', ' + c('SearchInput'), 'Filter row above lists', c('value, onChange, placeholder')],
    [c('Stats') + ' / ' + c('AnimatedNumber'), 'Summary figures', c('items [{label, value, tone}]')],
    [c('DataTable'), 'Every admin list. Shows Empty when there are no rows', c('columns [{key,label,render}], rows, rowKey, onRowClick, empty')],
], widths=['24%', '40%', '36%'], cls='small'))
add(ROW(FIG('c-loading', 'Loading rows', 50), FIG('c-loadingcards', 'Loading cards', 25), FIG('c-empty', 'Empty', 25)))
add(T(['Component', 'Use', 'Key props'], [
    [c('Loading'), 'Skeleton while data loads', c("variant: rows | cards, count, label")],
    [c('Empty'), 'Nothing to show', c('text, icon, action')],
], widths=['18%', '40%', '42%'], cls='small'))
add(ROW(FIG('c-form', 'FormGrid, Field, Toggle', 55), FIG('c-imageupload', 'ImageUpload', 45)))
add(T(['Component', 'Use', 'Key props'], [
    [c('FormGrid') + ', ' + c('Field'), 'Two-column form; field label + hint', c('label, hint, wide')],
    [c('Toggle'), 'On/off switch', c('checked, onChange, label')],
    [c('ImageUpload'), 'Uploads to Cloudinary (' + c('/api/media/upload/:folder') + ') or accepts a pasted URL', c('value, onChange, folder, onError, aspect')],
], widths=['22%', '48%', '30%'], cls='small'))
add(ROW(FIG('m-modal', 'Modal', 50), FIG('m-confirm', 'ConfirmDialog (danger)', 50)))
add(T(['Component', 'Use', 'Key props'], [
    [c('Modal'), 'Edit forms and records. Rendered into ' + c('<body>') + '; Esc or backdrop closes; page scroll locked', c('title, subtitle, onClose, footer, width')],
    [c('ConfirmDialog'), 'Ask before destructive actions', c('title, message, confirmLabel, danger, busy, onConfirm, onCancel')],
], widths=['18%', '50%', '32%'], cls='small'))
add(FIG('c-placeholder', 'PlaceholderSection: built-in content visitors see until real content exists', 80))
add(COMP('PlaceholderSection', 'AdminKit.jsx', 'On Media/PTA pages: shows the fallback items the public page uses, with "Save as real item" to turn one into a database record.', 'Media (gallery, page posts), PTA shop (products, banners)', c('items, live, onAdopt, adoptLabel, hint')))

add(H(2, 'Admin portal components'))
add(FIG('s-admin-data', 'Admin page: Toolbar filters + DataTable (Student Data office).'))
add(FIG('s-record', 'Record editor: Modal + FormGrid, opened by clicking a row.'))
add(COMP('DataDirectory', 'pages/admin/Data/DataDirectory.jsx', 'Generic list + record editor driven by a config (columns, filters, fields, required, passwordReset, importFields). Student-data and Staff-data are configs for it. Adding a sign-in account shows its ID and temporary password once.', 'Student-data, Staff-data'))
add(ROW(FIG('s-account-created', 'Add teacher: sign-in ID and temporary password, shown once', 50), FIG('s-account-import-preview', 'Import: columns matched by header name, preview', 50)))
add(FIG('s-account-import', 'Import result: rows not added (with row numbers) and the sign-in list to download, print as slips or copy', 80))
add(COMP('ImportAccounts / SignInList', 'pages/admin/Data/accounts/*', 'CSV (or pasted Excel rows) → column mapping → preview → sent in batches of 50 to ' + c('…/import') + '. Good rows are added; bad rows come back with their row number and reason. SignInList offers Download (CSV), Print slips and Copy.', 'DataDirectory', c('kind, endpoint, fields [{key,label,required,aliases,example}]')))
add(ROW(FIG('e-password-reset', 'PasswordResetPanel after a reset', 60), '<div style="width:40%">' + COMP('PasswordResetPanel', 'components/admin/PasswordResetPanel.jsx', 'Inside a record: reset → temporary password shown once with Copy; marks forced change. Audit-logged.', 'DataDirectory, Management (admin users)', c('endpoint, record, name, onReset')) + COMP('StudentPicker', 'components/admin/StudentPicker.jsx', 'Search-as-you-type student chooser (name or ID).', 'Accounts, Chapel, Club, Domestic', c('value, onChange, placeholder')) + '</div>'))
add(ROW(FIG('s-portalguard', 'PortalGuard: Library account opening the Media page', 50), FIG('s-filelibrary', 'FileLibrary (warning shows Cloudinary not configured)', 50)))
add(COMP('PortalGuard', 'components/admin/PortalGuard.jsx', 'Wraps admin routes in App.jsx. Wrong portal/mode → StatusScreen with "Go to your portal" and "Sign in with another account". Management passes.', 'App.jsx', c('portal, mode')))
add(COMP('FileLibrary', 'components/admin/FileLibrary.jsx', 'Browse, upload and delete Cloudinary files by folder and type; shows which records use a file before delete.', 'Media (Files), Data Records', c('notify, defaultFolder')))
add(COMP('ReportsDesk', 'components/admin/ReportsDesk.jsx', 'Incident reports inbox for an office: read, reply, change status (live via socket).', 'Academics, House, Management', c('notify, portal')))
add(ROW(FIG('c-status', 'StatusScreen kind="network"', 50), FIG('c-status-forbidden', 'StatusScreen kind="forbidden"', 50)))
add(COMP('StatusScreen', 'components/StatusScreen.jsx', 'Full-panel message for loading, auth, forbidden, notfound, network, server.', 'PortalGuard, Student, NotFound', c('kind, title, message, actions [{label,onClick}], detail')))

add(H(2, 'Public site components'))
add(FIG('s-gallery', 'Gallery: header with counts and Latest / Most liked, grid filled in reading order, SectionNav for albums.'))
add(FIG('s-gallerymodal', 'GalleryModal: viewer, likes, share, comments.'))
add(COMP('ImageCard / GalleryModal', 'components/ImageCard.jsx, GalleryModal.jsx', 'Card with like count, share and open; modal with arrows, swipe on phones, zoom and comments (guests are asked to sign in). Each open photo has its own address ' + c('/gallery/<id>') + ': Back closes it, shared links open it, a missing photo shows a notice.', 'Gallery', c('image, liked, likes, compact, onLike, onShare, onOpen')))
add(ROW(FIG('m-share', 'ShareDialog', 50), FIG('m-gate', 'SignInGateModal', 50)))
add(COMP('ShareDialog / SignInGateModal', 'components/ShareDialog.jsx, SignInGateModal.jsx', 'Copy link / share to apps; prompt guests to sign in before like, save, comment or tracking.', 'Gallery, Page, Library, Syllabus', c('action ("like", "save", "comment", "track"), onClose')))
add(FIG('s-library', 'Library: BookCover (uploaded cover, or a generated cloth cover with the title).'))
add(COMP('BookCover / LibraryDialog', 'components/BookCover.jsx, LibraryDialog.jsx', 'Cover with fallback colour from the title; dialog for borrow/reserve results.', 'Library, admin Library', c('book, children (overlays)')))
add(ROW(FIG('e-payment', 'Payment portal (demo mode) in checkout', 50), FIG('e-admission-gate', 'Admission token gate', 50)))
add(COMP('Payment-portal', 'components/Payment-portal.jsx', 'Checkout payment steps: method → details → verify. Demo mode shows a warning; Paystack mode redirects to Paystack.', 'Checkout'))
add(FIG('s-announcements', 'Announcements: priority filters, pinned and dated groups, read state; staff see their submissions.', 80))
add(ROW(FIG('s-ann-request', 'A student\'s announcement request (Low/Medium, Everyone/Students)', 55), FIG('s-ann-queue', 'Media → Submissions: marked "Student request"', 45)))
add(COMP('PostPortal', 'components/PostPortal.jsx', 'Rich post editor (Write / Preview keep the same text), used for Page posts and announcements (the visibility chip is hidden for announcements, which pick their own audience). ' + c('initial') + ' and ' + c('note') + ' props reopen a submission for editing.', 'Announcement, Page'))

add(H(2, 'Sign-in and account'))
add(ROW(FIG('s-login', 'Login page', 50), FIG('s-forgot', 'ForgotPassword', 50)))
add(COMP('Login pages + PasswordRecovery', 'pages/Log-in-pages/*, components/PasswordRecovery.jsx', 'Student/teacher/admin sign-in. ForgotPassword sends a reset request; ChooseNewPassword appears after signing in with a temporary password.', 'Login pages', c('role, idLabel, placeholder, onBack')))
add(ROW(FIG('s-settings', 'Settings', 50), FIG('s-chat', 'Chat (Inbox, Groups, Live Conference, Write Report)', 50)))
add(COMP('Chat components', 'components/chat/*', 'MessageList, MessageComposer (emoji, attachments, voice notes), MessageTicks (sent/delivered/read), CreateGroupDialog, GroupInviteCard, ReportPanel, AttachmentLightbox.', 'advanced/Chat'))
add(ROW(FIG('s-conf-create', 'New live conference: type, audience, classes, start now or schedule', 50), FIG('s-conf-list', 'Live now / Coming up, with the host\'s join codes', 50)))
add(ROW(FIG('s-conf-room', 'Conference room (teacher): people, raised hands, room chat; audio and video coming soon', 62), FIG('s-conf-phone', 'The same room on a phone (student)', 26)))
add(COMP('LiveConference', 'components/chat/LiveConference.jsx', 'Chat → Live Conference: list of conferences open to me, join with a code, create dialog (teachers and admins), and the full-screen room. Mic and camera show a coming-soon note. Refreshes on ' + c('conferences-changed') + '.', 'advanced/Chat', c('setHideTopbar')))

# 7 ─ Data models
add(H(1, 'Database (MongoDB) models'))
add(UL([
    'All schemas live in ' + c('backend/schema.js') + ' (sections numbered as below), except the files in ' + c('backend/models/') + '.',
    'Edit a schema → restart the API by hand (' + c('nodemon.json') + ' ignores schema.js and seed files).',
    c('npm run schema') + ' (in backend/) registers every collection and builds its indexes.',
    'Indexes are created by Mongoose on start-up. On a large live database, build new indexes during quiet hours.',
]))
mf = inv['modelFields']
by_sec = {}
for name, sec in models.items():
    by_sec.setdefault(sec, []).append(name)
for sec, names in by_sec.items():
    add(f'<h4 class="model-sec">{E(re.sub(r"^[A-Z][A-Z &/-]+(?=\s|$)", lambda m: m.group(0).title(), sec))}</h4>')
    rows = []
    for n in sorted(names):
        m = mf.get(n, {})
        fl = ', '.join(m.get('fields', []))
        idx = '; '.join(m.get('indexes', [])) or '—'
        rows.append([f'<b>{E(n)}</b><br><span class="dim">{E(m.get("collection", ""))}</span>', E(fl), E(idx)])
    add(T(['Model / collection', 'Fields', 'Indexes'], rows, widths=['22%', '53%', '25%'], cls='small model'))
add(NOTE(c('Admin') + ' (admins) and ' + c('House') + ' (houses) are legacy models: no route queries them. Live data uses ' + c('AdminUser') + ' and ' + c('AchiHouse') + '. Check that the collections are empty before removing them.', 'info'))

# 7 ─ Key flows
add(H(1, 'Key flows, step by step'))
add(H(2, 'Sign-in and sessions'))
add(OL([
    'Login page POSTs to ' + c('/api/students/login') + ', ' + c('/api/teachers/login') + ' or ' + c('/api/admin/login') + ' (rate-limited).',
    'Server checks the bcrypt hash, returns a ' + c('v1.') + ' token (HMAC with AUTH_SECRET) + profile.',
    'Client stores it (' + c('signedInProfile') + ' / ' + c('adminPortalSession') + '); ' + c('authFetch') + ' sends it as ' + c('Authorization: Bearer') + '.',
    'Every request: ' + c('requireUser') + ' verifies signature, expiry and ' + c('tokenVersion') + ' (raise it to sign one user out everywhere).',
    'Bad/expired token → 401 + ' + c('X-Auth-Error') + ' → client clears the session and sends the user to sign-in.',
    'Lifetimes: admin 12 h, teacher/student 7 days. Changing AUTH_SECRET signs everyone out.',
]))
add(H(2, 'Passwords: change, forgot, reset'))
add(OL([
    'Change: profile → "Change password" (old + new; rules in ' + c('utils/password.js') + ' checkNewPassword). Raises tokenVersion.',
    'Forgot: ' + c('POST /api/password/forgot') + ' marks ' + c('passwordResetRequestedAt') + '. Answer is always generic.',
    'Office: Student/Staff Data (or Management for admins) sees "Password reset requests", resets → temporary ' + c('xxxxx-xxxxx') + ' password shown once.',
    'User signs in with it → server returns ' + c('mustChangePassword') + ' + a 15-min change ticket, no session.',
    'User picks a new password → ' + c('POST /api/password/set') + ' → normal session.',
]))
add(H(2, 'Adding teachers and students'))
add(OL([
    'Office opens Staff Data or Student Data → <i>Add</i> (one) or <i>Import</i> (CSV, ≤500 rows per request; the page sends 50 at a time).',
    c('POST /api/admin/data/teachers') + ' / ' + c('…/students') + ' (or ' + c('…/import') + '), guarded by ' + c('requireMode') + '. Cleaning and checks: ' + c('utils/accounts.js') + ' (options matched case-insensitively, e.g. "shs 2" → "SHS 2").',
    'Sign-in ID = staff/student ID typed in, or the next from a counter (' + c('ACH-T-001') + ', ' + c('ACH-S-0001') + '; the counter starts past IDs already used). Duplicate IDs and emails are refused.',
    'A temporary password is set with ' + c('mustChangePassword') + '; it is returned once and the first sign-in forces a new one (see Passwords).',
    'Only Management can create an HOD / HOD assistant. Each addition is audit-logged (' + c('create') + ', or ' + c('account_import') + ' for a batch).',
]))
add(H(2, 'Announcements: submission → Media approval → live'))
add(OL([
    'Media (and Management) publish directly. Anyone else\'s ' + c('POST /api/announcements') + ' answers 202: the notice is saved with ' + c('submission.state = pending') + ' and an Approval for Media.',
    '<b>Students</b> can send an announcement request (button "Request an announcement"): audience Everyone or Students only, priority Low or Medium, and at most 3 requests waiting at once (429 after that). The submission records ' + c('fromKind') + ', ' + c('studentId') + ' and ' + c('studentClass') + '; Media sees it marked "Student request" with the class and house.',
    'The author sees it under "My submissions" (' + c('GET /api/announcements/mine') + '): edit to resubmit, or withdraw.',
    'Media → Submissions: approve (publishes now), request changes (note back to the author) or reject (' + c('/api/admin/media/submissions/announcements/:id/review') + '). The author gets a socket ' + c('announcement-review') + ' event and an alert on any page.',
    'When it goes live (now or at its scheduled time), ' + c('utils/announce.js') + ' sends one socket ' + c('announcement') + ' event to the audience; the bell shows an unread count. Pinning is Media-only.',
]))
add(H(2, 'Live conferences: create → audience or code → room'))
add(OL([
    'Teachers and admins open Chat → Live Conference → <i>New conference</i> (' + c('GET /api/conferences/options') + ' lists the audiences and classes they may pick). Admins reach it from "Live conference" in their side menu; for them Chat shows only that tab.',
    'Type: group voice call or video call. Audience: Everyone, All students, chosen classes (their students and class teachers), or Invite only. All teachers / All admins only for management, academics and data admins (checked on the server, ' + c('utils/conferences.js') + ').',
    c('POST /api/conferences') + ' saves it, live now or scheduled (up to 60 days ahead), with a join code like ' + c('K7QM-4XR2') + '. The audience gets ' + c('conferences-changed') + ' and sees it under Live now / Coming up.',
    'Anyone signed in can type the code (' + c('POST /api/conferences/join') + ', any case); that adds them to the invited list. The host or Management can make a new code, start a scheduled one early, end or cancel (' + c('/:id/code, /:id/start, /:id/end') + ').',
    'The room: socket ' + c('join-room') + ' checks the same rules (refused → ' + c('signal-error') + '); a scheduled conference goes live when its host joins. Presence, raise hand and room chat work. Ending closes the room for everyone (' + c('conference-ended') + ') and the code stops working.',
    'Live audio and video are <b>coming soon</b>: a class-sized call needs a media server (an SFU such as LiveKit or mediasoup), not browser-to-browser links. Voice/video call in direct and group chats are also marked coming soon. Live conferences end after 6 h; unstarted ones after 24 h.',
]))
add(H(2, 'Admission: placement → token → application'))
add(OL([
    'Student Data imports the placement list (Placements desk; ' + c('/api/admin/placements/import') + ').',
    'Generate tokens; hand over slips (reveal/print, audited) or send SMS/email (demo until a provider is set).',
    'Applicant opens ' + c('/student/prospect') + ', enters JHS index + name + token → ' + c('/api/admissions/verify') + ' → 12-h ticket in sessionStorage.',
    'Applicant completes the stages; ' + c('POST /api/students/apply') + ' requires the ticket, creates the student (ACH-P-n) and marks the token used.',
]))
add(H(2, 'PTA shop order and payment'))
add(OL([
    'Cart → ' + c('/pta-shop/checkout') + ' → ' + c('POST /api/orders') + ': prices read from the DB, stock reserved, order Pending.',
    '<b>Demo</b> (PAYMENT_PROVIDER=demo): order is marked paid by the demo screen.',
    '<b>Paystack</b>: server initialises a transaction → browser goes to Paystack → returns to checkout with ' + c('?reference=') + ' → ' + c('GET /api/orders/payment/:reference') + ' verifies.',
    'Paystack also calls the webhook ' + c('/api/orders/payment/webhook') + ' (HMAC-SHA512 signature over raw body) — confirms even if the user closes the tab.',
    'Unpaid orders older than 60 min are released every 10 min (stock returned). Cancelling an order returns stock once (' + c('stockReturned') + ').',
    'PTA / Accounts portals update status via ' + c('utils/orders.js') + ' updateOrder.',
]))
add(H(2, 'Approvals between offices'))
add(OL([
    c('POST /api/approvals') + ' { kind, payload, approverPortal } by any signed-in user.',
    'Target portal lists them at ' + c('/api/admin/:portal/approvals') + '.',
    c('PATCH /api/approvals/:id') + ' { decision, note, nextPortal? }: approve/reject, or forward to another portal (chain step added).',
]))
add(H(2, 'Chat and realtime'))
add(UL([
    'Socket connects with the session token (' + c('authSocket') + '); user joins room ' + c('user:<id>') + '.',
    'REST saves the message, then ' + c('emitToUser') + ' pushes events (new-message, messages-read, group-added, exeat-updated, merit-awarded, house-notice…).',
    'Live conference rooms: the socket checks access on ' + c('join-room') + ' and relays presence, raised hands and chat; no audio/video yet (see Live conferences).',
    'socket.io keeps state in one process: run ONE backend instance (or add a Redis adapter before scaling out).',
]))
add(H(2, 'Uploads'))
add(UL([
    c('middleware/upload.js') + ' → Cloudinary folder ' + c('motown/<folder>') + '. 10 MB max. PDFs only in library, library-uploads, syllabus, supplier-docs.',
    'Without CLOUDINARY_* variables uploads fail with a clear error; old ' + c('/media') + ' files are served from ' + c('backend/media') + ' (move them with ' + c('scripts/migrate-media.js') + ').',
]))

# 8 ─ Debugging
add(H(1, 'Debugging guide'))
add(H(2, 'Where to look first'))
add(OL([
    'Browser DevTools → Console (React errors) and Network (status code, response JSON ' + c('{ error }') + ', headers).',
    'API terminal / host logs (request errors are logged with the route).',
    'Is the API up? ' + c('curl https://<api>/') + ' → ' + c('{"message":"Motown API running"}') + '.',
    'Database: ' + c('mongosh "<MONGO_URI>"') + ' then e.g. ' + c('db.students.findOne({studentId:"ACH-S-001"})') + '.',
    c('auditlogs') + ' collection: who changed what (admin actions). ' + c('outboxmessages') + ': SMS/email sent or simulated.',
    'Run ' + c('npm test') + ' (backend) and ' + c('npm run lint && npm run build') + ' (root) after any change.',
]))
add(H(2, 'Symptom → cause → fix'))
DBG = [
 ['401, user thrown to sign-in', 'Token expired, tokenVersion raised, or AUTH_SECRET changed', 'Sign in again. Check X-Auth-Error header for the reason.'],
 ['403 "not your portal" / "scoped to mode"', 'Admin account lacks that portal or scope.mode', 'Management → Users: fix portal/scope; or use the right login.'],
 ['429 Too many attempts', 'Rate limit hit (see Retry-After)', 'Wait; or delete matching docs in ' + c('ratelimithits') + '. Behind a proxy set TRUST_PROXY=1.'],
 ['Every request fails "CORS"', 'CLIENT_ORIGIN ≠ the site address', 'Set CLIENT_ORIGIN exactly (scheme + host, no trailing slash); restart API.'],
 ['API exits on start: Mongo error', 'MONGO_URI wrong, IP not allow-listed, cluster paused', 'Check URI, Atlas Network Access, user password (URL-encode symbols).'],
 ['API refuses to start in production', 'AUTH_SECRET missing', 'Set a long random AUTH_SECRET.'],
 ['EADDRINUSE', 'Port already used (old process)', 'Stop the other process or change PORT.'],
 ['Upload fails', 'CLOUDINARY_* not set, file > 10 MB, PDF in wrong folder', 'Set the variables; check size/type.'],
 ['Payment stays Pending', 'Webhook URL wrong, PAYSTACK_SECRET_KEY wrong, signature check fails behind a body-rewriting proxy', 'Paystack dashboard → webhook = https://<api>/api/orders/payment/webhook; check logs; reopen checkout link to re-verify.'],
 ['Applicant: "details don\'t match"', 'Index/name/token typo or token used/regenerated', 'Placements desk: search index, check status; regenerate token if needed.'],
 ['Deep link gives 404 on refresh', 'Host lacks SPA rewrite', 'Add rewrite of all paths to /index.html (see Deployment).'],
 ['Blank page / "Failed to fetch dynamically imported module" after deploy', 'Browser holds old lazy chunk names', 'Hard refresh. Keep index.html uncached on the host.'],
 ['Chat not live (messages only on refresh)', 'Proxy blocks WebSocket upgrade, or 2+ API instances', 'Enable WebSocket upgrade (nginx config below); run one instance.'],
 ['Data saved but not visible to others', 'Wrong API (VITE_API_URL points elsewhere)', 'Check Network tab request host; rebuild with correct VITE_API_URL.'],
 ['Settings page misbehaves', 'Two settingsSchema copies out of sync', 'Compare backend settings schema with frontend settings config.'],
 ['SMS/email not arriving', 'Provider is demo', 'Expected. See Outbox; set SMS_PROVIDER/EMAIL_PROVIDER when the school picks one.'],
 ['Admin locked out', 'Forgot password', 'Management resets it. For a Management login: ' + c('npm run create-admin -- --username <name> --reset') + ' in backend/ (new temporary password for that login only).'],
 ['Import: rows "not added"', 'Missing first/last name (or Form for students), an option not in the list, a used ID or email', 'Fix those rows in the spreadsheet and import only them again; the message names the row.'],
 ['Announcement posted but not visible', 'Author is not Media: it is waiting for approval', 'Media → Submissions. The author sees its state under My submissions.'],
 ['Student: "You already have 3 requests…"', 'Three announcement requests are still waiting for Media', 'Media reviews them, or the student withdraws one under Your requests.'],
 ['Conference: "not open to you" / cannot see it', 'Not in its audience (class, staff-only) and not invited', 'Ask the host for the join code and enter it on the Live Conference tab.'],
 ['Conference: join code "not found"', 'Code mistyped, regenerated, or the conference ended', 'Ask the host for the current code (hosts see it on the card).'],
]
add(T(['Symptom', 'Likely cause', 'Fix'], DBG, widths=['27%', '33%', '40%'], cls='small'))
add(H(2, 'Changing code safely'))
add(OL([
    'New branch → change → ' + c('npm test') + ', ' + c('npm run lint') + ', ' + c('npm run build') + ' → push → CI must be green → merge.',
    'New API route: add file in ' + c('backend/routes') + ', mount in ' + c('index.js') + ', guard it (requireUser / requireAdminPortal), document it in the header comment.',
    'New page: file in ' + c('src/pages') + ', lazy route in ' + c('App.jsx') + ', sidebar link in ' + c('src/config') + '.',
    'Schema change: add defaults so old documents still load; never rename a field without a migration script.',
]))

# 9 ─ Deployment
add(H(1, 'Deployment: going live'))
add(P('Recommended set-up: <b>MongoDB Atlas</b> (database) + <b>Render or a VPS</b> (API, persistent for socket.io) + <b>Vercel</b> (frontend, already linked) + <b>Cloudinary</b> (files).'))
add(H(2, 'What is left before launch'))
add(T(['Item', 'Who', 'Status'], [
    ['School domain name (e.g. motown.achimota.edu.gh) and DNS access', 'School IT', 'Needed'],
    ['MongoDB Atlas production cluster', 'Developer', 'To do'],
    ['API host (Render / VPS) + environment variables', 'Developer', 'To do'],
    ['Vercel production project + SPA rewrite (vercel.json)', 'Developer', 'To do'],
    ['Cloudinary account (school-owned)', 'School + developer', 'To do'],
    ['Paystack business account + keys + webhook', 'School bursar', 'Needs school'],
    ['SMS provider (Arkesel/Hubtel) and email (SMTP)', 'School', 'Demo until chosen'],
    ['Real data: placement list, staff, students, classes', 'School offices', 'Needs school'],
    ['First headmaster login (create-admin), then office logins, teachers and students added in the portals', 'Management + Data offices', 'At launch'],
    ['Privacy notice / data-protection sign-off (Ghana DPA)', 'School', 'Needs school'],
], widths=['56%', '24%', '20%'], cls='small'))

add(H(2, 'Step 1 – Database (MongoDB Atlas)'))
add(OL([
    'Create an Atlas project (school-owned email) → cluster (M10+ for backups; M0 free only for trials). Region near Ghana (e.g. Europe-West).',
    'Database Access → user with readWrite on db ' + c('motown') + '. Strong password.',
    'Network Access → add the API host\'s outbound IP (Render shows it; VPS = server IP). Avoid 0.0.0.0/0 if possible.',
    'Copy the URI: ' + c('mongodb+srv://USER:PASS@cluster.xxx.mongodb.net/motown?retryWrites=true&w=majority') + '.',
    'Turn on Cloud Backup (daily snapshots).',
]))
add(H(2, 'Step 2 – Move existing data'))
add(P('Install MongoDB Database Tools on the machine that has the current data.'))
add(CODE('''# export from the current database
mongodump --uri="mongodb://localhost:27017/motown" --archive=motown.gz --gzip

# import into Atlas
mongorestore --uri="mongodb+srv://USER:PASS@cluster.xxx.mongodb.net" \\
  --archive=motown.gz --gzip --nsInclude="motown.*"

# check counts match
mongosh "<NEW_URI>" --eval "db.getCollectionNames().forEach(c=>print(c, db[c].countDocuments()))"'''))
add(UL([
    'Starting fresh instead? Do NOT copy demo data. Run ' + c('npm run create-admin') + ' (one headmaster login), optionally ' + c('seedAbout.js') + ' and ' + c('seedCampusHighlights.js') + ', then add admins (Management), teachers and current students (Data portal) as in §2.4.',
    'Never run ' + c('seedAll') + ', ' + c('seedStudents') + ', ' + c('seedTeacher') + ', ' + c('seedMessages') + ' against live data.',
    'Files: set CLOUDINARY_* then ' + c('node scripts/migrate-media.js') + ' (moves /media files and rewrites URLs). Back up first.',
]))
add(H(2, 'Step 3 – Backend (API)'))
add(H(3, 'Option A: Render (simplest)'))
add(OL([
    'Render → New Web Service → connect the GitHub repo.',
    'Or use the Blueprint ' + c('render.yaml') + ' at the repo root: it defines the API (' + c('motown-api') + ') and the static site (' + c('motown-web') + ', SPA rewrite and no-cache headers included).',
    'Root directory ' + c('backend') + '; Build ' + c('npm ci') + '; Start ' + c('node index.js') + '; Node 22; plan with no sleep (paid) so chat stays live.',
    'Add environment variables (table below). Health check path ' + c('/healthz') + '.',
    'Deploy → open ' + c('https://<service>.onrender.com/') + ' → "Motown API running".',
    'Custom domain: ' + c('api.<school-domain>') + ' → CNAME to Render; HTTPS is automatic.',
]))
add(H(3, 'Option B: own VPS (Ubuntu)'))
add(CODE('''# once
sudo apt update && sudo apt install -y nginx git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo npm i -g pm2
git clone <repo-url> /srv/motown && cd /srv/motown/backend && npm ci --omit=dev
nano .env                      # variables below
pm2 start index.js --name motown-api && pm2 save && pm2 startup

# update later
cd /srv/motown && git pull && cd backend && npm ci --omit=dev && pm2 restart motown-api'''))
add(P('nginx site (WebSocket upgrade is required for chat):'))
add(CODE('''server {
  server_name api.example.edu.gh;
  client_max_body_size 12m;
  location / {
    proxy_pass http://127.0.0.1:5000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
# then: sudo certbot --nginx -d api.example.edu.gh'''))
add(H(3, 'Production environment variables'))
add(T(['Variable', 'Value'], [
    [c('NODE_ENV'), 'production'],
    [c('PORT'), '5000 (Render sets its own)'],
    [c('MONGO_URI'), 'Atlas URI from step 1'],
    [c('AUTH_SECRET'), 'Long random string: ' + c('node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"')],
    [c('CLIENT_ORIGIN'), 'https://<frontend domain> (exact)'],
    [c('TRUST_PROXY'), '1'],
    [c('CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET'), 'From Cloudinary dashboard'],
    [c('PAYMENT_PROVIDER'), 'demo, then paystack when keys exist'],
    [c('PAYSTACK_SECRET_KEY / PAYSTACK_PUBLIC_KEY'), 'Live keys from Paystack'],
    [c('PAYSTACK_CALLBACK_URL'), 'Optional; default CLIENT_ORIGIN + /pta-shop/checkout'],
    [c('SMS_PROVIDER / EMAIL_PROVIDER'), 'demo (until the school chooses)'],
], widths=['42%', '58%'], cls='small'))
add(H(2, 'Step 4 – Frontend (Vercel)'))
add(OL([
    'Add ' + c('vercel.json') + ' at the repo root (deep links): ' + c('{ "rewrites": [ { "source": "/(.*)", "destination": "/index.html" } ] }'),
    'Vercel project: framework Vite, root ' + c('/') + ', build ' + c('npm run build') + ', output ' + c('dist') + '.',
    'Environment variable ' + c('VITE_API_URL=https://api.<school-domain>') + ' (Production). It is baked in at build time: redeploy after changing it.',
    'Domains → add the school domain; set DNS records Vercel shows. HTTPS automatic.',
    'Set backend CLIENT_ORIGIN to this domain; restart the API.',
]))
add(NOTE('Netlify instead: same build; add ' + c('public/_redirects') + ' with ' + c('/*  /index.html  200') + '. Or serve ' + c('dist/') + ' from the VPS nginx with ' + c('try_files $uri /index.html;') + '.', 'tip'))
add(H(2, 'Step 5 – Payments, messages, accounts'))
add(OL([
    'Paystack dashboard → Settings → API Keys & Webhooks → webhook URL ' + c('https://api.<domain>/api/orders/payment/webhook') + '. Set keys, PAYMENT_PROVIDER=paystack, restart. Test with a small real payment.',
    'SMS/email: when chosen, set SMS_PROVIDER + its keys (see ' + c('utils/notify.js') + ' — Arkesel/Hubtel adapters must be finished there) and EMAIL_PROVIDER=smtp + SMTP_*.',
    'Accounts: run ' + c('npm run create-admin') + ' once on the server. The headmaster adds every office\'s login from Management → New account; the Data offices add teachers and current students (Add or Import). Every temporary password is shown once and must be changed at first sign-in.',
]))
add(H(2, 'Step 6 – Launch smoke test'))
add(UL([
    '☐ ' + c('GET /') + ' answers; Atlas shows connections.',
    '☐ Home, gallery, map, about load; refresh on a deep link works.',
    '☐ Student, teacher and each admin login work; sign-out works.',
    '☐ Upload an image (media) and a PDF (library).',
    '☐ Chat between two accounts arrives instantly (WebSocket OK).',
    '☐ Shop order end-to-end (demo or small live Paystack payment); stock changes.',
    '☐ Applicant flow with one test token; then delete the test placement.',
    '☐ Forgot-password request appears in Student Data.',
    '☐ No errors in browser console or API logs.',
]))
add(H(2, 'Transferring the codebase to the school'))
add(OL([
    'GitHub: Settings → Transfer ownership to the school\'s organisation (keeps history, issues, CI). Or create a school repo and ' + c('git push --mirror') + '.',
    'Reconnect Vercel and Render to the new repo location.',
    'Move every account to school-owned emails: GitHub org, Atlas, Render/VPS, Vercel, Cloudinary, Paystack, domain registrar.',
    'Rotate secrets after handover: new AUTH_SECRET (signs all out), new DB user password, new Cloudinary/Paystack keys.',
    'Give the school: this handbook, the README, a list of accounts and who owns them (passwords in a password manager, never in the repo).',
]))

# 10 ─ Maintenance
add(H(1, 'Maintenance'))
add(T(['When', 'Task'], [
    ['Daily (auto)', 'Atlas backup snapshot; uptime monitor (e.g. UptimeRobot) on ' + c('GET /') + ' and the site, alerts by email.'],
    ['Weekly', 'Scan API logs for errors; check Pending orders and Paystack payouts match; clear handled password reset requests.'],
    ['Monthly', c('npm outdated') + ' / ' + c('npm audit') + ' in root and backend; update patch/minor versions on a branch; CI green → deploy. Check Cloudinary and Atlas storage usage.'],
    ['Each term', 'Review admin accounts (remove leavers, Management → Users); read AuditLog for unusual actions; test a restore from backup into a spare database.'],
    ['Each year', 'Import new placement list + tokens; promote/graduate students; archive old orders/messages if large; renew domain; rotate AUTH_SECRET and DB password; update Node LTS.'],
], widths=['16%', '84%'], cls='small'))
add(H(2, 'Backups and restore'))
add(CODE('''# manual backup (keep copies off the server)
mongodump --uri="<MONGO_URI>" --archive=motown-$(date +%F).gz --gzip
# restore one collection
mongorestore --uri="<MONGO_URI>" --archive=motown-2026-12-01.gz --gzip --nsInclude="motown.orders" --drop'''))
add(H(2, 'Deploying an update'))
add(OL([
    'Merge to main after CI passes.',
    'Vercel redeploys the frontend automatically; Render redeploys the API (or ' + c('git pull && pm2 restart') + ' on a VPS).',
    'Schema changes: back up first; deploy API before the frontend that needs it.',
    'Smoke test the touched area. Roll back: Vercel/Render "redeploy previous", or ' + c('git revert') + '.',
]))

# 11 ─ Known gaps
add(H(1, 'Known gaps and clean-up'))
add(T(['Item', 'Detail', 'Action'], [
    ['SMS / email', 'Demo only; Arkesel/Hubtel/SMTP adapters are stubs', 'Finish when school picks a provider'],
    ['Paystack', 'Code done and tested with a mock; needs live keys', 'School account'],
    ['Tests', 'Auth, orders, payments, passwords, placements, rate limits, timetables, announcements and approval (incl. student requests), live conferences, account creation', 'Add tests for other admin portals and chat'],
    ['Scaling', 'socket.io in one process', 'Redis adapter if >1 instance'],
    ['vercel.json', 'Not in repo (render.yaml covers Render)', 'Add if the frontend goes on Vercel'],
    ['HOD timetable / classes', 'New teachers start with no class or subject until the HOD or Management assigns one', 'Assign after adding staff'],
    ['Legacy models', c('Admin') + ', ' + c('House') + ', ' + c('models/GalleryImage.js') + ', ' + c('models/Product.js') + ' (seed.js only)', 'Remove after checking'],
    ['Unused frontend files', ', '.join(c(x.replace('src/', '')) for x in sorted(UNUSED)) or '—', 'Delete'],
    ['Junk files in repo root', 'Empty files named like code fragments: ' + c("a.localeCompare(b))") + ', ' + c('d.isFile())') + ', ' + c('d.name)') + ', ' + c("n.toLowerCase().endsWith('.jpeg')"), 'Delete'],
    ['Old notes', c('TODO.md') + ', ' + c('assets/codeReport.txt') + ' are out of date', 'Delete or refresh'],
], widths=['18%', '57%', '25%'], cls='small'))

# Appendix
add(H(1, 'Glossary'))
add(T(['Term', 'Meaning'], [
    ['Portal', 'One admin office area (house, academics, data, …). An AdminUser has one portal; Management can open all.'],
    ['Scope / mode', 'Sub-area of a portal, e.g. data mode student/teacher; house name; chapel stream.'],
    ['Session token (v1.)', 'Signed sign-in pass sent with each API call.'],
    ['Ticket (t1.)', 'Short signed pass for one purpose (application 12 h, password change 15 min).'],
    ['tokenVersion', 'Number on each account; raising it cancels all its sessions.'],
    ['Placement / token', 'A student posted to the school; the code that lets them start the application.'],
    ['Outbox', 'Log of SMS/email sent or simulated.'],
    ['Temporary password', 'One-time password shown to an office when an account is added or reset; the first sign-in must replace it.'],
    ['Submission', 'Content from someone outside Media (announcement, gallery item, page post) waiting for Media to approve.'],
    ['Announcement request', 'An announcement a student sends to Media for approval.'],
    ['Join code', 'Code like K7QM-4XR2 that lets anyone signed in join a live conference.'],
    ['AuditLog', 'Log of sensitive admin actions.'],
    ['Approval', 'A request routed to an office to approve, reject or forward.'],
    ['Webhook', 'Paystack calling the API to confirm a payment.'],
    ['SPA rewrite', 'Host rule sending every URL to index.html so React Router can handle it.'],
    ['Lazy chunk', 'A page\'s code file, loaded only when the page is opened.'],
], widths=['22%', '78%'], cls='small'))

# ═════════════════════════════════════════════════════════════════════════════
# RENDER
# ═════════════════════════════════════════════════════════════════════════════
CSS = r'''
@font-face{font-family:Inter;src:url(file:///usr/share/fonts/opentype/inter/Inter-Regular.otf);font-weight:400}
@font-face{font-family:Inter;src:url(file:///usr/share/fonts/opentype/inter/Inter-Medium.otf);font-weight:500}
@font-face{font-family:Inter;src:url(file:///usr/share/fonts/opentype/inter/Inter-SemiBold.otf);font-weight:600}
@font-face{font-family:Inter;src:url(file:///usr/share/fonts/opentype/inter/Inter-Bold.otf);font-weight:700}
@page{size:A4;margin:16mm 15mm 17mm 15mm}
:root{--ink:#1b2330;--dim:#667085;--brand:#14532d;--brand2:#1f7a45;--line:#e3e7ec;--zebra:#f6f8fa;--gold:#b7791f}
*{box-sizing:border-box}
html{font-family:Inter,sans-serif;font-size:9.4pt;color:var(--ink);line-height:1.45}
body{margin:0}
code,pre{font-family:'DejaVu Sans Mono',monospace;font-size:.86em}
code{background:#eef2f5;border-radius:3px;padding:0 .25em;overflow-wrap:anywhere}
pre{background:#0f1b2a;color:#e6edf3;border-radius:6px;padding:8px 10px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:7.8pt;line-height:1.45;break-inside:avoid}
pre code{background:none;padding:0}
h1{font-size:19pt;color:var(--brand);margin:0 0 10px;padding-bottom:6px;border-bottom:3px solid var(--brand);break-before:page;font-weight:700}
h2{font-size:12.5pt;color:var(--brand);margin:16px 0 6px;font-weight:700;break-after:avoid}
h3{font-size:10.5pt;margin:12px 0 4px;font-weight:600;break-after:avoid}
h4{font-size:9.6pt;margin:10px 0 3px;font-weight:600;break-after:avoid}
h1 .num,h2 .num,h3 .num{color:var(--gold);margin-right:4px}
h4.api{font-family:'DejaVu Sans Mono',monospace;font-size:9pt;color:var(--brand);border-top:1px solid var(--line);padding-top:6px;margin-top:12px}
h4.api span{font-family:Inter;font-weight:400;color:var(--dim);font-size:8pt;margin-left:6px}
h4.model-sec{color:var(--brand);margin-top:12px}
p.api-desc{margin:0 0 4px;color:var(--dim);font-size:8.3pt}
p{margin:4px 0 6px}
ul,ol{margin:4px 0 8px;padding-left:18px}
ol{break-inside:avoid}
li{margin:1.5px 0}
table{width:100%;border-collapse:collapse;margin:4px 0 10px;table-layout:fixed}
th{background:var(--brand);color:#fff;text-align:left;font-weight:600;padding:4px 6px;font-size:8.3pt}
td{padding:3px 6px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
tbody tr:nth-child(even) td{background:var(--zebra)}
tr{break-inside:avoid}
thead{display:table-header-group}
table.small{font-size:8.2pt}
table.api{font-size:7.9pt}
table.model{font-size:7.8pt}
.dim{color:var(--dim);font-size:.92em}
.tag{background:#fde8e8;color:#9b1c1c;border-radius:3px;padding:0 4px;font-size:.85em;font-weight:600}
b.bad{color:#b42318}
.m{display:inline-block;min-width:44px;text-align:center;border-radius:3px;font-weight:700;font-size:7.2pt;color:#fff;padding:0 3px;font-family:'DejaVu Sans Mono',monospace}
.m-get{background:#1f7a45}.m-post{background:#1d4ed8}.m-patch{background:#b7791f}.m-put{background:#7c3aed}.m-delete{background:#b42318}
.callout{border-left:4px solid #2563eb;background:#eff4ff;padding:6px 9px;border-radius:4px;margin:6px 0 10px;break-inside:avoid}
.callout.warn{border-color:#d97706;background:#fff7ea}
.callout.tip{border-color:#1f7a45;background:#ecf8f0}
.callout b:first-child{margin-right:4px}
.cols{columns:3;font-size:7.8pt;column-gap:14px;margin-bottom:8px}
.cols div{break-inside:avoid}
/* cover */
.cover{height:262mm;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(160deg,#0f3d22,#1f7a45 70%,#2f9a5c);color:#fff;border-radius:10px;padding:26mm 18mm 18mm}
.cover .kicker{letter-spacing:.2em;text-transform:uppercase;font-size:9pt;opacity:.8}
.cover h0{display:block;font-size:40pt;font-weight:700;line-height:1.05;margin:10px 0}
.cover .sub{font-size:13pt;opacity:.9;max-width:130mm}
.cover .facts{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.cover .facts div{background:rgba(255,255,255,.12);border-radius:8px;padding:10px}
.cover .facts b{display:block;font-size:18pt}
.cover .foot{font-size:8.5pt;opacity:.8}
/* toc */
.toc{break-before:page}
.toc h1{break-before:avoid}
.toc a{color:inherit;text-decoration:none;display:flex;align-items:baseline}
.toc a .t{flex:none}
.toc a .dots{flex:1;border-bottom:1px dotted #b8c0cc;margin:0 5px;transform:translateY(-3px)}
.toc .l1{font-weight:600;margin-top:6px;font-size:10pt}
.toc .l2{padding-left:16px;font-size:8.8pt}
.toc .l1 .n{color:var(--gold);width:22px;display:inline-block}
.toc .l2 .n{color:var(--dim);width:30px;display:inline-block}
.toc-cols{columns:2;column-gap:12mm}
.toc-cols .grp{break-inside:avoid}
figure{margin:4px 0 8px;break-inside:avoid}
figure img{width:100%;display:block;border:1px solid var(--line);border-radius:6px}
figcaption{font-size:7.6pt;color:var(--dim);margin-top:2px}
.figrow{display:flex;gap:10px;align-items:flex-start;break-inside:avoid}
.figrow figure{flex:0 1 auto;min-width:0}
.figrow > div{flex:0 1 auto;min-width:0}
.comp{border:1px solid var(--line);border-left:3px solid var(--brand2);border-radius:5px;padding:5px 8px;margin:4px 0 10px;break-inside:avoid;font-size:8.6pt}
.comp-head{margin-bottom:2px}
.comp ul{margin:2px 0 0;padding-left:16px}
'''

def toc_html(pages):
    out = ['<section class="toc"><h1>Contents</h1><div class="toc-cols">']
    grp_open = False
    for lvl, num, title, hid in TOC:
        if lvl > 2:
            continue
        if lvl == 1:
            if grp_open:
                out.append('</div>')
            out.append('<div class="grp">'); grp_open = True
        pg = pages.get(hid, '')
        out.append(f'<a class="l{lvl}" href="#{hid}"><span class="t"><span class="n">{num}</span>{E(title)}</span><span class="dots"></span><span>{pg}</span></a>')
    out.append('</div></div></section>')
    return ''.join(out)

n_files = len(files)
cover = f'''<section class="cover"><div><div class="kicker">Project reference handbook</div>
<h0>Motown</h0><div class="sub">Achimota School web platform — backend, frontend, database, debugging, deployment and maintenance.</div></div>
<div class="facts"><div><b>{n_eps}</b>API endpoints</div><div><b>{len(models)}</b>data models</div><div><b>{n_files}</b>source files</div><div><b>11</b>admin portals</div></div>
<div class="foot">Branch claude/vibrant-ramanujan-jcfwza · generated {datetime.date.today():%d %B %Y} · Keep with the repository; regenerate after big changes.</div></section>'''

def html_doc(pages):
    return f'<!doctype html><html><head><meta charset="utf-8"><title>Motown Handbook</title><style>{CSS}</style></head><body>{cover}{toc_html(pages)}{"".join(S)}</body></html>'

RENDER_JS = r'''
const { chromium } = require('playwright');
(async () => {
  const [, , src, out] = process.argv;
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('file://' + src, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: out, format: 'A4', printBackground: true, outline: true, tagged: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: '<div style="width:100%;font-family:Inter,sans-serif;font-size:7.5px;color:#8a94a3;padding:0 15mm;display:flex;justify-content:space-between"><span>Motown project handbook</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
    margin: { top: '14mm', bottom: '16mm', left: '15mm', right: '15mm' } });
  await b.close();
})();
'''

def render(pages, out):
    src = HB / 'handbook.html'
    src.write_text(html_doc(pages))
    (HB / 'render.cjs').write_text(RENDER_JS)
    subprocess.run(['node', str(HB / 'render.cjs'), str(src), str(out)], check=True, cwd=str(R))

def heading_pages(pdf):
    from pypdf import PdfReader
    r = PdfReader(str(pdf))
    found = {}
    def walk(items):
        for it in items:
            if isinstance(it, list):
                walk(it); continue
            t = it.title.strip()
            m = re.match(r'^([\d.]+)\s', t)
            if m:
                hid = 'h-' + m.group(1).replace('.', '-')
                found.setdefault(hid, r.get_destination_page_number(it) + 1)
    walk(r.outline)
    return found

if __name__ == '__main__':
    tmp = HB / '.pass1.pdf'
    render({}, tmp)
    pages = heading_pages(tmp)
    print('headings found', len(pages), 'of', len(TOC))
    final = R / 'docs' / 'Motown-Handbook.pdf'
    # The contents page itself can change length once it has numbers, so
    # render again until every heading lands where the contents says.
    for _ in range(4):
        render(pages, final)
        p2 = heading_pages(final)
        bad = [k for k in pages if p2.get(k) != pages[k]]
        if not bad:
            break
        pages = p2
    print('page drift:', bad[:5])
    print('wrote', final)
