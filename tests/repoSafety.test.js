import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const script = 'scripts/dev/repo-safety.mjs';
const backlog = 'docs/BACKLOG.md';
const chat = 'docs/AGENT_CHAT.md';
const board = '| B1 | First |\n';
const chatText = 'First message\nRepeated message\nRepeated message\n';
const clean = 'ordinary content\n';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'repo-safety-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'sender');
  mkdirSync(dir);
  // A Git hook inherits repository-specific env vars; do not leak them into fixtures.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: join(root, 'no-global-config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  });
  const run = (bin, args, extraEnv) => {
    const result = spawnSync(bin, args, { cwd: dir, env: { ...env, ...extraEnv }, encoding: 'utf8' });
    if (result.error) throw result.error;
    assert.equal(result.signal, null);
    return result;
  };
  const git = (...args) => run('git', args);
  const ok = result => {
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout.trim();
  };
  const rejected = (result, reason, status = 1) => {
    assert.equal(result.status, status, result.stdout + result.stderr);
    assert.match(result.stderr, reason);
  };
  const command = (...args) => ok(git(...args));
  const write = (path, content) => writeFileSync(join(dir, path), content);
  command('init', '-b', 'main');
  command('config', 'core.hooksPath', '.githooks');
  mkdirSync(join(dir, 'scripts/dev'), { recursive: true });
  cpSync(new URL(`../${script}`, import.meta.url), join(dir, script));
  cpSync(new URL('../.githooks', import.meta.url), join(dir, '.githooks'), { recursive: true });
  mkdirSync(join(dir, 'docs'));
  write(backlog, board);
  write(chat, chatText);
  write('file.txt', clean);
  command('add', '.');
  command('commit', '-m', 'baseline');
  const base = command('rev-parse', 'HEAD');
  const commit = (message, unsafe = false) => command('commit', ...(unsafe ? ['--no-verify'] : []), '-m', message);
  const remote = () => {
    const bare = join(root, 'remote.git');
    command('init', '--bare', '-b', 'main', bare);
    command('remote', 'add', 'origin', bare);
    command('push', '-u', 'origin', 'main');
    return bare;
  };
  const ci = (eventName, payload) => {
    write('event.json', JSON.stringify(payload));
    return run(process.execPath, [script, 'ci'], {
      GITHUB_EVENT_NAME: eventName, GITHUB_EVENT_PATH: join(dir, 'event.json'),
    });
  };
  return { git, command, write, rejected, commit, remote, ci, base, dir };
}

test('pre-commit checks staged blobs, not unstaged or untracked text', t => {
  const { command, write, git, rejected, commit } = fixture(t);
  const path = 'marker file.txt';
  const marker = '  ||||||||||| base\r\n';
  write(path, marker);
  command('add', path);
  write(path, clean);
  rejected(git('commit', '-m', 'bad'), /conflict markers:[\s\S]*marker file\.txt:1:/);
  command('add', path);
  write(path, marker);
  write('untracked.txt', marker);
  commit('clean index');
});

test('rejects duplicate/lost IDs and chat rewrites; accepts additions', t => {
  const { command, write, git, rejected, commit } = fixture(t);
  write(backlog, board + board);
  command('add', backlog);
  rejected(git('commit', '-m', 'duplicate'), /duplicate B1/);
  write(backlog, '| B2 | Not a replacement for B1 |\n');
  command('add', backlog);
  rejected(git('commit', '-m', 'loss'), /lost B1/);
  write(backlog, `${board}| B2 | New |\n`);
  write(chat, chatText.replace('First message', 'Rewritten message'));
  command('add', backlog, chat);
  rejected(git('commit', '-m', 'rewrite'), /chat line deleted or rewritten/);
  write(chat, 'First message\nRepeated message\n');
  command('add', chat);
  rejected(git('commit', '-m', 'occurrence removed'), /AGENT_CHAT.md:3/);
  command('rm', '-f', chat);
  rejected(git('commit', '-m', 'file removed'), /protected file deleted or renamed/);
  write(chat, `${chatText}New message\n`);
  command('add', chat);
  commit('append');
});

test('accepts inherited duplicates but rejects growth and reintroduction', t => {
  const { command, write, git, rejected, commit, remote } = fixture(t);
  write(backlog, board + board);
  command('add', backlog);
  commit('historical duplicate', true);
  // Pretend the duplicate was already published before activation.
  command('branch', 'historical');
  command('reset', '--hard', 'HEAD^');
  const bare = remote();
  command('push', '--no-verify', 'origin', 'historical:main');
  command('reset', '--hard', 'historical');
  write('file.txt', 'unrelated\n');
  command('add', 'file.txt');
  commit('inherit duplicate');
  command('push', 'origin', 'main:topic');
  assert.ok(command('ls-remote', bare, 'refs/heads/topic'));
  write(backlog, board.repeat(3));
  command('add', backlog);
  rejected(git('commit', '-m', 'growth'), /duplicate B1/);
  write(backlog, board);
  command('add', backlog);
  commit('consolidate');
  write(backlog, board.repeat(2));
  command('add', backlog);
  rejected(git('commit', '-m', 'reintroduce'), /duplicate B1/);
});

test('blocks unmerged index and checks both parents when resolving a merge', t => {
  const { command, git, write, rejected, commit, remote } = fixture(t);
  remote();
  command('switch', '-c', 'other');
  write(backlog, `${board}| B2 | Other branch |\n`);
  command('add', backlog);
  commit('other branch');
  command('switch', 'main');
  write(backlog, `${board}| B3 | Main branch |\n`);
  command('add', backlog);
  commit('main branch');
  const merge = git('merge', 'other');
  assert.equal(merge.status, 1);
  assert.match(merge.stdout, /CONFLICT/);
  rejected(git('push'), /Unresolved index conflicts/);
  write(backlog, `${board}| B3 | Main branch |\n`);
  command('add', backlog);
  rejected(git('commit', '-m', 'bad resolution'), /lost B2/);
  write(backlog, `${board}| B2 | Other branch |\n| B3 | Main branch |\n`);
  command('add', backlog);
  commit('keep both');
  command('push');
});

test('push and CI reject a dirty intermediate commit even when the tip is repaired', t => {
  const { command, git, write, rejected, commit, remote, ci, base } = fixture(t);
  remote();
  write('file.txt', '<<<<<<< ours\nleft\n=======\nright\n>>>>>>> theirs\n');
  command('add', 'file.txt');
  commit('broken intermediate', true);
  write('file.txt', clean);
  command('add', 'file.txt');
  commit('repair');
  const after = command('rev-parse', 'HEAD');
  rejected(git('push'), /commit .*conflict markers/);
  rejected(git('push', 'origin', 'main:new-topic'), /commit .*conflict markers/);
  rejected(ci('push', { before: base, after }), /commit .*conflict markers/);
  rejected(ci('pull_request', { pull_request: { base: { sha: base } } }), /commit .*conflict markers/);
  rejected(ci('push', { before: 'a'.repeat(base.length), after }), /rev-parse failed/);
});

test('push and CI reject a force update that loses records from the destination', t => {
  const { command, git, write, rejected, commit, remote, ci, base } = fixture(t);
  remote();
  write(chat, `${chatText}Published message\n`);
  command('add', chat);
  commit('append');
  command('push');
  const before = command('rev-parse', 'HEAD');
  command('reset', '--hard', base);
  rejected(git('push', '--force'), /chat line deleted or rewritten/);
  rejected(ci('push', { before, after: base }), /chat line deleted or rewritten/);
});

// pre-push also runs the project's lint (owner decision 2026-12-15). The fixture repo copies the real hook; these give it
// a package.json and a stand-in eslint so only the hook's own decision is under test.
function lintFixture(t, lintScript, { eslint = true } = {}) {
  const f = fixture(t);
  f.remote();
  f.write('package.json', JSON.stringify({ scripts: { lint: lintScript } }));
  if (eslint) {
    mkdirSync(join(f.dir, 'node_modules/.bin'), { recursive: true });
    f.write('node_modules/.bin/eslint', '#!/bin/sh\n');
    chmodSync(join(f.dir, 'node_modules/.bin/eslint'), 0o755);
  }
  f.write('file.txt', 'changed\n');
  f.command('add', 'file.txt');
  f.commit('change');
  return f;
}

test('pre-push blocks the push when lint fails', t => {
  const { git, rejected } = lintFixture(t, 'exit 1');
  rejected(git('push', 'origin', 'main'), /failed to push|lint/i);
});

test('pre-push lets a clean lint through', t => {
  const { git, command } = lintFixture(t, 'exit 0');
  command('push', 'origin', 'main');
  assert.equal(git('status', '--porcelain', '-b').stdout.includes('ahead'), false);
});

test('pre-push says what to do when eslint is not installed', t => {
  const { git, rejected } = lintFixture(t, 'exit 0', { eslint: false });
  rejected(git('push', 'origin', 'main'), /eslint is missing.*npm install/s);
});
