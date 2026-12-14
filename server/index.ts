import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  detectDriftForIssue,
  parseDecisionBlocks,
  supersedeDecision,
  traceDecisionLineage,
} from '../src/domain/driftEngine';
import {
  allocateCounter,
  CleaningDecision,
  deleteDataset,
  getDatasetById,
  getDb,
  listDatasets,
  listDecisions,
  listExternalSyncLogs,
  listFlagsByIssue,
  listIssues,
  logExternalSync,
  saveDecision,
  saveFlagsForIssue,
  saveIssue,
  StoredDecision,
  StoredIssue,
  UPLOADS_DIR,
  upsertDataset,
} from './db';
import {
  ALLOWED_EXTENSIONS,
  commitDatasetRecords,
  MAX_FILE_SIZE_BYTES,
  processUpload,
} from './ingestion';

const app = express();
app.use(express.json({ limit: '5mb' }));

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(
        new Error(
          `Unsupported file format "${ext}". Allowed: CSV, XLSX, XLS, JSON, PDF, ZIP.`
        )
      );
      return;
    }
    cb(null, true);
  },
});

function isGeminiConfigured(): boolean {
  const k = process.env.GEMINI_API_KEY;
  return Boolean(k && k !== 'MY_GEMINI_API_KEY' && k.trim().length > 10);
}

function isJiraConfigured(): boolean {
  return Boolean(
    process.env.JIRA_BASE_URL &&
      process.env.JIRA_EMAIL &&
      process.env.JIRA_API_TOKEN
  );
}

function buildStatePayload() {
  const decisions = listDecisions();
  const issues = listIssues();
  const flagsByIssue = listFlagsByIssue();
  const datasets = listDatasets();
  const externalSyncLogs = listExternalSyncLogs();
  const hasRealData =
    decisions.length > 0 ||
    issues.length > 0 ||
    datasets.some((d) => d.status === 'processed');

  return {
    decisions,
    issues,
    flagsByIssue,
    datasets,
    externalSyncLogs,
    hasRealData,
    integrations: {
      geminiConfigured: isGeminiConfigured(),
      jiraConfigured: isJiraConfigured(),
      jiraBaseUrl: process.env.JIRA_BASE_URL ?? null,
    },
  };
}

app.get('/api/health', (_req, res) => {
  try {
    getDb().prepare('SELECT 1').get();
    res.json({
      ok: true,
      db: 'connected',
      geminiConfigured: isGeminiConfigured(),
      jiraConfigured: isJiraConfigured(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Database connection error',
    });
  }
});

app.get('/api/state', (_req, res) => {
  try {
    res.json(buildStatePayload());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load state from database',
    });
  }
});

app.get('/api/datasets', (_req, res) => {
  res.json({ datasets: listDatasets() });
});

app.get('/api/datasets/:id', (req, res) => {
  const ds = getDatasetById(req.params.id);
  if (!ds) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  const rows = getDb()
    .prepare(
      `SELECT row_index, entity_type, is_duplicate, has_missing, cleaning_status, raw_json, cleaned_json
       FROM dataset_records WHERE dataset_id = ? ORDER BY row_index ASC LIMIT 100`
    )
    .all(req.params.id) as Array<Record<string, unknown>>;

  res.json({
    dataset: ds,
    records: rows.map((r) => ({
      rowIndex: Number(r.row_index),
      entityType: String(r.entity_type),
      isDuplicate: Number(r.is_duplicate) === 1,
      hasMissing: Number(r.has_missing) === 1,
      cleaningStatus: String(r.cleaning_status),
      raw: JSON.parse(String(r.raw_json)),
      cleaned: JSON.parse(String(r.cleaned_json)),
    })),
  });
});

app.delete('/api/datasets/:id', (req, res) => {
  const ok = deleteDataset(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  res.json({ deleted: true, state: buildStatePayload() });
});

app.post(
  '/api/datasets/preview',
  upload.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }

    try {
      const buffer = fs.readFileSync(req.file.path);
      const preview = await processUpload({
        buffer,
        originalFilename: req.file.originalname,
        storedPath: req.file.path,
        sizeBytes: req.file.size,
        datasetName:
          typeof req.body?.datasetName === 'string'
            ? req.body.datasetName
            : undefined,
        commitImmediately: req.body?.commitImmediately === 'true',
      });

      res.json({
        ...preview,
        state: buildStatePayload(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse uploaded file';
      const now = new Date().toISOString();
      upsertDataset({
        id: `ds-err-${Date.now()}`,
        name: req.file.originalname,
        originalFilename: req.file.originalname,
        storedPath: req.file.path,
        format: path.extname(req.file.originalname).replace('.', '') || 'unknown',
        sizeBytes: req.file.size,
        sourceType: 'upload',
        status: 'error',
        recordCount: 0,
        validCount: 0,
        duplicateCount: 0,
        missingCellsCount: 0,
        qualityScore: 0,
        qualityBreakdown: {
          completeness: 0,
          uniqueness: 0,
          validity: 0,
          formula: '0.5 × Completeness + 0.3 × Uniqueness + 0.2 × Validity',
        },
        columns: [],
        cleaningDecisions: [],
        errorMessage: msg,
        createdAt: now,
        updatedAt: now,
      });
      res.status(400).json({ error: msg, state: buildStatePayload() });
    }
  }
);

app.post('/api/datasets/:id/commit', (req, res) => {
  const ds = getDatasetById(req.params.id);
  if (!ds) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  try {
    const cleaningDecisions = Array.isArray(req.body?.cleaningDecisions)
      ? (req.body.cleaningDecisions as CleaningDecision[])
      : ds.cleaningDecisions;
    const summary = commitDatasetRecords(ds.id, cleaningDecisions);
    res.json({ summary, state: buildStatePayload() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to commit dataset records',
    });
  }
});

app.post('/api/issues', (req, res) => {
  const { key, summary, description, components, reporter, quarter, actualOutcome, reworkDaysLost } =
    req.body ?? {};
  if (!summary || typeof summary !== 'string' || !summary.trim()) {
    res.status(400).json({ error: 'Issue summary is required.' });
    return;
  }
  const issueKey =
    typeof key === 'string' && key.trim()
      ? key.trim()
      : allocateCounter('issue', 'ISSUE');

  const newIssue: StoredIssue = {
    key: issueKey,
    datasetId: null,
    summary: summary.trim(),
    description: typeof description === 'string' ? description.trim() : '',
    components: Array.isArray(components) ? components.map(String) : [],
    reporter:
      typeof reporter === 'string' && reporter.trim()
        ? reporter.trim()
        : 'Workspace User',
    createdAt: new Date().toISOString().slice(0, 10),
    status: 'Open',
    quarter: typeof quarter === 'string' ? quarter : null,
    actualOutcome: typeof actualOutcome === 'string' ? actualOutcome : null,
    reworkDaysLost: typeof reworkDaysLost === 'number' ? reworkDaysLost : null,
    comments: [],
  };

  saveIssue(newIssue);
  const decisions = listDecisions();
  const flags = detectDriftForIssue(newIssue, decisions);
  if (flags.length > 0) {
    saveFlagsForIssue(newIssue.key, flags);
  }

  res.json({ issue: newIssue, flags, state: buildStatePayload() });
});

app.post('/api/issues/:key/comments', (req, res) => {
  const issueKey = req.params.key;
  const { author, body } = req.body ?? {};
  if (!body || typeof body !== 'string' || !body.trim()) {
    res.status(400).json({ error: 'Comment body is required.' });
    return;
  }
  const issues = listIssues();
  const target = issues.find((i) => i.key === issueKey);
  if (!target) {
    res.status(404).json({ error: `Issue ${issueKey} not found` });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const authorName =
    typeof author === 'string' && author.trim()
      ? author.trim()
      : 'Workspace User';
  const updatedIssue: StoredIssue = {
    ...target,
    comments: [
      ...target.comments,
      {
        id: `c-${Date.now()}`,
        author: authorName,
        body: body.trim(),
        createdAt: today,
      },
    ],
  };
  saveIssue(updatedIssue);

  const nextId = allocateCounter('decision', 'D');
  const parsed = parseDecisionBlocks(body.trim(), {
    nextId,
    sourceType: 'jira-comment',
    sourceLabel: `Issue ${issueKey} comment`,
    sourceLink: process.env.JIRA_BASE_URL
      ? `${process.env.JIRA_BASE_URL.replace(/\/$/, '')}/browse/${issueKey}`
      : `#issue-${issueKey}`,
    owner: authorName,
    date: today,
    components: target.components,
  });

  for (const d of parsed) {
    saveDecision(d);
  }

  res.json({
    issue: updatedIssue,
    createdDecisions: parsed,
    state: buildStatePayload(),
  });
});

app.post('/api/issues/:key/mark-decision', (req, res) => {
  const issueKey = req.params.key;
  const issues = listIssues();
  const issue = issues.find((i) => i.key === issueKey);
  if (!issue) {
    res.status(404).json({ error: `Issue ${issueKey} not found` });
    return;
  }
  const newId = allocateCounter('decision', 'D');
  const newDecision: StoredDecision = {
    id: newId,
    datasetId: issue.datasetId ?? null,
    title: issue.summary,
    text: `Decision: ${issue.summary}. ${issue.description}`,
    sourceQuote: issue.description || issue.summary,
    sourceType: 'jira-issue-action',
    sourceLabel: `Issue ${issue.key} (Marked as Decision)`,
    sourceLink: process.env.JIRA_BASE_URL
      ? `${process.env.JIRA_BASE_URL.replace(/\/$/, '')}/browse/${issue.key}`
      : `#issue-${issue.key}`,
    owner: issue.reporter,
    date: new Date().toISOString().slice(0, 10),
    status: 'active',
    components: issue.components,
    keywords: issue.summary
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4)
      .slice(0, 10),
    chosenApproach: issue.summary,
    forbiddenAlternatives: [],
  };
  saveDecision(newDecision);
  res.json({ decision: newDecision, state: buildStatePayload() });
});

app.post('/api/flags/:flagId/resolve', (req, res) => {
  const { flagId } = req.params;
  const { issueKey, action, note, decisionId, reason, newTitle, chosenApproach, author } =
    req.body ?? {};
  const flagsByIssue = listFlagsByIssue();
  const issueFlags = flagsByIssue[String(issueKey)] ?? [];
  const targetFlag = issueFlags.find((f) => f.id === flagId);

  if (!targetFlag) {
    res.status(404).json({ error: `Flag ${flagId} not found` });
    return;
  }

  if (action === 'amend') {
    const issues = listIssues();
    const issue = issues.find((i) => i.key === issueKey);
    if (issue) {
      saveIssue({ ...issue, status: 'Amended' });
    }
    saveFlagsForIssue(String(issueKey), [
      {
        ...targetFlag,
        status: 'resolved-amended',
        resolutionNote: typeof note === 'string' ? note : 'Ticket amended',
      },
    ]);
    res.json({ state: buildStatePayload() });
    return;
  }

  if (action === 'dismiss') {
    saveFlagsForIssue(String(issueKey), [
      {
        ...targetFlag,
        status: 'dismissed',
        resolutionNote: typeof note === 'string' ? note : 'Dismissed by engineer',
      },
    ]);
    res.json({ state: buildStatePayload() });
    return;
  }

  if (action === 'supersede') {
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      res.status(400).json({ error: 'A written reason is required to supersede a decision.' });
      return;
    }
    const newId = allocateCounter('decision', 'D');
    const decisions = listDecisions();
    const { decisions: updatedDecisions, created } = supersedeDecision(
      decisions,
      String(decisionId || targetFlag.decisionId),
      {
        newId,
        newTitle: String(newTitle || `Supersede ${targetFlag.decisionId}`),
        newText: `Decision: Adopt ${chosenApproach}. Reason: ${reason.trim()}`,
        chosenApproach: String(chosenApproach || reason.trim()),
        forbiddenAlternatives: [],
        reason: reason.trim(),
        author: String(author || 'Workspace User'),
        date: new Date().toISOString().slice(0, 10),
        sourceLink: process.env.JIRA_BASE_URL
          ? `${process.env.JIRA_BASE_URL.replace(/\/$/, '')}/browse/${issueKey}`
          : `#issue-${issueKey}`,
        sourceLabel: `Issue ${issueKey} (Supersession)`,
      }
    );

    for (const d of updatedDecisions) {
      saveDecision(d);
    }

    saveFlagsForIssue(String(issueKey), [
      {
        ...targetFlag,
        status: 'resolved-superseded',
        resolutionNote: `Superseded ${targetFlag.decisionId} -> ${created.id}: ${reason.trim()}`,
      },
    ]);

    res.json({ created, state: buildStatePayload() });
    return;
  }

  res.status(400).json({ error: `Unsupported resolution action: ${action}` });
});

app.post('/api/decisions/capture', (req, res) => {
  const { rawText, sourceType, sourceLabel, owner, components } = req.body ?? {};
  if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
    res.status(400).json({ error: 'rawText is required.' });
    return;
  }
  const nextId = allocateCounter('decision', 'D');
  const parsed = parseDecisionBlocks(rawText.trim(), {
    nextId,
    sourceType: sourceType === 'jira-comment' ? 'jira-comment' : 'confluence-page',
    sourceLabel: String(sourceLabel || 'Captured Decision Block'),
    sourceLink: '#captured-decision',
    owner: String(owner || 'Workspace User'),
    date: new Date().toISOString().slice(0, 10),
    components: Array.isArray(components) ? components.map(String) : [],
  });
  for (const d of parsed) {
    saveDecision(d);
  }
  res.json({ created: parsed, state: buildStatePayload() });
});

app.post('/api/rovo/trace', async (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    res.status(400).json({ error: 'Query is required.' });
    return;
  }

  const decisions = listDecisions();
  if (decisions.length === 0) {
    res.json({
      trace: {
        query,
        matchedTopic: query,
        chain: [],
        summary: 'NO REAL DATA AVAILABLE — PLEASE UPLOAD A DATASET.',
      },
      modelUsed: 'none',
      methodology: 'No decisions exist in the SQLite Decision Ledger.',
      groundedRecordCount: 0,
    });
    return;
  }

  const trace = traceDecisionLineage(query, decisions);
  let modelUsed = 'deterministic-lineage-engine';
  let summary = trace.summary;

  if (isGeminiConfigured() && trace.chain.length > 0) {
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      const contextPayload = trace.chain.map((n) => ({
        id: n.decision.id,
        relationship: n.relationship,
        status: n.decision.status,
        title: n.decision.title,
        text: n.decision.text,
        owner: n.decision.owner,
        date: n.decision.date,
        supersessionReason: n.decision.supersessionReason,
      }));
      const resp = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Answer the user's question strictly using ONLY these verified Decision Ledger records. Cite exact decision IDs, owners, and dates. Do not invent any facts.\n\nQuestion: ${query}\n\nRecords: ${JSON.stringify(contextPayload)}`,
      });
      if (resp.text && resp.text.trim()) {
        summary = resp.text.trim();
        modelUsed = 'gemini-2.5-flash (grounded on SQLite Decision Ledger)';
      }
    } catch {
      // Fall back to deterministic lineage summary without failing the request
      modelUsed = 'deterministic-lineage-engine (Gemini fallback)';
    }
  }

  res.json({
    trace: { ...trace, summary },
    modelUsed,
    methodology: 'Keyword + ID lineage traversal over SQLite decisions table',
    groundedRecordCount: trace.chain.length,
  });
});

app.post('/api/external/jira/sync', async (req, res) => {
  if (!isJiraConfigured()) {
    res.status(400).json({
      error:
        'Jira Cloud API credentials are not configured. Set JIRA_BASE_URL, JIRA_EMAIL, and JIRA_API_TOKEN in .env.',
      requiredEnv: ['JIRA_BASE_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN'],
    });
    return;
  }

  const baseUrl = process.env.JIRA_BASE_URL!.replace(/\/$/, '');
  const jql =
    typeof req.body?.jql === 'string' && req.body.jql.trim()
      ? req.body.jql.trim()
      : 'ORDER BY updated DESC';
  const auth = Buffer.from(
    `${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`
  ).toString('base64');

  try {
    const response = await fetch(
      `${baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=50&fields=summary,description,components,reporter,created,status`,
      {
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
        },
      }
    );

    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after') ?? '60';
      const msg = `Jira API rate limit exceeded (429). Retry after ${retryAfter}s.`;
      logExternalSync('jira-cloud', 'rate_limited', 0, msg);
      res.status(429).json({ error: msg, retryAfter });
      return;
    }

    if (!response.ok) {
      const text = await response.text();
      const msg = `Jira API returned ${response.status}: ${text.slice(0, 200)}`;
      logExternalSync('jira-cloud', 'error', 0, msg);
      res.status(response.status).json({ error: msg });
      return;
    }

    const data = (await response.json()) as {
      issues?: Array<{
        key: string;
        fields?: {
          summary?: string;
          description?: unknown;
          components?: Array<{ name?: string }>;
          reporter?: { displayName?: string };
          created?: string;
          status?: { name?: string };
        };
      }>;
    };

    const fetched = data.issues ?? [];
    const datasetId = `jira-sync-${Date.now()}`;
    const now = new Date().toISOString();
    upsertDataset({
      id: datasetId,
      name: `Jira Cloud Sync (${jql})`,
      originalFilename: 'jira-rest-api-v3',
      storedPath: baseUrl,
      format: 'jira-api',
      sizeBytes: 0,
      sourceType: 'jira-api',
      status: 'processed',
      recordCount: fetched.length,
      validCount: fetched.length,
      duplicateCount: 0,
      missingCellsCount: 0,
      qualityScore: 100,
      qualityBreakdown: {
        completeness: 100,
        uniqueness: 100,
        validity: 100,
        formula: '0.5 × Completeness + 0.3 × Uniqueness + 0.2 × Validity',
      },
      columns: [],
      cleaningDecisions: [],
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    });

    const decisions = listDecisions();
    for (const item of fetched) {
      const f = item.fields ?? {};
      const descText =
        typeof f.description === 'string'
          ? f.description
          : f.description
          ? JSON.stringify(f.description)
          : '';
      const issue: StoredIssue = {
        key: item.key,
        datasetId,
        summary: f.summary ?? item.key,
        description: descText,
        components: (f.components ?? []).map((c) => c.name ?? '').filter(Boolean),
        reporter: f.reporter?.displayName ?? 'Jira User',
        createdAt: (f.created ?? now).slice(0, 10),
        status:
          f.status?.name === 'In Progress' || f.status?.name === 'Done'
            ? (f.status.name as StoredIssue['status'])
            : 'Open',
        comments: [],
      };
      saveIssue(issue);
      const flags = detectDriftForIssue(issue, decisions);
      if (flags.length > 0) saveFlagsForIssue(issue.key, flags);
    }

    logExternalSync('jira-cloud', 'success', fetched.length);
    res.json({
      fetched: fetched.length,
      state: buildStatePayload(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to connect to Jira API';
    logExternalSync('jira-cloud', 'error', 0, msg);
    res.status(502).json({ error: msg });
  }
});

// Multer & global error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const msg = err instanceof Error ? err.message : 'Internal server error';
  res.status(400).json({ error: msg });
});

// Serve built frontend in production
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.API_PORT || process.env.PORT || 3005);
app.listen(PORT, () => {
  console.log(`Decision Drift API server listening on http://localhost:${PORT}`);
});
