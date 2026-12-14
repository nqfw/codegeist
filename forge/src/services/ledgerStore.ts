import { storage } from '@forge/api';
import { ConflictFlag, Decision } from '../domain/types.js';

const DECISIONS_KEY = 'decision_ledger_v1';
const FLAGS_PREFIX = 'issue_flags_v1:';
const COUNTER_KEY = 'decision_counter_v1';

export async function getDecisions(): Promise<Decision[]> {
  const stored = (await storage.get(DECISIONS_KEY)) as Decision[] | undefined;
  return Array.isArray(stored) ? stored : [];
}

export async function saveDecisions(decisions: Decision[]): Promise<void> {
  await storage.set(DECISIONS_KEY, decisions);
}

export async function allocateDecisionId(): Promise<string> {
  const current = ((await storage.get(COUNTER_KEY)) as number | undefined) ?? 18;
  const next = current + 1;
  await storage.set(COUNTER_KEY, next);
  return `D-${next}`;
}

export async function getIssueFlags(issueKey: string): Promise<ConflictFlag[]> {
  const stored = (await storage.get(`${FLAGS_PREFIX}${issueKey}`)) as
    | ConflictFlag[]
    | undefined;
  return Array.isArray(stored) ? stored : [];
}

export async function saveIssueFlags(
  issueKey: string,
  flags: ConflictFlag[]
): Promise<void> {
  await storage.set(`${FLAGS_PREFIX}${issueKey}`, flags);
}
