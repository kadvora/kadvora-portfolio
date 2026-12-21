// Offline hygiene check. Never include a matched value in diagnostics.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const staged = process.argv[2] === '--staged';
if (process.argv.length !== (staged ? 3 : 2)) throw new Error('Uso: check-source.mjs [--staged]');
const privatePaths =
  /(^|\/)(?:\.env(?:\..*)?|\.envrc|\.dev\.vars.*|\.chat-data|\.wrangler(?:\..*)?|\.aws|\.ssh|\.npmrc|\.netrc|\.pm-worktrees|node_modules|dist|coverage|playwright-report|test-results|credentials\.json|(?:.*\.service-account|service-account.*|gha-creds-.*)\.json)(?:\/|$)|^infra\/(?:private\/|cloud-run.*\.yaml|.*\.rendered\.|worker\/\.?wrangler.*\.(?:toml|jsonc?))|\.(?:sqlite\w*(?:-.*)?|db(?:-.*)?|har|dump|sql|bundle|pem|pfx|p12|key|keystore|log|tfstate.*|tfvars)$/i;
const checks = [
  ['identidad de servicio', /[\w.-]+@[\w.-]+\.iam\.gserviceaccount\.com/i],
  ['identificador de cuenta', /\b(?:accounts\/[a-f0-9]{32}|projects\/\d{6,})\b/i],
  ['dominio privado', /\b[a-z\d-]+-[a-f\d]{8,}\.kadvora\.com\b/i],
  ['imagen de registro privado', /\b[\w-]+-docker\.pkg\.dev\/[a-z\d-]+\//i],
  ['clave privada', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['credencial en URL', /https?:\/\/[^/\s:@]+:[^/\s@]+@/i],
  ['credencial de servicio', /"type"\s*:\s*"service_account"/i],
  ['configuración local', /(?:\/home\/[^/\s]+\/|\/mnt\/[a-z]\/Users\/)/],
];
const operations =
  /\b(?:gcloud|wrangler)\s+(?:run|deploy|secrets?|iam|auth|services|dns|publish)\b|\bdocker\s+push\b|\bid-token:\s*write\b/i;
const git = (...args) =>
  execFileSync('git', args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
let entries;
try {
  const files = staged
    ? git('ls-files', '-z', '--stage')
    : git('ls-files', '-z', '--cached', '--others', '--exclude-standard');
  entries = files.toString().split('\0').filter(Boolean);
} catch {
  throw new Error('No se pudo obtener el inventario de Git. Ejecuta la revisión dentro del repositorio.');
}
let total = 0;
const report = (path, reason) => {
  console.error(JSON.stringify(path), reason);
  process.exitCode = 1;
};
for (const entry of new Set(entries)) {
  // Inspect the index itself, even when a file has unstaged edits or was removed locally.
  const tab = staged ? entry.indexOf('\t') : -1;
  const path = entry.slice(tab + 1);
  const [mode, oid, stage] = entry.slice(0, tab).split(' ');
  const file = root + path;
  const stat = staged ? undefined : lstatSync(file, { throwIfNoEntry: false });
  if (!staged && !stat) continue;
  total++;
  const regular = staged ? /^100(644|755)$/.test(mode) && stage === '0' : stat.isFile();
  if (!regular || (path !== '.env.example' && privatePaths.test(path))) {
    report(path, 'archivo privado o enlace');
    continue;
  }
  const bytes = staged ? git('cat-file', 'blob', oid) : readFileSync(file);
  if (bytes.includes(0)) continue;
  const text = bytes.toString('utf8');
  for (const [label, pattern] of checks) {
    if (pattern.test(text)) report(path, label);
  }
  if (operations.test(text)) {
    report(path, 'operación de infraestructura');
  }
  if (
    path === '.env.example' &&
    /^[ \t]*(?:export[ \t]+)?(?:[A-Z_]*(?:SECRET(?:_PREVIOUS)?|TOKEN|PASSWORD|API_KEY|PRIVATE_KEY|PASSWORD_HASH)|GOOGLE_CLOUD_PROJECT|VERTEX_PROJECT_ID|ADMIN_HOST|ADMIN_EMAIL|CF_ACCESS_AUD|CF_ACCESS_ISSUER)[ \t]*=[ \t]*\S+/im.test(
      text,
    )
  )
    report(path, 'configuración de ejemplo con valores privados');
}
if (!total) throw new Error('No hay archivos para revisar.');
if (!process.exitCode)
  console.log(
    total,
    staged ? 'archivos revisados en el índice.' : 'archivos revisados en el árbol de trabajo.',
  );
