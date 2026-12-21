import { randomBytes } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { hash, argon2id } from 'argon2';

const toSecretManager = process.argv.includes('--hash');
const password = process.stdin.isTTY
  ? randomBytes(24).toString('base64url')
  : (await import('node:stream/consumers')).text(process.stdin);
const value = (await password).trim();
if (value.length < 18 || value.length > 256) throw new Error('Utiliza de 18 a 256 caracteres.');
const verifier = await hash(value, {
  type: argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
});
if (toSecretManager) {
  if (process.stdin.isTTY) throw new Error('Introduce la contraseña por stdin.');
  process.stdout.write(verifier);
} else {
  await mkdir('.chat-data', { recursive: true, mode: 0o700 });
  const tmp = '.chat-data/' + randomBytes(16).toString('hex');
  await writeFile(tmp, verifier, { mode: 0o600, flag: 'wx' });
  await rename(tmp, '.chat-data/admin.hash');
  if (process.stdin.isTTY) console.log('Contraseña local, visible una sola vez\n' + value);
  console.log('Acceso local actualizado. Abre http://127.0.0.1:4322/admin/');
}
