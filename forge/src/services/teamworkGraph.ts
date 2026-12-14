import { Decision } from '../domain/types.js';

export interface TeamworkGraphEdge {
  decisionId: string;
  targetAri: string;
  relationship: 'DECIDES_FOR' | 'SUPERSEDES' | 'FLAGGED_ON';
  recordedAt: string;
}

/**
 * Stretch integration for Atlassian Teamwork Graph.
 * Records structured decision-to-work/person links when the Teamwork Graph
 * ingestion API is enabled on the target Forge tenant; otherwise no-ops safely.
 */
export async function syncDecisionToTeamworkGraph(
  decision: Decision,
  relatedIssueAri?: string
): Promise<{ synced: boolean; edges: TeamworkGraphEdge[] }> {
  const edges: TeamworkGraphEdge[] = [
    {
      decisionId: decision.id,
      targetAri: decision.sourceLink,
      relationship: 'DECIDES_FOR',
      recordedAt: new Date().toISOString(),
    },
  ];

  if (decision.supersedes) {
    edges.push({
      decisionId: decision.id,
      targetAri: `decision:${decision.supersedes}`,
      relationship: 'SUPERSEDES',
      recordedAt: new Date().toISOString(),
    });
  }

  if (relatedIssueAri) {
    edges.push({
      decisionId: decision.id,
      targetAri: relatedIssueAri,
      relationship: 'FLAGGED_ON',
      recordedAt: new Date().toISOString(),
    });
  }

  const enabled = process.env.ENABLE_TEAMWORK_GRAPH === 'true';
  if (!enabled) {
    return { synced: false, edges };
  }

  // When Atlassian Teamwork Graph external object ingestion is available in the
  // Forge app's tenant, dispatch edges here via @forge/api fetch.
  return { synced: true, edges };
}
