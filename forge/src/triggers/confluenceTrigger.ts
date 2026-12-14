import { parseDecisionBlocks } from '../domain/driftEngine.js';
import {
  allocateDecisionId,
  getDecisions,
  saveDecisions,
} from '../services/ledgerStore.js';
import { syncDecisionToTeamworkGraph } from '../services/teamworkGraph.js';

interface ConfluencePageEvent {
  content?: {
    id?: string;
    title?: string;
    body?: {
      storage?: { value?: string };
    };
    _links?: {
      webui?: string;
    };
    version?: {
      by?: { displayName?: string };
      when?: string;
    };
  };
}

function stripHtml(html: string): string {
  return html
    .replace(/<\/(?:p|li|h[1-6]|div|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export async function run(event: ConfluencePageEvent): Promise<void> {
  const pageId = event.content?.id;
  const html = event.content?.body?.storage?.value ?? '';
  if (!pageId || !html) return;

  const plainText = stripHtml(html);
  const nextId = await allocateDecisionId();

  const parsed = parseDecisionBlocks(plainText, {
    nextId,
    sourceType: 'confluence-page',
    sourceLabel: `Confluence: ${event.content?.title ?? pageId}`,
    sourceLink: event.content?._links?.webui ?? `/wiki/pages/${pageId}`,
    owner: event.content?.version?.by?.displayName ?? 'Confluence Author',
    date: (event.content?.version?.when ?? new Date().toISOString()).slice(0, 10),
  });

  if (parsed.length === 0) return;

  const existing = await getDecisions();
  await saveDecisions([...parsed, ...existing]);

  for (const decision of parsed) {
    await syncDecisionToTeamworkGraph(decision, `confluence:page:${pageId}`);
  }
}
