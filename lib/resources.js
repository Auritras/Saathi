// Free learning resources for a skill gap. Only links we have checked:
// roadmap.sh pages (each verified to exist), NPTEL's free course catalogue,
// and a YouTube search in the student's own language.
import { LANGS } from './career.js';

const ROADMAP = {
  Python: 'python', JavaScript: 'javascript', TypeScript: 'typescript', Java: 'java', 'C++': 'cpp', Go: 'golang',
  Rust: 'rust', Kotlin: 'kotlin', PHP: 'php', SQL: 'sql', PostgreSQL: 'postgresql-dba', MongoDB: 'mongodb',
  React: 'react', 'Next.js': 'nextjs', 'Node.js': 'nodejs', Express: 'nodejs', HTML: 'html', CSS: 'css',
  Django: 'django', 'REST APIs': 'api-design', GraphQL: 'graphql', Vue: 'vue', Angular: 'angular',
  'Machine Learning': 'machine-learning', 'Deep Learning': 'machine-learning', NLP: 'ai-engineer', LLMs: 'ai-engineer',
  'Data Analysis': 'data-analyst', Excel: 'data-analyst', 'Power BI': 'bi-analyst', Statistics: 'ai-data-scientist',
  Pandas: 'data-analyst', AWS: 'aws', Docker: 'docker', Kubernetes: 'kubernetes', Git: 'git-github', Linux: 'linux',
  'CI/CD': 'devops', Android: 'android', Flutter: 'flutter', 'React Native': 'react-native', iOS: 'ios',
  'UI/UX': 'ux-design', Figma: 'ux-design', Cybersecurity: 'cyber-security', 'Data Structures': 'datastructures-and-algorithms',
  'System Design': 'system-design', 'Operating Systems': 'computer-science', DBMS: 'computer-science',
  OOP: 'software-design-architecture', 'Product Management': 'product-manager', 'Content Writing': 'technical-writer',
};

export function resourcesFor(skill, lang = 'en-IN') {
  const out = [];
  if (ROADMAP[skill]) out.push({ label: `${skill} roadmap (roadmap.sh)`, url: `https://roadmap.sh/${ROADMAP[skill]}` });
  const language = lang !== 'en-IN' && LANGS[lang] ? ` in ${LANGS[lang]}` : '';
  out.push({
    label: `Free ${skill} tutorials${language} (YouTube)`,
    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${skill} tutorial for beginners${language ? ' ' + LANGS[lang] : ''}`)}`,
  });
  out.push({ label: 'NPTEL free courses from IITs and IISc', url: 'https://nptel.ac.in/courses' });
  return out;
}
