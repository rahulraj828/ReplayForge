import axios from 'axios';
import type {
  ApiEndpoint,
  AssertionRule,
  CapturedRequest,
  DashboardStats,
  HealthStatus,
  HttpMethod,
  ReplayResponse,
  SuiteRunResponse,
  TestRun,
  TestScenario,
} from '../types';

export const API_BASE = 'http://localhost:5000/api';
export const MOCK_BASE = 'http://localhost:5001';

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
  }
): Promise<TestScenario> {
  const res = await api.put<TestScenario>(`/scenarios/${id}`, payload);
  return res.data;
}

export async function deleteScenario(id: string): Promise<void> {
  await api.delete(`/scenarios/${id}`);
}

export async function runScenario(
  id: string,
  payload?: { targetBaseUrl?: string }
): Promise<{ scenario: TestScenario; run: TestRun }> {
  const res = await api.post<{ scenario: TestScenario; run: TestRun }>(
    `/scenarios/${id}/run`,
    payload ?? {}
  );
  return res.data;
}

export async function runAllScenarios(payload?: {
  targetBaseUrl?: string;
}): Promise<SuiteRunResponse> {
  const res = await api.post<SuiteRunResponse>('/scenarios/run-all', payload ?? {});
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

export async function getStats(): Promise<DashboardStats> {
  const res = await api.get<DashboardStats>('/runs/stats');
  return res.data;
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
