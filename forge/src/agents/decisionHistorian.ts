import { traceDecisionLineage } from '../domain/driftEngine.js';
import { getDecisions } from '../services/ledgerStore.js';

export async function traceLineage(payload: { query?: string }) {
  const query = payload.query?.trim() ?? '';
  if (!query) {
    return {
      error: 'Please provide a topic, technology, or decision ID (e.g., pgvector or D-14).',
    };
  }

  const decisions = await getDecisions();
  const trace = traceDecisionLineage(query, decisions);

  return {
    query: trace.query,
    matchedTopic: trace.matchedTopic,
    summary: trace.summary,
    lineage: trace.chain.map((node) => ({
      id: node.decision.id,
      relationship: node.relationship,
      status: node.decision.status,
      title: node.decision.title,
      text: node.decision.text,
      owner: node.decision.owner,
      date: node.decision.date,
      sourceLabel: node.decision.sourceLabel,
      sourceLink: node.decision.sourceLink,
      supersessionReason: node.decision.supersessionReason ?? null,
    })),
  };
}

export async function searchDecisions(payload: {
  status?: string;
  component?: string;
}) {
  const decisions = await getDecisions();
  const statusFilter = payload.status?.toLowerCase();
  const componentFilter = payload.component?.toLowerCase();

  const filtered = decisions.filter((d) => {
    if (statusFilter && statusFilter !== 'all' && d.status !== statusFilter) {
      return false;
    }
    if (componentFilter) {
      const inComponents = d.components.some((c) =>
        c.toLowerCase().includes(componentFilter)
      );
      const inKeywords = d.keywords.some((k) =>
        k.toLowerCase().includes(componentFilter)
      );
      const inText = d.text.toLowerCase().includes(componentFilter);
      return inComponents || inKeywords || inText;
    }
    return true;
  });

  return {
    count: filtered.length,
    decisions: filtered.map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      owner: d.owner,
      date: d.date,
      sourceLink: d.sourceLink,
      supersededBy: d.supersededBy ?? null,
    })),
  };
}
