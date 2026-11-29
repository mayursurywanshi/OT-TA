import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const findingStatus = 42;
const maxBuffer = 64 * 1024 * 1024;
const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' };

function run(command, args, input) {
  return spawnSync(command, args, { input, maxBuffer, env });
}

function git(args, input, accepted = [0]) {
  const result = run('git', args, input);
  if (result.error || !accepted.includes(result.status)) {
    throw new Error(`Git ${args[0]} could not complete the security check.`);
  }
  return result;
}

function checkPaths(paths, label) {
  if (paths.length === 0) return;
  const result = git(['check-ignore', '--no-index', '-z', '--stdin'], paths, [0, 1]);
  if (result.status === 0) {
    const count = result.stdout.reduce((total, byte) => total + Number(byte === 0), 0);
    // Paths may themselves contain personal information or credentials.
    throw new Error(`${label}: ${count} prohibited path(s). Review the names locally.`);
  }
}

const root = git(['rev-parse', '--show-toplevel']).stdout.toString().trimEnd();
process.chdir(root);
const scanner = join(root, '.tools', 'gitleaks');

function scan(args, label) {
  const result = run(scanner, [
    ...args,
    '--config', join(root, '.gitleaks.toml'),
    '--gitleaks-ignore-path', '/dev/null',
    '--ignore-gitleaks-allow',
    '--redact=100',
    '--exit-code', String(findingStatus),
  ]);
  if (result.status === findingStatus && !result.error) {
    throw new Error(`${label}: Gitleaks detected a secret (details redacted).`);
  }
  if (result.error || result.status !== 0) {
    throw new Error(`${label}: Gitleaks could not complete the scan.`);
  }
  console.log(`${label}: Gitleaks passed.`);
}

function checkStaged() {
  checkPaths(git([
    'diff', '--cached', '--name-only', '--diff-filter=ACMRTUXB', '--no-renames', '-z', '--',
  ]).stdout, 'Staged files');
  git(['diff', '--cached', '--check', '--no-ext-diff', '--']);
  scan(['git', '--staged', '.'], 'Staged changes');
}

function checkCommitPaths(revisions) {
  const commits = git(['rev-list', ...revisions, '--']).stdout.toString().trim();
  if (!commits) return false;
  for (const commit of commits.split('\n')) {
    checkPaths(
      git(['ls-tree', '-r', '--name-only', '-z', commit, '--']).stdout,
      `Commit ${commit.slice(0, 12)}`,
    );
  }
  return true;
}

function scanHistory(revisions, label) {
  if (checkCommitPaths(revisions)) {
    scan(['git', `--log-opts=--full-history -m ${revisions.join(' ')} --`, '.'], label);
  } else {
    console.log(`${label}: no commits to scan.`);
  }
}

function outgoingUpdates() {
  const length = { sha1: 40, sha256: 64 }[
    git(['rev-parse', '--show-object-format']).stdout.toString().trim()
  ];
  if (!length) throw new Error('Unrecognized Git object format.');
  const oidPattern = new RegExp(`^[0-9a-f]{${length}}$`);
  const zero = '0'.repeat(length);
  const input = readFileSync(0, 'utf8');
  if (input && !input.endsWith('\n')) throw new Error('Incomplete pre-push input.');

  for (const update of input.split('\n').slice(0, -1)) {
    const fields = update.split(' ');
    const [localRef, localOid, remoteRef, remoteOid] = fields;
    if (fields.length !== 4 || !localRef || !remoteRef ||
        !oidPattern.test(localOid) || !oidPattern.test(remoteOid)) {
      throw new Error('Invalid pre-push input.');
    }
    if (localOid === zero) continue; // A ref deletion sends no new content.
    const tip = git(['rev-parse', '--verify', `${localOid}^{commit}`]).stdout.toString().trim();
    const revisions = [tip];
    if (remoteOid !== zero) {
      const base = git(['rev-parse', '--verify', `${remoteOid}^{commit}`], undefined, [0, 128]);
      if (base.status === 0) revisions.push(`^${base.stdout.toString().trim()}`);
    }
    // A missing remote object or an initial push scans all history reachable from the tip.
    scanHistory(revisions, 'Outgoing history');
  }
  console.log('Outgoing ref checks passed.');
}

try {
  const version = run(scanner, ['version']);
  if (version.error || version.status !== 0 || version.stdout.toString().trim() !== '8.30.1') {
    throw new Error('Gitleaks 8.30.1 is required. Run npm run security:setup.');
  }

  switch (process.argv[2]) {
    case 'staged':
      checkStaged();
      break;
    case 'check':
      checkPaths(git(['ls-files', '--cached', '-z']).stdout, 'Tracked files');
      checkStaged();
      break;
    case 'scan':
      scanHistory(['--all'], 'Local commit history');
      break;
    case 'outgoing':
      outgoingUpdates();
      break;
    default:
      throw new Error('Unknown security check.');
  }
} catch (error) {
  console.error(`Security check failed. ${error.message}`);
  process.exitCode = 1;
}
