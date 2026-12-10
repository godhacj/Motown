// Lists every source file with its line count and first descriptive comment.
const fs = require('fs'), path = require('path')
const R = require('path').resolve(__dirname, '../..')
const { execSync } = require('child_process')
const files = execSync('git ls-files', { cwd: R }).toString().trim().split('\n')
  .filter(f => /\.(jsx?|cjs|css|json|yml|html|md)$/.test(f) && !/package-lock|^src\/assets|^public/.test(f))
const out = []
for (const f of files) {
  let s; try { s = fs.readFileSync(path.join(R, f), 'utf8') } catch { continue }
  const lines = s.split('\n').length
  let desc = ''
  const block = s.match(/\/\*\*?([\s\S]*?)\*\//)
  const lineC = s.match(/^(?:\s*\/\/[^\n]*\n)+/m)
  const cand = []
  if (block && s.indexOf(block[0]) < 1500) cand.push([s.indexOf(block[0]), block[1].split('\n').map(l => l.replace(/^\s*\*\s?/, '').trim()).filter(l => l && !/^[─═-]+$/.test(l) && !/eslint/.test(l)).slice(0, 3).join(' ')])
  if (lineC && s.indexOf(lineC[0]) < 1500) cand.push([s.indexOf(lineC[0]), lineC[0].split('\n').map(l => l.replace(/^\s*\/\/\s?/, '').trim()).filter(l => l && !/^[─═-]+$/.test(l) && !/eslint/.test(l)).slice(0, 3).join(' ')])
  cand.sort((a, b) => a[0] - b[0])
  desc = (cand[0] || [, ''])[1].replace(/\s+/g, ' ').slice(0, 260)
  const exp = (s.match(/export default (?:function\s+)?(\w+)/) || [, ''])[1]
  out.push({ f, lines, desc, exp })
}
fs.writeFileSync(require('path').join(__dirname, 'files.json'), JSON.stringify(out, null, 1))
console.log(out.length, 'files;', out.filter(o => !o.desc).length, 'without a header comment')
