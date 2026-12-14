import { parseDecisionBlocks } from '../domain/driftEngine.js';
import {
  allocateDecisionId,
  getDecisions,
  saveDecisions,
} from '../services/ledgerStore.js';
import { syncDecisionToTeamworkGraph } from '../services/teamworkGraph.js';

interface JiraCommentEvent {
  issue?: {
    key?: string;
    fields?: {
      components?: Array<{ name?: string }>;
    };
  };
  comment?: {
    id?: string;
    body?: string | { content?: unknown[] };
    author?: {
      displayName?: string;
    };
    created?: string;
  };
}

function extractBodyText(body: unknown): string {
  if (typeof body === 'string') return body;
  if (!body || typeof body !== 'object') return '';
  const texts: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const n = node as { text?: unknown; content?: unknown[] };
    if (typeof n.text === 'string') texts.push(n.text);
    if (Array.isArray(n.content)) n.content.forEach(walk);
  };
  walk(body);
  return texts.join('\n');
}

export async function run(event: JiraCommentEvent): Promise<void> {
  const issueKey = event.issue?.key;
  const commentText = extractBodyText(event.comment?.body);
  if (!issueKey || !commentText) return;

  const nextId = await allocateDecisionId();
  const components = (event.issue?.fields?.components ?? [])
    .map((c) => c.name ?? '')
    .filter(Boolean);

  const parsed = parseDecisionBlocks(commentText, {
    nextId,
    sourceType: 'jira-comment',
    sourceLabel: `Jira ${issueKey} comment`,
    sourceLink: `/browse/${issueKey}?focusedCommentId=${event.comment?.id ?? ''}`,
    owner: event.comment?.author?.displayName ?? 'Workspace Member',
    date: (event.comment?.created ?? new Date().toISOString()).slice(0, 10),
    components,
  });

  if (parsed.length === 0) return;

  const existing = await getDecisions();
  await saveDecisions([...parsed, ...existing]);

  for (const decision of parsed) {
    await syncDecisionToTeamworkGraph(decision, `jira:issue:${issueKey}`);
  }
}
