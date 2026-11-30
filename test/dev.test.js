import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { findGh, parsePullRequests, readPullRequests } from '../server/lib/github.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}` };

// Synthetic GitHub response; not real repositories.
function node(overrides = {}) {
  return {
    number: 12,
    title: 'Add the widget picker',
    url: 'https://github.com/acme/widgets/pull/12',
    isDraft: false,
    updatedAt: '2030-01-15T09:00:00Z',
    reviewDecision: 'REVIEW_REQUIRED',
    repository: { nameWithOwner: 'acme/widgets' },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
    ...overrides,
  };
}

test('parsePullRequests maps checks, reviews and drafts', () => {
  const result = parsePullRequests({
    data: {
      mine: {
        nodes: [
          node(),
          node({ number: 13, isDraft: true, reviewDecision: 'CHANGES_REQUESTED', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }),
          node({ number: 14, reviewDecision: 'APPROVED', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING' } } }] } }),
          node({ number: 15, reviewDecision: null, commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }),
        ],
      },
      review: { nodes: [node({ number: 7, repository: { nameWithOwner: 'acme/api' } })] },
    },
  });

  assert.deepEqual(result.mine[0], {
    repo: 'acme/widgets',
    number: 12,
    title: 'Add the widget picker',
    url: 'https://github.com/acme/widgets/pull/12',
    draft: false,
    updatedAt: '2030-01-15T09:00:00Z',
    checks: 'passing',
    review: 'required',
  });
  assert.deepEqual(
    result.mine.slice(1).map(({ number, draft, checks, review }) => ({ number, draft, checks, review })),
    [
      { number: 13, draft: true, checks: 'failing', review: 'changes' },
      { number: 14, draft: false, checks: 'running', review: 'approved' },
      { number: 15, draft: false, checks: null, review: null },
    ],
  );
  assert.equal(result.review[0].repo, 'acme/api');
});

test('parsePullRequests drops items that are not GitHub pull requests', () => {
  const result = parsePullRequests({
    data: { mine: { nodes: [{}, node({ url: 'javascript:alert(1)' }), node()] }, review: { nodes: [] } },
  });
  assert.equal(result.mine.length, 1);
});

test('parsePullRequests rejects an error response', () => {
  assert.throws(() => parsePullRequests({ errors: [{ message: 'Bad credentials' }] }), { code: 'gh_failed' });
});

test('findGh prefers GH_PATH, then Homebrew, then plain gh', () => {
  assert.equal(findGh({ env: { GH_PATH: '/custom/gh' }, exists: () => true }), '/custom/gh');
  assert.equal(findGh({ env: {}, exists: (p) => p === '/usr/local/bin/gh' }), '/usr/local/bin/gh');
  assert.equal(findGh({ env: {}, exists: () => false }), 'gh');
});

test('readPullRequests runs gh api graphql without a shell', async () => {
  let call;
  const exec = async (file, args, options) => {
    call = { file, args, options };
    return { stdout: JSON.stringify({ data: { mine: { nodes: [node()] }, review: { nodes: [] } } }) };
  };
  const result = await readPullRequests({ gh: '/opt/homebrew/bin/gh', exec });
  assert.equal(call.file, '/opt/homebrew/bin/gh');
  assert.deepEqual(call.args.slice(0, 3), ['api', 'graphql', '-f']);
  assert.match(call.args[3], /^query=/);
  assert.equal(call.options.shell, undefined);
  assert.equal(result.mine.length, 1);
});

test('readPullRequests explains a missing or signed-out gh', async () => {
  const missing = async () => {
    throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' });
  };
  await assert.rejects(readPullRequests({ gh: 'gh', exec: missing }), { code: 'gh_missing' });

  const signedOut = async () => {
    throw Object.assign(new Error('exit 4'), { stderr: 'To get started with GitHub CLI, please run:  gh auth login' });
  };
  await assert.rejects(readPullRequests({ gh: 'gh', exec: signedOut }), { code: 'gh_auth' });
});

async function start(t, options) {
  const server = await listen(createApp({ token: TEST_TOKEN, ...options }));
  t.after(() => server.close());
  return server;
}

test('GET /api/dev/prs needs the token', async (t) => {
  const { url } = await start(t, {});
  const res = await fetch(`${url}/api/dev/prs`);
  assert.equal(res.status, 401);
});

test('GET /api/dev/prs returns the lists and caches them', async (t) => {
  let calls = 0;
  let time = 1_000_000;
  const data = { mine: [{ number: 1 }], review: [] };
  const { url } = await start(t, {
    readPullRequests: async () => {
      calls += 1;
      return data;
    },
    clock: () => time,
  });

  const first = await fetch(`${url}/api/dev/prs`, { headers: auth });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await first.json(), { ...data, fetchedAt: new Date(1_000_000).toISOString() });

  time += 5_000;
  await fetch(`${url}/api/dev/prs?fresh=1`, { headers: auth });
  assert.equal(calls, 1, 'a refresh within 10 s uses the cache');

  time += 10_000;
  await fetch(`${url}/api/dev/prs?fresh=1`, { headers: auth });
  assert.equal(calls, 2, 'a refresh after 10 s fetches again');

  time += 20_000;
  await fetch(`${url}/api/dev/prs`, { headers: auth });
  assert.equal(calls, 2, 'a normal poll within 30 s uses the cache');

  time += 10_000;
  await fetch(`${url}/api/dev/prs`, { headers: auth });
  assert.equal(calls, 3, 'a normal poll after 30 s fetches again');
});

test('GET /api/dev/prs reports gh problems as 503', async (t) => {
  const { url } = await start(t, {
    readPullRequests: async () => {
      throw Object.assign(new Error('not signed in'), { code: 'gh_auth' });
    },
  });
  const res = await fetch(`${url}/api/dev/prs`, { headers: auth });
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: 'gh_auth' });
});
