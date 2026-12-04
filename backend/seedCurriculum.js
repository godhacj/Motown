/**
 * seedCurriculum.js — placeholder topic lists for Track Completion.
 *
 * Usage:
 *   node backend/seedCurriculum.js           — add demo topics where a subject/form has none (safe to re-run)
 *   node backend/seedCurriculum.js --remove  — delete demo lists Academics hasn't edited
 *
 * Lists Academics has saved (isDemo: false) are never touched.
 */

require('dotenv').config({ path: require('path').join(__dirname, '.env') })
const mongoose = require('mongoose')
const { SubjectTopics } = require('./schema')
const { DEMO_TOPICS, ALL_SUBJECTS, FORMS } = require('./utils/curriculum')

async function add() {
  let added = 0
  for (const subject of ALL_SUBJECTS) {
    for (const form of FORMS) {
      const titles = DEMO_TOPICS[subject]?.[form] || []
      if (!titles.length) continue
      const r = await SubjectTopics.updateOne(
        { subject, form },
        { $setOnInsert: { subject, form, topics: titles.map((title) => ({ title })), isDemo: true, updatedBy: 'Demo data' } },
        { upsert: true },
      )
      if (r.upsertedCount) added++
    }
  }
  console.log(`Added ${added} demo topic lists (${ALL_SUBJECTS.length} subjects × ${FORMS.length} forms; existing lists kept).`)
}

async function remove() {
  const r = await SubjectTopics.deleteMany({ isDemo: true })
  console.log(`Removed ${r.deletedCount} demo topic lists.`)
}

;(async () => {
  await mongoose.connect(process.env.MONGO_URI)
  try { await (process.argv.includes('--remove') ? remove() : add()) }
  finally { await mongoose.disconnect() }
})().catch((err) => { console.error(err); process.exit(1) })
