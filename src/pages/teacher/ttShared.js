// Shared by the Timetable Builder and the Department page.

// Term the school is most likely in today (Sep–Dec, Jan–Apr, May–Aug).
export const currentTermGuess = () => { const m = new Date().getMonth(); return m >= 8 ? 'Term 1' : m <= 3 ? 'Term 2' : 'Term 3' }

// The Department page opens a class in the builder through sessionStorage:
// { classId, yearGroup, term }, read once when the builder mounts.
export const OPEN_KEY = 'tt.open'
