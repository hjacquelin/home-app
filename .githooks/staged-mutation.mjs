import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const sources = [
  ...['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts'].map(ext => ':(glob)src/**/*.' + ext),
  ':(glob)public/**/*.js',
  ':(exclude,glob)**/*.test.*',
  ':(exclude,glob)**/*.spec.*',
  ':(exclude,glob)**/*.d.ts',
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = result.stderr?.toString().trim();
    throw new Error([command + ' failed (' + (result.signal ?? result.status) + ')', detail].filter(Boolean).join('\n'));
  }
  return result.stdout;
}

function git(args, options) {
  return run('git', args, options);
}

function fallow(args, options = {}) {
  let launcher;
  try {
    launcher = require.resolve('fallow/bin/fallow');
  } catch {
    throw new Error('Fallow is missing. Run npm ci and retry.');
  }
  run(process.execPath, [launcher, ...args], { stdio: 'inherit', ...options });
}

function verifyRun(report) {
  const { counts, sampled_out: sampledOut } = report.summary;
  const failures = Object.entries({
    pending: counts.pending,
    'sampled out': sampledOut,
    'baseline failures': report.baseline_failures.length,
    'runtime errors': counts.runtime_error,
    'compile errors': counts.compile_error,
    'snapshot paths changed': report.worktree.changed_paths.length,
  }).filter(([, count]) => count > 0).map(([label, count]) => `${count} ${label}`);
  const reasons = [...report.completion.reasons, ...report.errors.map(error => error.message), ...failures];
  if (report.completion.status !== 'complete' || reasons.length) {
    throw new Error('Mutation verification failed. Fix the test or runner failure and retry. ' + reasons.join('; '));
  }
}

function printCounts(counts, tested) {
  const rate = tested ? (100 * counts.killed / tested).toFixed(2) + '%' : 'n/a';
  console.log(`Staged mutation: ${rate} (${counts.killed}/${tested} confirmed kills, minimum 80%)`);
  console.log(`  Survived ${counts.survived}, timed out ${counts.timeout}, flaky ${counts.flaky}, runtime errors ${counts.runtime_error}, uncovered ${counts.no_coverage}, pending ${counts.pending}`);
}

function checkReport(path) {
  const report = JSON.parse(readFileSync(path, 'utf8'));
  const { counts } = report.summary;
  const tested = counts.killed + counts.survived + counts.timeout + counts.flaky + counts.runtime_error;
  printCounts(counts, tested);
  verifyRun(report);
  if (counts.total - counts.pruned - counts.equivalent === 0) {
    console.log('Staged mutation skipped. No eligible mutants on the staged lines.');
  } else if (!tested) {
    throw new Error('No eligible mutants were tested. Add Vitest coverage for the staged code and retry.');
  } else if (5 * counts.killed < 4 * tested) {
    throw new Error('The confirmed kill rate is below 80%. Strengthen the tests for the surviving mutants and retry.');
  }
}

function snapshotIndex(source, snapshot) {
  const env = { ...source.env };
  // Git exports paths such as GIT_INDEX_FILE when it invokes a hook.
  for (const key of git(['rev-parse', '--local-env-vars'], { ...source, encoding: 'utf8' }).trim().split(/\s+/)) {
    delete env[key];
  }
  git(['init', '--quiet', snapshot], { env });
  git(['checkout-index', '--all', '--ignore-skip-worktree-bits', '--prefix=' + snapshot.replaceAll('\\', '/') + '/'], source);
  const isolated = { cwd: snapshot, env, encoding: 'utf8' };
  git(['add', '--force', '--all'], isolated);
  const tree = git(['write-tree'], isolated).trim();
  const commit = git(['-c', 'user.name=Home pre-commit', '-c', 'user.email=hook@home.invalid',
    'commit-tree', tree, '--no-gpg-sign', '-m', 'Staged snapshot'], isolated).trim();
  git(['update-ref', 'HEAD', commit], isolated);
  symlinkSync(join(source.cwd, 'node_modules'), join(snapshot, 'node_modules'), 'junction');
  return { cwd: snapshot, env };
}

function mutate(diff, report, options) {
  const settings = [
    ['HOME_MUTATION_CONCURRENCY', '--concurrency', ''],
    ['HOME_MUTATION_SETUP_TIMEOUT_SECONDS', '--setup-timeout', 's'],
  ];
  const runnerArgs = [];
  for (const [name, flag, unit] of settings) {
    const value = options.env[name];
    if (value === undefined) continue;
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new Error(name + ' must be a positive integer.');
    }
    runnerArgs.push(flag, value + unit);
  }
  console.log('Fallow runner settings: ' + (runnerArgs.join(' ') || 'Fallow defaults'));
  try {
    fallow(['mutation', '--diff-file', diff, '--config', '.fallow-mutation.json',
      '--runtime', process.execPath, '--format', 'json', '--output-file', report, ...runnerArgs], options);
  } catch (error) {
    if (existsSync(report)) checkReport(report);
    throw new Error('Fallow exited without a complete report. For a runner setup timeout, see the runner settings in the README.', { cause: error });
  }
  checkReport(report);
}

function checkStagedMutation(source) {
  const patch = git(['-c', 'core.quotePath=false', 'diff', '--cached', '--no-ext-diff', '--no-textconv',
    '--no-color', '--no-renames', '--diff-filter=AMT', '--unified=0', '--', ...sources], source);
  if (!patch.length) {
    console.log('Staged mutation skipped. No staged application code to mutate.');
    return;
  }
  const runDirectory = mkdtempSync(join(tmpdir(), 'home-staged-mutation-'));
  const snapshot = join(runDirectory, 'snapshot');
  const report = join(runDirectory, 'report.json');
  const diff = join(runDirectory, 'staged.diff');
  console.log('Staged mutation report: ' + report);

  try {
    const options = snapshotIndex(source, snapshot);
    writeFileSync(diff, patch);
    mutate(diff, report, options);
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
    rmSync(diff, { force: true });
    if (!existsSync(report)) rmSync(runDirectory, { recursive: true, force: true });
  }
}

function audit(source) {
  const head = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], source);
  if (head.error) throw head.error;
  if (head.status === 1) {
    console.log('Staged audit skipped. No commit at HEAD yet.');
  } else {
    fallow(['audit', '--staged', '--quiet', '--gate-marker', 'pre-commit'], source);
  }
}

function main() {
  const root = git(['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const index = git(['rev-parse', '--path-format=absolute', '--git-path', 'index'], { encoding: 'utf8' }).trim();
  const directory = mkdtempSync(join(tmpdir(), 'home-pre-commit-'));
  try {
    // Both checks can read the same staged state without updating the real index.
    const copiedIndex = join(directory, 'index');
    if (existsSync(index)) copyFileSync(index, copiedIndex);
    const source = { cwd: root, env: { ...process.env, GIT_INDEX_FILE: copiedIndex, GIT_OPTIONAL_LOCKS: '0' } };
    if (process.argv.includes('--audit')) audit(source);
    checkStagedMutation(source);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error('Home pre-commit blocked. ' + error.message);
  process.exitCode = 1;
}
