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
  date: string; // ISO date YYYY-MM-DD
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

export interface JiraIssue {
  key: string;
  summary: string;
  description: string;
  components: string[];
  reporter: string;
  createdAt: string;
  status: 'Open' | 'In Progress' | 'Amended' | 'Done';
  comments: JiraComment[];
}

export interface JiraComment {
  id: string;
  author: string;
  body: string;
  createdAt: string;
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
