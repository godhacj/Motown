const { chromium } = require('playwright')
const OUT = __dirname + '/shots/'
require('fs').mkdirSync(OUT, { recursive: true })
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 })
  const p = await ctx.newPage()
  const errs = []
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
  await p.goto('http://localhost:5173/docs/handbook/screens/showcase.html'); await p.waitForTimeout(2500)
  for (const el of await p.locator('[data-shot]').all()) {
    const id = await el.getAttribute('data-shot'); await el.screenshot({ path: OUT + 'c-' + id + '.png' })
  }
  await p.locator('[data-shot=tooltip] button').hover(); await p.waitForTimeout(500)
  await p.locator('[data-shot=tooltip]').screenshot({ path: OUT + 'c-tooltip.png' })
  for (const m of ['modal', 'confirm', 'gate', 'share']) {
    await p.setViewportSize({ width: 900, height: 620 })
    await p.goto('http://localhost:5173/docs/handbook/screens/showcase.html?only=' + m); await p.waitForTimeout(1200)
    await p.screenshot({ path: OUT + 'm-' + m + '.png' })
  }
  console.log('errors:', errs.slice(0, 8))
  await b.close()
})()
