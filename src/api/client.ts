import type {
  ConflictFlag,
  Decision,
  JiraIssue,
  LineageTrace,
} from '../domain/driftEngine';

export interface ColumnProfile {
  name: string;
  inferredType: 'string' | 'number' | 'date' | 'boolean' | 'array' | 'empty';
  nonNullCount: number;
  missingCount: number;
  sampleValues: string[];
  mappedRole?: string;
}

export interface CleaningDecision {
  id: string;
  rule: string;
  description: string;
  affectedCount: number;
  action: 'keep' | 'trim_whitespace' | 'deduplicate' | 'impute_default' | 'exclude_empty';
  applied: boolean;
}

export interface QualityBreakdown {
  completeness: number;
  uniqueness: number;
  validity: number;
  formula: string;
}

export interface DatasetMetadata {
  id: string;
  name: string;
  originalFilename: string;
  storedPath: string;
  format: string;
  sizeBytes: number;
  sourceType: 'upload' | 'jira-api' | 'manual';
  status: 'preview' | 'processed' | 'error';
  recordCount: number;
  validCount: number;
  duplicateCount: number;
  missingCellsCount: number;
  qualityScore: number;
  qualityBreakdown: QualityBreakdown;
  columns: ColumnProfile[];
  cleaningDecisions: CleaningDecision[];
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RealIssue extends JiraIssue {
  datasetId?: string | null;
  quarter?: string | null;
  actualOutcome?: string | null;
  reworkDaysLost?: number | null;
}

export interface ExternalSyncLog {
  id: number;
  provider: string;
  status: string;
  recordsFetched: number;
  errorMessage?: string | null;
  syncedAt: string;
}

export interface AppStatePayload {
  decisions: Decision[];
  issues: RealIssue[];
  flagsByIssue: Record<string, ConflictFlag[]>;
  datasets: DatasetMetadata[];
  externalSyncLogs: ExternalSyncLog[];
  hasRealData: boolean;
  integrations: {
    geminiConfigured: boolean;
    jiraConfigured: boolean;
    jiraBaseUrl: string | null;
  };
}

export interface PreviewRow {
  rowIndex: number;
  entityType: 'decision' | 'issue' | 'generic';
  isDuplicate: boolean;
  hasMissing: boolean;
  raw: Record<string, unknown>;
  cleaned: Record<string, unknown>;
}

export interface UploadPreviewResponse {
  dataset: DatasetMetadata;
  previewRows: PreviewRow[];
  state: AppStatePayload;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchAppState(): Promise<AppStatePayload> {
  return apiJson<AppStatePayload>('/api/state');
}

export function uploadDatasetForPreview(
  file: File,
  datasetName: string,
  onProgress: (pct: number) => void
): Promise<UploadPreviewResponse> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    if (datasetName.trim()) {
      form.append('datasetName', datasetName.trim());
    }
    form.append('commitImmediately', 'false');

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/datasets/preview');
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as UploadPreviewResponse & {
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Invalid server response (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading file'));
    xhr.send(form);
  });
}

export function commitDataset(
  datasetId: string,
  cleaningDecisions: CleaningDecision[]
): Promise<{
  summary: { decisionsImported: number; issuesImported: number; flagsDetected: number };
  state: AppStatePayload;
}> {
  return apiJson(`/api/datasets/${encodeURIComponent(datasetId)}/commit`, {
    method: 'POST',
    body: JSON.stringify({ cleaningDecisions }),
  });
}

export function deleteDatasetById(
  datasetId: string
): Promise<{ deleted: boolean; state: AppStatePayload }> {
  return apiJson(`/api/datasets/${encodeURIComponent(datasetId)}`, {
    method: 'DELETE',
  });
}

export function createIssueApi(input: {
  key?: string;
  summary: string;
  description: string;
  components: string[];
  reporter: string;
}): Promise<{ issue: RealIssue; flags: ConflictFlag[]; state: AppStatePayload }> {
  return apiJson('/api/issues', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function addCommentApi(
  issueKey: string,
  author: string,
  body: string
): Promise<{ state: AppStatePayload }> {
  return apiJson(`/api/issues/${encodeURIComponent(issueKey)}/comments`, {
    method: 'POST',
    body: JSON.stringify({ author, body }),
  });
}

export function markIssueAsDecisionApi(
  issueKey: string
): Promise<{ state: AppStatePayload }> {
  return apiJson(`/api/issues/${encodeURIComponent(issueKey)}/mark-decision`, {
    method: 'POST',
  });
}

export function resolveFlagApi(
  flagId: string,
  payload: Record<string, unknown>
): Promise<{ state: AppStatePayload }> {
  return apiJson(`/api/flags/${encodeURIComponent(flagId)}/resolve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function captureDecisionBlockApi(input: {
  rawText: string;
  sourceType: 'confluence-page' | 'jira-comment';
  sourceLabel: string;
  owner: string;
  components: string[];
}): Promise<{ state: AppStatePayload }> {
  return apiJson('/api/decisions/capture', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function traceRovoLineageApi(query: string): Promise<{
  trace: LineageTrace;
  modelUsed: string;
  methodology: string;
  groundedRecordCount: number;
}> {
  return apiJson('/api/rovo/trace', {
    method: 'POST',
    body: JSON.stringify({ query }),
  });
}

export function syncJiraApi(jql?: string): Promise<{
  fetched: number;
  state: AppStatePayload;
}> {
  return apiJson('/api/external/jira/sync', {
    method: 'POST',
    body: JSON.stringify({ jql }),
  });
}
