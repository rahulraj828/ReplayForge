import axios from 'axios';
import type {
  AlertWebhook,
  ApiEndpoint,
  AssertionRule,
  BatchRunResponse,
  CapturedRequest,
  DashboardStats,
  EnvComparisonResponse,
  EnvironmentItem,
  ExplanationResult,
  HealthStatus,
  HttpMethod,
  ParsedCurl,
  ReplayResponse,
  ScheduleItem,
  SuiteRunResponse,
  TestRun,
  TestScenario,
  TraceResponse,
  WorkflowItem,
  WorkflowRun,
  WorkflowStep,
} from '../types';

export const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined)?.trim() || 'http://localhost:5000/api').replace(/\/+$/, '');
export const MOCK_BASE = ((import.meta.env.VITE_MOCK_BASE as string | undefined)?.trim() || 'http://localhost:5001').replace(/\/+$/, '');

export const api = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
});

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string; message?: string } | undefined;
    return data?.error || data?.message || err.message;
  }
  return err instanceof Error ? err.message : 'Request failed';
}

export async function getHealth(): Promise<HealthStatus> {
  const res = await api.get<HealthStatus>('/health');
  return res.data;
}

export async function getEndpoints(): Promise<ApiEndpoint[]> {
  const res = await api.get<ApiEndpoint[]>('/endpoints');
  return res.data;
}

export async function createEndpoint(payload: {
  name: string;
  method: HttpMethod;
  url: string;
  defaultHeaders: Record<string, string>;
  timeoutMs: number;
}): Promise<ApiEndpoint> {
  const res = await api.post<ApiEndpoint>('/endpoints', payload);
  return res.data;
}

export async function updateEndpoint(
  id: string,
  payload: {
    name: string;
    method: HttpMethod;
    url: string;
    defaultHeaders: Record<string, string>;
    timeoutMs: number;
  }
): Promise<ApiEndpoint> {
  const res = await api.put<ApiEndpoint>(`/endpoints/${id}`, payload);
  return res.data;
}

export async function deleteEndpoint(id: string): Promise<void> {
  await api.delete(`/endpoints/${id}`);
}

export async function getCaptures(params?: {
  failuresOnly?: boolean;
  method?: string;
  limit?: number;
}): Promise<CapturedRequest[]> {
  const res = await api.get<CapturedRequest[]>('/captures', { params });
  return res.data;
}

export async function executeCapture(payload: {
  endpointId?: string;
  method?: HttpMethod;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
}): Promise<CapturedRequest> {
  const res = await api.post<CapturedRequest>('/captures/execute', payload);
  return res.data;
}

export async function replayCapture(
  id: string,
  payload: {
    targetBaseUrl?: string;
    overrideHeaders?: Record<string, string>;
    timeoutMs?: number;
    saveAsNewCapture?: boolean;
  }
): Promise<ReplayResponse> {
  const res = await api.post<ReplayResponse>(`/captures/${id}/replay`, payload);
  return res.data;
}

export async function deleteCapture(id: string): Promise<void> {
  await api.delete(`/captures/${id}`);
}

export async function importCurl(command: string): Promise<ParsedCurl> {
  const res = await api.post<ParsedCurl>('/captures/import/curl', { command });
  return res.data;
}

export async function getTrace(correlationId: string): Promise<TraceResponse> {
  const res = await api.get<TraceResponse>(
    `/captures/trace/${encodeURIComponent(correlationId)}`
  );
  return res.data;
}

export async function exportCaptureCurl(id: string): Promise<{ curl: string }> {
  const res = await api.get<{ curl: string }>(`/captures/${id}/export/curl`);
  return res.data;
}

export async function exportCaptureMarkdown(id: string): Promise<{ markdown: string }> {
  const res = await api.get<{ markdown: string }>(`/captures/${id}/export/markdown`);
  return res.data;
}

export async function explainCapture(id: string): Promise<ExplanationResult> {
  const res = await api.post<ExplanationResult>(`/captures/${id}/explain`);
  return res.data;
}

export async function getScenarios(): Promise<TestScenario[]> {
  const res = await api.get<TestScenario[]>('/scenarios');
  return res.data;
}

export async function createScenario(payload: {
  name: string;
  description?: string;
  sourceCaptureId?: string;
  method?: HttpMethod;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
  assertions: AssertionRule[];
  ignoredPaths?: string[];
}): Promise<TestScenario> {
  const res = await api.post<TestScenario>('/scenarios', payload);
  return res.data;
}

export async function updateScenario(
  id: string,
  payload: {
    name: string;
    description?: string;
    method: HttpMethod;
    url: string;
    headers: Record<string, string>;
    body: unknown;
    assertions: AssertionRule[];
    ignoredPaths?: string[];
  }
): Promise<TestScenario> {
  const res = await api.put<TestScenario>(`/scenarios/${id}`, payload);
  return res.data;
}

export async function deleteScenario(id: string): Promise<void> {
  await api.delete(`/scenarios/${id}`);
}

export async function importOpenApi(payload: {
  spec: unknown;
  baseUrlOverride?: string;
}): Promise<{ importedCount: number }> {
  const res = await api.post<{ importedCount: number }>('/scenarios/import/openapi', payload);
  return res.data;
}

export async function pinScenarioBaseline(id: string, runId?: string): Promise<TestScenario> {
  const res = await api.post<TestScenario>(`/scenarios/${id}/pin-baseline`, { runId });
  return res.data;
}

export async function unpinScenarioBaseline(id: string): Promise<TestScenario> {
  const res = await api.delete<TestScenario>(`/scenarios/${id}/pin-baseline`);
  return res.data;
}

export async function runScenario(
  id: string,
  payload?: { targetBaseUrl?: string; environmentId?: string }
): Promise<{ scenario: TestScenario; run: TestRun }> {
  const res = await api.post<{ scenario: TestScenario; run: TestRun }>(
    `/scenarios/${id}/run`,
    payload ?? {}
  );
  return res.data;
}

export async function runScenarioBatch(
  id: string,
  payload: { count: number; targetBaseUrl?: string; environmentId?: string }
): Promise<BatchRunResponse> {
  const res = await api.post<BatchRunResponse>(`/scenarios/${id}/run-batch`, payload);
  return res.data;
}

export async function runAllScenarios(payload?: {
  targetBaseUrl?: string;
  environmentId?: string;
}): Promise<SuiteRunResponse> {
  const res = await api.post<SuiteRunResponse>('/scenarios/run-all', payload ?? {});
  return res.data;
}

export async function compareEnvironments(payload: {
  envAId: string;
  envBId: string;
  scenarioIds?: string[];
}): Promise<EnvComparisonResponse> {
  const res = await api.post<EnvComparisonResponse>('/scenarios/compare-envs', payload);
  return res.data;
}

export async function getRuns(params?: {
  scenarioId?: string;
  status?: string;
  limit?: number;
}): Promise<TestRun[]> {
  const res = await api.get<TestRun[]>('/runs', { params });
  return res.data;
}

export async function explainRun(id: string): Promise<ExplanationResult> {
  const res = await api.get<ExplanationResult>(`/runs/${id}/explain`);
  return res.data;
}

export async function getStats(): Promise<DashboardStats> {
  const res = await api.get<DashboardStats>('/runs/stats');
  return res.data;
}

export async function getEnvironments(): Promise<EnvironmentItem[]> {
  const res = await api.get<EnvironmentItem[]>('/environments');
  return res.data;
}

export async function createEnvironment(payload: {
  name: string;
  baseUrl: string;
  headers: Record<string, string>;
  isDefault?: boolean;
}): Promise<EnvironmentItem> {
  const res = await api.post<EnvironmentItem>('/environments', payload);
  return res.data;
}

export async function updateEnvironment(
  id: string,
  payload: {
    name?: string;
    baseUrl?: string;
    headers?: Record<string, string>;
    isDefault?: boolean;
  }
): Promise<EnvironmentItem> {
  const res = await api.put<EnvironmentItem>(`/environments/${id}`, payload);
  return res.data;
}

export async function deleteEnvironment(id: string): Promise<void> {
  await api.delete(`/environments/${id}`);
}

export async function getWorkflows(): Promise<WorkflowItem[]> {
  const res = await api.get<WorkflowItem[]>('/workflows');
  return res.data;
}

export async function createWorkflow(payload: {
  name: string;
  description?: string;
  steps: WorkflowStep[];
}): Promise<WorkflowItem> {
  const res = await api.post<WorkflowItem>('/workflows', payload);
  return res.data;
}

export async function deleteWorkflow(id: string): Promise<void> {
  await api.delete(`/workflows/${id}`);
}

export async function getWorkflowRuns(id: string): Promise<WorkflowRun[]> {
  const res = await api.get<WorkflowRun[]>(`/workflows/${id}/runs`);
  return res.data;
}

export async function runWorkflow(
  id: string,
  payload?: { environmentId?: string; targetBaseUrl?: string; stopOnFailure?: boolean }
): Promise<WorkflowRun> {
  const res = await api.post<WorkflowRun>(`/workflows/${id}/run`, payload ?? {});
  return res.data;
}

export async function getWebhooks(): Promise<AlertWebhook[]> {
  const res = await api.get<AlertWebhook[]>('/webhooks');
  return res.data;
}

export async function createWebhook(payload: {
  name: string;
  url: string;
  channelType: string;
}): Promise<AlertWebhook> {
  const res = await api.post<AlertWebhook>('/webhooks', payload);
  return res.data;
}

export async function testWebhooks(): Promise<{ sent: boolean }> {
  const res = await api.post<{ sent: boolean }>('/webhooks/test');
  return res.data;
}

export async function toggleWebhook(id: string, enabled: boolean): Promise<AlertWebhook> {
  const res = await api.patch<AlertWebhook>(`/webhooks/${id}`, { enabled });
  return res.data;
}

export async function deleteWebhook(id: string): Promise<void> {
  await api.delete(`/webhooks/${id}`);
}

export async function getSchedules(): Promise<ScheduleItem[]> {
  const res = await api.get<ScheduleItem[]>('/schedules');
  return res.data;
}

export async function createSchedule(payload: {
  name: string;
  intervalMinutes: number;
  environmentId?: string;
}): Promise<ScheduleItem> {
  const res = await api.post<ScheduleItem>('/schedules', payload);
  return res.data;
}

export async function toggleSchedule(id: string, enabled: boolean): Promise<ScheduleItem> {
  const res = await api.patch<ScheduleItem>(`/schedules/${id}`, { enabled });
  return res.data;
}

export async function deleteSchedule(id: string): Promise<void> {
  await api.delete(`/schedules/${id}`);
}

export async function getMockBugMode(): Promise<{ bugMode: boolean } | null> {
  try {
    const res = await axios.get<{ bugMode: boolean }>(`${MOCK_BASE}/admin/bug-mode`, {
      timeout: 1500,
    });
    return res.data;
  } catch {
    return null;
  }
}

export async function setMockBugMode(enabled: boolean): Promise<{ bugMode: boolean }> {
  const res = await axios.post<{ bugMode: boolean }>(
    `${MOCK_BASE}/admin/bug-mode`,
    { enabled },
    { timeout: 2500 }
  );
  return res.data;
}