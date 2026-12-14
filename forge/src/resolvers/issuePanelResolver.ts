import Resolver from '@forge/resolver';
import {
  detectDriftForIssue,
  supersedeDecision,
} from '../domain/driftEngine.js';
import { Decision } from '../domain/types.js';
import {
  allocateDecisionId,
  getDecisions,
  getIssueFlags,
  saveDecisions,
  saveIssueFlags,
} from '../services/ledgerStore.js';
import { syncDecisionToTeamworkGraph } from '../services/teamworkGraph.js';

const resolver = new Resolver();

type ResolverRequest = { payload?: Record<string, unknown> };

resolver.define('getIssueDrift', async ({ payload }: ResolverRequest) => {
  const issueKey = String(payload?.issueKey ?? '');
  if (!issueKey) return { flags: [], decisions: [] };
  const [flags, decisions] = await Promise.all([
    getIssueFlags(issueKey),
    getDecisions(),
  ]);
  return { flags, decisions };
});

resolver.define('evaluateIssue', async ({ payload }: ResolverRequest) => {
  const issueKey = String(payload?.issueKey ?? '');
  const summary = String(payload?.summary ?? '');
  const description = String(payload?.description ?? '');
  const components = Array.isArray(payload?.components)
    ? payload.components.map(String)
    : [];

  const decisions = await getDecisions();
  const flags = detectDriftForIssue(
    { key: issueKey, summary, description, components },
    decisions
  );
  await saveIssueFlags(issueKey, flags);
  return { flags };
});

resolver.define('resolveConflict', async ({ payload }: ResolverRequest) => {
  const issueKey = String(payload?.issueKey ?? '');
  const flagId = String(payload?.flagId ?? '');
  const action = String(payload?.action ?? '') as
    | 'amend'
    | 'supersede'
    | 'dismiss';

  const flags = await getIssueFlags(issueKey);
  const targetFlag = flags.find((f) => f.id === flagId);
  if (!targetFlag) {
    throw new Error(`Conflict flag ${flagId} not found on ${issueKey}`);
  }

  if (action === 'amend' || action === 'dismiss') {
    const nextStatus = action === 'amend' ? 'resolved-amended' : 'dismissed';
    const updatedFlags = flags.map((f) =>
      f.id === flagId
        ? {
            ...f,
            status: nextStatus as typeof f.status,
            resolutionNote: String(payload?.note ?? ''),
          }
        : f
    );
    await saveIssueFlags(issueKey, updatedFlags);
    return { flags: updatedFlags };
  }

  if (action === 'supersede') {
    const reason = String(payload?.reason ?? '').trim();
    if (!reason) {
      throw new Error('A written reason is required to supersede a decision.');
    }
    const newId = await allocateDecisionId();
    const decisions = await getDecisions();
    const { decisions: nextDecisions, created } = supersedeDecision(
      decisions,
      targetFlag.decisionId,
      {
        newId,
        newTitle: String(payload?.newTitle ?? `Supersede ${targetFlag.decisionId} via ${issueKey}`),
        newText: String(payload?.newText ?? reason),
        chosenApproach: String(payload?.chosenApproach ?? reason),
        forbiddenAlternatives: [],
        reason,
        author: String(payload?.author ?? 'Workspace Engineer'),
        date: new Date().toISOString().slice(0, 10),
        sourceLink: `/browse/${issueKey}`,
        sourceLabel: `Jira ${issueKey} (Supersession)`,
      }
    );

    await saveDecisions(nextDecisions);
    await syncDecisionToTeamworkGraph(created, `jira:issue:${issueKey}`);

    const updatedFlags = flags.map((f) =>
      f.id === flagId
        ? {
            ...f,
            status: 'resolved-superseded' as const,
            resolutionNote: `Superseded ${targetFlag.decisionId} -> ${created.id}: ${reason}`,
          }
        : f
    );
    await saveIssueFlags(issueKey, updatedFlags);
    return { flags: updatedFlags, decisions: nextDecisions, created };
  }

  throw new Error(`Unsupported resolution action: ${action}`);
});

resolver.define('markAsDecision', async ({ payload }: ResolverRequest) => {
  const newId = await allocateDecisionId();
  const decision: Decision = {
    id: newId,
    title: String(payload?.title ?? 'Untitled Decision'),
    text: String(payload?.text ?? ''),
    sourceQuote: String(payload?.text ?? ''),
    sourceType: 'jira-issue-action',
    sourceLabel: String(payload?.sourceLabel ?? 'Jira Issue Action'),
    sourceLink: String(payload?.sourceLink ?? '/browse/ENG-1'),
    owner: String(payload?.owner ?? 'Workspace Engineer'),
    date: new Date().toISOString().slice(0, 10),
    status: 'active',
    components: Array.isArray(payload?.components)
      ? payload.components.map(String)
      : [],
    keywords: Array.isArray(payload?.keywords) ? payload.keywords.map(String) : [],
    chosenApproach: String(payload?.chosenApproach ?? payload?.title ?? ''),
    forbiddenAlternatives: Array.isArray(payload?.forbiddenAlternatives)
      ? payload.forbiddenAlternatives.map(String)
      : [],
  };

  const existing = await getDecisions();
  const updated = [decision, ...existing];
  await saveDecisions(updated);
  await syncDecisionToTeamworkGraph(decision);

  return { decision, decisions: updated };
});

export const handler = resolver.getDefinitions();
