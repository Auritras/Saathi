// Aptitude round practice: the online test most placement drives open with.
// A fixed, hand-checked bank (answers must be right, so no model generates them).
// Shared by the server and the browser, so tests work offline on a patchy phone.
const clampInt = (v, lo, hi, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

const Q = (id, section, q, options, answer, explain) => ({ id, section, q, options, answer, explain });

export const BANK = [
  // Quantitative
  Q('q1', 'quant', 'A train 150 m long passes a pole in 15 seconds. What is its speed?', ['30 km/h', '36 km/h', '40 km/h', '54 km/h'], 1,
    '150 m in 15 s is 10 m/s. Multiply by 18/5 to get km/h: 10 × 3.6 = 36 km/h.'),
  Q('q2', 'quant', 'An article bought for ₹400 is sold for ₹460. What is the profit percentage?', ['12%', '15%', '18%', '20%'], 1,
    'Profit is ₹60. Profit % = 60 / 400 × 100 = 15%.'),
  Q('q3', 'quant', 'What is the simple interest on ₹5,000 at 8% per year for 3 years?', ['₹1,000', '₹1,200', '₹1,260', '₹1,500'], 1,
    'SI = P × R × T / 100 = 5000 × 8 × 3 / 100 = ₹1,200.'),
  Q('q4', 'quant', 'A can finish a job in 12 days and B in 18 days. Working together, how long do they take?', ['6 days', '7.2 days', '7.5 days', '8 days'], 1,
    'Together they do 1/12 + 1/18 = 5/36 of the job per day, so 36/5 = 7.2 days.'),
  Q('q5', 'quant', 'The average of 5 numbers is 24. If the number 40 is removed, what is the average of the rest?', ['18', '20', '21', '22'], 1,
    'Total = 5 × 24 = 120. Without 40 the total is 80, over 4 numbers: 20.'),
  Q('q6', 'quant', 'In a class of 40, the ratio of boys to girls is 3 : 5. How many girls are there?', ['15', '20', '24', '25'], 3,
    'Girls are 5 of every 8 students: 40 × 5/8 = 25.'),
  Q('q7', 'quant', 'What is 20% of 30% of 500?', ['15', '30', '45', '60'], 1,
    '30% of 500 is 150, and 20% of 150 is 30.'),
  Q('q8', 'quant', 'The price of rice rises by 25%. By what percentage must a family cut consumption to keep spending the same?', ['15%', '20%', '22.5%', '25%'], 1,
    'Cut = rise / (100 + rise) × 100 = 25 / 125 × 100 = 20%.'),
  Q('q9', 'quant', 'Two numbers add up to 50 and differ by 10. What is the larger number?', ['25', '30', '35', '40'], 1,
    'Larger = (sum + difference) / 2 = (50 + 10) / 2 = 30.'),
  Q('q10', 'quant', '₹10,000 is invested at 10% a year, compounded yearly. What is the amount after 2 years?', ['₹11,000', '₹12,000', '₹12,100', '₹12,200'], 2,
    '10,000 × 1.1 × 1.1 = ₹12,100.'),
  Q('q11', 'quant', 'Walking at 5 km/h, Ravi reaches 10 minutes late; at 6 km/h he is 10 minutes early. How far does he walk?', ['8 km', '10 km', '12 km', '15 km'], 1,
    'The time difference is 20 min = 1/3 h. d/5 − d/6 = d/30 = 1/3, so d = 10 km.'),
  Q('q12', 'quant', 'What comes next: 2, 6, 12, 20, 30, ?', ['40', '42', '44', '48'], 1,
    'The gaps grow by 2: +4, +6, +8, +10, so the next gap is +12: 30 + 12 = 42.'),
  // Logical reasoning
  Q('l1', 'logical', 'If CAT is written as DBU, how is DOG written?', ['EPH', 'FQI', 'DPG', 'EOH'], 0,
    'Each letter moves one step forward: D→E, O→P, G→H.'),
  Q('l2', 'logical', 'Pointing to a man, Riya says, "He is the son of my mother\'s only brother." How is he related to Riya?', ['Brother', 'Uncle', 'Cousin', 'Nephew'], 2,
    'Her mother\'s brother is her maternal uncle; his son is her cousin.'),
  Q('l3', 'logical', 'All engineers are graduates. Some graduates are artists. Does "Some engineers are artists" follow?', ['Definitely true', 'Definitely false', 'Cannot be determined', 'True only if all artists are graduates'], 2,
    'The artists among graduates may or may not include any engineers, so it cannot be determined.'),
  Q('l4', 'logical', 'Which number does not belong: 5, 7, 9, 11?', ['5', '7', '9', '11'], 2,
    '5, 7 and 11 are prime; 9 = 3 × 3 is not.'),
  Q('l5', 'logical', 'You face north, turn right, turn right again, then turn left. Which way are you facing?', ['North', 'East', 'South', 'West'], 1,
    'North → right is East → right is South → left is East.'),
  Q('l6', 'logical', 'If 1 December is a Monday, what day is 25 December?', ['Wednesday', 'Thursday', 'Friday', 'Saturday'], 1,
    '25 December is 24 days later. 24 = 3 weeks + 3 days, and Monday + 3 days is Thursday.'),
  Q('l7', 'logical', 'What is the angle between the hour and minute hands at 3:00?', ['60°', '75°', '90°', '105°'], 2,
    'Each hour mark is 30°. At 3:00 the hands are three marks apart: 90°.'),
  Q('l8', 'logical', 'A is taller than B. C is shorter than B. D is taller than A. Who is the shortest?', ['A', 'B', 'C', 'D'], 2,
    'The order is D > A > B > C, so C is the shortest.'),
  Q('l9', 'logical', 'What comes next: AZ, BY, CX, ?', ['DV', 'DW', 'EW', 'DX'], 1,
    'The first letter moves forward (A, B, C, D) and the second moves back (Z, Y, X, W).'),
  // Verbal ability
  Q('v1', 'verbal', 'Choose the word closest in meaning to DILIGENT.', ['Lazy', 'Hardworking', 'Clever', 'Careless'], 1,
    'Diligent means showing steady, careful effort: hardworking.'),
  Q('v2', 'verbal', 'Choose the word opposite in meaning to SCARCE.', ['Rare', 'Plentiful', 'Meagre', 'Small'], 1,
    'Scarce means in short supply; its opposite is plentiful.'),
  Q('v3', 'verbal', 'Neither the students nor the teacher ___ present.', ['were', 'was', 'are', 'have been'], 1,
    'With "neither … nor", the verb agrees with the nearer subject, "the teacher" (singular): was.'),
  Q('v4', 'verbal', 'She is good ___ mathematics.', ['in', 'at', 'on', 'with'], 1,
    'The fixed phrase is "good at" a subject or skill.'),
  Q('v5', 'verbal', 'Which sentence is correct?', ['He did not knew the answer.', 'He did not know the answer.', 'He not knew the answer.', 'He does not knew the answer.'], 1,
    'After "did not", use the base form of the verb: know.'),
  Q('v6', 'verbal', 'One word for "a person who speaks many languages":', ['Polyglot', 'Bilingual', 'Orator', 'Translator'], 0,
    'A polyglot knows many languages; bilingual means exactly two.'),
  Q('v7', 'verbal', 'What does the idiom "break the ice" mean?', ['To cause trouble', 'To start a conversation in an awkward situation', 'To end a friendship', 'To work very hard'], 1,
    'To break the ice is to ease the first awkwardness, for example by starting a conversation.'),
  Q('v8', 'verbal', 'Choose the word closest in meaning to CANDID.', ['Frank', 'Secretive', 'Cautious', 'Rude'], 0,
    'Candid means open and honest: frank.'),
  Q('v9', 'verbal', 'Which spelling is correct?', ['Accomodation', 'Accommodation', 'Acommodation', 'Accomadation'], 1,
    'Accommodation has a double c and a double m.'),
];
const BY_ID = new Map(BANK.map((q) => [q.id, q]));
export const SECTIONS = { quant: 'Quantitative', logical: 'Logical reasoning', verbal: 'Verbal ability' };

const publicQ = ({ id, section, q, options }) => ({ id, section, q, options });

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// A test: either one section, or a mix with every section represented.
export function makeTest(section = 'mixed', n = 10) {
  const count = clampInt(n, 3, 20, 10);
  if (SECTIONS[section]) return { section, questions: shuffle(BANK.filter((q) => q.section === section)).slice(0, count).map(publicQ) };
  const per = Object.keys(SECTIONS).map((s) => shuffle(BANK.filter((q) => q.section === s)));
  const out = [];
  for (let i = 0; out.length < count && i < 20; i++) for (const p of per) if (p[i] && out.length < count) out.push(p[i]);
  return { section: 'mixed', questions: shuffle(out).map(publicQ) };
}

// The same question for everyone on a given day (YYYY-MM-DD), for the daily streak.
export function dailyQuestion(day) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(day)) ? day : new Date().toISOString().slice(0, 10);
  const n = Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
  return { day: d, question: publicQ(BANK[((n % BANK.length) + BANK.length) % BANK.length]) };
}

export function gradeTest(body) {
  const answers = arr(body?.answers, 20)
    .map((a) => ({ id: str(a?.id, 8), choice: Number.isInteger(a?.choice) ? a.choice : -1, ms: clampInt(a?.ms, 0, 3_600_000, 0) }))
    .filter((a) => BY_ID.has(a.id));
  if (!answers.length) throw Object.assign(new Error('No answers to grade'), { status: 400 });
  const bySection = {};
  const results = answers.map((a) => {
    const q = BY_ID.get(a.id);
    const correct = a.choice === q.answer;
    const s = (bySection[q.section] ||= { label: SECTIONS[q.section], right: 0, total: 0 });
    s.total++; if (correct) s.right++;
    return { id: q.id, section: q.section, q: q.q, options: q.options, choice: a.choice, answer: q.answer, correct, explain: q.explain, ms: a.ms };
  });
  const right = results.filter((r) => r.correct).length;
  return { right, total: results.length, percent: Math.round((right / results.length) * 100), bySection, results };
}
