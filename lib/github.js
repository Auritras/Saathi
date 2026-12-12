// "Code evidence": turns a public GitHub account into skill proof.
import { extractSkills, canonicalSkill } from './skills.js';
import { HttpError } from './security.js';

const cache = new Map(); // user -> { at, data }
export const GH_USER = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;

export async function githubEvidence(user) {
  if (!GH_USER.test(user)) throw new HttpError(400, 'That is not a valid GitHub username');
  const hit = cache.get(user.toLowerCase());
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.data;

  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'saathi-career-copilot' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await fetch(`https://api.github.com/users/${encodeURIComponent(user)}/repos?per_page=40&sort=updated`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 404) throw new HttpError(404, 'GitHub user not found');
  if (!r.ok) throw new HttpError(502, 'GitHub is not answering right now');
  const repos = (await r.json()).filter((x) => !x.fork);

  const tally = new Map(); // skill -> { name, category, repos: [] }
  for (const repo of repos) {
    const text = [repo.language, repo.description, ...(repo.topics || [])].filter(Boolean).join(' . ');
    const found = [...extractSkills(text), ...(repo.language ? [canonicalSkill(repo.language)].filter(Boolean) : [])];
    for (const s of found) {
      const t = tally.get(s.name) || { ...s, repos: [] };
      if (!t.repos.includes(repo.name)) t.repos.push(repo.name);
      tally.set(s.name, t);
    }
  }
  const data = {
    user,
    repoCount: repos.length,
    skills: [...tally.values()].sort((a, b) => b.repos.length - a.repos.length).slice(0, 20),
    repos: repos
      .sort((a, b) => b.stargazers_count - a.stargazers_count || new Date(b.pushed_at) - new Date(a.pushed_at))
      .slice(0, 8)
      .map((x) => ({
        name: String(x.name).slice(0, 100),
        description: String(x.description || '').slice(0, 200),
        language: x.language || '',
        stars: x.stargazers_count,
        url: String(x.html_url).startsWith('https://github.com/') ? x.html_url : '',
      })),
  };
  cache.set(user.toLowerCase(), { at: Date.now(), data });
  return data;
}
