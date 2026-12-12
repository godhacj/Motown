const { chromium } = require('playwright')
const OUT = __dirname + '/shots/'
const U = 'http://localhost:5173'
const wait = (p, ms = 1500) => p.waitForTimeout(ms)
;(async () => {
  const b = await chromium.launch()
  const errs = []
  const ctx = async () => {
    const c = await b.newContext({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 2 })
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); return p
  }
  const step = async (name, fn) => { try { await fn() } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]) } }
  let p = await ctx()
  await step('home', async () => { await p.goto(U + '/'); await wait(p, 3500); await p.screenshot({ path: OUT + 's-home.png' }) })
  await step('sidebar', async () => { await p.locator('header.topbar button').first().click(); await wait(p, 900); await p.screenshot({ path: OUT + 's-sidebar-open.png' }); await p.locator('aside.sidebar').screenshot({ path: OUT + 's-sidebar.png' }); await p.keyboard.press('Escape'); await p.goto(U + '/'); await wait(p, 2000) })
  await step('topbar', async () => { await p.locator('header.topbar').screenshot({ path: OUT + 's-topbar.png' }) })
  await step('gallery', async () => { await p.goto(U + '/gallery'); await wait(p, 3000); await p.screenshot({ path: OUT + 's-gallery.png' }) })
  await step('gallerymodal', async () => { await p.locator('.masonry-item').first().click(); await wait(p); await p.screenshot({ path: OUT + 's-gallerymodal.png' }); await p.keyboard.press('Escape') })
  await step('library', async () => { await p.goto(U + '/library'); await wait(p, 3000); await p.screenshot({ path: OUT + 's-library.png' }) })
  await step('login', async () => { await p.goto(U + '/login/student'); await wait(p); await p.screenshot({ path: OUT + 's-login.png' }) })
  await step('forgot', async () => { await p.getByText('Forgot password?').click(); await wait(p, 800); await p.screenshot({ path: OUT + 's-forgot.png' }) })
  await step('settings', async () => { await p.goto(U + '/settings'); await wait(p); await p.screenshot({ path: OUT + 's-settings.png' }) })
  await step('announcements', async () => { await p.goto(U + '/announcement'); await wait(p, 3000); await p.screenshot({ path: OUT + 's-announcements.png' }) })

  const admin = async (user) => {
    const q = await ctx(); await q.goto(U + '/login/admin')
    await q.fill('input[placeholder="e.g. academics-admin"]', user); await q.fill('input[placeholder="Enter your password"]', 'Demo@12345')
    await q.click('button[type=submit]'); await wait(q, 3000); return q
  }
  p = await admin('data-student')
  await step('datapage', async () => { await p.screenshot({ path: OUT + 's-admin-data.png' }) })
  await step('sectionnav', async () => { await p.locator('.sn-wrapper').screenshot({ path: OUT + 's-sectionnav.png' }) })
  await step('sectionnav-open', async () => { await p.locator('.sn-trigger').click(); await wait(p, 700); await p.screenshot({ path: OUT + 's-sectionnav-open.png' }); await p.keyboard.press('Escape'); await p.locator('.sn-trigger').click({ force: true }).catch(() => {}) })
  await step('record', async () => { await p.goto(U + '/admin/data/student-data'); await wait(p, 2500); await p.locator('.ak-table tbody tr').first().click(); await wait(p); await p.screenshot({ path: OUT + 's-record.png' }) })
  p = await admin('data-teacher')
  await step('account-add', async () => {
    await p.goto(U + '/admin/data/staff-data'); await wait(p, 2500)
    await p.getByRole('button', { name: 'Add teacher' }).click(); await wait(p, 600)
    const field = (label) => p.locator('.ak-field', { has: p.locator(`span:text-is("${label}")`) }).locator('input, select, textarea').first()
    await field('First name *').fill('Abena'); await field('Last name *').fill('Asante')
    await field('Department').selectOption('General Arts'); await field('Subjects taught').fill('History\nGovernment')
    await p.locator('[role=dialog] button', { hasText: 'Save' }).click(); await p.waitForSelector('.acc-created'); await wait(p, 900)
    await p.screenshot({ path: OUT + 's-account-created.png' })
    await p.locator('[role=dialog] button', { hasText: 'Done' }).click(); await wait(p, 600)
  })
  await step('account-import', async () => {
    const csv = require('path').join(require('os').tmpdir(), 'handbook-teachers.csv')
    require('fs').writeFileSync(csv, 'Staff ID,Surname,First name,Department,Subjects\nSTF-0101,Mensah,Kwesi,General Science,Physics; Chemistry\n,Ofori,Akua,Home Economics,Food and Nutrition\n,Boateng,,General Arts,Literature\n')
    await p.getByRole('button', { name: 'Import' }).click(); await wait(p, 600)
    await p.setInputFiles('.acc-drop input[type=file]', csv); await wait(p, 800)
    await p.screenshot({ path: OUT + 's-account-import-preview.png' })
    await p.locator('[role=dialog] button', { hasText: /^Add 3 teachers$/ }).click(); await p.waitForSelector('.acc-result'); await wait(p, 1200)
    await p.screenshot({ path: OUT + 's-account-import.png' })
  })
  p = await admin('library-admin')
  await step('guard', async () => { await p.goto(U + '/admin/media'); await wait(p); await p.screenshot({ path: OUT + 's-portalguard.png' }) })
  p = await admin('media-admin')
  await step('files', async () => { await p.locator('.sn-trigger').click(); await wait(p, 600); await p.getByRole('menuitem', { name: /Files/ }).click(); await wait(p, 2500); await p.screenshot({ path: OUT + 's-filelibrary.png' }) })
  await step('chat', async () => {
    const q = await ctx(); await q.goto(U + '/login/student')
    await q.fill('input[placeholder="e.g. ACH-S-001"]', 'Student_001'); await q.fill('input[placeholder="Enter your password"]', 'Demo@12345')
    await q.click('button[type=submit]'); await wait(q, 3000); await q.screenshot({ path: OUT + 's-student.png' })
    await q.goto(U + '/chat'); await wait(q, 3000); await q.screenshot({ path: OUT + 's-chat.png' })
  })
  console.log('page errors:', errs.slice(0, 6))
  await b.close()
})()
