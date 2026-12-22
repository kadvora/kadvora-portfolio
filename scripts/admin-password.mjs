import { randomBytes } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { text } from 'node:stream/consumers';
import { hash, argon2id } from 'argon2';

async function promptPassword() {
  // Terminal mode disables echo. Leave readline's output disconnected, including on redraw.
  const prompt = createInterface({ input: process.stdin, terminal: true, historySize: 0 });
  const cancel = new AbortController();
  prompt.once('close', () => cancel.abort());
  const ask = () => prompt.question('', { signal: cancel.signal });
  try {
    process.stderr.write('Nueva contraseña local (18–256 caracteres): ');
    const first = await ask();
    process.stderr.write('\nConfirma la contraseña: ');
    const second = await ask();
    if (first !== second) throw new Error('Las contraseñas no coinciden.');
    return first;
  } catch (error) {
    if (cancel.signal.aborted) throw new Error('Operación cancelada.');
    throw error;
  } finally {
    prompt.close();
    process.stderr.write('\n');
  }
}

const toSecretManager = process.argv.includes('--hash');
if (toSecretManager && process.stdin.isTTY) throw new Error('Introduce la contraseña por stdin.');
const value = process.stdin.isTTY ? await promptPassword() : (await text(process.stdin)).trim();
if (value.trim().length < 18 || value.length > 256)
  throw new Error('Utiliza de 18 a 256 caracteres.');
const verifier = await hash(value, {
  type: argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
});
if (toSecretManager) {
  process.stdout.write(verifier);
} else {
  await mkdir('.chat-data', { recursive: true, mode: 0o700 });
  const tmp = '.chat-data/' + randomBytes(16).toString('hex');
  await writeFile(tmp, verifier, { mode: 0o600, flag: 'wx' });
  await rename(tmp, '.chat-data/admin.hash');
  console.log('Acceso local actualizado. Abre http://127.0.0.1:4322/admin/');
}
