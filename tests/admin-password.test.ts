import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verify } from 'argon2';
import { afterEach, beforeEach, expect, it } from 'vitest';

const cli = resolve('scripts/admin-password.mjs');
const sample = () => randomBytes(24).toString('base64url');
let dir: string;
const file = () => join(dir, '.chat-data/admin.hash');
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'admin-password-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(value: string, confirmation?: string, hashOnly = false) {
  // Emulate the prompt branch with pipes, sending each answer only after its prompt.
  const args =
    confirmation === undefined
      ? [cli, ...(hashOnly ? ['--hash'] : [])]
      : [
          '--input-type=module',
          '-e',
          "Object.defineProperty(process.stdin, 'isTTY', { value: true }); await import(process.argv[1])",
          cli,
        ];
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: dir, timeout: 4000 });
    let stdout = '',
      stderr = '',
      answers = 0;
    child.on('error', reject);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (confirmation === undefined) return;
      if (answers === 0 && stderr.includes('Nueva contraseña')) {
        answers++;
        child.stdin.write(value + '\r');
      } else if (answers === 1 && stderr.includes('Confirma')) {
        answers++;
        child.stdin.write(confirmation === '\x03' ? confirmation : confirmation + '\r');
      }
    });
    if (confirmation === undefined) child.stdin.end(value + '\n');
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

it('confirms interactive input without printing the password or its verifier', async () => {
  const value = sample();
  const result = await run(value, value);
  expect(result.code).toBe(0);
  const verifier = await readFile(file(), 'utf8');
  expect(await verify(verifier, value)).toBe(true);
  expect((result.stdout + result.stderr).includes(value)).toBe(false);
  expect((result.stdout + result.stderr).includes(verifier)).toBe(false);
  if (process.platform !== 'win32') expect((await stat(file())).mode & 0o777).toBe(0o600);
});

it('preserves the previous login after a mismatch, interruption or invalid input', async () => {
  const value = sample();
  expect((await run(value)).code).toBe(0);
  const before = await readFile(file(), 'utf8');
  for (const [first, second] of [
    [value, sample()],
    [value, '\x03'],
    ['short', 'short'],
  ]) {
    const result = await run(first, second);
    expect(result.code).toBe(1);
    expect((result.stdout + result.stderr).includes(first)).toBe(false);
    expect((result.stdout + result.stderr).includes(second)).toBe(false);
    expect((await readFile(file(), 'utf8')) === before).toBe(true);
  }
});

it('keeps --hash usable on stdin without writing a local login', async () => {
  const value = sample();
  const result = await run(value, undefined, true);
  expect(result.code).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout.includes(value)).toBe(false);
  expect(await verify(result.stdout, value)).toBe(true);
  await expect(stat(file())).rejects.toMatchObject({ code: 'ENOENT' });
});
