import { execFileSync, spawnSync } from 'node:child_process';
import {
  closeSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let root: string;
const put = (path: string, value: string) => writeFileSync(join(root, path), value);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env, stdio: 'ignore' });
function check(...args: string[]) {
  const log = join(root, '.git', 'diagnostics');
  const fd = openSync(log, 'w');
  try {
    const result = spawnSync(process.execPath, ['scripts/check-source.mjs', ...args], {
      cwd: root,
      env,
      stdio: ['ignore', fd, fd],
    });
    if (result.error) throw result.error;
    return { status: result.status, output: readFileSync(log, 'utf8') };
  } finally {
    closeSync(fd);
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'portfolio-source-'));
  git('init', '-q');
  mkdirSync(join(root, 'scripts'));
  copyFileSync('scripts/check-source.mjs', join(root, 'scripts/check-source.mjs'));
  put('.env.example', 'ORIGIN_VERIFY_SECRET_PREVIOUS=\n');
  git('add', '.');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

it('checks the index even when an unsafe value is missing from the working copy', () => {
  put('.env.example', 'ORIGIN_VERIFY_SECRET_PREVIOUS = sample-for-test\n');
  git('add', '.env.example');
  put('.env.example', 'ORIGIN_VERIFY_SECRET_PREVIOUS=\n');
  expect(check().status).toBe(0);
  const staged = check('--staged');
  expect(staged.status).toBe(1);
  expect(staged.output).toContain('.env.example');
  expect(staged.output).not.toContain('sample-for-test');
});

it('flags private files, symlinks and instructions in documentation', () => {
  put('notes.md', ['wrangler', 'deploy'].join(' '));
  put('session.har', '{}');
  put('credentials.json', '{}');
  symlinkSync('notes.md', join(root, 'alias'));
  git('add', '-f', '.');
  for (const result of [check(), check('--staged')]) {
    expect(result.status).toBe(1);
    for (const path of ['notes.md', 'session.har', 'credentials.json', 'alias']) {
      expect(result.output).toContain(path);
    }
  }
});

it('keeps untracked files separate from the staged snapshot', () => {
  put('credentials.json', '{}');
  expect(check('--staged').status).toBe(0);
  expect(check().status).toBe(1);
});
