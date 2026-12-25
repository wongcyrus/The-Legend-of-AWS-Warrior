import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const output = join(root, 'cdk/.build');
const exam = process.argv.includes('--exam');
const voice = process.argv.includes('--voice');
const multiplayer = !exam && process.argv.includes('--multiplayer');
const deploySample = !process.argv.includes('--no-sample');
const sampleDirArg = process.argv.find(arg => arg.startsWith('--sample-dir='))?.slice('--sample-dir='.length);
const sampleDirOverride = sampleDirArg || process.env.SAMPLE_RULES_DIR || '';
const run = (command, args, cwd = root, env = process.env) =>
  execFileSync(command, args, { cwd, env, stdio: 'inherit' });

// All generated files stay under cdk/.build, outside tracked frontend sources.
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

const website = join(output, 'website');
mkdirSync(website, { recursive: true });
const constantLines = [
  "export const baseUrl = new URL('/Prod/', window.location.origin).href;",
  "export const wsUrl = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;",
  `export const statefulGameId = '${deploySample ? 'sample' : 'game01'}';`,
  `export const examMode = ${exam};`,
  `export const multiplayerEnabled = ${multiplayer};`,
].join('\n') + '\n';

if (!exam) {
  cpSync(join(root, 'web-game'), website, {
    recursive: true,
    filter: source => {
      const name = basename(source);
      return !['node_modules', 'tests', '.git', 'Blends'].includes(name) &&
        !/\.blend\d*$/i.test(name) &&
        !/^Preview\.(png|jpe?g)$/i.test(name);
    },
  });
  // Serve V2 directly at "/" (index.html) without redirecting to /game-v2.html,
  // while keeping /marks and /playground legacy SPA paths working cleanly.
  const spaRouteScript = [
    '<script>',
    '    (function () {',
    "      var p = (location.pathname || '/').toLowerCase().replace(/\\/+$/, '') || '/';",
    "      if (p === '/marks' || p.indexOf('/marks/') === 0) location.replace('/marks.html' + location.search + location.hash);",
    "      else if (p === '/admin' || p.indexOf('/admin/') === 0) location.replace('/admin.html' + location.search + location.hash);",
    "      else if (p === '/playground' || p.indexOf('/playground/') === 0 || p === '/tasks' || p.indexOf('/tasks/') === 0) location.replace('/tasks.html' + location.search + location.hash);",
    '    })();',
    '  </script>',
  ].join('\n');
  const gameV2Html = readFileSync(join(website, 'game-v2.html'), 'utf8');
  writeFileSync(
    join(website, 'index.html'),
    gameV2Html.replace('<head>', `<head>\n  ${spaRouteScript}`),
  );
} else {
  for (const rel of [
    'index.html',
    'auth-callback.html',
    'admin.html',
    'marks.html',
    'tasks.html',
    'favicon.ico',
    'manifest.json',
    'logo192.png',
    'logo512.png',
    'robots.txt',
    'resources/branding',
    'resources/templates',
    'v2/auth.js',
    'v2/admin-page.js',
    'v2/admin.css',
    'v2/api.js',
    'v2/account-api.js',
    'v2/i18n.js',
    'v2/locales',
    'v2/markdown.js',
    'v2/marks-page.js',
    'v2/tasks-page.js',
    'v2/style.css',
    'v2/voice-marks.css',
  ]) {
    cpSync(join(root, 'web-game', rel), join(website, rel), { recursive: true });
  }
}
mkdirSync(join(website, 'src'), { recursive: true });
writeFileSync(join(website, 'src/constant.js'), constantLines);
if (voice) {
  for (const [source, target] of [['VoiceAgent', 'voice-agent'], ['VoicePractice', 'voice']]) {
    const destination = join(output, target);
    cpSync(join(root, 'src', source), destination, {
      recursive: true,
      filter: file => !['node_modules', '.git'].includes(basename(file)) &&
        !file.endsWith('.test.mjs'),
    });
    run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund',
      ...(source === 'VoiceAgent' ? ['--cpu=arm64', '--os=linux'] : [])], destination);
  }
}
const statefulDest = join(output, 'stateful-grader');
cpSync(join(root, 'src/StatefulGrader'), statefulDest, {
  recursive: true,
  filter: file => ![
    'tests', '__pycache__', '.venv', '.pytest_cache',
    'scripts', 'qa_chaos_pack', 'README.md', 'requirements.txt',
  ].includes(basename(file)) && !file.endsWith('.pyc'),
});
const activitiesJsonPath = join(root, 'src/VoicePractice/activities.json');
if (existsSync(activitiesJsonPath)) {
  const activities = JSON.parse(readFileSync(activitiesJsonPath, 'utf8'));
  const serviceMap = new Map();
  for (const item of activities) {
    const sid = String(item?.serviceId ?? '').trim();
    if (sid && !serviceMap.has(sid)) {
      serviceMap.set(sid, String(item?.label ?? sid));
    }
  }
  const services = [...serviceMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([serviceId, label]) => ({ serviceId, label }));
  const adminDest = join(statefulDest, 'teacher_admin');
  mkdirSync(adminDest, { recursive: true });
  writeFileSync(join(adminDest, 'voice_services.json'), JSON.stringify(services));
}
const layerPythonDir = join(output, 'stateful-grader-layer/python');
mkdirSync(layerPythonDir, { recursive: true });
const reqFile = join(root, 'src/StatefulGrader/requirements.txt');
const pythonBin = process.env.PYTHON_BIN || 'python3';
try {
  run(pythonBin, [
    '-m', 'pip', 'install', '-r', reqFile, '-t', layerPythonDir,
    '--platform', 'manylinux2014_x86_64', '--implementation', 'cp',
    '--python-version', '3.14', '--only-binary=:all:', '--quiet',
  ]);
} catch (error) {
  if (process.env.ALLOW_HOST_PIP_FALLBACK === '1') {
    console.warn('Warning: manylinux2014_x86_64 cp314 wheel install failed; falling back to host pip because ALLOW_HOST_PIP_FALLBACK=1.');
    run(pythonBin, ['-m', 'pip', 'install', '-r', reqFile, '-t', layerPythonDir, '--quiet']);
  } else {
    throw new Error(
      `Failed to install manylinux2014_x86_64 cp314 binary wheels for StatefulGraderLayer. ` +
      `Refusing silent host-platform fallback (set ALLOW_HOST_PIP_FALLBACK=1 only for local non-Linux testing): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

if (deploySample) {
  const sampleAssetDir = join(output, 'stateful-sample-assets');
  const sampleZipPath = join(sampleAssetDir, 'sample.zip');
  const tmpSampleDir = join(output, 'tmp-sample');
  mkdirSync(sampleAssetDir, { recursive: true });
  mkdirSync(tmpSampleDir, { recursive: true });

  let sampleSourceRoot = sampleDirOverride ? resolve(sampleDirOverride) : '';
  if (!sampleSourceRoot) {
    const repo = process.env.SAMPLE_RULES_REPO || 'wongcyrus/aws-game-rule-sample';
    const ref = process.env.SAMPLE_RULES_REF || 'main';
    const expectedSha256 = (process.env.SAMPLE_RULES_SHA256 || '').trim().toLowerCase();
    if (!/^[0-9a-f]{40}$/i.test(ref)) {
      console.warn(`Warning: SAMPLE_RULES_REF='${ref}' is not a pinned 40-char commit SHA; pass --sample-dir or pin SAMPLE_RULES_REF + SAMPLE_RULES_SHA256 for reproducible builds.`);
    }
    const url = process.env.SAMPLE_RULES_URL || `https://github.com/${repo}/archive/${ref}.zip`;
    const headers = { 'User-Agent': 'aws-warrior-cdk-build' };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    console.log(`Downloading sample rule pack from ${url} ...`);
    const response = await fetch(url, { headers, redirect: 'follow' });
    if (!response.ok) {
      throw new Error(`Failed to download sample rule pack (${response.status} ${response.statusText}) from ${url}`);
    }
    const archiveBytes = Buffer.from(await response.arrayBuffer());
    if (expectedSha256) {
      const actualSha256 = createHash('sha256').update(archiveBytes).digest('hex');
      if (actualSha256 !== expectedSha256) {
        throw new Error(`Sample rule pack SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}`);
      }
    }
    const archivePath = join(tmpSampleDir, 'github-archive.zip');
    writeFileSync(archivePath, archiveBytes);
    sampleSourceRoot = join(tmpSampleDir, 'extracted');
    run(pythonBin, [
      '-c',
      `import os, pathlib, shutil, stat, sys, zipfile
archive_path, extract_dir = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]).resolve()
extract_dir.mkdir(parents=True, exist_ok=True)
max_bytes, total_bytes = 100 * 1024 * 1024, 0
with zipfile.ZipFile(archive_path) as zf:
    for member in zf.infolist():
        name = member.filename
        if not name or name.endswith('/'):
            continue
        if name.startswith('/') or '\\\\' in name or '..' in pathlib.PurePosixPath(name).parts:
            raise SystemExit(f'Refusing unsafe zip member path: {name}')
        mode = (member.external_attr >> 16) & 0o170000
        if mode == stat.S_IFLNK:
            raise SystemExit(f'Refusing symlink zip member: {name}')
        total_bytes += member.file_size
        if total_bytes > max_bytes:
            raise SystemExit('Archive exceeds maximum extracted size limit')
        target = (extract_dir / name).resolve()
        if not str(target).startswith(str(extract_dir) + os.sep):
            raise SystemExit(f'Refusing zip member outside extract_dir: {name}')
        target.parent.mkdir(parents=True, exist_ok=True)
        with zf.open(member, 'r') as src, open(target, 'wb') as dst:
            shutil.copyfileobj(src, dst)
`,
      archivePath,
      sampleSourceRoot,
    ]);
  }

  run(pythonBin, [
    '-c',
    `import pathlib, sys
sys.path.insert(0, sys.argv[1])
from scripts.upload_game_source import build_game_source_zip

src = pathlib.Path(sys.argv[2])
if not (src / "conftest.py").exists():
    children = [p for p in src.iterdir() if p.is_dir() and (p / "conftest.py").exists()]
    if len(children) != 1:
        raise SystemExit(f"Could not locate conftest.py inside {src}")
    src = children[0]

build_game_source_zip(src, pathlib.Path(sys.argv[3]), game="sample")
print(f"Packaged sample rule pack -> {sys.argv[3]}")
`,
    join(root, 'src/StatefulGrader'),
    sampleSourceRoot,
    sampleZipPath,
  ]);
  rmSync(tmpSampleDir, { recursive: true, force: true });
  if (!existsSync(sampleZipPath)) {
    throw new Error('Failed to build stateful sample asset zip: stateful-sample-assets/sample.zip');
  }
}
if (multiplayer) {
  const mpSrc = join(output, 'mp-room-server-src');
  const mpOutDir = join(output, 'mp-room-server');
  const mpZipPath = join(mpOutDir, 'room-server.zip');
  mkdirSync(mpSrc, { recursive: true });
  mkdirSync(mpOutDir, { recursive: true });
  for (const rel of [
    'Dockerfile',
    'package.json',
    'package-lock.json',
    'server.mjs',
    'world-sim.mjs',
    'auth.mjs',
    'game-data.mjs',
  ]) {
    cpSync(join(root, 'src/MultiplayerServer', rel), join(mpSrc, rel));
  }
  const mpGameData = join(mpSrc, 'game-data');
  mkdirSync(mpGameData, { recursive: true });
  for (const file of ['layout.js', 'maps.js', 'monsters.js', 'spawning.js']) {
    cpSync(join(root, 'web-game/v2', file), join(mpGameData, file));
  }
  run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], mpSrc);
  run(pythonBin, [
    '-c',
    `import os, pathlib, stat, sys, zipfile
FIXED_TIME = (2025, 1, 1, 0, 0, 0)
src = pathlib.Path(sys.argv[1]).resolve()
out = pathlib.Path(sys.argv[2]).resolve()
with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for root_dir, dirs, files in os.walk(src, followlinks=False):
        dirs.sort()
        files.sort()
        for fname in files:
            fpath = pathlib.Path(root_dir) / fname
            if fpath.is_symlink():
                continue
            st = fpath.stat()
            info = zipfile.ZipInfo(fpath.relative_to(src).as_posix(), date_time=FIXED_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (stat.S_IMODE(st.st_mode) | stat.S_IFREG) << 16
            zf.writestr(info, fpath.read_bytes())
print(f'Packaged MicroVM room server -> {out}')
`,
    mpSrc,
    mpZipPath,
  ]);
  if (!existsSync(mpZipPath)) {
    throw new Error('Failed to build MicroVM artifact zip: mp-room-server/room-server.zip');
  }
}
writeFileSync(
  join(output, 'manifest.json'),
  JSON.stringify({
    exam,
    voice,
    multiplayer,
    deploySample,
    ...(deploySample && sampleDirOverride ? { sampleSourceRoot: resolve(sampleDirOverride) } : {}),
  }),
);
if (!existsSync(join(output, 'stateful-grader/platform_api/app.py'))) {
  throw new Error('The Python backend output is missing stateful-grader/platform_api/app.py');
}
