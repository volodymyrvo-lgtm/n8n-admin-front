#!/usr/bin/env node
'use strict';

/**
 * Runs the churn HTML-update jobs one after another, the same way the "Add job" form does
 * (POST /jobs on the backend, then the n8n webhook with the new job id), and waits for each
 * job to finish before starting the next one.
 *
 * Order (the last number runs fastest):
 *   id 7: v1 r1 .. r10, v2 r1 .. r10, then the same for ids 8, 17 and 18
 *
 * Task description of every job: `<prefix> id <id> <lang> v<v> r<r>`, e.g. `c15em id 7 az v1 r1`.
 *
 * Usage:
 *   CHURN_USERNAME=... CHURN_PASSWORD=... node scripts/run-churn-jobs.js [options]
 *   (churn 30: add --churn 30; the description then starts with c30em)
 *
 * Options (all optional, defaults in brackets):
 *   --churn <15|30>   shortcut: 15 = churn_15_html_update + c15em, 30 = churn_30_html_update + c30em [15]
 *   --status <s>      task status (overrides --churn) [churn_15_html_update]
 *   --prefix <p>      start of the description (overrides --churn) [c15em]
 *   --lang <l>        language in the description     [az]
 *   --ids <a,b,...>   ids, in this order              [7,8,17,18]
 *   --v-from/--v-to   v range                         [1 / 2]
 *   --r-from/--r-to   r range                         [1 / 10]
 *   --start <id:v:r>  resume from this job (skips everything before it), e.g. 17:2:4
 *   --no-banner      send isBannerUpdate: false      [isBannerUpdate: true]
 *   --test            use the test webhook            [live]
 *   --poll <sec>      status check interval           [10]
 *   --timeout <min>   max wait for one job            [30]
 *   --dry-run         only print the jobs, send nothing
 *
 * Needs, in .env (same as the app): API_BASE_URL and WELCOME_EMAIL_HTML_UPDATE
 * (TEST_WELCOME_EMAIL_HTML_UPDATE with --test) - the churn statuses share the welcome webhooks.
 * The login comes from CHURN_USERNAME / CHURN_PASSWORD (environment, never printed).
 *
 * It stops at the first job that ends with `failed` or times out, and prints the `--start`
 * value to continue from that job.
 */

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

function parseEnvFile(filePath) {
  const result = {};
  if (!fs.existsSync(filePath)) return result;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[line.slice(0, eq).trim()] = value;
  }
  return result;
}

function parseArgs(argv) {
  const flags = new Set(['--no-banner', '--test', '--dry-run']);
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) throw new Error(`Unexpected argument: ${key}`);
    if (flags.has(key)) {
      out[key.slice(2)] = true;
    } else {
      const value = argv[++i];
      if (value === undefined) throw new Error(`Missing value for ${key}`);
      out[key.slice(2)] = value;
    }
  }
  return out;
}

const int = (value, name) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive integer, got "${value}"`);
  return n;
};

/** Every job in the order it runs: id → v → r. */
function buildPlan(opts) {
  const plan = [];
  for (const id of opts.ids) {
    for (let v = opts.vFrom; v <= opts.vTo; v++) {
      for (let r = opts.rFrom; r <= opts.rTo; r++) {
        plan.push({ id, v, r, description: `${opts.prefix} id ${id} ${opts.lang} v${v} r${r}` });
      }
    }
  }
  if (!opts.start) return plan;
  const index = plan.findIndex((j) => `${j.id}:${j.v}:${j.r}` === opts.start);
  if (index === -1) throw new Error(`--start ${opts.start} is not in the plan`);
  return plan.slice(index);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const log = (message) => console.log(`[${stamp()}] ${message}`);

class Api {
  constructor(baseUrl, username, password) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.username = username;
    this.password = password;
    this.token = null;
    this.byIdSupported = true;
  }

  async login() {
    const res = await fetch(`${this.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: this.username, password: this.password }),
    });
    if (!res.ok) throw new Error(`Login failed: HTTP ${res.status}`);
    this.token = (await res.json()).accessToken;
    if (!this.token) throw new Error('Login response has no accessToken');
  }

  /** Authorised request; logs in again once when the token is missing or expired. */
  async request(method, url, body) {
    if (!this.token) await this.login();
    const send = () =>
      fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    let res = await send();
    if (res.status === 401) {
      await this.login();
      res = await send();
    }
    return res;
  }

  async createJob(payload) {
    const res = await this.request('POST', `${this.baseUrl}/jobs`, payload);
    if (!res.ok) throw new Error(`POST /jobs failed: HTTP ${res.status}`);
    const job = await res.json();
    if (!job || !job.id) throw new Error('POST /jobs returned no job id');
    return job;
  }

  /** Current job run: GET /jobs/:id, or, when the backend has no such route, a search in the newest page of GET /jobs. */
  async getJob(id) {
    if (this.byIdSupported) {
      const res = await this.request('GET', `${this.baseUrl}/jobs/${encodeURIComponent(id)}`);
      if (res.ok) return res.json();
      if (res.status !== 404 && res.status !== 405) throw new Error(`GET /jobs/${id} failed: HTTP ${res.status}`);
      this.byIdSupported = false;
      log('GET /jobs/:id is not available, checking the newest jobs list instead');
    }
    const res = await this.request('GET', `${this.baseUrl}/jobs?page=1&limit=100`);
    if (!res.ok) throw new Error(`GET /jobs failed: HTTP ${res.status}`);
    const page = await res.json();
    return (page.items || []).find((j) => j.id === id) || null;
  }
}

async function triggerN8n(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`n8n webhook failed: HTTP ${res.status}`);
}

/** Waits until the job is `success` or `failed`; resolves with that status, or 'timeout'. */
async function waitForJob(api, id, pollMs, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 0;
  while (Date.now() < deadline) {
    await sleep(pollMs);
    try {
      const job = await api.getJob(id);
      lastError = 0;
      if (job && (job.status === 'success' || job.status === 'failed')) return job.status;
    } catch (error) {
      // A short network hiccup must not kill a long run: give up only after 5 failed checks in a row.
      if (++lastError >= 5) throw error;
      log(`status check failed (${error.message}), retrying`);
    }
  }
  return 'timeout';
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const env = { ...parseEnvFile(path.join(rootDir, '.env')), ...process.env };

  const churn = String(args.churn || '15');
  if (churn !== '15' && churn !== '30') throw new Error(`--churn must be 15 or 30, got "${args.churn}"`);
  const status = args.status || `churn_${churn}_html_update`;
  const opts = {
    prefix: args.prefix || `c${churn}em`,
    lang: args.lang || 'az',
    ids: (args.ids || '7,8,17,18').split(',').map((s) => int(s.trim(), '--ids')),
    vFrom: int(args['v-from'] || 1, '--v-from'),
    vTo: int(args['v-to'] || 2, '--v-to'),
    rFrom: int(args['r-from'] || 1, '--r-from'),
    rTo: int(args['r-to'] || 10, '--r-to'),
    start: args.start,
  };
  const plan = buildPlan(opts);
  const isBannerUpdate = args['no-banner'] !== true;
  const pollMs = Number(args.poll || 10) * 1000;
  const timeoutMs = Number(args.timeout || 30) * 60 * 1000;

  log(`${plan.length} job(s), status ${status}, isBannerUpdate ${isBannerUpdate}, ${args.test ? 'TEST' : 'live'} webhook`);
  if (args['dry-run']) {
    plan.forEach((j, i) => console.log(`${String(i + 1).padStart(3)}. ${j.description}   (--start ${j.id}:${j.v}:${j.r})`));
    return;
  }

  const apiBase = env.API_BASE_URL;
  const webhook = args.test ? env.TEST_WELCOME_EMAIL_HTML_UPDATE : env.WELCOME_EMAIL_HTML_UPDATE;
  if (!apiBase) throw new Error('API_BASE_URL is not set (.env)');
  if (!webhook) throw new Error(`${args.test ? 'TEST_WELCOME_EMAIL_HTML_UPDATE' : 'WELCOME_EMAIL_HTML_UPDATE'} is not set (.env)`);
  if (!env.CHURN_USERNAME || !env.CHURN_PASSWORD) throw new Error('Set CHURN_USERNAME and CHURN_PASSWORD in the environment');

  const api = new Api(apiBase, env.CHURN_USERNAME, env.CHURN_PASSWORD);
  await api.login();

  for (let i = 0; i < plan.length; i++) {
    const job = plan[i];
    const label = `${i + 1}/${plan.length} "${job.description}"`;
    const resume = `--start ${job.id}:${job.v}:${job.r}`;

    let created;
    try {
      // Same bodies as the Add job form (JobsService.buildEmailHtmlUpdate*Payload).
      created = await api.createJob({
        steps: { step1: { status: 'pending' } },
        taskStatus: status,
        taskDescription: job.description,
        isBannerUpdate,
      });
      log(`${label}: created ${created.id}`);
      await triggerN8n(webhook, { taskStatus: status, taskDescription: job.description, isBannerUpdate, jobId: created.id });
    } catch (error) {
      log(`${label}: ${error.message}. Stopped. ${created ? `Job ${created.id} was created - check it before resuming.` : `Resume with ${resume}`}`);
      process.exitCode = 1;
      return;
    }

    const result = await waitForJob(api, created.id, pollMs, timeoutMs);
    log(`${label}: ${result}`);
    if (result !== 'success') {
      log(`Stopped on ${job.description} (${result}). After checking it, resume with ${resume}`);
      process.exitCode = 1;
      return;
    }
  }
  log('All jobs finished successfully');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { buildPlan };
