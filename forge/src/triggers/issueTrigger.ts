import { detectDriftForIssue } from '../domain/driftEngine.js';
import {
  getDecisions,
  getIssueFlags,
  saveIssueFlags,
} from '../services/ledgerStore.js';

interface JiraIssueEvent {
  issue?: {
    key?: string;
    fields?: {
      summary?: string;
      description?: unknown;
      components?: Array<{ name?: string }>;
    };
  };
}

function extractPlainDescription(description: unknown): string {
  if (typeof description === 'string') return description;
  if (!description || typeof description !== 'object') return '';
  // Flatten Atlassian Document Format (ADF) text nodes
  const texts: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const n = node as { text?: unknown; content?: unknown[] };
    if (typeof n.text === 'string') texts.push(n.text);
    if (Array.isArray(n.content)) n.content.forEach(walk);
  };
  walk(description);
  return texts.join(' ');
}

export async function run(event: JiraIssueEvent): Promise<void> {
  const issueKey = event.issue?.key;
  if (!issueKey) return;

  const summary = event.issue?.fields?.summary ?? '';
  const description = extractPlainDescription(event.issue?.fields?.description);
  const components = (event.issue?.fields?.components ?? [])
    .map((c) => c.name ?? '')
    .filter(Boolean);

  const decisions = await getDecisions();
  const detected = detectDriftForIssue(
    { key: issueKey, summary, description, components },
    decisions
  );

  // Preserve previously dismissed/resolved flags so we never re-nag the user
  const existing = await getIssueFlags(issueKey);
  const existingById = new Map(existing.map((f) => [f.id, f]));

  const merged = detected.map((flag) => {
    const prev = existingById.get(flag.id);
    if (prev && prev.status !== 'open') return prev;
    return flag;
  });

  await saveIssueFlags(issueKey, merged);
}
