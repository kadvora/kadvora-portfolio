// Run from the project root after npm run build. Keep all synthetic state outside the repo.
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
import yaml from 'js-yaml';
import { randomUUID } from 'node:crypto';

const audit = process.env.LIGHTHOUSE_BIN;
if (!audit) throw new Error('Provide LIGHTHOUSE_BIN with an installed Lighthouse CLI');
const report = await mkdtemp(join(tmpdir(), 'portfolio-lighthouse-'));
const profile = yaml.load(await readFile('src/content/knowledge/profile.yaml', 'utf8'));
const { email, github, personalGithub, linkedin } = profile.links;
const projects = ['projects/', 'projects/locksonar/', 'projects/kadvora-portfolio/'];
const paths = process.env.MEASURE_HOME_ONLY
  ? ['']
  : process.env.MEASURE_PROJECTS_ONLY
    ? projects
    : ['', 'workflow/', ...projects];
const samples = Number(process.env.SAMPLES ?? 5);
const result = [];
const tasks = [];
const servers = [];
const env = {
  ...process.env,
  TMP: report,
  TEMP: report,
  TMPDIR: report,
  LOCALAPPDATA: report,
  PORTFOLIO_PREVIEW: '1',
  PORTFOLIO_STORE: 'sqlite',
  CHAT_MODE: 'mock',
  OPENROUTER_API_KEY: '',
};
console.log('Reports', report);
try {
  for (const chat of [true, false]) {
    const port = chat ? 4367 : 4368;
    const directory = await mkdtemp(join(report, 'local-'));
    const db = new DatabaseSync(join(directory, 'portfolio.sqlite'));
    db.exec('CREATE TABLE records(key TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER)');
    const settings = {
      version: 1,
      email,
      github,
      personalGithub,
      linkedin,
      jobs: true,
      freelance: true,
      chat,
      workflow: true,
      budget: 1,
      perMinute: 8,
      perDay: 40,
      strikes: 3,
      banHours: 24,
      order: ['locksonar', 'kadvora-portfolio'],
      hidden: [],
    };
    db.prepare('INSERT INTO records VALUES (?,?,NULL)').run(
      'settings',
      JSON.stringify([{ settings }]),
    );
    db.close();
    const server = spawn(process.execPath, ['scripts/serve.mjs'], {
      env: { ...env, CHAT_DATA_DIR: directory, PORT: String(port) },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    servers.push(server);
    await wait(1200);
    if (server.exitCode !== null) throw new Error('Preview did not start');
    const base = 'http://127.0.0.1:' + port;
    const state = await (await fetch(base + '/api/chat')).json();
    if (state.enabled !== chat) throw new Error('Unexpected public configuration');
    for (let i = 0; i < samples; i++)
      for (const lang of ['es', 'en'])
        for (const route of paths)
          for (const mode of ['mobile', 'desktop']) {
            const path = '/' + lang + '/' + route;
            tasks.push({ chat, mode, path, url: base + path });
          }
  }
  async function measure() {
    while (tasks.length) {
      const { mode, chat, path, url } = tasks.shift();
      const file = join(report, randomUUID() + '.json');
      const args = [
        url,
        '--quiet',
        '--chrome-flags=--headless --disable-dev-shm-usage',
        '--no-enable-error-reporting',
        '--only-categories=performance,seo,accessibility,best-practices',
        '--output=json',
        '--output-path=' + file,
      ];
      if (mode === 'desktop') args.push('--preset=desktop');
      const child = spawn(resolve(audit), args, {
        env,
        cwd: report,
        stdio: 'ignore',
        timeout: 90000,
      });
      const [code] = await once(child, 'close');
      let entry = { mode, chat, path, file, code };
      try {
        const data = JSON.parse(await readFile(file, 'utf8'));
        const a = data.audits;
        if (
          code === 0 &&
          !data.runtimeError &&
          new URL(data.finalDisplayedUrl).pathname === path &&
          a['http-status-code'].score === 1
        ) {
          entry = {
            ...entry,
            ...Object.fromEntries(
              Object.entries(data.categories).map(([k, v]) => [k, Math.round(v.score * 100)]),
            ),
            LCP: a['largest-contentful-paint'].numericValue,
            CLS: a['cumulative-layout-shift'].numericValue,
            TBT: a['total-blocking-time'].numericValue,
            bytes: a['total-byte-weight'].numericValue,
          };
        } else entry.error = data.runtimeError?.code || 'route';
      } catch {
        entry.error = 'interrupted';
      }
      result.push(entry);
      if (result.length % 10 === 0)
        console.log(result.length, 'completed', tasks.length, 'pending');
    }
  }
  await Promise.all(Array.from({ length: Number(process.env.LH_JOBS ?? 1) }, measure));
  await writeFile(join(report, 'summary.json'), JSON.stringify(result, null, 2));
  const groups = Map.groupBy(result, (r) => [r.mode, r.chat, r.path].join(':'));
  for (const records of groups.values()) {
    const median = records.map((r) => r.performance).sort((a, b) => a - b)[
      Math.floor(records.length / 2)
    ];
    if (median < 95 || records.some((r) => r.error || r.performance < 90 || r.CLS > 0.1)) {
      console.error('Check results', records[0].path, records[0].mode, records[0].chat, median);
      process.exitCode = 1;
    }
  }
} finally {
  for (const child of servers) if (child.exitCode === null) child.kill('SIGTERM');
}
