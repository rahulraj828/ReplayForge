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

export type TabId = 'overview' | 'endpoints' | 'captures' | 'scenarios' | 'runs';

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
  baselineSource: 'previous_run' | 'source_capture' | 'none';
  baselineStatus: number | null;
  newStatus: number | null;
  statusChanged: boolean;
  hasChanges: boolean;
  totalChanges: number;
  added: Array<{ path: string; value: unknown }>;
  removed: Array<{ path: string; value: unknown }>;
  changed: Array<{ path: string; before: unknown; after: unknown }>;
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
  runsCount: number;
  passedRuns: number;
  failedRuns: number;
  errorRuns: number;
  passRate: number;
  avgDurationMs: number;
  recentRuns: RecentRunSummary[];
}
