import { Decision, JiraIssue } from '../domain/driftEngine';

export const SEEDED_DECISIONS: Decision[] = [
  {
    id: 'D-14',
    title: 'Use PostgreSQL + pgvector for semantic search; no standalone vector DB',
    text: 'Decision: Standardize all semantic embeddings and RAG indexing on PostgreSQL + pgvector. Do not introduce a standalone vector database (Pinecone, Qdrant, Weaviate, or Milvus) due to SOC2 data-residency boundaries and operational overhead.',
    sourceQuote:
      'Standardize all semantic embeddings and RAG indexing on PostgreSQL + pgvector. Do not introduce a standalone vector database (Pinecone, Qdrant, Weaviate, or Milvus) due to SOC2 data-residency boundaries.',
    sourceType: 'confluence-page',
    sourceLabel: 'Confluence: ADR-014 Vector Storage Architecture',
    sourceLink: 'https://your-site.atlassian.net/wiki/spaces/ENG/pages/1048576/ADR-014',
    owner: 'Maya Lin',
    ownerRole: 'Former Staff Engineer (departed 2 months ago)',
    date: '2026-08-12',
    status: 'active',
    components: ['ai-search', 'platform-db', 'rag'],
    keywords: [
      'pgvector',
      'vector',
      'embedding',
      'embeddings',
      'semantic',
      'pinecone',
      'qdrant',
      'weaviate',
      'milvus',
      'rag',
    ],
    chosenApproach: 'PostgreSQL + pgvector',
    forbiddenAlternatives: [
      'pinecone',
      'qdrant',
      'weaviate',
      'milvus',
      'standalone vector db',
      'standalone vector database',
    ],
    isSeeded: true,
  },
  {
    id: 'D-11',
    title: 'Use AWS SQS/SNS for async domain events; do not deploy Kafka',
    text: 'Decision: All asynchronous service-to-service events must use managed AWS SQS + SNS. Do not deploy or self-host Apache Kafka or Redpanda without SRE sign-off.',
    sourceQuote:
      'All asynchronous service-to-service events must use managed AWS SQS + SNS. Do not deploy or self-host Apache Kafka or Redpanda.',
    sourceType: 'jira-comment',
    sourceLabel: 'Jira ENG-289 comment thread',
    sourceLink: 'https://your-site.atlassian.net/browse/ENG-289?focusedCommentId=4412',
    owner: 'Devon Patel',
    ownerRole: 'Principal Platform Architect',
    date: '2026-07-19',
    status: 'active',
    components: ['messaging', 'infra', 'billing'],
    keywords: ['sqs', 'sns', 'kafka', 'redpanda', 'queue', 'event', 'broker'],
    chosenApproach: 'AWS SQS + SNS',
    forbiddenAlternatives: ['kafka', 'apache kafka', 'redpanda'],
    isSeeded: true,
  },
  {
    id: 'D-09',
    title: 'Store auth session tokens in httpOnly cookies only; never localStorage',
    text: 'Decision: Web authentication tokens must be stored exclusively in httpOnly, SameSite=Lax cookies. Never store JWTs or refresh tokens in localStorage or sessionStorage.',
    sourceQuote:
      'Web authentication tokens must be stored exclusively in httpOnly, SameSite=Lax cookies. Never store JWTs or refresh tokens in localStorage or sessionStorage.',
    sourceType: 'confluence-page',
    sourceLabel: 'Confluence: Security Baseline — Session Handling',
    sourceLink: 'https://your-site.atlassian.net/wiki/spaces/SEC/pages/992104/Session-Handling',
    owner: 'Elena Rostova',
    ownerRole: 'Head of Security Engineering',
    date: '2026-06-28',
    status: 'active',
    components: ['auth', 'web-app', 'security'],
    keywords: ['auth', 'jwt', 'token', 'cookie', 'httponly', 'localstorage', 'sessionstorage'],
    chosenApproach: 'httpOnly SameSite=Lax cookies',
    forbiddenAlternatives: ['localstorage', 'sessionstorage'],
    isSeeded: true,
  },
  {
    id: 'D-04',
    title: 'Use REST + OpenAPI for public partner endpoints',
    text: 'Decision: Expose public partner integrations over versioned REST + OpenAPI 3.1 rather than GraphQL.',
    sourceQuote:
      'Expose public partner integrations over versioned REST + OpenAPI 3.1 rather than GraphQL.',
    sourceType: 'jira-issue-action',
    sourceLabel: 'Jira ENG-112 (Marked as Decision)',
    sourceLink: 'https://your-site.atlassian.net/browse/ENG-112',
    owner: 'Marcus Vance',
    ownerRole: 'API Guild Lead',
    date: '2026-05-04',
    status: 'active',
    components: ['public-api', 'partners'],
    keywords: ['rest', 'openapi', 'graphql', 'partner', 'endpoint'],
    chosenApproach: 'REST + OpenAPI 3.1',
    forbiddenAlternatives: ['graphql'],
    isSeeded: true,
  },
];

export const SEEDED_ISSUES: JiraIssue[] = [
  {
    key: 'ENG-412',
    summary: 'Add hybrid BM25 + pgvector reranking for Help Center search',
    description:
      'Implement reciprocal rank fusion combining PostgreSQL full-text search with our existing pgvector cosine similarity index.',
    components: ['ai-search', 'rag'],
    reporter: 'Priya Nair',
    createdAt: '2026-12-10',
    status: 'In Progress',
    comments: [
      {
        id: 'c-101',
        author: 'Priya Nair',
        body: 'Keeping everything inside the primary RDS Postgres instance per D-14.',
        createdAt: '2026-12-10',
      },
    ],
    isSeeded: true,
  },
  {
    key: 'ENG-418',
    summary: 'Emit invoice.paid webhook retries via SQS dead-letter queue',
    description:
      'Route failed partner webhook deliveries to an AWS SQS DLQ with exponential backoff.',
    components: ['messaging', 'billing'],
    reporter: 'Lucas Meyer',
    createdAt: '2026-12-12',
    status: 'Open',
    comments: [],
    isSeeded: true,
  },
];

export const DEMO_CONFLICT_PRESET = {
  key: 'ENG-429',
  summary: 'Provision Pinecone cluster for Q4 semantic search embeddings',
  description:
    'To support 10M+ support articles, let us introduce Pinecone as our standalone vector database for semantic embeddings and RAG retrieval.',
  components: ['ai-search', 'rag'],
  reporter: 'Jordan Kim',
};

export interface ReplayTicket {
  key: string;
  quarter: string;
  summary: string;
  description: string;
  components: string[];
  actualOutcome: string;
  reworkDaysLost: number;
}

export const SEEDED_Q3_REPLAY_TICKETS: ReplayTicket[] = [
  {
    key: 'ENG-304',
    quarter: 'Q3 2026',
    summary: 'Cache SSO JWT refresh token in localStorage for instant tab restore',
    description:
      'Store the refreshed JWT token in localStorage so users do not re-fetch on new browser tabs.',
    components: ['auth', 'web-app'],
    actualOutcome:
      'Merged, then reverted 6 days later during security review for violating D-09.',
    reworkDaysLost: 4,
  },
  {
    key: 'ENG-339',
    quarter: 'Q3 2026',
    summary: 'Stand up Kafka cluster for billing usage metering',
    description:
      'Deploy Apache Kafka brokers in EKS to stream metering events between usage-collector and billing-core.',
    components: ['messaging', 'billing'],
    actualOutcome:
      '2 weeks of Terraform & helm work scrapped after SRE cited D-11 (AWS SQS/SNS mandate).',
    reworkDaysLost: 7,
  },
  {
    key: 'ENG-371',
    quarter: 'Q3 2026',
    summary: 'Evaluate Qdrant sidecar for customer ticket embeddings',
    description:
      'Add Qdrant container to staging and write a dual-write sync job for semantic ticket search.',
    components: ['ai-search', 'rag'],
    actualOutcome:
      'Blocked in SOC2 pre-audit because D-14 requires PostgreSQL + pgvector only.',
    reworkDaysLost: 3,
  },
];
