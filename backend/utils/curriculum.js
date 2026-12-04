/**
 * utils/curriculum.js — Achimota School's programmes and subjects.
 *
 * Every class takes the 4 core subjects plus 4 electives chosen from its
 * programme's list. `aliases` are the names the same subject goes by in the
 * Subject collection (used to match teachers' lesson notes).
 *
 * DEMO_TOPICS are placeholder topic lists per subject per form. They're
 * seeded into SubjectTopics by `npm run seed:curriculum` only where Academics
 * hasn't written a list yet; Academics replaces them with the real ones.
 */

const FORMS = ['SHS 1', 'SHS 2', 'SHS 3']
const ELECTIVE_COUNT = 4

const CORE = ['Core Mathematics', 'English Language', 'Social Studies', 'Integrated Science']

const PROGRAMS = [
  { name: 'General Science', electives: ['Elective Mathematics', 'Physics', 'Chemistry', 'Biology', 'Geography', 'Elective ICT'] },
  { name: 'General Arts', electives: ['Government', 'Literature in English', 'French', 'Geography', 'Elective ICT', 'Elective Mathematics', 'Music'] },
  { name: 'Visual Arts', electives: ['Elective ICT', 'Elective Mathematics', 'General Knowledge in Art', 'Ceramics', 'Picture Making'] },
  { name: 'Agriculture', electives: ['Elective Mathematics', 'Physics', 'Chemistry', 'Animal Husbandry', 'Crop Husbandry'] },
  { name: 'Home Economics', electives: ['Chemistry', 'Biology', 'Clothing & Textiles', 'Food & Nutrition', 'Management in Living'] },
]

const ALIASES = {
  'Core Mathematics': ['Mathematics', 'Core Mathematics'],
  'Literature in English': ['Literature in English', 'Literature'],
  'Elective ICT': ['Elective ICT', 'ICT'],
  'Food & Nutrition': ['Food & Nutrition (HE)', 'Food & Nutrition'],
  'Crop Husbandry': ['Crop Husbandry', 'General Agriculture'],
}

const ALL_SUBJECTS = [...new Set([...CORE, ...PROGRAMS.flatMap((p) => p.electives)])]

const aliasesOf = (subject) => ALIASES[subject] || [subject]
const programByName = (name) => PROGRAMS.find((p) => p.name === name) || null
const subjectsFor = (program) => [...CORE, ...(programByName(program)?.electives || [])]
const isSubject = (s) => ALL_SUBJECTS.includes(s)

// ── Placeholder topics (5 per form) ──────────────────────────────────────────
const t = (s1, s2, s3) => ({ 'SHS 1': s1, 'SHS 2': s2, 'SHS 3': s3 })
const DEMO_TOPICS = {
  'Core Mathematics': t(
    ['Sets and operations on sets', 'Real number system', 'Algebraic expressions', 'Linear equations and inequalities', 'Plane geometry: angles and polygons'],
    ['Quadratic equations', 'Variation', 'Mensuration of solids', 'Statistics: measures of central tendency', 'Probability'],
    ['Logarithms and indices', 'Trigonometry: bearings and elevation', 'Vectors in a plane', 'Circle theorems', 'Revision and WASSCE past questions'],
  ),
  'English Language': t(
    ['Parts of speech', 'Comprehension skills', 'Letter writing: formal and informal', 'Vowel and consonant sounds', 'Summary writing basics'],
    ['Concord and tenses', 'Article and speech writing', 'Figures of speech', 'Stress and intonation', 'Report writing'],
    ['Narrative and descriptive essays', 'Argumentative essays', 'Lexis and structure', 'Oral English practice', 'Revision and WASSCE past questions'],
  ),
  'Social Studies': t(
    ['Self-identity and self-esteem', 'Our physical environment', 'Socialisation', 'Ghana’s constitution', 'Adolescent reproductive health'],
    ['Leadership and followership', 'Rights and responsibilities', 'Population and development', 'Resource management', 'Science and technology in development'],
    ['Nation building', 'Ghana and the international community', 'Youth and national development', 'Financial institutions', 'Revision and WASSCE past questions'],
  ),
  'Integrated Science': t(
    ['Introduction to integrated science', 'Measurement', 'Diversity of living things', 'Matter and its states', 'The cell'],
    ['Energy and its forms', 'Acids, bases and salts', 'Nutrition in plants and animals', 'Electricity and magnetism', 'Soil science'],
    ['Reproduction in plants and animals', 'Ecosystems', 'Chemical reactions', 'Infectious diseases', 'Revision and WASSCE past questions'],
  ),
  'Elective Mathematics': t(
    ['Sets and logic', 'Surds', 'Binary operations', 'Functions and relations', 'Linear inequalities'],
    ['Polynomials', 'Sequences and series', 'Binomial theorem', 'Coordinate geometry', 'Differentiation'],
    ['Integration', 'Vectors', 'Statics and dynamics', 'Probability distributions', 'Revision and WASSCE past questions'],
  ),
  Physics: t(
    ['Physical quantities and units', 'Motion in a straight line', 'Forces and Newton’s laws', 'Work, energy and power', 'Heat and temperature'],
    ['Waves and sound', 'Light: reflection and refraction', 'Electrostatics', 'Current electricity', 'Magnetism'],
    ['Electromagnetic induction', 'Atomic and nuclear physics', 'Electronics', 'Circular motion and gravitation', 'Revision and WASSCE past questions'],
  ),
  Chemistry: t(
    ['Introduction to chemistry', 'Atomic structure', 'Periodic table', 'Chemical bonding', 'Stoichiometry'],
    ['States of matter', 'Energy changes', 'Rates of reaction', 'Chemical equilibrium', 'Acids, bases and salts'],
    ['Redox reactions and electrochemistry', 'Organic chemistry', 'Metals and their compounds', 'Non-metals and their compounds', 'Revision and WASSCE past questions'],
  ),
  Biology: t(
    ['The living cell', 'Classification of living things', 'Cell division', 'Nutrition', 'Transport in plants and animals'],
    ['Respiration', 'Excretion', 'Support and movement', 'Ecology', 'Reproduction'],
    ['Genetics', 'Evolution', 'Coordination and control', 'Disease and immunity', 'Revision and WASSCE past questions'],
  ),
  Geography: t(
    ['The earth and the solar system', 'Map reading', 'Rocks and minerals', 'Weather and climate', 'Geography of Ghana: relief'],
    ['Landforms and drainage', 'Vegetation and soils', 'Population', 'Settlement', 'Agriculture in West Africa'],
    ['Industry and trade', 'Transport and communication', 'Regional geography of Africa', 'Fieldwork', 'Revision and WASSCE past questions'],
  ),
  'Elective ICT': t(
    ['Introduction to computers', 'Computer hardware', 'Operating systems', 'Word processing', 'Number systems'],
    ['Spreadsheets', 'Databases', 'Networking basics', 'Internet and email', 'Algorithms and flowcharts'],
    ['Programming fundamentals', 'Web design', 'Multimedia', 'ICT ethics and security', 'Revision and WASSCE past questions'],
  ),
  Government: t(
    ['Meaning and scope of government', 'The state and its features', 'Political concepts', 'Constitutions', 'Organs of government'],
    ['Political parties', 'Pressure groups', 'Electoral systems', 'Public opinion and the media', 'Local government in Ghana'],
    ['Pre-colonial political systems', 'Colonial administration', 'Constitutional development in Ghana', 'International organisations', 'Revision and WASSCE past questions'],
  ),
  'Literature in English': t(
    ['Introduction to literature', 'Literary genres', 'Literary devices', 'African prose: set text', 'Poetry appreciation'],
    ['Drama: set text', 'Non-African prose: set text', 'African poetry', 'Non-African poetry', 'Shakespeare: set play'],
    ['Comparative essays', 'Context questions', 'Unseen prose and poetry', 'Literary criticism', 'Revision and WASSCE past questions'],
  ),
  French: t(
    ['Les salutations et la présentation', 'Les nombres et l’heure', 'La famille', 'L’école', 'Les verbes du premier groupe'],
    ['Le passé composé', 'La ville et les directions', 'Les loisirs', 'La santé', 'Lettre amicale'],
    ['Le futur et le conditionnel', 'Compréhension écrite', 'Rédaction', 'Expression orale', 'Revision and WASSCE past questions'],
  ),
  Music: t(
    ['Elements of music', 'Staff notation', 'Rhythm and metre', 'Ghanaian traditional instruments', 'Singing technique'],
    ['Scales and key signatures', 'Intervals and chords', 'African art music', 'Western classical periods', 'Composition basics'],
    ['Harmony and part writing', 'Analysis of set works', 'Popular music in Ghana', 'Performance practice', 'Revision and WASSCE past questions'],
  ),
  'General Knowledge in Art': t(
    ['Meaning and scope of art', 'Elements of design', 'Principles of design', 'Drawing and shading', 'Art in Ghanaian culture'],
    ['History of art: prehistoric to medieval', 'African art forms', 'Art criticism and appreciation', 'Colour theory', 'Lettering and calligraphy'],
    ['Contemporary Ghanaian artists', 'Art and the economy', 'Portfolio preparation', 'Exhibition practice', 'Revision and WASSCE past questions'],
  ),
  Ceramics: t(
    ['Introduction to ceramics', 'Clay: sources and preparation', 'Tools and equipment', 'Pinch and coil methods', 'Slab building'],
    ['Throwing on the wheel', 'Decorating techniques', 'Drying and firing', 'Glazes', 'Kiln construction'],
    ['Moulding and casting', 'Ceramic sculpture', 'Costing and marketing', 'Project work', 'Revision and WASSCE past questions'],
  ),
  'Picture Making': t(
    ['Introduction to picture making', 'Drawing from observation', 'Materials and tools', 'Composition', 'Still life'],
    ['Landscape painting', 'Figure drawing', 'Collage and mosaic', 'Printmaking', 'Colour mixing'],
    ['Portraiture', 'Mural painting', 'Mixed media', 'Project work', 'Revision and WASSCE past questions'],
  ),
  'Animal Husbandry': t(
    ['Importance of livestock', 'Breeds of farm animals', 'Animal housing', 'Feeds and feeding', 'Animal health basics'],
    ['Poultry production', 'Pig production', 'Ruminant production', 'Animal reproduction', 'Pasture management'],
    ['Fish farming', 'Livestock diseases and control', 'Farm records and accounts', 'Marketing of livestock', 'Revision and WASSCE past questions'],
  ),
  'Crop Husbandry': t(
    ['Importance of crops', 'Plant structure and growth', 'Soil and plant nutrition', 'Land preparation', 'Planting materials'],
    ['Cereal crops', 'Legumes', 'Root and tuber crops', 'Vegetable production', 'Weed control'],
    ['Pests and diseases of crops', 'Tree crops', 'Harvesting and storage', 'Farm management', 'Revision and WASSCE past questions'],
  ),
  'Clothing & Textiles': t(
    ['Introduction to clothing and textiles', 'Fibres and fabrics', 'Sewing tools and equipment', 'Basic stitches', 'The sewing machine'],
    ['Pattern drafting', 'Seams and seam finishes', 'Fullness and openings', 'Fabric decoration', 'Care of clothes'],
    ['Garment construction', 'Fashion and design', 'Textile production in Ghana', 'Project work', 'Revision and WASSCE past questions'],
  ),
  'Food & Nutrition': t(
    ['Introduction to food and nutrition', 'Nutrients and their functions', 'Kitchen hygiene and safety', 'Kitchen equipment', 'Methods of cooking'],
    ['Meal planning', 'Food preservation', 'Diet for special groups', 'Food commodities', 'Convenience foods'],
    ['Catering and food business', 'Food additives and labelling', 'Nutritional disorders', 'Practical project', 'Revision and WASSCE past questions'],
  ),
  'Management in Living': t(
    ['Introduction to management in living', 'Resources and their management', 'Decision making', 'The family', 'Home safety'],
    ['Housing and the home', 'Consumer education', 'Money management', 'Time and energy management', 'Care of the home'],
    ['Family health', 'Entrepreneurship', 'Work simplification', 'Community resources', 'Revision and WASSCE past questions'],
  ),
}

module.exports = {
  FORMS, ELECTIVE_COUNT, CORE, PROGRAMS, ALL_SUBJECTS, DEMO_TOPICS,
  aliasesOf, programByName, subjectsFor, isSubject,
}
