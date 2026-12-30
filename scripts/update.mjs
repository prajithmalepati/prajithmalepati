// Refreshes the numbers in README.md and images/stats-*.svg. Runs once a day.
// If GitHub doesn't answer, it stops and leaves everything as it was.
import { readFileSync, writeFileSync } from 'node:fs'

const USER = 'prajithmalepati'
const SKIP = new Set(['ed-donner/llm_engineering']) // course work, not a project
const SHOWN = 3 // pull requests listed per project
const token = process.env.GITHUB_TOKEN

async function api(path) {
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
  })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return res.json()
}

async function pages(path, pick) {
  const all = []
  for (let page = 1; ; page++) {
    const items = pick(await api(`${path}&per_page=100&page=${page}`))
    all.push(...items)
    if (items.length < 100) return all
  }
}

async function pullRequests(state) {
  const query = encodeURIComponent(`is:pr is:public is:${state} author:${USER} -user:${USER}`)
  const found = await pages(`search/issues?q=${query}`, answer => {
    if (answer.incomplete_results) throw new Error('GitHub returned only part of the search')
    return answer.items
  })
  return found
    .map(pr => ({
      repo: pr.repository_url.split('/repos/')[1],
      title: pr.title,
      url: pr.html_url,
      at: pr.closed_at,
    }))
    .filter(pr => !SKIP.has(pr.repo))
}

async function languages() {
  const repos = (await pages(`users/${USER}/repos?type=owner`, r => r)).filter(r => !r.fork)
  const sums = {}
  for (const used of await Promise.all(repos.map(r => api(`repos/${r.full_name}/languages`))))
    for (const [name, bytes] of Object.entries(used)) sums[name] = (sums[name] ?? 0) + bytes
  const total = Object.values(sums).reduce((a, b) => a + b, 0)
  // Whole percents, with the rest going to Other, so that they add up to 100.
  const top = Object.entries(sums).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([name, bytes]) => ({ name, percent: Math.floor((100 * bytes) / total) }))
  return [...top, { name: 'Other', percent: 100 - top.reduce((a, l) => a + l.percent, 0) }]
}

const compact = n => (n < 1000 ? `${n}` : `${Math.round(n / 1000)}k`)
const xml = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
// Backticks in a title stay code; everything else that Markdown or a table would read is escaped.
const md = s => s.split(/(`[^`]+`)/).map((part, i) =>
  (i % 2 ? part : part.replace(/[\\*_[\]<>~&]/g, '\\$&')).replace(/\|/g, '\\|')).join('')

function table(merged, repos) {
  const rows = repos.map(repo => {
    const prs = merged.filter(pr => pr.repo === repo.full_name).sort((a, b) => b.at.localeCompare(a.at))
    const lines = prs.slice(0, SHOWN).map(pr => `[${md(pr.title)}](${pr.url})`)
    if (prs.length > SHOWN) {
      const all = `https://github.com/${repo.full_name}/pulls?q=${encodeURIComponent(`is:pr is:merged author:${USER}`)}`
      lines.push(`[and ${prs.length - SHOWN} more](${all})`)
    }
    const [owner, name] = repo.full_name.split('/')
    return `| <img src="https://github.com/${owner}.png?size=48" width="24" height="24" alt=""> | **[${name}](${repo.html_url})**<br>★&nbsp;${compact(repo.stargazers_count)} | ${lines.join('<br>')} |`
  })
  return ['| | Project | Merged |', '|---|---|---|', ...rows].join('\n')
}

function card(theme, { merged, projects, open, langs }) {
  const c = theme === 'dark'
    ? { text: '#f0f6fc', soft: '#9198a1', line: '#3d444d', bars: ['#338ced', '#e76624', '#00a888', '#656c76'] }
    : { text: '#1f2328', soft: '#59636e', line: '#d1d9e0', bars: ['#257de0', '#f47230', '#00b894', '#818b98'] }
  const W = 846, left = 28, width = W - 2 * left, gap = 3
  const plural = (n, one, many) => (n === 1 ? one : many)
  const tiles = [
    [merged, plural(merged, 'pull request merged', 'pull requests merged')],
    [projects, plural(projects, 'open source project', 'open source projects')],
    [open, 'waiting for review'],
  ].map(([n, label], i) => {
    const x = left + (i * width) / 3
    return `<text x="${x}" y="66" class="n">${n}</text><text x="${x}" y="91" class="l">${label}</text>`
  }).join('')

  const shown = langs.filter(l => l.percent > 0)
  const room = width - gap * (shown.length - 1) - 8 * shown.length
  let x = left
  const bar = shown.map((l, i) => {
    const w = 8 + (room * l.percent) / 100
    const part = `<rect x="${x.toFixed(1)}" y="150" width="${w.toFixed(1)}" height="10" rx="4" fill="${c.bars[langs.indexOf(l)]}"/>`
    x += w + gap
    return part
  }).join('')
  const legend = shown.map((l, i) => {
    const at = left + (i * width) / 4
    return `<circle cx="${at + 5}" cy="185" r="5" fill="${c.bars[langs.indexOf(l)]}"/><text x="${at + 18}" y="190" class="k">${xml(l.name)} <tspan class="p">${l.percent}%</tspan></text>`
  }).join('')
  const label = `${merged} pull requests merged in ${projects} open source projects, ${open} waiting for review. Languages in my own projects: ${shown.map(l => `${l.name} ${l.percent}%`).join(', ')}.`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="214" viewBox="0 0 ${W} 214" role="img" aria-label="${xml(label)}">
<style>text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif;fill:${c.text}}.n{font-size:42px;font-weight:600;letter-spacing:-1px}.l{font-size:15px;fill:${c.soft}}.h{font-size:13px;fill:${c.soft}}.k{font-size:14px}.p{fill:${c.soft}}</style>
<rect x=".5" y=".5" width="${W - 1}" height="213" rx="12" fill="none" stroke="${c.line}"/>
${tiles}
<text x="${left}" y="138" class="h">Languages in my own projects</text>
${bar}
${legend}
</svg>
`
}

const [merged, open, langs] = await Promise.all([pullRequests('merged'), pullRequests('open'), languages()])
const names = [...new Set(merged.map(pr => pr.repo))]
const repos = (await Promise.all(names.map(name => api(`repos/${name}`))))
  .sort((a, b) => b.stargazers_count - a.stargazers_count)
if (!repos.length) throw new Error('No merged pull requests found, which cannot be right')

const start = '<!-- merged:start -->', end = '<!-- merged:end -->'
const readme = readFileSync('README.md', 'utf8')
const from = readme.indexOf(start), to = readme.indexOf(end)
if (from < 0 || to < from) throw new Error('README.md lost its merged:start and merged:end markers')
writeFileSync('README.md', `${readme.slice(0, from + start.length)}\n\n${table(merged, repos)}\n\n${readme.slice(to)}`)

const numbers = { merged: merged.length, projects: repos.length, open: open.length, langs }
for (const theme of ['light', 'dark']) writeFileSync(`images/stats-${theme}.svg`, card(theme, numbers))
console.log(`${numbers.merged} merged, ${numbers.projects} projects, ${numbers.open} open`)
