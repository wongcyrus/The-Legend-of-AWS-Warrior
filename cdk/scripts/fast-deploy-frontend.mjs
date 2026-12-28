#!/usr/bin/env node
/**
 * Fast Frontend-Only Deployment CLI for The Legend of AWS Warrior V2 (~25-40s).
 *
 * Updates S3 website assets + CloudFront invalidation directly WITHOUT running a
 * full ~3-minute CDK synth/bundle/CloudFormation deploy.
 *
 * Safety guarantees:
 *  - Auto-discovers WebAppS3BucketName, CloudFrontDistributionId, and WebsiteUrl
 *    from CloudFormation stack outputs (default stack: AwsWarriorDev or .env.local).
 *  - NEVER modifies or deletes CDK-generated runtime config (src/auth-config.js,
 *    src/constant.js) and NEVER uses `aws s3 sync --delete` or `--size-only`.
 *  - Regenerates production `index.html` from `web-game/game-v2.html` with the
 *    exact SPA route bootstrap from `cdk/scripts/build.mjs` so `/` and
 *    `/game-v2.html` always serve the exact same build.
 *  - Refuses to overwrite an Exam Mode stack unless `--allow-exam` is passed.
 *  - Runs `node --test web-game/tests/*.test.mjs` before uploading unless
 *    `--skip-tests` is passed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const webRoot = join(root, 'web-game');

const USAGE = `
Usage:
  node cdk/scripts/fast-deploy-frontend.mjs [options]
  cd cdk && npm run deploy:fast -- [options]

Options:
  --stack=<name>             CloudFormation stack name (default: STACK_NAME env, .env.local, or AwsWarriorDev)
  --region=<region>          AWS region (default: AWS_REGION env, .env.local, or us-east-1)
  --bucket=<name>            Override S3 bucket name (skips stack output lookup for bucket)
  --distribution-id=<id>     Override CloudFront distribution ID
  --website-url=<url>        Override WebsiteUrl for post-deploy verification
  --files=<csv>              Upload only specific web-game relative paths (e.g. v2/magic-effects.js,v2/anime-magic-vfx.js)
                             Always also syncs game-v2.html, generated index.html, and sw.js.
  --all-assets               Also sync web-game/resources/ (FBX/GLB/audio; skipped by default for speed)
  --skip-tests               Skip pre-deploy \`node --test web-game/tests/*.test.mjs\` gate
  --no-wait                  Do not wait for CloudFront invalidation completion
  --allow-exam               Allow running against a stack whose src/constant.js has examMode = true
  --dry-run                  Print actions without uploading or invalidating
  -h, --help                 Show this help message
`.trim();

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.fbx': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const ROOT_FILES = [
  'game-v2.html',
  'sw.js',
  'admin.html',
  'auth-callback.html',
  'marks.html',
  'tasks.html',
  'voice-marks.html',
  'voice-practice.html',
  'base.css',
  'manifest.json',
];

const NO_CACHE_FILES = new Set([
  'index.html',
  'game-v2.html',
  'sw.js',
  'admin.html',
  'auth-callback.html',
  'marks.html',
  'tasks.html',
  'voice-marks.html',
  'voice-practice.html',
]);

// Identical SPA route bootstrap injected into prod index.html by cdk/scripts/build.mjs
const SPA_ROUTE_SCRIPT = [
  '<script>',
  '    (function () {',
  "      var p = (location.pathname || '/').toLowerCase().replace(/\\/+$/, '') || '/';",
  "      if (p === '/marks' || p.indexOf('/marks/') === 0) location.replace('/marks.html' + location.search + location.hash);",
  "      else if (p === '/admin' || p.indexOf('/admin/') === 0) location.replace('/admin.html' + location.search + location.hash);",
  "      else if (p === '/playground' || p.indexOf('/playground/') === 0 || p === '/tasks' || p.indexOf('/tasks/') === 0) location.replace('/tasks.html' + location.search + location.hash);",
  '    })();',
  '  </script>',
].join('\n');

function parseArgs(argv) {
  const opts = {
    stack: '',
    region: '',
    bucket: '',
    distributionId: '',
    websiteUrl: '',
    files: [],
    allAssets: false,
    skipTests: false,
    noWait: false,
    allowExam: false,
    dryRun: false,
    help: false,
  };
  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '--all-assets') opts.allAssets = true;
    else if (arg === '--skip-tests') opts.skipTests = true;
    else if (arg === '--no-wait') opts.noWait = true;
    else if (arg === '--allow-exam') opts.allowExam = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg.startsWith('--stack=')) opts.stack = arg.slice('--stack='.length).trim();
    else if (arg.startsWith('--region=')) opts.region = arg.slice('--region='.length).trim();
    else if (arg.startsWith('--bucket=')) opts.bucket = arg.slice('--bucket='.length).trim();
    else if (arg.startsWith('--distribution-id=')) opts.distributionId = arg.slice('--distribution-id='.length).trim();
    else if (arg.startsWith('--website-url=')) opts.websiteUrl = arg.slice('--website-url='.length).trim();
    else if (arg.startsWith('--files=')) {
      opts.files = arg.slice('--files='.length).split(',').map(s => s.trim().replace(/^\/+/, '')).filter(Boolean);
    } else {
      throw new Error(`Unknown option: ${arg}\n\n${USAGE}`);
    }
  }
  return opts;
}

function readEnvFile(filePath) {
  const out = {};
  if (!existsSync(filePath)) return out;
  for (const raw of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    out[key] = val;
  }
  return out;
}

function runCapture(cmd, args, cwd = root) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function runInherit(cmd, args, cwd = root) {
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

function resolveStackOutputs(stackName, region) {
  const raw = runCapture('aws', [
    'cloudformation', 'describe-stacks',
    '--stack-name', stackName,
    '--region', region,
    '--query', 'Stacks[0].Outputs',
    '--output', 'json',
  ]);
  const outputs = JSON.parse(raw || '[]');
  const map = {};
  for (const entry of outputs) {
    if (entry?.OutputKey) map[entry.OutputKey] = entry.OutputValue;
  }
  return map;
}

function uploadSingleFile(localPath, bucket, key, region, dryRun) {
  const ext = extname(key).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const args = [
    's3', 'cp', localPath, `s3://${bucket}/${key}`,
    '--region', region,
    '--content-type', contentType,
  ];
  if (NO_CACHE_FILES.has(key)) {
    args.push('--cache-control', 'no-cache');
  }
  if (dryRun) {
    console.log(`[dry-run] aws ${args.join(' ')}`);
    return;
  }
  runInherit('aws', args);
}

function syncDirectory(localDir, bucket, prefix, region, dryRun) {
  // Never pass --delete or --size-only:
  // - omitting --delete protects CDK-managed assets
  // - omitting --size-only ensures same-byte-length cache-bust edits always upload
  const args = [
    's3', 'sync', localDir, `s3://${bucket}/${prefix}`,
    '--region', region,
    '--exclude', '*.test.mjs',
    '--exclude', 'Blends/*',
    '--exclude', '*.blend*',
    '--exclude', 'Preview.png',
    '--exclude', 'Preview.jpg',
    '--exclude', 'Preview.jpeg',
  ];
  if (dryRun) args.push('--dryrun');
  console.log(`Syncing ${prefix} -> s3://${bucket}/${prefix} ...`);
  runInherit('aws', args);
}

async function verifyLive(websiteUrl) {
  const swLocal = readFileSync(join(webRoot, 'sw.js'), 'utf8');
  const expectedCache = swLocal.match(/CACHE_NAME\s*=\s*"([^"]+)"/)?.[1] || '';
  const htmlLocal = readFileSync(join(webRoot, 'game-v2.html'), 'utf8');
  const expectedMainVer = htmlLocal.match(/main\.js\?v=([^"']+)/)?.[1] || '';

  const base = websiteUrl.replace(/\/+$/, '');
  const [rootRes, v2Res, swRes] = await Promise.all([
    fetch(`${base}/`, { cache: 'no-store' }),
    fetch(`${base}/game-v2.html`, { cache: 'no-store' }),
    fetch(`${base}/sw.js`, { cache: 'no-store' }),
  ]);
  if (!rootRes.ok || !v2Res.ok || !swRes.ok) {
    throw new Error(`Live verification failed (HTTP /=${rootRes.status}, /game-v2.html=${v2Res.status}, /sw.js=${swRes.status})`);
  }
  const [rootText, v2Text, swText] = await Promise.all([rootRes.text(), v2Res.text(), swRes.text()]);
  const liveRootVer = rootText.match(/main\.js\?v=([^"']+)/)?.[1] || 'unknown';
  const liveV2Ver = v2Text.match(/main\.js\?v=([^"']+)/)?.[1] || 'unknown';
  const liveCache = swText.match(/CACHE_NAME\s*=\s*"([^"]+)"/)?.[1] || 'unknown';

  console.log(`Live verify (${base}):`);
  console.log(`  /             -> main.js?v=${liveRootVer}`);
  console.log(`  /game-v2.html -> main.js?v=${liveV2Ver}`);
  console.log(`  /sw.js        -> ${liveCache}`);

  if (expectedMainVer && (liveRootVer !== expectedMainVer || liveV2Ver !== expectedMainVer)) {
    throw new Error(`Version mismatch! Expected main.js?v=${expectedMainVer}, got /=${liveRootVer}, /game-v2.html=${liveV2Ver}`);
  }
  if (expectedCache && liveCache !== expectedCache) {
    throw new Error(`Service Worker cache mismatch! Expected ${expectedCache}, got ${liveCache}`);
  }
}

async function main() {
  const startedAt = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  const envFallback = { ...readEnvFile(join(root, '.env')), ...readEnvFile(join(root, '.env.local')) };
  const stackName = opts.stack || process.env.STACK_NAME || envFallback.STACK_NAME || 'AwsWarriorDev';
  const region = opts.region || process.env.AWS_REGION || envFallback.AWS_REGION || 'us-east-1';

  let bucket = opts.bucket;
  let distributionId = opts.distributionId;
  let websiteUrl = opts.websiteUrl;

  if (!bucket || !distributionId || !websiteUrl) {
    console.log(`Resolving outputs from stack ${stackName} (${region})...`);
    const outputs = resolveStackOutputs(stackName, region);
    bucket = bucket || outputs.WebAppS3BucketName || '';
    distributionId = distributionId || outputs.CloudFrontDistributionId || '';
    websiteUrl = websiteUrl || outputs.WebsiteUrl || (outputs.WebAppDomain ? `https://${outputs.WebAppDomain}` : '');
  }

  if (!bucket || !distributionId) {
    throw new Error(`Could not resolve WebAppS3BucketName or CloudFrontDistributionId for stack '${stackName}'.`);
  }

  // Guard against overwriting an exam-mode stack or touching CDK-generated src/*
  if (!opts.allowExam && !opts.dryRun) {
    try {
      const liveConst = runCapture('aws', ['s3', 'cp', `s3://${bucket}/src/constant.js`, '-', '--region', region]);
      if (/examMode\s*=\s*true/.test(liveConst)) {
        throw new Error(
          `Target bucket s3://${bucket} is deployed in examMode=true! ` +
          `Refusing to upload full V2 frontend (pass --allow-exam only if intentional).`,
        );
      }
    } catch (err) {
      if (String(err?.message || '').includes('examMode=true')) throw err;
    }
  }

  // Reject any attempt to upload protected CDK-generated runtime files via --files
  for (const rel of opts.files) {
    if (rel === 'src/auth-config.js' || rel === 'src/constant.js' || rel.startsWith('src/')) {
      throw new Error(`Refusing to overwrite CDK-generated runtime config '${rel}'. Run full CDK deploy for backend/config changes.`);
    }
  }

  if (!opts.skipTests) {
    console.log('Running web-game unit test suite...');
    runInherit('bash', ['-lc', 'node --test web-game/tests/*.test.mjs'], root);
  } else {
    console.log('Skipping unit tests (--skip-tests).');
  }

  // Generate prod index.html from game-v2.html with SPA router
  const tmpDir = mkdtempSync(join(tmpdir(), 'aws-warrior-fast-deploy-'));
  try {
    const gameV2Html = readFileSync(join(webRoot, 'game-v2.html'), 'utf8');
    if (!gameV2Html.includes('<head>')) {
      throw new Error('web-game/game-v2.html is missing <head> tag.');
    }
    const generatedIndexPath = join(tmpDir, 'index.html');
    writeFileSync(generatedIndexPath, gameV2Html.replace('<head>', `<head>\n  ${SPA_ROUTE_SCRIPT}`));

    console.log(`Target: s3://${bucket} | CloudFront: ${distributionId} | URL: ${websiteUrl || '(none)'}`);

    const invalidationPaths = new Set(['/', '/index.html', '/game-v2.html', '/sw.js']);

    if (opts.files.length > 0) {
      for (const rel of opts.files) {
        const localPath = join(webRoot, rel);
        if (!existsSync(localPath)) throw new Error(`File not found: web-game/${rel}`);
        uploadSingleFile(localPath, bucket, rel, region, opts.dryRun);
        invalidationPaths.add(`/${rel}`);
      }
      uploadSingleFile(join(webRoot, 'game-v2.html'), bucket, 'game-v2.html', region, opts.dryRun);
      uploadSingleFile(generatedIndexPath, bucket, 'index.html', region, opts.dryRun);
      uploadSingleFile(join(webRoot, 'sw.js'), bucket, 'sw.js', region, opts.dryRun);
    } else {
      syncDirectory(join(webRoot, 'v2'), bucket, 'v2/', region, opts.dryRun);
      invalidationPaths.add('/v2/*');
      if (opts.allAssets) {
        syncDirectory(join(webRoot, 'resources'), bucket, 'resources/', region, opts.dryRun);
        invalidationPaths.add('/resources/*');
      }
      for (const rel of ROOT_FILES) {
        const localPath = join(webRoot, rel);
        if (existsSync(localPath)) {
          uploadSingleFile(localPath, bucket, rel, region, opts.dryRun);
          if (rel.endsWith('.html')) invalidationPaths.add(`/${rel}`);
        }
      }
      uploadSingleFile(generatedIndexPath, bucket, 'index.html', region, opts.dryRun);
    }

    const paths = [...invalidationPaths];
    if (opts.dryRun) {
      console.log(`[dry-run] aws cloudfront create-invalidation --distribution-id ${distributionId} --paths ${paths.join(' ')}`);
      return;
    }

    console.log(`Creating CloudFront invalidation (${paths.join(', ')})...`);
    const invId = runCapture('aws', [
      'cloudfront', 'create-invalidation',
      '--distribution-id', distributionId,
      '--paths', ...paths,
      '--query', 'Invalidation.Id',
      '--output', 'text',
    ]);
    console.log(`Invalidation created: ${invId}`);

    if (!opts.noWait) {
      console.log('Waiting for CloudFront invalidation to complete...');
      runInherit('aws', [
        'cloudfront', 'wait', 'invalidation-completed',
        '--distribution-id', distributionId,
        '--id', invId,
      ]);
      if (websiteUrl) {
        await verifyLive(websiteUrl);
      }
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`Fast frontend deploy complete in ${elapsedSec}s!`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(`ERROR: ${err?.message || err}`);
  process.exit(1);
});
