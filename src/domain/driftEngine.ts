export type DecisionStatus = 'active' | 'superseded';

export type DecisionSourceType =
  | 'jira-comment'
  | 'confluence-page'
  | 'jira-issue-action';

export interface Decision {
  id: string;
  title: string;
  text: string;
  sourceQuote: string;
  sourceType: DecisionSourceType;
  sourceLabel: string;
  sourceLink: string;
  owner: string;
  ownerRole?: string;
  date: string;
  status: DecisionStatus;
  components: string[];
  keywords: string[];
  chosenApproach: string;
  forbiddenAlternatives: string[];
  supersedes?: string;
  supersededBy?: string;
  supersessionReason?: string;
  supersededByAuthor?: string;
  supersededDate?: string;
  isSeeded?: boolean;
}

export type ConflictStatus =
  | 'open'
  | 'resolved-amended'
  | 'resolved-superseded'
  | 'dismissed';

export interface ConflictFlag {
  id: string;
  issueKey: string;
  decisionId: string;
  decisionTitle: string;
  sourceQuote: string;
  sourceLink: string;
  author: string;
  date: string;
  ticketEvidence: string;
  rationale: string;
  status: ConflictStatus;
  detectedAt: string;
  resolutionNote?: string;
}

export interface JiraComment {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface JiraIssue {
  key: string;
  summary: string;
  description: string;
  components: string[];
  reporter: string;
  createdAt: string;
  status: 'Open' | 'In Progress' | 'Amended' | 'Done';
  comments: JiraComment[];
  isSeeded?: boolean;
}

export interface LineageNode {
  decision: Decision;
  relationship: 'origin' | 'superseded-by';
}

export interface LineageTrace {
  query: string;
  matchedTopic: string;
  chain: LineageNode[];
  summary: string;
}

const CONTRADICTION_VERBS = [
  'use',
  'adopt',
  'introduce',
  'migrate',
  'switch',
  'replace',
  'provision',
  'deploy',
  'store',
  'add',
  'integrate',
  'move to',
  'spin up',
  'stand up',
  'enable',
];

const NEGATION_OF_CHOSEN = [
  'replace',
  'remove',
  'drop',
  'migrate away from',
  'move off',
  'instead of',
  'deprecate',
  'stop using',
  'rip out',
  'swap out',
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function extractSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseDecisionBlocks(
  rawText: string,
  meta: {
    nextId: string;
    sourceType: DecisionSourceType;
    sourceLabel: string;
    sourceLink: string;
    owner: string;
    ownerRole?: string;
    date: string;
    components?: string[];
  }
): Decision[] {
  const lines = rawText.split('\n');
  const blocks: string[] = [];
  let current: string[] | null = null;

  for (const line of lines) {
    const match = line.match(/^\s*(?:[-*]\s*)?Decision:\s*(.+)$/i);
    if (match) {
      if (current) blocks.push(current.join(' ').trim());
      current = [match[1].trim()];
    } else if (current) {
      if (
        line.trim() === '' ||
        /^(?:Context|Rationale|Status|Owner):/i.test(line.trim())
      ) {
        blocks.push(current.join(' ').trim());
        current = null;
      } else {
        current.push(line.trim());
      }
    }
  }
  if (current) blocks.push(current.join(' ').trim());

  return blocks.map((block, idx) => {
    const id = idx === 0 ? meta.nextId : `${meta.nextId}-${idx + 1}`;
    const keywords = Array.from(
      new Set(
        normalize(block)
          .replace(/[^a-z0-9\s-]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 4)
      )
    ).slice(0, 12);

    const forbidden: string[] = [];
    const avoidMatch = block.match(
      /(?:do not|never|avoid|instead of|not)\s+(?:use|introduce|adopt|store in|deploy)?\s*([^.;]+)/i
    );
    if (avoidMatch?.[1]) {
      avoidMatch[1]
        .split(/,|or|\//)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 3)
        .forEach((s) => forbidden.push(s));
    }

    return {
      id,
      title: block.length > 72 ? `${block.slice(0, 69)}...` : block,
      text: block,
      sourceQuote: block,
      sourceType: meta.sourceType,
      sourceLabel: meta.sourceLabel,
      sourceLink: meta.sourceLink,
      owner: meta.owner,
      ownerRole: meta.ownerRole,
      date: meta.date,
      status: 'active',
      components: meta.components ?? [],
      keywords,
      chosenApproach: block.split(/[.;]/)[0]?.trim() ?? block,
      forbiddenAlternatives: forbidden,
    };
  });
}

export function detectDriftForIssue(
  issue: Pick<JiraIssue, 'key' | 'summary' | 'description' | 'components'>,
  decisions: Decision[]
): ConflictFlag[] {
  const activeDecisions = decisions.filter((d) => d.status === 'active');
  const fullText = `${issue.summary}\n${issue.description}`;
  const normFull = normalize(fullText);
  const sentences = extractSentences(fullText);
  const flags: ConflictFlag[] = [];

  for (const decision of activeDecisions) {
    const componentMatch =
      decision.components.length === 0 ||
      issue.components.some((c) =>
        decision.components.map((dc) => dc.toLowerCase()).includes(c.toLowerCase())
      );

    const keywordHits = decision.keywords.filter((kw) =>
      normFull.includes(kw.toLowerCase())
    );

    if (!componentMatch && keywordHits.length < 2) {
      continue;
    }

    let matchedEvidence: string | null = null;
    let rationale: string | null = null;

    for (const alt of decision.forbiddenAlternatives) {
      const normAlt = normalize(alt);
      if (!normAlt || !normFull.includes(normAlt)) continue;

      const matchingSentence = sentences.find((s) => {
        const ns = normalize(s);
        if (!ns.includes(normAlt)) return false;
        const isNegatedInTicket = /\b(do not|don't|never|avoid|without)\b/.test(ns);
        const proposesAlt = CONTRADICTION_VERBS.some((v) => ns.includes(v));
        return !isNegatedInTicket && (proposesAlt || ns.includes(normAlt));
      });

      if (matchingSentence) {
        matchedEvidence = matchingSentence;
        rationale = `Ticket proposes "${alt}", which ${decision.id} explicitly ruled out in favor of "${decision.chosenApproach}".`;
        break;
      }
    }

    if (!matchedEvidence && decision.chosenApproach) {
      const chosenTokens = normalize(decision.chosenApproach)
        .split(/\s+/)
        .filter((t) => t.length >= 4);

      for (const sentence of sentences) {
        const ns = normalize(sentence);
        const mentionsChosen = chosenTokens.some((tok) => ns.includes(tok));
        const hasNegationVerb = NEGATION_OF_CHOSEN.some((v) => ns.includes(v));
        if (mentionsChosen && hasNegationVerb) {
          matchedEvidence = sentence;
          rationale = `Ticket proposes replacing or migrating away from "${decision.chosenApproach}" established in ${decision.id}.`;
          break;
        }
      }
    }

    if (matchedEvidence && rationale) {
      flags.push({
        id: `FLAG-${issue.key}-${decision.id}`,
        issueKey: issue.key,
        decisionId: decision.id,
        decisionTitle: decision.title,
        sourceQuote: decision.sourceQuote,
        sourceLink: decision.sourceLink,
        author: decision.owner,
        date: decision.date,
        ticketEvidence: matchedEvidence,
        rationale,
        status: 'open',
        detectedAt: new Date().toISOString(),
      });
    }
  }

  return flags;
}

export function supersedeDecision(
  decisions: Decision[],
  targetId: string,
  input: {
    newId: string;
    newTitle: string;
    newText: string;
    chosenApproach: string;
    forbiddenAlternatives: string[];
    reason: string;
    author: string;
    date: string;
    sourceLink: string;
    sourceLabel: string;
  }
): { decisions: Decision[]; created: Decision } {
  const target = decisions.find((d) => d.id === targetId);
  if (!target) {
    throw new Error(`Decision ${targetId} not found`);
  }

  const created: Decision = {
    id: input.newId,
    title: input.newTitle,
    text: input.newText,
    sourceQuote: input.newText,
    sourceType: 'jira-issue-action',
    sourceLabel: input.sourceLabel,
    sourceLink: input.sourceLink,
    owner: input.author,
    ownerRole: 'Engineering Lead',
    date: input.date,
    status: 'active',
    components: target.components,
    keywords: Array.from(
      new Set([
        ...target.keywords,
        ...normalize(input.newTitle)
          .split(/\s+/)
          .filter((w) => w.length >= 4),
      ])
    ),
    chosenApproach: input.chosenApproach,
    forbiddenAlternatives: input.forbiddenAlternatives,
    supersedes: target.id,
    supersessionReason: input.reason,
  };

  const updated = decisions.map((d) =>
    d.id === targetId
      ? {
          ...d,
          status: 'superseded' as const,
          supersededBy: created.id,
          supersessionReason: input.reason,
          supersededByAuthor: input.author,
          supersededDate: input.date,
        }
      : d
  );

  return { decisions: [created, ...updated], created };
}

export function traceDecisionLineage(
  query: string,
  decisions: Decision[]
): LineageTrace {
  const nq = normalize(query);
  const byId = new Map(decisions.map((d) => [d.id, d]));

  const scored = decisions
    .map((d) => {
      let score = 0;
      if (nq.includes(d.id.toLowerCase())) score += 100;
      if (
        normalize(d.chosenApproach).includes(nq) ||
        nq.includes(normalize(d.chosenApproach))
      ) {
        score += 40;
      }
      for (const kw of d.keywords) {
        if (nq.includes(kw.toLowerCase())) score += 15;
      }
      for (const alt of d.forbiddenAlternatives) {
        if (nq.includes(alt.toLowerCase())) score += 20;
      }
      if (normalize(d.text).includes(nq)) score += 25;
      return { decision: d, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      query,
      matchedTopic: query,
      chain: [],
      summary: `No recorded decisions in the Decision Ledger matched "${query}".`,
    };
  }

  let root = scored[0].decision;
  const visited = new Set<string>([root.id]);
  while (
    root.supersedes &&
    byId.has(root.supersedes) &&
    !visited.has(root.supersedes)
  ) {
    root = byId.get(root.supersedes)!;
    visited.add(root.id);
  }

  const chain: LineageNode[] = [{ decision: root, relationship: 'origin' }];
  let cursor: Decision | undefined = root;
  const forwardVisited = new Set<string>([root.id]);
  while (
    cursor?.supersededBy &&
    byId.has(cursor.supersededBy) &&
    !forwardVisited.has(cursor.supersededBy)
  ) {
    const next: Decision = byId.get(cursor.supersededBy)!;
    chain.push({ decision: next, relationship: 'superseded-by' });
    forwardVisited.add(next.id);
    cursor = next;
  }

  const latest = chain[chain.length - 1].decision;
  const summary =
    chain.length === 1
      ? `${root.id} (${root.date}, ${root.owner}) established: "${root.text}". Status: ${root.status}.`
      : `Originally decided in ${root.id} (${root.date}, ${root.owner}): "${root.chosenApproach}". Later superseded by ${latest.id} (${latest.date}, ${latest.owner}) because: ${latest.supersessionReason ?? 'updated requirements'}.`;

  return {
    query,
    matchedTopic: latest.chosenApproach,
    chain,
    summary,
  };
}
