import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudDownload,
  Database,
  FileSpreadsheet,
  FileUp,
  Info,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  AppStatePayload,
  CleaningDecision,
  DatasetMetadata,
  PreviewRow,
  commitDataset,
  deleteDatasetById,
  syncJiraApi,
  uploadDatasetForPreview,
} from '../api/client';

interface DataUploadViewProps {
  datasets: DatasetMetadata[];
  integrations: AppStatePayload['integrations'];
  externalSyncLogs: AppStatePayload['externalSyncLogs'];
  onStateUpdated: (state: AppStatePayload) => void;
}

const ALLOWED_EXTS = ['.csv', '.xlsx', '.xls', '.json', '.pdf', '.zip'];
const MAX_SIZE_BYTES = 25 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DataUploadView: React.FC<DataUploadViewProps> = ({
  datasets,
  integrations,
  externalSyncLogs,
  onStateUpdated,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [datasetName, setDatasetName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [previewDataset, setPreviewDataset] = useState<DatasetMetadata | null>(
    null
  );
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [cleaningDecisions, setCleaningDecisions] = useState<CleaningDecision[]>(
    []
  );
  const [committing, setCommitting] = useState(false);

  const [jql, setJql] = useState('ORDER BY updated DESC');
  const [syncingJira, setSyncingJira] = useState(false);

  const handleFileSelected = async (file: File) => {
    setError(null);
    setSuccessMsg(null);
    const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
    if (!ALLOWED_EXTS.includes(ext)) {
      setError(
        `Unsupported file format "${ext}". Supported formats: CSV, XLSX, XLS, JSON, PDF, ZIP.`
      );
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setError(
        `File "${file.name}" (${formatBytes(file.size)}) exceeds the 25 MB upload limit.`
      );
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      const res = await uploadDatasetForPreview(
        file,
        datasetName,
        setUploadProgress
      );
      setPreviewDataset(res.dataset);
      setPreviewRows(res.previewRows);
      setCleaningDecisions(res.dataset.cleaningDecisions);
      onStateUpdated(res.state);
      setDatasetName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleCleaning = (id: string) => {
    setCleaningDecisions((prev) =>
      prev.map((c) => (c.id === id ? { ...c, applied: !c.applied } : c))
    );
  };

  const handleCommit = async () => {
    if (!previewDataset) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await commitDataset(previewDataset.id, cleaningDecisions);
      onStateUpdated(res.state);
      setSuccessMsg(
        `Committed "${previewDataset.name}": ${res.summary.decisionsImported} decisions, ${res.summary.issuesImported} issues imported, ${res.summary.flagsDetected} drift flags detected.`
      );
      setPreviewDataset(null);
      setPreviewRows([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to commit dataset');
    } finally {
      setCommitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const res = await deleteDatasetById(id);
      onStateUpdated(res.state);
      if (previewDataset?.id === id) {
        setPreviewDataset(null);
        setPreviewRows([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete dataset');
    }
  };

  const handleJiraSync = async () => {
    setSyncingJira(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await syncJiraApi(jql);
      onStateUpdated(res.state);
      setSuccessMsg(`Synced ${res.fetched} issues from Jira Cloud REST API.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Jira sync failed');
    } finally {
      setSyncingJira(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Error / Success Alerts */}
      {error && (
        <div className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl p-4 text-xs">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Error:</span> {error}
          </div>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-4 text-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div>{successMsg}</div>
        </div>
      )}

      {/* Upload Dropzone */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Upload Real-World Dataset
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supported formats: CSV, XLSX/XLS, JSON, PDF, ZIP (max 25 MB).
              Original files are preserved; records are persisted to SQLite.
            </p>
          </div>
          <input
            type="text"
            value={datasetName}
            onChange={(e) => setDatasetName(e.target.value)}
            placeholder="Optional dataset label..."
            className="text-xs px-3 py-2 rounded-lg border border-slate-300 w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFileSelected(file);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-8 text-center transition cursor-pointer ${
            dragOver
              ? 'border-blue-500 bg-blue-50/70'
              : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.json,.pdf,.zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileSelected(file);
              e.target.value = '';
            }}
          />
          <FileUp className="w-8 h-8 text-blue-600 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">
            Drag and drop your dataset here, or click to browse
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Automatically detects columns, types, duplicates, missing values,
            and Decision / Jira Issue structure
          </p>
        </div>

        {uploading && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                Uploading &amp; analyzing dataset...
              </span>
              <span className="font-mono font-semibold">{uploadProgress}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-blue-600 h-2 transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Preview & Cleaning Review */}
      {previewDataset && (
        <div className="bg-white border-2 border-blue-200 rounded-xl p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Dataset Preview &amp; Cleaning Review: {previewDataset.name}
                </h3>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                  Quality Score: {previewDataset.qualityScore}%
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {previewDataset.recordCount} total rows •{' '}
                {previewDataset.duplicateCount} duplicates •{' '}
                {previewDataset.missingCellsCount} missing cells • Formula:{' '}
                {previewDataset.qualityBreakdown.formula}
              </p>
            </div>
            <button
              onClick={handleCommit}
              disabled={committing}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer disabled:opacity-50"
            >
              {committing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              Commit Dataset to Ledger
            </button>
          </div>

          {/* Detected Columns */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
              Detected Columns &amp; Field Types ({previewDataset.columns.length})
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">Column</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Mapped Role</th>
                    <th className="px-3 py-2">Non-Null</th>
                    <th className="px-3 py-2">Missing</th>
                    <th className="px-3 py-2">Samples</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewDataset.columns.map((col) => (
                    <tr key={col.name}>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                        {col.name}
                      </td>
                      <td className="px-3 py-2">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          {col.inferredType}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-blue-700">
                        {col.mappedRole ?? '—'}
                      </td>
                      <td className="px-3 py-2">{col.nonNullCount}</td>
                      <td className="px-3 py-2 text-amber-700">
                        {col.missingCount}
                      </td>
                      <td className="px-3 py-2 text-slate-500 max-w-xs truncate">
                        {col.sampleValues.join(' | ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Data-Cleaning Decisions */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
              Review Data-Cleaning Decisions
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {cleaningDecisions.map((cd) => (
                <label
                  key={cd.id}
                  className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={cd.applied}
                    onChange={() => handleToggleCleaning(cd.id)}
                    className="mt-0.5"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">
                      {cd.rule}{' '}
                      <span className="text-slate-500 font-normal">
                        ({cd.affectedCount} affected)
                      </span>
                    </div>
                    <p className="text-slate-600 mt-0.5">{cd.description}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Row Preview */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
              Sample Records (First {previewRows.length})
            </h4>
            <div className="overflow-x-auto max-h-64 border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Entity</th>
                    <th className="px-3 py-2">Flags</th>
                    <th className="px-3 py-2">Cleaned Record</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewRows.map((row) => (
                    <tr key={row.rowIndex}>
                      <td className="px-3 py-2 font-mono">{row.rowIndex}</td>
                      <td className="px-3 py-2 capitalize">{row.entityType}</td>
                      <td className="px-3 py-2 space-x-1">
                        {row.isDuplicate && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                            Duplicate
                          </span>
                        )}
                        {row.hasMissing && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            Missing cells
                          </span>
                        )}
                        {!row.isDuplicate && !row.hasMissing && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            Clean
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700 max-w-xl truncate">
                        {JSON.stringify(row.cleaned)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* External Jira Cloud Integration */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CloudDownload className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              External Data Integration: Jira Cloud REST API v3
            </h3>
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
              integrations.jiraConfigured
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {integrations.jiraConfigured
              ? `Connected (${integrations.jiraBaseUrl})`
              : 'Credentials Not Configured'}
          </span>
        </div>

        {!integrations.jiraConfigured ? (
          <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-700 flex items-start gap-2">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div>
              To sync live tickets directly from Jira Cloud, set{' '}
              <code>JIRA_BASE_URL</code>, <code>JIRA_EMAIL</code>, and{' '}
              <code>JIRA_API_TOKEN</code> in <code>.env</code> and restart the
              API server.
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={jql}
              onChange={(e) => setJql(e.target.value)}
              placeholder="JQL query (e.g. project = ENG ORDER BY updated DESC)"
              className="flex-1 text-xs px-3 py-2 rounded-lg border border-slate-300 font-mono"
            />
            <button
              onClick={handleJiraSync}
              disabled={syncingJira}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
            >
              {syncingJira && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Sync Jira Issues
            </button>
          </div>
        )}

        {externalSyncLogs.length > 0 && (
          <div className="text-[11px] text-slate-500 pt-1">
            Latest sync: {externalSyncLogs[0].provider} •{' '}
            {externalSyncLogs[0].status} ({externalSyncLogs[0].recordsFetched}{' '}
            records) at {new Date(externalSyncLogs[0].syncedAt).toLocaleString()}
          </div>
        )}
      </div>

      {/* Upload History */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-slate-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Upload &amp; Dataset History ({datasets.length})
          </h3>
        </div>

        {datasets.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            NO REAL DATA AVAILABLE — PLEASE UPLOAD A DATASET.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Dataset</th>
                  <th className="px-3 py-2">Format / Size</th>
                  <th className="px-3 py-2">Records (Valid / Total)</th>
                  <th className="px-3 py-2">Quality Score</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Updated</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {datasets.map((ds) => (
                  <tr key={ds.id}>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {ds.name}
                      {ds.errorMessage && (
                        <div className="text-[11px] font-normal text-rose-600">
                          {ds.errorMessage}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 uppercase font-mono text-slate-600">
                      {ds.format} • {formatBytes(ds.sizeBytes)}
                    </td>
                    <td className="px-3 py-2.5">
                      {ds.validCount} / {ds.recordCount}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-semibold text-slate-800">
                        {ds.qualityScore}%
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        C:{ds.qualityBreakdown.completeness}% U:
                        {ds.qualityBreakdown.uniqueness}% V:
                        {ds.qualityBreakdown.validity}%
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold capitalize ${
                          ds.status === 'processed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ds.status === 'error'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {ds.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">
                      {new Date(ds.updatedAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        onClick={() => handleDelete(ds.id)}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                        title="Delete dataset and its imported records"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
