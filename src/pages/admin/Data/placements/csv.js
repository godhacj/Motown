// Minimal RFC 4180 CSV parser: quoted fields, "" escapes, commas/newlines
// inside quotes, CRLF. Also accepts tab- or semicolon-separated text (what
// Excel produces when pasting or in some locales).
export function parseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] || ''
  const delim = [',', '\t', ';'].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',')
  const rows = []
  let row = [], field = '', inQuotes = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (inQuotes) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') inQuotes = false
      else field += c
    } else if (c === '"' && field === '') inQuotes = true
    else if (c === delim) { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some((v) => v !== ''))
}

// Our field → header names seen on placement lists and school exports.
export const FIELDS = [
  { key: 'jhsIndex', label: 'JHS index number', required: true, aliases: ['index', 'index number', 'index no', 'jhs index', 'jhs index number', 'bece index', 'bece index number', 'candidate index'] },
  { key: 'fullName', label: 'Full name', required: true, aliases: ['name', 'full name', 'student name', 'candidate name', 'names', 'name of student'] },
  { key: 'gender', label: 'Gender', aliases: ['gender', 'sex'] },
  { key: 'programme', label: 'Programme', aliases: ['programme', 'program', 'course', 'programme offered', 'program offered'] },
  { key: 'residence', label: 'Residential status', aliases: ['residence', 'residential status', 'status', 'boarding status', 'accommodation', 'boarding/day', 'day/boarding'] },
  { key: 'aggregate', label: 'Aggregate', aliases: ['aggregate', 'agg', 'raw score', 'bece aggregate'] },
  { key: 'jhsSchool', label: 'JHS attended', aliases: ['jhs', 'jhs attended', 'school', 'basic school', 'previous school', 'jhs school'] },
  { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'contact', 'mobile', 'telephone', 'parent phone', 'guardian phone', 'contact number'] },
  { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'email address', 'parent email'] },
]

const clean = (h) => h.toLowerCase().replace(/[^a-z/ ]/g, ' ').replace(/\s+/g, ' ').trim()

export function guessMapping(headers) {
  const map = {}
  FIELDS.forEach((f) => {
    const i = headers.findIndex((h) => f.aliases.includes(clean(h)))
    if (i >= 0) map[f.key] = i
  })
  return map
}

export function rowsFromMapping(dataRows, mapping) {
  return dataRows.map((r) => Object.fromEntries(Object.entries(mapping).filter(([, i]) => i !== '' && i != null).map(([k, i]) => [k, r[i] ?? ''])))
}

export const TEMPLATE_CSV = [
  'Index Number,Name,Gender,Programme,Residential Status,Aggregate,JHS Attended,Phone,Email',
  '001020304526,MENSAH Kwame Ofori,Male,General Science,Boarding,8,Ridge Church School,0241234567,kwame.parent@example.com',
  '001020304527,ASANTE Abena,Female,General Arts,Day,11,Accra Girls JHS,,',
].join('\n')
