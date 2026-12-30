export type HttpMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE'
  | 'HEAD'
  | 'OPTIONS';

export type AssertionType =
  | 'status'
  | 'status_range'
  | 'has_field'
  | 'field_equals'
  | 'field_type'
  | 'field_contains'
  | 'max_latency_ms';

export type TabId =
  | 'overview'
  | 'endpoints'
  | 'captures'
  | 'scenarios'
  | 'runs'
  | 'workflows'
  | 'environments'
  | 'automation';

export type FlakinessLabel = 'STABLE_PASS' | 'FLAKY' | 'STABLE_FAIL' | 'NO_DATA';

export interface AssertionRule {
  type: AssertionType;
  path?: string;
  expected?: unknown;
}

export interface AssertionResult {
  type: string;
  path?: string;
  expected?: unknown;
  actual: unknown;
  passed: boolean;
  message: string;
}

export interface DiffSummary {
  baselineSource?: 'golden_baseline' | 'previous_run' | 'source_capture' | 'none';
  baselineStatus?: number | null;
  newStatus?: number | null;
  statusChanged?: boolean;
  ignoredPaths?: string[];
  hasChanges: boolean;
  totalChanges: number;
  added: Array<{ path: string; value: unknown }>;
  removed: Array<{ path: string; value: unknown }>;
  changed: Array<{ path: string; before: unknown; after: unknown }>;
}

export interface LatencyStats {
  count: number;
  min: number;
  max: number;
  avg: number;
  p50: number;
  p95: number;
  p99: number;
}

export interface ExplanationResult {
  source: 'gemini' | 'heuristic';
  summary: string;
  probableRootCause: string;
  suggestedFixes: string[];
  suggestedAssertions: AssertionRule[];
}

export interface HealthStatus {
  status: string;
  service?: string;
  dbConnected: boolean;
  serverTime?: string;
}

export interface ApiEndpoint {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  default_headers: Record<string, string>;
  timeout_ms: number;
  created_at: string;
}

export interface CapturedRequest {
  id: string;
  endpoint_id: string | null;
  method: HttpMethod;
  url: string;
  request_headers: Record<string, unknown>;
  request_body: unknown;
  response_status: number | null;
  response_headers: Record<string, unknown>;
  response_body: unknown;
  duration_ms: number | null;
  is_failure: boolean;
  correlation_id: string | null;
  created_at: string;
}

export interface TraceResponse {
  rootCorrelationId: string;
  count: number;
  totalDurationMs: number;
  events: CapturedRequest[];
}

export interface ParsedCurl {
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface ReplayComparison {
  previousStatus: number | null;
  newStatus: number | null;
  statusChanged: boolean;
  recovered: boolean;
  regressed: boolean;
  durationDeltaMs: number;
}

export interface ReplayResponse {
  original: {
    id: string;
    method: string;
    url: string;
    responseStatus: number | null;
    durationMs: number | null;
    isFailure: boolean;
  };
  replay: CapturedRequest;
  comparison: ReplayComparison;
}

export interface TestScenario {
  id: string;
  name: string;
  description: string | null;
  source_capture_id: string | null;
  method: HttpMethod;
  url: string;
  request_headers: Record<string, unknown>;
  request_body: unknown;
  assertions: AssertionRule[];
  ignored_paths?: string[];
  baseline_run_id?: string | null;
  baseline_status?: number | null;
  baseline_body?: unknown;
  created_at: string;
  last_run_id?: string | null;
  last_run_status?: 'PASSED' | 'FAILED' | 'ERROR' | null;
  last_run_actual_status?: number | null;
  last_run_duration_ms?: number | null;
  last_run_at?: string | null;
  last_run_diff_summary?: DiffSummary | null;
  run_count?: number;
}

export interface TestRun {
  id: string;
  scenario_id: string;
  scenario_name?: string;
  scenario_method?: string;
  scenario_url?: string;
  status: 'PASSED' | 'FAILED' | 'ERROR';
  actual_status: number | null;
  actual_body: unknown;
  duration_ms: number;
  assertion_results: AssertionResult[];
  diff_summary: DiffSummary | null;
  executed_at: string;
}

export interface BatchRunResponse {
  scenarioId: string;
  scenarioName: string;
  total: number;
  passed: number;
  failed: number;
  error: number;
  reliabilityPct: number;
  classification: FlakinessLabel;
  latency: LatencyStats;
  runs: TestRun[];
}

export interface SuiteRunResponse {
  total: number;
  passed: number;
  failed: number;
  error: number;
  totalDurationMs: number;
  executedAt: string;
  results: Array<{
    scenarioId: string;
    scenarioName: string;
    run: TestRun;
  }>;
}

export interface RecentRunSummary {
  id: string;
  scenario_id: string;
  scenario_name: string;
  method: string;
  status: 'PASSED' | 'FAILED' | 'ERROR';
  actual_status: number | null;
  duration_ms: number;
  diff_summary: DiffSummary | null;
  executed_at: string;
}

export interface DashboardStats {
  endpointsCount: number;
  capturesCount: number;
  failuresCount: number;
  scenariosCount: number;
  workflowsCount?: number;
  environmentsCount?: number;
  runsCount: number;
  passedRuns: number;
  failedRuns: number;
  errorRuns: number;
  passRate: number;
  avgDurationMs: number;
  latencyPercentiles?: LatencyStats;
  recentRuns: RecentRunSummary[];
}

export interface EnvironmentItem {
  id: string;
  name: string;
  base_url: string;
  header_keys: string[];
  is_default: boolean;
  created_at: string;
}

export interface EnvComparisonItem {
  scenarioId: string;
  scenarioName: string;
  method: string;
  envA: { status: 'PASSED' | 'FAILED' | 'ERROR'; httpStatus: number | null; durationMs: number };
  envB: { status: 'PASSED' | 'FAILED' | 'ERROR'; httpStatus: number | null; durationMs: number };
  statusMatch: boolean;
  regressedInB: boolean;
  latencyDeltaMs: number;
  diff: DiffSummary;
}

export interface EnvComparisonResponse {
  envAId: string;
  envBId: string;
  total: number;
  regressionsInB: number;
  comparisons: EnvComparisonItem[];
}

export interface WorkflowStep {
  name: string;
  method: HttpMethod;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  extract?: Record<string, string>;
  assertions?: AssertionRule[];
  timeoutMs?: number;
}

export interface WorkflowItem {
  id: string;
  name: string;
  description: string | null;
  steps: WorkflowStep[];
  created_at: string;
  last_run_status?: 'PASSED' | 'FAILED' | 'ERROR' | null;
  last_run_duration_ms?: number | null;
  last_run_at?: string | null;
}

export interface WorkflowStepResult {
  stepIndex: number;
  name: string;
  method?: string;
  url?: string;
  status: 'PASSED' | 'FAILED' | 'ERROR';
  httpStatus?: number | null;
  durationMs?: number;
  error?: string;
  extracted?: Record<string, string>;
  assertions?: AssertionResult[];
  responseBody?: unknown;
}

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  status: 'PASSED' | 'FAILED' | 'ERROR';
  duration_ms: number;
  step_results: WorkflowStepResult[];
  extracted_keys: string[];
  executed_at: string;
}

export interface AlertWebhook {
  id: string;
  name: string;
  url: string;
  channel_type: 'slack' | 'discord' | 'generic' | string;
  enabled: boolean;
  created_at: string;
}

export interface ScheduleItem {
  id: string;
  name: string;
  interval_minutes: number;
  environment_id: string | null;
  scenario_ids: string[];
  enabled: boolean;
  last_run_at: string | null;
  last_status: string | null;
  created_at: string;
}