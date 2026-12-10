// Printable admission-token slips: opens a print window with one slip per
// student (several per A4 page), for the admissions office to hand out.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export function applyUrl() {
  return `${window.location.origin}/student/prospect`
}

export function printSlips(tokens, { school = 'Achimota School' } = {}) {
  const w = window.open('', '_blank', 'width=900,height=1000')
  if (!w) return false
  const slips = tokens.map((t) => `
    <section class="slip">
      <header><strong>${esc(school)}</strong><span>Admission token${t.placementYear ? ` · ${esc(t.placementYear)}` : ''}</span></header>
      <dl>
        <dt>Name</dt><dd>${esc(t.fullName)}</dd>
        <dt>JHS index</dt><dd>${esc(t.jhsIndex)}</dd>
        ${t.programme ? `<dt>Programme</dt><dd>${esc(t.programme)}</dd>` : ''}
        ${t.residence ? `<dt>Residence</dt><dd>${esc(t.residence)}</dd>` : ''}
      </dl>
      <div class="code">${esc(t.code)}</div>
      <p>Go to <b>${esc(applyUrl())}</b>, enter your index number, surname and this token to start your application.
      The token works once and only for the student named above. Keep it private.</p>
    </section>`).join('')
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Admission token slips</title><style>
    *{box-sizing:border-box} body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;padding:12mm;color:#111}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
    .slip{border:1.5px dashed #555;border-radius:3mm;padding:5mm;break-inside:avoid;page-break-inside:avoid}
    header{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid #ccc;padding-bottom:2mm;margin-bottom:3mm}
    header strong{font-size:12pt} header span{font-size:8.5pt;color:#555}
    dl{display:grid;grid-template-columns:auto 1fr;gap:1mm 4mm;margin:0 0 3mm;font-size:9.5pt} dt{color:#555} dd{margin:0;font-weight:600}
    .code{font:700 17pt ui-monospace,Menlo,Consolas,monospace;letter-spacing:.12em;text-align:center;padding:3mm;border:1px solid #111;border-radius:2mm;margin-bottom:3mm}
    p{font-size:8pt;line-height:1.45;margin:0;color:#333}
    .bar{display:flex;gap:8px;justify-content:flex-end;margin-bottom:8mm} .bar button{font:inherit;padding:8px 14px}
    @media print{.bar{display:none} body{padding:8mm}}
  </style></head><body><div class="bar"><button onclick="window.print()">Print</button><button onclick="window.close()">Close</button></div>
  <div class="grid">${slips}</div></body></html>`)
  w.document.close()
  w.focus()
  return true
}
