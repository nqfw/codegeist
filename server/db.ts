import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ConflictFlag,
  Decision,
  JiraComment,
  JiraIssue,
} from '../src/domain/driftEngine';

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

export interface StoredIssue extends JiraIssue {
  datasetId?: string | null;
  quarter?: string | null;
  actualOutcome?: string | null;
  reworkDaysLost?: number | null;
}

export interface StoredDecision extends Decision {
  datasetId?: string | null;
}

export interface ExternalSyncLog {
  id: number;
  provider: string;
  status: string;
  recordsFetched: number;
  errorMessage?: string | null;
  syncedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'ledger.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS datasets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      format TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      source_type TEXT NOT NULL,
      status TEXT NOT NULL,
      record_count INTEGER NOT NULL DEFAULT 0,
      valid_count INTEGER NOT NULL DEFAULT 0,
      duplicate_count INTEGER NOT NULL DEFAULT 0,
      missing_cells_count INTEGER NOT NULL DEFAULT 0,
      quality_score REAL NOT NULL DEFAULT 0,
      quality_breakdown_json TEXT NOT NULL,
      columns_json TEXT NOT NULL,
      cleaning_decisions_json TEXT NOT NULL,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dataset_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
      row_index INTEGER NOT NULL,
      entity_type TEXT NOT NULL,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      has_missing INTEGER NOT NULL DEFAULT 0,
      cleaning_status TEXT NOT NULL,
      raw_json TEXT NOT NULL,
      cleaned_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY,
      dataset_id TEXT,
      title TEXT NOT NULL,
      text TEXT NOT NULL,
      source_quote TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_label TEXT NOT NULL,
      source_link TEXT NOT NULL,
      owner TEXT NOT NULL,
      owner_role TEXT,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      components_json TEXT NOT NULL,
      keywords_json TEXT NOT NULL,
      chosen_approach TEXT NOT NULL,
      forbidden_alternatives_json TEXT NOT NULL,
      supersedes TEXT,
      superseded_by TEXT,
      supersession_reason TEXT,
      superseded_by_author TEXT,
      superseded_date TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS issues (
      key TEXT PRIMARY KEY,
      dataset_id TEXT,
      summary TEXT NOT NULL,
      description TEXT NOT NULL,
      components_json TEXT NOT NULL,
      reporter TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,
      quarter TEXT,
      actual_outcome TEXT,
      rework_days_lost REAL,
      comments_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conflict_flags (
      id TEXT PRIMARY KEY,
      issue_key TEXT NOT NULL,
      decision_id TEXT NOT NULL,
      decision_title TEXT NOT NULL,
      source_quote TEXT NOT NULL,
      source_link TEXT NOT NULL,
      author TEXT NOT NULL,
      date TEXT NOT NULL,
      ticket_evidence TEXT NOT NULL,
      rationale TEXT NOT NULL,
      status TEXT NOT NULL,
      detected_at TEXT NOT NULL,
      resolution_note TEXT
    );

    CREATE TABLE IF NOT EXISTS counters (
      name TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS external_sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      records_fetched INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      synced_at TEXT NOT NULL
    );
  `);

  db.prepare(`INSERT OR IGNORE INTO counters (name, value) VALUES ('decision', 1)`).run();
  db.prepare(`INSERT OR IGNORE INTO counters (name, value) VALUES ('issue', 1)`).run();

  dbInstance = db;
  return db;
}

export function allocateCounter(name: 'decision' | 'issue', prefix: string): string {
  const db = getDb();
  const row = db.prepare(`SELECT value FROM counters WHERE name = ?`).get(name) as
    | { value: number }
    | undefined;
  const current = row?.value ?? 1;
  db.prepare(`INSERT OR REPLACE INTO counters (name, value) VALUES (?, ?)`).run(
    name,
    current + 1
  );
  return `${prefix}-${current}`;
}

export function listDatasets(): DatasetMetadata[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM datasets ORDER BY created_at DESC`)
    .all() as Record<string, unknown>[];
  return rows.map(rowToDataset);
}

export function getDatasetById(id: string): DatasetMetadata | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToDataset(row) : null;
}

function rowToDataset(row: Record<string, unknown>): DatasetMetadata {
  return {
    id: String(row.id),
    name: String(row.name),
    originalFilename: String(row.original_filename),
    storedPath: String(row.stored_path),
    format: String(row.format),
    sizeBytes: Number(row.size_bytes),
    sourceType: row.source_type as DatasetMetadata['sourceType'],
    status: row.status as DatasetMetadata['status'],
    recordCount: Number(row.record_count),
    validCount: Number(row.valid_count),
    duplicateCount: Number(row.duplicate_count),
    missingCellsCount: Number(row.missing_cells_count),
    qualityScore: Number(row.quality_score),
    qualityBreakdown: JSON.parse(String(row.quality_breakdown_json)),
    columns: JSON.parse(String(row.columns_json)),
    cleaningDecisions: JSON.parse(String(row.cleaning_decisions_json)),
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function upsertDataset(ds: DatasetMetadata): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO datasets (
      id, name, original_filename, stored_path, format, size_bytes, source_type,
      status, record_count, valid_count, duplicate_count, missing_cells_count,
      quality_score, quality_breakdown_json, columns_json, cleaning_decisions_json,
      error_message, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ds.id,
    ds.name,
    ds.originalFilename,
    ds.storedPath,
    ds.format,
    ds.sizeBytes,
    ds.sourceType,
    ds.status,
    ds.recordCount,
    ds.validCount,
    ds.duplicateCount,
    ds.missingCellsCount,
    ds.qualityScore,
    JSON.stringify(ds.qualityBreakdown),
    JSON.stringify(ds.columns),
    JSON.stringify(ds.cleaningDecisions),
    ds.errorMessage ?? null,
    ds.createdAt,
    ds.updatedAt
  );
}

export function deleteDataset(id: string): boolean {
  const db = getDb();
  const ds = getDatasetById(id);
  if (!ds) return false;
  db.prepare(`DELETE FROM decisions WHERE dataset_id = ?`).run(id);
  db.prepare(`DELETE FROM issues WHERE dataset_id = ?`).run(id);
  db.prepare(`DELETE FROM conflict_flags WHERE issue_key NOT IN (SELECT key FROM issues)`).run();
  db.prepare(`DELETE FROM datasets WHERE id = ?`).run(id);
  if (ds.storedPath && fs.existsSync(ds.storedPath)) {
    try {
      fs.unlinkSync(ds.storedPath);
    } catch {
      // ignore file cleanup failure
    }
  }
  return true;
}

export function listDecisions(): StoredDecision[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM decisions ORDER BY created_at DESC`)
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    datasetId: r.dataset_id ? String(r.dataset_id) : null,
    title: String(r.title),
    text: String(r.text),
    sourceQuote: String(r.source_quote),
    sourceType: r.source_type as Decision['sourceType'],
    sourceLabel: String(r.source_label),
    sourceLink: String(r.source_link),
    owner: String(r.owner),
    ownerRole: r.owner_role ? String(r.owner_role) : undefined,
    date: String(r.date),
    status: r.status as Decision['status'],
    components: JSON.parse(String(r.components_json)),
    keywords: JSON.parse(String(r.keywords_json)),
    chosenApproach: String(r.chosen_approach),
    forbiddenAlternatives: JSON.parse(String(r.forbidden_alternatives_json)),
    supersedes: r.supersedes ? String(r.supersedes) : undefined,
    supersededBy: r.superseded_by ? String(r.superseded_by) : undefined,
    supersessionReason: r.supersession_reason ? String(r.supersession_reason) : undefined,
    supersededByAuthor: r.superseded_by_author ? String(r.superseded_by_author) : undefined,
    supersededDate: r.superseded_date ? String(r.superseded_date) : undefined,
  }));
}

export function saveDecision(d: StoredDecision): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO decisions (
      id, dataset_id, title, text, source_quote, source_type, source_label, source_link,
      owner, owner_role, date, status, components_json, keywords_json, chosen_approach,
      forbidden_alternatives_json, supersedes, superseded_by, supersession_reason,
      superseded_by_author, superseded_date, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    d.id,
    d.datasetId ?? null,
    d.title,
    d.text,
    d.sourceQuote,
    d.sourceType,
    d.sourceLabel,
    d.sourceLink,
    d.owner,
    d.ownerRole ?? null,
    d.date,
    d.status,
    JSON.stringify(d.components),
    JSON.stringify(d.keywords),
    d.chosenApproach,
    JSON.stringify(d.forbiddenAlternatives),
    d.supersedes ?? null,
    d.supersededBy ?? null,
    d.supersessionReason ?? null,
    d.supersededByAuthor ?? null,
    d.supersededDate ?? null,
    new Date().toISOString()
  );
}

export function listIssues(): StoredIssue[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM issues ORDER BY created_at DESC`)
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    key: String(r.key),
    datasetId: r.dataset_id ? String(r.dataset_id) : null,
    summary: String(r.summary),
    description: String(r.description),
    components: JSON.parse(String(r.components_json)),
    reporter: String(r.reporter),
    createdAt: String(r.created_at),
    status: r.status as JiraIssue['status'],
    quarter: r.quarter ? String(r.quarter) : null,
    actualOutcome: r.actual_outcome ? String(r.actual_outcome) : null,
    reworkDaysLost: r.rework_days_lost !== null && r.rework_days_lost !== undefined ? Number(r.rework_days_lost) : null,
    comments: JSON.parse(String(r.comments_json)) as JiraComment[],
  }));
}

export function saveIssue(issue: StoredIssue): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO issues (
      key, dataset_id, summary, description, components_json, reporter,
      created_at, status, quarter, actual_outcome, rework_days_lost, comments_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    issue.key,
    issue.datasetId ?? null,
    issue.summary,
    issue.description,
    JSON.stringify(issue.components),
    issue.reporter,
    issue.createdAt,
    issue.status,
    issue.quarter ?? null,
    issue.actualOutcome ?? null,
    issue.reworkDaysLost ?? null,
    JSON.stringify(issue.comments ?? [])
  );
}

export function listFlagsByIssue(): Record<string, ConflictFlag[]> {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM conflict_flags ORDER BY detected_at DESC`)
    .all() as Record<string, unknown>[];
  const map: Record<string, ConflictFlag[]> = {};
  for (const r of rows) {
    const flag: ConflictFlag = {
      id: String(r.id),
      issueKey: String(r.issue_key),
      decisionId: String(r.decision_id),
      decisionTitle: String(r.decision_title),
      sourceQuote: String(r.source_quote),
      sourceLink: String(r.source_link),
      author: String(r.author),
      date: String(r.date),
      ticketEvidence: String(r.ticket_evidence),
      rationale: String(r.rationale),
      status: r.status as ConflictFlag['status'],
      detectedAt: String(r.detected_at),
      resolutionNote: r.resolution_note ? String(r.resolution_note) : undefined,
    };
    if (!map[flag.issueKey]) map[flag.issueKey] = [];
    map[flag.issueKey].push(flag);
  }
  return map;
}

export function saveFlagsForIssue(issueKey: string, flags: ConflictFlag[]): void {
  const db = getDb();
  for (const f of flags) {
    db.prepare(`
      INSERT OR REPLACE INTO conflict_flags (
        id, issue_key, decision_id, decision_title, source_quote, source_link,
        author, date, ticket_evidence, rationale, status, detected_at, resolution_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      f.id,
      issueKey,
      f.decisionId,
      f.decisionTitle,
      f.sourceQuote,
      f.sourceLink,
      f.author,
      f.date,
      f.ticketEvidence,
      f.rationale,
      f.status,
      f.detectedAt,
      f.resolutionNote ?? null
    );
  }
}

export function logExternalSync(
  provider: string,
  status: string,
  recordsFetched: number,
  errorMessage?: string
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO external_sync_logs (provider, status, records_fetched, error_message, synced_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(provider, status, recordsFetched, errorMessage ?? null, new Date().toISOString());
}

export function listExternalSyncLogs(): ExternalSyncLog[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM external_sync_logs ORDER BY synced_at DESC LIMIT 20`)
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    provider: String(r.provider),
    status: String(r.status),
    recordsFetched: Number(r.records_fetched),
    errorMessage: r.error_message ? String(r.error_message) : null,
    syncedAt: String(r.synced_at),
  }));
}
