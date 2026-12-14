import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import * as XLSX from 'xlsx';
import {
  detectDriftForIssue,
  parseDecisionBlocks,
} from '../src/domain/driftEngine';
import {
  allocateCounter,
  CleaningDecision,
  ColumnProfile,
  DatasetMetadata,
  getDb,
  listDecisions,
  QualityBreakdown,
  saveDecision,
  saveFlagsForIssue,
  saveIssue,
  StoredDecision,
  StoredIssue,
  upsertDataset,
} from './db';

export const ALLOWED_EXTENSIONS = new Set([
  '.csv',
  '.xlsx',
  '.xls',
  '.json',
  '.pdf',
  '.zip',
]);
export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

interface ParsedRow {
  entityHint?: 'decision' | 'issue' | 'auto';
  sourceFile: string;
  data: Record<string, unknown>;
}

export interface IngestionPreview {
  dataset: DatasetMetadata;
  previewRows: Array<{
    rowIndex: number;
    entityType: 'decision' | 'issue' | 'generic';
    isDuplicate: boolean;
    hasMissing: boolean;
    raw: Record<string, unknown>;
    cleaned: Record<string, unknown>;
  }>;
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const mod = (await import('pdf-parse')) as unknown as {
    default?: (buf: Buffer) => Promise<{ text: string }>;
    PDFParse?: new (opts: { data: Buffer }) => { getText: () => Promise<{ text: string }> };
  };
  if (typeof mod.default === 'function') {
    const res = await mod.default(buffer);
    return res.text ?? '';
  }
  if (typeof mod.PDFParse === 'function') {
    const parser = new mod.PDFParse({ data: buffer });
    const res = await parser.getText();
    return res.text ?? '';
  }
  throw new Error('Unable to initialize pdf-parse reader');
}

function parseRowsFromBuffer(
  buffer: Buffer,
  filename: string
): Promise<ParsedRow[]> {
  return parseRowsInternal(buffer, filename);
}

async function parseRowsInternal(
  buffer: Buffer,
  filename: string
): Promise<ParsedRow[]> {
  const ext = path.extname(filename).toLowerCase();

  if (ext === '.csv' || ext === '.xlsx' || ext === '.xls') {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const rows: ParsedRow[] = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
      });
      for (const r of jsonRows) {
        rows.push({ entityHint: 'auto', sourceFile: filename, data: r });
      }
    }
    return rows;
  }

  if (ext === '.json') {
    const parsed = JSON.parse(buffer.toString('utf8')) as unknown;
    const rows: ParsedRow[] = [];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === 'object') {
          rows.push({
            entityHint: 'auto',
            sourceFile: filename,
            data: item as Record<string, unknown>,
          });
        }
      }
      return rows;
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.decisions)) {
        for (const d of obj.decisions) {
          if (d && typeof d === 'object') {
            rows.push({
              entityHint: 'decision',
              sourceFile: filename,
              data: d as Record<string, unknown>,
            });
          }
        }
      }
      if (Array.isArray(obj.issues)) {
        for (const i of obj.issues) {
          if (i && typeof i === 'object') {
            rows.push({
              entityHint: 'issue',
              sourceFile: filename,
              data: i as Record<string, unknown>,
            });
          }
        }
      }
      if (Array.isArray(obj.records)) {
        for (const r of obj.records) {
          if (r && typeof r === 'object') {
            rows.push({
              entityHint: 'auto',
              sourceFile: filename,
              data: r as Record<string, unknown>,
            });
          }
        }
      }
      if (rows.length === 0) {
        rows.push({ entityHint: 'auto', sourceFile: filename, data: obj });
      }
      return rows;
    }
    throw new Error(`Unsupported JSON structure in ${filename}`);
  }

  if (ext === '.pdf') {
    const text = await extractPdfText(buffer);
    const parsedDecisions = parseDecisionBlocks(text, {
      nextId: 'PDF-TMP',
      sourceType: 'confluence-page',
      sourceLabel: `PDF: ${filename}`,
      sourceLink: `#dataset-pdf-${encodeURIComponent(filename)}`,
      owner: 'PDF Document',
      date: new Date().toISOString().slice(0, 10),
      components: [],
    });

    if (parsedDecisions.length > 0) {
      return parsedDecisions.map((d) => ({
        entityHint: 'decision' as const,
        sourceFile: filename,
        data: {
          title: d.title,
          text: d.text,
          chosenApproach: d.chosenApproach,
          forbiddenAlternatives: d.forbiddenAlternatives.join(', '),
          sourceLabel: d.sourceLabel,
          owner: d.owner,
          date: d.date,
        },
      }));
    }

    const paragraphs = text
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length >= 15);

    return paragraphs.map((p, idx) => ({
      entityHint: 'decision' as const,
      sourceFile: filename,
      data: {
        title: p.length > 72 ? `${p.slice(0, 69)}...` : p,
        text: p,
        sourceLabel: `PDF: ${filename} (Paragraph ${idx + 1})`,
        owner: 'PDF Extract',
        date: new Date().toISOString().slice(0, 10),
      },
    }));
  }

  if (ext === '.zip') {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries().filter((e) => !e.isDirectory);
    const allRows: ParsedRow[] = [];
    for (const entry of entries) {
      const innerExt = path.extname(entry.entryName).toLowerCase();
      if (innerExt === '.zip' || !ALLOWED_EXTENSIONS.has(innerExt)) continue;
      const innerRows = await parseRowsInternal(entry.getData(), entry.entryName);
      allRows.push(...innerRows);
    }
    return allRows;
  }

  throw new Error(`Unsupported file extension: ${ext}`);
}

function inferValueType(
  values: unknown[]
): ColumnProfile['inferredType'] {
  const nonEmpty = values.filter(
    (v) => v !== null && v !== undefined && String(v).trim() !== ''
  );
  if (nonEmpty.length === 0) return 'empty';
  if (nonEmpty.every((v) => Array.isArray(v))) return 'array';
  if (
    nonEmpty.every(
      (v) =>
        typeof v === 'boolean' ||
        /^(true|false)$/i.test(String(v).trim())
    )
  ) {
    return 'boolean';
  }
  if (nonEmpty.every((v) => typeof v === 'number' || (!Number.isNaN(Number(v)) && String(v).trim() !== ''))) {
    return 'number';
  }
  if (
    nonEmpty.every((v) => {
      const s = String(v).trim();
      return /^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(Date.parse(s));
    })
  ) {
    return 'date';
  }
  return 'string';
}

function inferColumnRole(colName: string): string | undefined {
  const c = colName.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (['id', 'decisionid'].includes(c)) return 'decision_id';
  if (['key', 'issuekey', 'ticketkey', 'ticket'].includes(c)) return 'issue_key';
  if (['summary', 'issuesummary', 'subject'].includes(c)) return 'issue_summary';
  if (['title', 'decisiontitle', 'name'].includes(c)) return 'decision_title';
  if (['text', 'decision', 'decisiontext', 'rationale', 'policy'].includes(c))
    return 'decision_text';
  if (['description', 'body', 'details'].includes(c)) return 'description';
  if (['components', 'component', 'tags', 'labels', 'module'].includes(c))
    return 'components';
  if (['owner', 'author', 'reporter', 'assignee', 'createdby'].includes(c))
    return 'owner_or_reporter';
  if (['date', 'createdat', 'created', 'timestamp', 'updatedat'].includes(c))
    return 'date';
  if (['chosenapproach', 'chosen', 'standard', 'approach'].includes(c))
    return 'chosen_approach';
  if (['forbiddenalternatives', 'forbidden', 'avoid', 'banned'].includes(c))
    return 'forbidden_alternatives';
  if (['status', 'state'].includes(c)) return 'status';
  if (['quarter', 'period'].includes(c)) return 'quarter';
  if (['actualoutcome', 'outcome', 'resolution'].includes(c))
    return 'actual_outcome';
  if (['reworkdayslost', 'reworkdays', 'dayslost', 'costdays'].includes(c))
    return 'rework_days';
  return undefined;
}

function detectEntityType(
  row: ParsedRow
): 'decision' | 'issue' | 'generic' {
  if (row.entityHint === 'decision' || row.entityHint === 'issue') {
    return row.entityHint;
  }
  const keys = Object.keys(row.data).map((k) =>
    k.toLowerCase().replace(/[^a-z0-9]/g, '')
  );
  const hasIssueSignals = keys.some((k) =>
    ['issuekey', 'ticketkey', 'summary', 'reporter', 'reworkdayslost', 'reworkdays'].includes(k)
  );
  const hasDecisionSignals = keys.some((k) =>
    ['decisionid', 'chosenapproach', 'forbiddenalternatives', 'decision', 'decisiontext'].includes(k)
  );
  if (hasDecisionSignals && !hasIssueSignals) return 'decision';
  if (hasIssueSignals) return 'issue';
  if (keys.includes('text') || keys.includes('title')) return 'decision';
  return 'generic';
}

function getField(
  data: Record<string, unknown>,
  candidates: string[]
): string {
  const entries = Object.entries(data);
  for (const cand of candidates) {
    const normCand = cand.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = entries.find(
      ([k]) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === normCand
    );
    if (found && found[1] !== undefined && found[1] !== null) {
      const val = Array.isArray(found[1])
        ? found[1].join(', ')
        : String(found[1]).trim();
      if (val) return val;
    }
  }
  return '';
}

function parseListField(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof val === 'string') {
    return val
      .split(/[,;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function getRawListField(
  data: Record<string, unknown>,
  candidates: string[]
): string[] {
  const entries = Object.entries(data);
  for (const cand of candidates) {
    const normCand = cand.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = entries.find(
      ([k]) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === normCand
    );
    if (found && found[1] !== undefined && found[1] !== null) {
      const parsed = parseListField(found[1]);
      if (parsed.length > 0) return parsed;
    }
  }
  return [];
}

export async function processUpload(opts: {
  buffer: Buffer;
  originalFilename: string;
  storedPath: string;
  sizeBytes: number;
  datasetName?: string;
  commitImmediately: boolean;
  cleaningOverrides?: Record<string, boolean>;
}): Promise<IngestionPreview> {
  const ext = path.extname(opts.originalFilename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Invalid file format "${ext}". Allowed formats: CSV, XLSX, XLS, JSON, PDF, ZIP.`
    );
  }
  if (opts.sizeBytes > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      `File exceeds maximum allowed size of ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`
    );
  }

  const parsedRows = await parseRowsFromBuffer(opts.buffer, opts.originalFilename);
  if (parsedRows.length === 0) {
    throw new Error(`No structured records could be extracted from "${opts.originalFilename}".`);
  }

  const columnSet = new Set<string>();
  for (const r of parsedRows) {
    for (const key of Object.keys(r.data)) {
      columnSet.add(key);
    }
  }
  const columnNames = Array.from(columnSet);

  const columns: ColumnProfile[] = columnNames.map((col) => {
    const vals = parsedRows.map((r) => r.data[col]);
    const missingCount = vals.filter(
      (v) => v === null || v === undefined || String(v).trim() === ''
    ).length;
    const sampleValues = vals
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
      .slice(0, 3)
      .map((v) => (Array.isArray(v) ? v.join(', ') : String(v)));
    return {
      name: col,
      inferredType: inferValueType(vals),
      nonNullCount: vals.length - missingCount,
      missingCount,
      sampleValues,
      mappedRole: inferColumnRole(col),
    };
  });

  const seenHashes = new Set<string>();
  let duplicateCount = 0;
  let missingCellsCount = 0;
  let emptyRowsCount = 0;
  let whitespaceTrimCount = 0;

  const analyzedRows = parsedRows.map((row, idx) => {
    const cleaned: Record<string, unknown> = {};
    let rowMissing = 0;
    let nonEmptyValues = 0;

    for (const col of columnNames) {
      const rawVal = row.data[col];
      if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
        rowMissing += 1;
        cleaned[col] = '';
      } else if (typeof rawVal === 'string') {
        const trimmed = rawVal.replace(/\s+/g, ' ').trim();
        if (trimmed !== rawVal) whitespaceTrimCount += 1;
        cleaned[col] = trimmed;
        nonEmptyValues += 1;
      } else {
        cleaned[col] = rawVal;
        nonEmptyValues += 1;
      }
    }

    if (nonEmptyValues === 0) emptyRowsCount += 1;
    missingCellsCount += rowMissing;

    const hash = crypto
      .createHash('sha256')
      .update(JSON.stringify(cleaned))
      .digest('hex');
    const isDuplicate = seenHashes.has(hash);
    if (isDuplicate) duplicateCount += 1;
    seenHashes.add(hash);

    return {
      rowIndex: idx + 1,
      entityType: detectEntityType(row),
      isDuplicate,
      hasMissing: rowMissing > 0,
      raw: row.data,
      cleaned,
    };
  });

  const totalCells = Math.max(1, parsedRows.length * Math.max(1, columnNames.length));
  const completeness = Number(
    (((totalCells - missingCellsCount) / totalCells) * 100).toFixed(1)
  );
  const uniqueness = Number(
    (((parsedRows.length - duplicateCount) / parsedRows.length) * 100).toFixed(1)
  );
  const validity = Number(
    (((parsedRows.length - emptyRowsCount) / parsedRows.length) * 100).toFixed(1)
  );
  const qualityScore = Number(
    (completeness * 0.5 + uniqueness * 0.3 + validity * 0.2).toFixed(1)
  );

  const qualityBreakdown: QualityBreakdown = {
    completeness,
    uniqueness,
    validity,
    formula: '0.5 × Completeness + 0.3 × Uniqueness + 0.2 × Validity',
  };

  const overrides = opts.cleaningOverrides ?? {};
  const cleaningDecisions: CleaningDecision[] = [
    {
      id: 'trim_whitespace',
      rule: 'Normalize whitespace',
      description: 'Collapse repeated spaces and trim leading/trailing whitespace in text fields.',
      affectedCount: whitespaceTrimCount,
      action: 'trim_whitespace',
      applied: overrides.trim_whitespace ?? true,
    },
    {
      id: 'deduplicate',
      rule: 'Exclude exact duplicate rows',
      description: 'Flag exact duplicate records and skip importing duplicates into the ledger/queue.',
      affectedCount: duplicateCount,
      action: 'deduplicate',
      applied: overrides.deduplicate ?? true,
    },
    {
      id: 'exclude_empty',
      rule: 'Exclude completely empty rows',
      description: 'Skip rows where every column is empty.',
      affectedCount: emptyRowsCount,
      action: 'exclude_empty',
      applied: overrides.exclude_empty ?? true,
    },
    {
      id: 'impute_default',
      rule: 'Label missing owners/dates explicitly',
      description: 'Fill missing owner/reporter with "Unspecified" and missing date with upload date instead of dropping records.',
      affectedCount: analyzedRows.filter((r) => r.hasMissing).length,
      action: 'impute_default',
      applied: overrides.impute_default ?? true,
    },
  ];

  const datasetId = `ds-${Date.now()}`;
  const now = new Date().toISOString();
  const validCount = analyzedRows.filter((r) => {
    const dedup = cleaningDecisions.find((c) => c.id === 'deduplicate')?.applied;
    const exclEmpty = cleaningDecisions.find((c) => c.id === 'exclude_empty')?.applied;
    if (dedup && r.isDuplicate) return false;
    if (exclEmpty && Object.values(r.cleaned).every((v) => String(v).trim() === '')) return false;
    return true;
  }).length;

  const dataset: DatasetMetadata = {
    id: datasetId,
    name: opts.datasetName?.trim() || opts.originalFilename,
    originalFilename: opts.originalFilename,
    storedPath: opts.storedPath,
    format: ext.replace('.', ''),
    sizeBytes: opts.sizeBytes,
    sourceType: 'upload',
    status: opts.commitImmediately ? 'processed' : 'preview',
    recordCount: parsedRows.length,
    validCount,
    duplicateCount,
    missingCellsCount,
    qualityScore,
    qualityBreakdown,
    columns,
    cleaningDecisions,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  };

  upsertDataset(dataset);

  const db = getDb();
  const insertRecord = db.prepare(`
    INSERT INTO dataset_records (
      dataset_id, row_index, entity_type, is_duplicate, has_missing,
      cleaning_status, raw_json, cleaned_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const row of analyzedRows) {
    const dedup = cleaningDecisions.find((c) => c.id === 'deduplicate')?.applied;
    const status =
      dedup && row.isDuplicate
        ? 'excluded'
        : row.hasMissing
        ? 'cleaned'
        : 'kept';
    insertRecord.run(
      datasetId,
      row.rowIndex,
      row.entityType,
      row.isDuplicate ? 1 : 0,
      row.hasMissing ? 1 : 0,
      status,
      JSON.stringify(row.raw),
      JSON.stringify(row.cleaned)
    );
  }

  if (opts.commitImmediately) {
    commitDatasetRecords(datasetId, cleaningDecisions);
  }

  return {
    dataset,
    previewRows: analyzedRows.slice(0, 50),
  };
}

export function commitDatasetRecords(
  datasetId: string,
  cleaningDecisions: CleaningDecision[]
): { decisionsImported: number; issuesImported: number; flagsDetected: number } {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM dataset_records WHERE dataset_id = ? ORDER BY row_index ASC`)
    .all(datasetId) as Array<Record<string, unknown>>;

  const dedup = cleaningDecisions.find((c) => c.id === 'deduplicate')?.applied ?? true;
  const exclEmpty = cleaningDecisions.find((c) => c.id === 'exclude_empty')?.applied ?? true;
  const impute = cleaningDecisions.find((c) => c.id === 'impute_default')?.applied ?? true;

  const today = new Date().toISOString().slice(0, 10);
  let decisionsImported = 0;
  let issuesImported = 0;
  const importedIssues: StoredIssue[] = [];

  for (const r of rows) {
    const isDup = Number(r.is_duplicate) === 1;
    if (dedup && isDup) continue;

    const cleaned = JSON.parse(String(r.cleaned_json)) as Record<string, unknown>;
    if (exclEmpty && Object.values(cleaned).every((v) => String(v).trim() === '')) {
      continue;
    }

    const entityType = String(r.entity_type);
    const owner =
      getField(cleaned, ['owner', 'author', 'reporter', 'createdBy']) ||
      (impute ? 'Unspecified' : '');
    const date =
      getField(cleaned, ['date', 'createdAt', 'created', 'timestamp']).slice(0, 10) ||
      (impute ? today : '');
    const components = getRawListField(cleaned, [
      'components',
      'component',
      'tags',
      'labels',
      'module',
    ]);

    if (entityType === 'decision') {
      const text =
        getField(cleaned, ['text', 'decision', 'decisionText', 'rationale', 'description']) ||
        getField(cleaned, ['title', 'summary', 'name']);
      if (!text) continue;
      const title =
        getField(cleaned, ['title', 'decisionTitle', 'summary', 'name']) ||
        (text.length > 72 ? `${text.slice(0, 69)}...` : text);
      const id =
        getField(cleaned, ['id', 'decisionId']) ||
        allocateCounter('decision', 'D');
      const chosenApproach =
        getField(cleaned, ['chosenApproach', 'chosen', 'standard', 'approach']) ||
        text.split(/[.;]/)[0]?.trim() ||
        title;
      const forbiddenAlternatives = getRawListField(cleaned, [
        'forbiddenAlternatives',
        'forbidden',
        'avoid',
        'banned',
      ]);
      const sourceLabel =
        getField(cleaned, ['sourceLabel', 'source', 'document']) ||
        `Uploaded Dataset (${datasetId})`;
      const sourceLink =
        getField(cleaned, ['sourceLink', 'url', 'link']) ||
        `#dataset-${datasetId}`;
      const statusRaw = getField(cleaned, ['status']).toLowerCase();
      const status: StoredDecision['status'] =
        statusRaw === 'superseded' ? 'superseded' : 'active';

      const keywords = Array.from(
        new Set(
          `${title} ${text} ${chosenApproach}`
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length >= 4)
        )
      ).slice(0, 12);

      saveDecision({
        id,
        datasetId,
        title,
        text,
        sourceQuote: text,
        sourceType: 'confluence-page',
        sourceLabel,
        sourceLink,
        owner: owner || 'Unspecified',
        date: date || today,
        status,
        components,
        keywords,
        chosenApproach,
        forbiddenAlternatives: forbiddenAlternatives.map((f) => f.toLowerCase()),
      });
      decisionsImported += 1;
    } else if (entityType === 'issue') {
      const summary =
        getField(cleaned, ['summary', 'issueSummary', 'title', 'subject']) ||
        getField(cleaned, ['description', 'text']);
      if (!summary) continue;
      const key =
        getField(cleaned, ['key', 'issueKey', 'ticketKey', 'ticket', 'id']) ||
        allocateCounter('issue', 'ISSUE');
      const description = getField(cleaned, ['description', 'body', 'details']) || summary;
      const statusRaw = getField(cleaned, ['status']);
      const status: StoredIssue['status'] =
        statusRaw === 'In Progress' || statusRaw === 'Amended' || statusRaw === 'Done'
          ? statusRaw
          : 'Open';
      const quarter = getField(cleaned, ['quarter', 'period']) || null;
      const actualOutcome =
        getField(cleaned, ['actualOutcome', 'outcome', 'resolution']) || null;
      const reworkRaw = getField(cleaned, [
        'reworkDaysLost',
        'reworkDays',
        'daysLost',
        'costDays',
      ]);
      const reworkDaysLost =
        reworkRaw && !Number.isNaN(Number(reworkRaw)) ? Number(reworkRaw) : null;

      const issue: StoredIssue = {
        key,
        datasetId,
        summary,
        description,
        components,
        reporter: owner || 'Unspecified',
        createdAt: date || today,
        status,
        quarter,
        actualOutcome,
        reworkDaysLost,
        comments: [],
      };
      saveIssue(issue);
      importedIssues.push(issue);
      issuesImported += 1;
    }
  }

  // Re-evaluate drift for all imported issues against all active decisions
  const allDecisions = listDecisions();
  let flagsDetected = 0;
  for (const issue of importedIssues) {
    const flags = detectDriftForIssue(issue, allDecisions);
    if (flags.length > 0) {
      saveFlagsForIssue(issue.key, flags);
      flagsDetected += flags.length;
    }
  }

  db.prepare(`UPDATE datasets SET status = 'processed', cleaning_decisions_json = ?, updated_at = ? WHERE id = ?`).run(
    JSON.stringify(cleaningDecisions),
    new Date().toISOString(),
    datasetId
  );

  return { decisionsImported, issuesImported, flagsDetected };
}
