#!/usr/bin/env node
import { writeFileSync } from 'node:fs';

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildJUnitXml(data) {
  const results = data.results || [];
  const totalSec = ((data.totalDurationMs || 0) / 1000).toFixed(3);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="ReplayForge Regression" tests="${data.total}" failures="${data.failed}" errors="${data.error}" time="${totalSec}">`,
    `  <testsuite name="ReplayForge API Suite" tests="${data.total}" failures="${data.failed}" errors="${data.error}" time="${totalSec}">`,
  ];

  for (const item of results) {
    const run = item.run || {};
    const sec = ((run.duration_ms || 0) / 1000).toFixed(3);
    const name = escapeXml(item.scenarioName);
    if (run.status === 'PASSED') {
      lines.push(`    <testcase classname="ReplayForge" name="${name}" time="${sec}" />`);
    } else if (run.status === 'ERROR') {
      lines.push(`    <testcase classname="ReplayForge" name="${name}" time="${sec}">`);
      lines.push('      <error message="Network or execution error" />');
      lines.push('    </testcase>');
    } else {
      const msg = (run.assertion_results || [])
        .filter((a) => !a.passed)
        .map((a) => a.message)
        .join('; ');
      lines.push(`    <testcase classname="ReplayForge" name="${name}" time="${sec}">`);
      lines.push(`      <failure message="${escapeXml(msg || 'Assertion failed')}">${escapeXml(msg)}</failure>`);
      lines.push('    </testcase>');
    }
  }
  lines.push('  </testsuite>');
  lines.push('</testsuites>');
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = {
    apiUrl: process.env.REPLAYFORGE_API_URL || 'http://localhost:5000',
    targetBaseUrl: process.env.REPLAYFORGE_TARGET_BASE_URL || '',
    scenarioIds: [],
    reportPath: '',
    junitPath: '',
  };

  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--api-url' && argv[i + 1]) args.apiUrl = argv[++i];
    else if (t === '--target-base-url' && argv[i + 1]) args.targetBaseUrl = argv[++i];
    else if (t === '--scenario-ids' && argv[i + 1]) {
      args.scenarioIds = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (t === '--report' && argv[i + 1]) args.reportPath = argv[++i];
    else if (t === '--junit' && argv[i + 1]) args.junitPath = argv[++i];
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

  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    console.error(`[ReplayForge CI] Suite API error (HTTP ${res.status})`);
    process.exit(2);
  }

  if (opts.reportPath) {
    writeFileSync(opts.reportPath, JSON.stringify(data, null, 2), 'utf8');
    console.log(`[ReplayForge CI] JSON report saved to ${opts.reportPath}`);
  }
  if (opts.junitPath) {
    writeFileSync(opts.junitPath, buildJUnitXml(data), 'utf8');
    console.log(`[ReplayForge CI] JUnit XML report saved to ${opts.junitPath}`);
  }

  console.log(`\nTotal: ${data.total} | Passed: ${data.passed} | Failed: ${data.failed} | Error: ${data.error} | Time: ${data.totalDurationMs} ms`);
  console.log('------------------------------------------------------------------------');
  for (const item of data.results || []) {
    const run = item.run || {};
    const marker = run.status === 'PASSED' ? 'PASS' : run.status === 'FAILED' ? 'FAIL' : 'ERR ';
    console.log(`[${marker}] ${item.scenarioName} | HTTP ${run.actual_status ?? 'ERR'} | ${run.duration_ms ?? 0} ms | ${run.diff_summary?.totalChanges ?? 0} diff`);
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