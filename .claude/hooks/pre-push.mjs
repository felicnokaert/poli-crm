// Hook de Claude Code: antes de subir a GitHub (git push) corre los tests y la compilación del
// proyecto. Si algo falla, frena la subida: así no se publica algo roto ni se gasta una de las
// 100 publicaciones diarias de Vercel.
//
// 12/12: con la máquina muy cargada (otros agentes compilando) a veces fallaban 1 a 5 pruebas que
// solas pasan. Ahora, si fallan pocas, se reintentan UNA vez solo esos archivos, de a uno: si
// pasan, fue un tropiezo de la máquina y la subida sigue (avisando cuáles); si vuelven a fallar,
// la falla es real y la subida se frena diciendo qué prueba falló.
import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

// Si fallan más archivos que esto no es un tropiezo: se frena sin reintentar.
const MAX_RETRY_FILES = 8;

function outputOf(failure) {
  return `${failure.stdout || ''}\n${failure.stderr || ''}`;
}

// Renglones útiles de la salida de `node --test` (reporter spec): qué prueba falló y por qué.
function failureLines(out) {
  return out.split('\n')
    .filter((line) => /^\s*✖|^ℹ fail\b|error during build|\[vite\]|smoke-app|^\s*(Assertion|Type|Reference|Syntax)?Error\b|^- /i.test(line))
    .slice(0, 30)
    .join('\n');
}

// Corre `node --test` (con el DOM armado) y anota qué archivos fallaron. Sin `files`, toda la suite.
function runTests(dir, files = [], { timeout = 480000, concurrency } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'pre-push-'));
  const failedFile = join(work, 'fallaron.txt');
  const args = [
    '--import', './test/setup-dom.mjs', '--test',
    ...(concurrency ? [`--test-concurrency=${concurrency}`] : []),
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=./test/helpers/failed-files-reporter.mjs', `--test-reporter-destination=${failedFile}`,
    ...files,
  ];
  try {
    execFileSync(process.execPath, args, { cwd: dir, stdio: 'pipe', timeout, maxBuffer: 64 * 1024 * 1024 });
    return { ok: true, files: [] };
  } catch (failure) {
    let failed = [];
    try { failed = readFileSync(failedFile, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean); } catch { /* sin lista */ }
    return { ok: false, out: outputOf(failure), files: failed, timedOut: failure.signal === 'SIGTERM' };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Restos de test/.jsx-cache (componentes compilados para las pruebas). Cada proceso de pruebas usa
// su propia carpeta (<pid>) y la borra al terminar; acá solo se borran las de procesos que ya no
// existen (cortados a la fuerza) y los archivos sueltos del formato viejo. Antes se borraba TODO,
// y eso podía romper otra corrida de pruebas que estuviera usando la misma carpeta.
function cleanJsxCache(cacheDir) {
  let entries = [];
  try { entries = readdirSync(cacheDir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const pid = Number(entry.name);
    if (entry.isDirectory() && Number.isInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); continue; } catch (error) { if (error.code === 'EPERM') continue; }
    }
    rmSync(join(cacheDir, entry.name), { recursive: true, force: true });
  }
}

function block(label, cmd, detail) {
  process.stderr.write(`Subida frenada: falló: ${label} (${cmd}).\n${detail}\n`);
  process.exit(2);
}

let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  let input = {};
  try { input = JSON.parse(raw || '{}'); } catch { process.exit(0); }
  const command = String(input.tool_input?.command || '');
  if (!/\bgit\b[^;&|]*\bpush\b/.test(command)) process.exit(0);
  // Solo para este repo (las subidas se hacen desde la carpeta principal).
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  cleanJsxCache(join(dir, 'test', '.jsx-cache'));

  // 1) Pruebas, con un reintento de los archivos que fallaron.
  const tests = runTests(dir);
  if (!tests.ok) {
    const names = tests.files.map((file) => relative(dir, file) || file);
    if (tests.timedOut || !tests.files.length || tests.files.length > MAX_RETRY_FILES) {
      const list = names.length ? `Archivos con fallas (${names.length}${tests.files.length > MAX_RETRY_FILES ? ', demasiados para reintentar' : ''}):\n${names.slice(0, 20).map((n) => `  ${n}`).join('\n')}\n` : '';
      block('tests', 'npm test', `${tests.timedOut ? 'Las pruebas tardaron más de 8 minutos.\n' : ''}${list}${failureLines(tests.out) || tests.out.slice(-2000)}`);
    }
    // Reintento: solo esos archivos, de a uno (sin la máquina tan cargada).
    const retry = runTests(dir, tests.files, { timeout: 240000, concurrency: 1 });
    if (!retry.ok) {
      const again = (retry.files.length ? retry.files : tests.files).map((file) => relative(dir, file) || file);
      block('tests', 'npm test', `Volvieron a fallar al reintentarlas solas (falla real):\n${again.map((n) => `  ${n}`).join('\n')}\n${failureLines(retry.out) || retry.out.slice(-2000)}`);
    }
    process.stderr.write(`Aviso: ${names.length} archivo(s) de prueba fallaron con la máquina cargada y pasaron al reintentarlos solos: ${names.join(', ')}. Se sigue con la subida.\n`);
  }

  // 2) Compilación y 3) prueba de humo de la app armada (30/11: frenó el error «Cannot access 'P' before initialization»).
  for (const [label, cmd] of [['compilación', 'npm run build'], ['prueba de la app armada', 'node scripts/smoke-app.mjs']]) {
    try {
      execSync(cmd, { cwd: dir, stdio: 'pipe', timeout: 480000, maxBuffer: 64 * 1024 * 1024 });
    } catch (failure) {
      const out = outputOf(failure);
      block(label, cmd, failureLines(out) || out.slice(-2000));
    }
  }
  process.exit(0);
});
