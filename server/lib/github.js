import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// The background service runs without Homebrew on its PATH, so look in the
// usual install locations before falling back to plain "gh".
const GH_PATHS = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'];

export function findGh({ env = process.env, exists = fs.existsSync } = {}) {
  if (env.GH_PATH) return env.GH_PATH;
  return GH_PATHS.find((p) => exists(p)) ?? 'gh';
}

export class GitHubError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const PR_FIELDS = `
  number title url isDraft updatedAt reviewDecision
  repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;

// One request for both lists: open PRs I wrote, and open PRs waiting on my review.
export const QUERY = `fragment pr on PullRequest { ${PR_FIELDS} }
query {
  mine: search(query: "is:pr is:open author:@me archived:false sort:updated-desc", type: ISSUE, first: 20) { nodes { ...pr } }
  review: search(query: "is:pr is:open review-requested:@me archived:false sort:updated-desc", type: ISSUE, first: 20) { nodes { ...pr } }
}`;

const CHECKS = { SUCCESS: 'passing', FAILURE: 'failing', ERROR: 'failing', PENDING: 'running', EXPECTED: 'running' };
const REVIEWS = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', REVIEW_REQUIRED: 'required' };

function toPullRequest(node) {
  const rollup = node.commits?.nodes?.[0]?.commit?.statusCheckRollup;
  return {
    repo: node.repository?.nameWithOwner ?? '',
    number: node.number,
    title: node.title ?? '',
    url: node.url,
    draft: Boolean(node.isDraft),
    updatedAt: node.updatedAt ?? null,
    checks: CHECKS[rollup?.state] ?? null,
    review: REVIEWS[node.reviewDecision] ?? null,
  };
}

// Only GitHub links reach the page, so a bad response can't inject another URL.
const isPullRequest = (node) =>
  Number.isInteger(node?.number) && typeof node.url === 'string' && node.url.startsWith('https://github.com/');

export function parsePullRequests(json) {
  const data = json?.data;
  if (!data) throw new GitHubError('gh_failed', json?.errors?.[0]?.message ?? 'Unexpected response from GitHub');
  const list = (result) => (result?.nodes ?? []).filter(isPullRequest).map(toPullRequest);
  return { mine: list(data.mine), review: list(data.review) };
}

export async function readPullRequests({ gh = findGh(), exec = run } = {}) {
  let stdout;
  try {
    ({ stdout } = await exec(gh, ['api', 'graphql', '-f', `query=${QUERY}`], {
      timeout: 15_000,
      maxBuffer: 2 * 1024 * 1024,
    }));
  } catch (err) {
    if (err.code === 'ENOENT') throw new GitHubError('gh_missing', 'GitHub CLI (gh) is not installed');
    const stderr = String(err.stderr ?? '');
    if (/auth login|not logged in|authentication/i.test(stderr)) {
      throw new GitHubError('gh_auth', 'GitHub CLI is not signed in');
    }
    throw new GitHubError('gh_failed', stderr.trim().split('\n')[0] || err.message);
  }
  return parsePullRequests(JSON.parse(stdout));
}
