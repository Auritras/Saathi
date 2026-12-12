// Skill dictionary: used for offline extraction, canonical naming,
// and the deterministic ATS score (so the score never depends on an LLM's mood).

export const CATEGORIES = [
  'Programming',
  'Web',
  'AI & Data',
  'Cloud & DevOps',
  'Mobile',
  'Design',
  'Security',
  'Core CS',
  'Business',
  'Soft skills',
  'Other',
];

// [canonical name, category, ...aliases]
const DICT = [
  ['Python', 'Programming', 'python', 'पायथन'],
  ['JavaScript', 'Programming', 'javascript', 'js', 'जावास्क्रिप्ट'],
  ['TypeScript', 'Programming', 'typescript', 'ts'],
  ['Java', 'Programming', 'java', 'जावा'],
  ['C++', 'Programming', 'c++', 'cpp'],
  ['C#', 'Programming', 'c#', 'csharp'],
  ['Go', 'Programming', 'golang'],
  ['Rust', 'Programming', 'rust'],
  ['Kotlin', 'Programming', 'kotlin'],
  ['Swift', 'Programming', 'swift'],
  ['PHP', 'Programming', 'php'],
  ['SQL', 'Programming', 'sql', 'mysql'],
  ['PostgreSQL', 'Programming', 'postgresql', 'postgres'],
  ['MongoDB', 'Programming', 'mongodb', 'mongo'],
  ['React', 'Web', 'react', 'reactjs', 'react.js', 'रिएक्ट'],
  ['Next.js', 'Web', 'next.js', 'nextjs'],
  ['Node.js', 'Web', 'node.js', 'nodejs', 'node'],
  ['Express', 'Web', 'express', 'express.js'],
  ['HTML', 'Web', 'html', 'html5'],
  ['CSS', 'Web', 'css', 'css3'],
  ['Tailwind', 'Web', 'tailwind', 'tailwindcss'],
  ['Django', 'Web', 'django'],
  ['Flask', 'Web', 'flask'],
  ['FastAPI', 'Web', 'fastapi'],
  ['REST APIs', 'Web', 'rest api', 'rest apis', 'restful', 'api development'],
  ['GraphQL', 'Web', 'graphql'],
  ['Vue', 'Web', 'vue', 'vue.js', 'vuejs'],
  ['Angular', 'Web', 'angular'],
  ['Machine Learning', 'AI & Data', 'machine learning', 'ml', 'मशीन लर्निंग'],
  ['Deep Learning', 'AI & Data', 'deep learning', 'neural network', 'neural networks'],
  ['PyTorch', 'AI & Data', 'pytorch', 'torch'],
  ['TensorFlow', 'AI & Data', 'tensorflow', 'keras'],
  ['NLP', 'AI & Data', 'nlp', 'natural language processing'],
  ['LLMs', 'AI & Data', 'llm', 'llms', 'large language model', 'large language models', 'genai', 'generative ai', 'gen ai'],
  ['Computer Vision', 'AI & Data', 'computer vision', 'opencv', 'image processing'],
  ['Pandas', 'AI & Data', 'pandas'],
  ['NumPy', 'AI & Data', 'numpy'],
  ['Data Analysis', 'AI & Data', 'data analysis', 'data analytics', 'analytics', 'डेटा एनालिसिस'],
  ['Excel', 'AI & Data', 'excel', 'spreadsheets', 'spreadsheet'],
  ['Power BI', 'AI & Data', 'power bi', 'powerbi', 'tableau'],
  ['Statistics', 'AI & Data', 'statistics', 'probability'],
  ['AWS', 'Cloud & DevOps', 'aws', 'amazon web services', 'ec2', 's3'],
  ['GCP', 'Cloud & DevOps', 'gcp', 'google cloud'],
  ['Azure', 'Cloud & DevOps', 'azure'],
  ['Docker', 'Cloud & DevOps', 'docker', 'containers'],
  ['Kubernetes', 'Cloud & DevOps', 'kubernetes', 'k8s'],
  ['Git', 'Cloud & DevOps', 'git', 'github', 'gitlab', 'version control'],
  ['Linux', 'Cloud & DevOps', 'linux', 'ubuntu', 'bash', 'shell scripting'],
  ['CI/CD', 'Cloud & DevOps', 'ci/cd', 'github actions', 'jenkins', 'continuous integration'],
  ['Firebase', 'Cloud & DevOps', 'firebase', 'supabase'],
  ['Android', 'Mobile', 'android', 'एंड्रॉइड'],
  ['Flutter', 'Mobile', 'flutter', 'dart'],
  ['React Native', 'Mobile', 'react native'],
  ['iOS', 'Mobile', 'ios'],
  ['Figma', 'Design', 'figma'],
  ['UI/UX', 'Design', 'ui/ux', 'ux', 'ui design', 'user experience', 'user interface', 'ux design'],
  ['Graphic Design', 'Design', 'graphic design', 'canva', 'photoshop', 'illustrator'],
  ['Video Editing', 'Design', 'video editing', 'premiere pro', 'after effects'],
  ['Cybersecurity', 'Security', 'cybersecurity', 'cyber security', 'infosec', 'information security', 'ethical hacking', 'penetration testing', 'pentesting'],
  ['Networking', 'Security', 'networking', 'computer networks', 'tcp/ip'],
  ['Cryptography', 'Security', 'cryptography', 'encryption'],
  ['Data Structures', 'Core CS', 'data structures', 'dsa', 'algorithms', 'competitive programming', 'leetcode', 'codeforces'],
  ['System Design', 'Core CS', 'system design', 'distributed systems', 'scalability'],
  ['Operating Systems', 'Core CS', 'operating systems', 'operating system'],
  ['DBMS', 'Core CS', 'dbms', 'database design', 'databases'],
  ['OOP', 'Core CS', 'oop', 'object oriented', 'object-oriented programming'],
  ['Embedded Systems', 'Core CS', 'embedded', 'embedded systems', 'arduino', 'raspberry pi', 'iot'],
  ['Product Management', 'Business', 'product management', 'product manager', 'roadmap'],
  ['Marketing', 'Business', 'marketing', 'digital marketing', 'seo', 'social media marketing'],
  ['Sales', 'Business', 'sales', 'business development'],
  ['Content Writing', 'Business', 'content writing', 'copywriting', 'blogging', 'technical writing'],
  ['Leadership', 'Soft skills', 'leadership', 'led a team', 'team lead', 'i lead', 'i led', 'captain', 'president', 'coordinator'],
  ['Communication', 'Soft skills', 'communication', 'presentation', 'presentations'],
  ['Public Speaking', 'Soft skills', 'public speaking', 'anchoring', 'debate', 'debating'],
  ['Teamwork', 'Soft skills', 'teamwork', 'team work', 'collaboration', 'team player'],
  ['Problem Solving', 'Soft skills', 'problem solving', 'problem-solving'],
  ['Teaching', 'Soft skills', 'teaching', 'teach', 'tutoring', 'mentoring', 'mentor'],
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const ENTRIES = DICT.map(([name, category, ...aliases]) => ({
  name,
  category,
  res: [name.toLowerCase(), ...aliases].map(
    (a) => new RegExp(`(^|[^\\p{L}\\p{N}+#.])${escape(a)}(?=$|[^\\p{L}\\p{N}+#])`, 'iu')
  ),
}));
const BY_NAME = new Map(ENTRIES.map((e) => [e.name.toLowerCase(), e]));

// Returns unique skills found in the text, in dictionary order.
export function extractSkills(text) {
  const t = String(text || '');
  if (!t) return [];
  return ENTRIES.filter((e) => e.res.some((re) => re.test(t))).map(({ name, category }) => ({ name, category }));
}

// "ReactJS" -> "React"; unknown names pass through unchanged.
export function canonicalSkill(name) {
  const n = String(name || '').trim();
  const direct = BY_NAME.get(n.toLowerCase());
  if (direct) return { name: direct.name, category: direct.category };
  const found = extractSkills(n);
  if (found.length === 1) return found[0];
  return null;
}
