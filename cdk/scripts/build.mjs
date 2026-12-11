import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const output = join(root, 'cdk/.build');
const exam = process.argv.includes('--exam');
const voice = process.argv.includes('--voice');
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
].join('\n') + '\n';

if (!exam) {
  cpSync(join(root, 'web-game'), website, {
    recursive: true,
    filter: source => !['node_modules', 'tests', '.git'].includes(basename(source)),
  });
  // Serve V2 directly at "/" (index.html) without redirecting to /game-v2.html,
  // while keeping /marks and /playground legacy SPA paths working cleanly.
  const spaRouteScript = [
    '<script>',
    '    (function () {',
    "      var p = (location.pathname || '/').toLowerCase().replace(/\\/+$/, '') || '/';",
    "      if (p === '/marks' || p.indexOf('/marks/') === 0) location.replace('/marks.html' + location.search + location.hash);",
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
    'marks.html',
    'tasks.html',
    'favicon.ico',
    'manifest.json',
    'logo192.png',
    'logo512.png',
    'robots.txt',
    'resources/branding',
    'v2/api.js',
    'v2/account-api.js',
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
  filter: file => !['tests', '__pycache__', '.venv', '.pytest_cache'].includes(basename(file)) &&
    !file.endsWith('.pyc'),
});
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
} catch {
  run(pythonBin, ['-m', 'pip', 'install', '-r', reqFile, '-t', layerPythonDir, '--quiet']);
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
    const archivePath = join(tmpSampleDir, 'github-archive.zip');
    writeFileSync(archivePath, Buffer.from(await response.arrayBuffer()));
    sampleSourceRoot = join(tmpSampleDir, 'extracted');
    run(pythonBin, [
      '-c',
      `import pathlib, sys, zipfile
archive_path, extract_dir = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
extract_dir.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(archive_path) as zf:
    zf.extractall(extract_dir)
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
writeFileSync(
  join(output, 'manifest.json'),
  JSON.stringify({
    exam,
    voice,
    deploySample,
    ...(deploySample && sampleDirOverride ? { sampleSourceRoot: resolve(sampleDirOverride) } : {}),
  }),
);
if (!existsSync(join(output, 'stateful-grader/platform_api/app.py'))) {
  throw new Error('The Python backend output is missing stateful-grader/platform_api/app.py');
}
