import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const backlog = 'docs/BACKLOG.md';
const chat = 'docs/AGENT_CHAT.md';
const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const zero = /^0+$/;
const marker = '^[[:blank:]]*((<{7,}|[|]{7,}|>{7,})([[:blank:]].*)?|={7,}[[:space:]]*)\r?$';

function git(args, allowed = [0]) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' },
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (!allowed.includes(result.status) || result.stderr) {
    throw new Error(`git ${args[0]} failed (${result.signal ?? result.status}): ${result.stderr.trim()}`);
  }
  return result.stdout;
}

function commit(id) {
  if (!oid.test(id) || zero.test(id)) throw new Error(`Invalid commit/object ID: ${id}`);
  return git(['rev-parse', '--verify', `${id}^{commit}`]).trim();
}

function unmerged() {
  const entries = git(['ls-files', '-u', '-z']);
  if (entries) {
    const paths = new Set(entries.split('\0').filter(Boolean).map(entry => entry.slice(entry.indexOf('\t') + 1)));
    throw new Error(`Unresolved index conflicts: ${[...paths].map(path => JSON.stringify(path)).join(', ')}`);
  }
}

function counts(values) {
  const result = new Map();
  for (const value of values) result.set(value, (result.get(value) ?? 0) + 1);
  return result;
}

// Cache document snapshots; adjacent commits usually share the same parents.
const snapshots = new Map();
function snapshot(tree) {
  if (snapshots.has(tree)) return snapshots.get(tree);
  const fields = new Map();
  for (const entry of git(['ls-tree', '-z', tree, '--', backlog, chat]).split('\0').filter(Boolean)) {
    const [header, path] = entry.split('\t');
    const [mode, , object] = header.split(' ');
    if (!/^100(644|755)$/.test(mode)) throw new Error(`${tree}:${path} must be a regular file`);
    const text = git(['cat-file', 'blob', object]);
    if (text.includes('\0') || text.includes('\ufffd')) throw new Error(`${tree}:${path} must be UTF-8 text`);
    fields.set(path, text.split(/\r?\n/));
  }
  const result = {
    ids: counts((fields.get(backlog) ?? []).flatMap(line => {
      const id = line.match(/^\s*\|\s*(B[0-9]+)\s*\|/)?.[1];
      return id ? [id] : [];
    })),
    lines: counts((fields.get(chat) ?? []).filter(line => line.trim())),
    fields,
  };
  snapshots.set(tree, result);
  return result;
}

function treeOf(revision) {
  return git(['rev-parse', '--verify', `${revision}^{tree}`]).trim();
}

const scanned = new Set();
function check(tree, parents, label) {
  if (!scanned.has(tree)) {
    const matches = git(['grep', '-I', '-n', '--no-color', '-E', '-e', marker, tree, '--'], [0, 1]);
    if (matches) throw new Error(`${label}: conflict markers:\n${matches.trimEnd()}`);
    scanned.add(tree);
  }
  const next = snapshot(tree);
  const previous = parents.map(snapshot);
  const problems = [];
  for (const [id, count] of next.ids) {
    const limit = Math.max(1, ...previous.map(parent => parent.ids.get(id) ?? 0));
    if (count > limit) problems.push(`${backlog}: duplicate ${id} (${count} rows, previously at most ${limit})`);
  }
  for (const id of new Set(previous.flatMap(parent => [...parent.ids.keys()]))) {
    if (!next.ids.has(id)) problems.push(`${backlog}: lost ${id}`);
  }
  for (const path of [backlog, chat]) {
    if (!next.fields.has(path) && previous.some(parent => parent.fields.has(path))) {
      problems.push(`${path}: protected file deleted or renamed`);
    }
  }
  for (const parent of previous) {
    let removed = 0;
    const seen = new Map();
    for (const [index, line] of (parent.fields.get(chat) ?? []).entries()) {
      if (!line.trim()) continue;
      seen.set(line, (seen.get(line) ?? 0) + 1);
      if (seen.get(line) > (next.lines.get(line) ?? 0)) {
        removed += 1;
        if (removed <= 5) problems.push(`${chat}:${index + 1} (previous version): chat line deleted or rewritten`);
      }
    }
    if (removed > 5) problems.push(`${chat}: ${removed - 5} more removed or rewritten lines`);
  }
  if (problems.length) throw new Error(`${label}:\n${[...new Set(problems)].join('\n')}`);
}

function staged() {
  unmerged();
  const head = git(['rev-parse', '--verify', '--quiet', 'HEAD'], [0, 1]).trim();
  const mergePath = git(['rev-parse', '--git-path', 'MERGE_HEAD']).trim();
  let merging = [];
  try {
    merging = readFileSync(mergePath, 'utf8').trim().split('\n').map(commit);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  check(git(['write-tree']).trim(), [head, ...merging].filter(Boolean).map(treeOf), 'staged index');
}

function fullHistory() {
  if (git(['rev-parse', '--is-shallow-repository']).trim() !== 'false') {
    throw new Error('Complete Git history is required (fetch/unshallow, then retry).');
  }
}

function range(tip, old, published) {
  const next = commit(tip);
  const base = old ? commit(old) : published ? commit(published) : null;
  // Updates (including force-pushes) must preserve the old remote tip's records.
  // On creation, published history is excluded, but divergent history is checked.
  const boundaries = old ? [base] : base ? git([
    'merge-base', '--all', base, next,
  ], [0, 1]).trim().split('\n').filter(Boolean) : [];
  check(treeOf(next), boundaries.map(treeOf), `tip ${next}`);
  const revisions = base ? [next, '--not', base] : [next];
  const history = git(['rev-list', '--reverse', '--parents', ...revisions, '--']).trim();
  for (const row of history.split('\n').filter(Boolean)) {
    const [id, ...parents] = row.split(' ');
    check(treeOf(id), parents.map(treeOf), `commit ${id}`);
  }
}

function prePush(location) {
  unmerged();
  const updates = readFileSync(0, 'utf8').trim();
  let published;
  for (const line of updates.split('\n').filter(Boolean)) {
    const [localRef, local, remoteRef, remote, ...extra] = line.split(' ');
    if (!localRef || !remoteRef || !oid.test(local) || !oid.test(remote) || extra.length) {
      throw new Error('Malformed pre-push update');
    }
    if (zero.test(local)) continue; // ref deletion sends no new commit
    fullHistory();
    if (zero.test(remote) && published === undefined) {
      const advertised = git(['ls-remote', '--', location, 'HEAD']).trim();
      published = advertised ? advertised.split('\t')[0] : null;
    }
    range(local, zero.test(remote) ? null : remote, published);
  }
}

function ci() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  fullHistory();
  switch (process.env.GITHUB_EVENT_NAME) {
    case 'pull_request':
      // Checkout provides GitHub's test merge; check both the result and the PR commits.
      range(git(['rev-parse', 'HEAD']).trim(), event.pull_request.base.sha);
      break;
    case 'push': {
      if (!oid.test(event.before) || !oid.test(event.after)) throw new Error('Invalid push event SHAs');
      if (event.deleted && zero.test(event.after)) break;
      if (!zero.test(event.before)) {
        range(event.after, event.before);
        break;
      }
      const defaultRef = `refs/heads/${event.repository.default_branch}`;
      const published = event.ref === defaultRef ? null : git([
        'rev-parse', '--verify', `refs/remotes/origin/${event.repository.default_branch}^{commit}`,
      ]).trim();
      range(event.after, null, published);
      break;
    }
    default:
      throw new Error('Expected a GitHub push or pull_request event');
  }
}

try {
  const [mode, , location] = process.argv.slice(2);
  if (mode === 'staged') staged();
  else if (mode === 'pre-push' && location) prePush(location);
  else if (mode === 'ci') ci();
  else throw new Error('Usage: repo-safety.mjs staged | pre-push <remote> <location> | ci');
} catch (error) {
  console.error(`Repo safety: ${error.message}`);
  process.exitCode = 1;
}
