// Pulls facts out of the code for the handbook: mounts, endpoints, models, env vars, routes, files.
const fs = require('fs'), path = require('path')
const R = require('path').resolve(__dirname, '../..'), B = R + '/backend'
const out = {}
const idx = fs.readFileSync(B + '/index.js', 'utf8')
out.mounts = [...idx.matchAll(/app\.use\('([^']+)',\s*require\('\.\/routes\/([^']+)'\)/g)].map(m => ({ prefix: m[1], file: m[2] + '.js' }))
out.endpoints = {}
for (const f of fs.readdirSync(B + '/routes').sort()) {
  const s = fs.readFileSync(B + '/routes/' + f, 'utf8')
  const head = (s.match(/^\/\*\*?([\s\S]*?)\*\//) || [, ''])[1].split('\n').map(l => l.replace(/^\s*\*\s?/, '').trim()).filter(Boolean)
  const eps = []
  const guardDefs = Object.fromEntries([...s.matchAll(/^const (\w+)\s*=\s*(requireAdminPortal\([^)]*\)|requireUser\([^)]*\))/gm)].map(m => [m[1], m[2]]))
  for (const m of s.matchAll(/(\w*[rR]outer)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]\s*,([^\n]*)/g)) {
    m.splice(1, 1, m[1]); const routerName = m[1]; m[1] = m[2]; m[2] = m[3]; m[3] = m[4]
    const mw = m[3].split(/async|\(req/)[0].split(',').map(x => x.trim()).filter(x => x && !x.startsWith('(') && x !== '')
    eps.push({ router: routerName, method: m[1].toUpperCase(), path: m[2], guards: mw.map(g => guardDefs[g] || g).join(' ') })
  }
  const uses = [...s.matchAll(/router\.use\(([^\n]*)\)/g)].map(m => m[1])
  out.endpoints[f] = { head: head.slice(0, 3), eps, uses: uses.map(u => u.split(',').map(x => guardDefs[x.trim()] || x.trim()).join(', ')), lines: s.split('\n').length }
}
// models
const schemaSrc = fs.readFileSync(B + '/schema.js', 'utf8')
out.models = [...schemaSrc.matchAll(/mongoose\.model\('(\w+)',\s*(\w+)\)/g)].map(m => m[1])
out.modelFiles = fs.readdirSync(B + '/models')
process.env.AUTH_SECRET = 'x'.repeat(40)
const mongoose = require(B + '/node_modules/mongoose')
const S = require(B + '/schema')
for (const f of out.modelFiles) require(B + '/models/' + f)
out.modelFields = {}
for (const name of mongoose.modelNames().sort()) {
  const sch = mongoose.model(name).schema
  const top = [...new Set(Object.keys(sch.paths).map(p => p.split('.')[0]))].filter(p => !['_id', '__v', 'createdAt', 'updatedAt'].includes(p))
  out.modelFields[name] = { collection: mongoose.model(name).collection.collectionName, fields: top, indexes: sch.indexes().map(i => Object.keys(i[0]).join('+') + (i[1].unique ? ' (unique)' : '') + (i[1].expireAfterSeconds != null ? ' (TTL)' : '')) }
}
// env vars
const env = {}
const walk = (d, acc) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', 'dist', '.git', 'media'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, acc); else if (/\.(js|jsx|cjs)$/.test(e.name)) acc.push(p) } return acc }
for (const f of walk(B, [])) for (const m of fs.readFileSync(f, 'utf8').matchAll(/process\.env\.([A-Z_0-9]+)/g)) (env[m[1]] ||= new Set()).add(path.relative(R, f))
for (const f of walk(R + '/src', [])) for (const m of fs.readFileSync(f, 'utf8').matchAll(/import\.meta\.env\.([A-Z_0-9]+)/g)) (env[m[1]] ||= new Set()).add(path.relative(R, f))
out.env = Object.fromEntries(Object.entries(env).sort().map(([k, v]) => [k, [...v]]))
fs.writeFileSync(require('path').join(__dirname, 'inventory.json'), JSON.stringify(out, null, 1))
console.log('mounts', out.mounts.length, 'route files', Object.keys(out.endpoints).length, 'endpoints', Object.values(out.endpoints).reduce((n, e) => n + e.eps.length, 0), 'models', Object.keys(out.modelFields).length, 'env', Object.keys(out.env).length)
process.exit(0)
