#!/usr/bin/env node
import { writeFileSync } from 'node:fs';

function parseArgs(argv) {
  const args = {
    apiUrl: process.env.REPLAYFORGE_API_URL || 'http://localhost:5000',
    targetBaseUrl: process.env.REPLAYFORGE_TARGET_BASE_URL || '',
    scenarioIds: [],
    reportPath: '',
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--api-url' && argv[i + 1]) {
      args.apiUrl = argv[++i];
    } else if (token === '--target-base-url' && argv[i + 1]) {
      args.targetBaseUrl = argv[++i];
    } else if (token === '--scenario-ids' && argv[i + 1]) {
      args.scenarioIds = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (token === '--report' && argv[i + 1]) {
      args.reportPath = argv[++i];
    } else if (token === '--help' || token === '-h') {
      console.log(`Usage: node ci/run-regression.mjs [options]

Options:
  --api-url <url>          ReplayForge API base URL (default: http://localhost:5000)
  --target-base-url <url>  Override target service base URL for all scenarios
  --scenario-ids <a,b,c>   Comma-separated scenario UUIDs to run
  --report <path>          Write JSON suite report to file (e.g. ci-report.json)
`);
      process.exit(0);
    }
  }

  args.apiUrl = args.apiUrl.replace(/\/+$/, '');
  return args;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const body = {};
  if (opts.targetBaseUrl) body.targetBaseUrl = opts.targetBaseUrl;
  if (opts.scenarioIds.length > 0) body.scenarioIds = opts.scenarioIds;

  console.log(`[ReplayForge CI] Triggering suite on ${opts.apiUrl}/api/scenarios/run-all`);
  if (opts.targetBaseUrl) {
    console.log(`[ReplayForge CI] Target override: ${opts.targetBaseUrl}`);
  }

  let res;
  try {
    res = await fetch(`${opts.apiUrl}/api/scenarios/run-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error(`[ReplayForge CI] Could not reach ReplayForge API: ${err.message}`);
    process.exit(2);
  }

  const rawText = await res.text();
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    console.error(`[ReplayForge CI] Non-JSON response (HTTP ${res.status}): ${rawText.slice(0, 300)}`);
    process.exit(2);
  }

  if (!res.ok) {
    console.error(`[ReplayForge CI] Suite API returned HTTP ${res.status}: ${data.error || rawText}`);
    process.exit(2);
  }

  if (opts.reportPath) {
    writeFileSync(opts.reportPath, JSON.stringify(data, null, 2), 'utf8');
    console.log(`[ReplayForge CI] Report saved to ${opts.reportPath}`);
  }

  console.log('');
  console.log(`Total: ${data.total} | Passed: ${data.passed} | Failed: ${data.failed} | Error: ${data.error} | Time: ${data.totalDurationMs} ms`);
  console.log('------------------------------------------------------------------------');

  if (data.total === 0) {
    console.log('No scenarios configured yet. Create scenarios in ReplayForge UI or API first.');
    process.exit(0);
  }

  for (const item of data.results || []) {
    const run = item.run || {};
    const status = run.status || 'UNKNOWN';
    const httpCode = run.actual_status ?? 'ERR';
    const latency = run.duration_ms ?? 0;
    const diffCount = run.diff_summary?.totalChanges ?? 0;
    const marker = status === 'PASSED' ? 'PASS' : status === 'FAILED' ? 'FAIL' : 'ERR ';
    console.log(`[${marker}] ${item.scenarioName} | HTTP ${httpCode} | ${latency} ms | ${diffCount} diff`);

    const failedAssertions = (run.assertion_results || []).filter((a) => !a.passed);
    for (const a of failedAssertions) {
      console.log(`       -> ${a.type}${a.path ? ` (${a.path})` : ''}: ${a.message}`);
    }
  }

  console.log('------------------------------------------------------------------------');
  if (data.failed > 0 || data.error > 0) {
    console.error('[ReplayForge CI] Regression gate FAILED.');
    process.exit(1);
  }
  console.log('[ReplayForge CI] Regression gate PASSED.');
  process.exit(0);
}

main();