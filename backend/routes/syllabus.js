/**
 * syllabus.js — /api/syllabus/*  (public, read-only)
 *
 * GET /                 — published syllabi. ?form=&term=&program=&year=
 * GET /term             — current term and week (from Academics' term dates)
 * GET /mine             — signed-in student: their form + programme's syllabi
 *                         for the current term (or the newest published term)
 * GET /:id              — one published syllabus
 * GET /:id/notes        — teachers' lesson notes shared to this syllabus
 *
 * Drafts and review notes never leave this router.
 */

const express  = require('express')
const mongoose = require('mongoose')
const { Syllabus, Student, TermCalendar, LessonNote, Subject, AchiClass } = require('../schema')
const { requireUser } = require('../middleware/auth')
const { termContext, notesFilterFor } = require('../utils/syllabus')

const router = express.Router()
const PUBLIC_FIELDS = '-draft -lastReview'
const published = { isPublished: { $ne: false } }

router.get('/', async (req, res) => {
  try {
    const filter = { ...published }
    if (req.query.form)    filter.form    = req.query.form
    if (req.query.term)    filter.term    = req.query.term
    if (req.query.program) filter.program = req.query.program
    if (req.query.year)    filter.academicYear = req.query.year
    const syllabuses = await Syllabus.find(filter).select(PUBLIC_FIELDS).sort({ subject: 1, form: 1 }).lean()
    res.json(syllabuses)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/term', async (req, res) => {
  try { res.json(await termContext(TermCalendar)) }
  catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/mine', requireUser('student'), async (req, res) => {
  try {
    const student = await Student.findById(req.auth.id).select('firstName classLevel program').lean()
    if (!student) return res.status(404).json({ error: 'Student record not found' })
    const term = await termContext(TermCalendar)
    const base = { firstName: student.firstName, form: student.classLevel || null, program: student.program || null, term }
    if (!student.classLevel) return res.json({ ...base, showing: null, items: [] })

    const filter = { ...published, form: student.classLevel }
    if (student.program) filter.program = { $in: [student.program, 'All'] }
    const all = await Syllabus.find(filter).select(PUBLIC_FIELDS).sort({ subject: 1 }).lean()

    // Prefer the current term; otherwise the newest term that has anything.
    const key = (s) => `${s.academicYear}|${s.term}`
    let showing = { academicYear: term.academicYear, term: term.term, current: true }
    let items = all.filter((s) => key(s) === key(showing))
    if (!items.length && all.length) {
      const newest = [...all].sort((a, b) => (b.academicYear.localeCompare(a.academicYear)) || b.term.localeCompare(a.term))[0]
      showing = { academicYear: newest.academicYear, term: newest.term, current: false }
      items = all.filter((s) => key(s) === key(showing))
    }
    res.json({ ...base, showing: all.length ? showing : null, items })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' })
    const syllabus = await Syllabus.findOne({ _id: req.params.id, ...published }).select(PUBLIC_FIELDS).lean()
    if (!syllabus) return res.status(404).json({ error: 'Not found' })
    res.json(syllabus)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

router.get('/:id/notes', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' })
    const syllabus = await Syllabus.findOne({ _id: req.params.id, ...published }).select('subject form term academicYear program teacherId').lean()
    if (!syllabus) return res.status(404).json({ error: 'Not found' })
    const notes = await LessonNote.find(await notesFilterFor(syllabus, { Subject, AchiClass }))
      .select('title content term class teacher createdAt updatedAt')
      .populate('teacher', 'firstName lastName')
      .populate('class', 'name')
      .sort({ updatedAt: -1 })
      .limit(40)
      .lean()
    res.json(notes.map((n) => ({
      _id: n._id,
      title: n.title,
      content: n.content || '',
      className: n.class?.name || null,
      teacherName: n.teacher ? `${n.teacher.firstName} ${n.teacher.lastName}` : null,
      updatedAt: n.updatedAt,
    })))
  } catch (err) { res.status(500).json({ error: err.message }) }
})

module.exports = router
