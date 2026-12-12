// Server side of the aptitude round. The bank lives in public/aptitude-bank.js so
// the browser can run tests offline; the server serves the same questions.
import { HttpError } from './security.js';
import { BANK, SECTIONS, makeTest, dailyQuestion, gradeTest as grade } from '../public/aptitude-bank.js';

export { BANK, SECTIONS, makeTest, dailyQuestion };
export function gradeTest(body) {
  try { return grade(body); } catch (e) { throw new HttpError(e.status || 400, e.message); }
}
