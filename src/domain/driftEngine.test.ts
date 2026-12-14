import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDriftForIssue,
  parseDecisionBlocks,
  supersedeDecision,
  traceDecisionLineage,
} from './driftEngine.ts';
import {
  DEMO_CONFLICT_PRESET,
  SEEDED_DECISIONS,
  SEEDED_ISSUES,
  SEEDED_Q3_REPLAY_TICKETS,
} from '../data/seededDataset.ts';

test('parseDecisionBlocks extracts explicit Decision: blocks only', () => {
  const parsed = parseDecisionBlocks(
    'We discussed options.\nDecision: Use PostgreSQL + pgvector; do not use Pinecone.\nRationale: SOC2.',
    {
      nextId: 'D-20',
      sourceType: 'jira-comment',
      sourceLabel: 'Jira ENG-100 comment',
      sourceLink: 'https://example.atlassian.net/browse/ENG-100',
      owner: 'Maya Lin',
      date: '2026-08-12',
      components: ['ai-search'],
    }
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'D-20');
  assert.ok(parsed[0].forbiddenAlternatives.includes('pinecone'));
});

test('detectDriftForIssue flags ENG-429 against D-14 and stays silent on aligned ENG-412', () => {
  const alignedFlags = detectDriftForIssue(SEEDED_ISSUES[0], SEEDED_DECISIONS);
  assert.equal(alignedFlags.length, 0);

  const conflictFlags = detectDriftForIssue(
    DEMO_CONFLICT_PRESET,
    SEEDED_DECISIONS
  );
  assert.equal(conflictFlags.length, 1);
  assert.equal(conflictFlags[0].decisionId, 'D-14');
  assert.ok(conflictFlags[0].sourceQuote.includes('pgvector'));
});

test('supersedeDecision preserves history and traceDecisionLineage returns full chain', () => {
  const { decisions: updated, created } = supersedeDecision(
    SEEDED_DECISIONS,
    'D-14',
    {
      newId: 'D-19',
      newTitle: 'Adopt Pinecone Dedicated (supersedes D-14)',
      newText: 'Decision: Adopt Pinecone Dedicated with SOC2 BAA.',
      chosenApproach: 'Pinecone Dedicated',
      forbiddenAlternatives: [],
      reason: 'Exceeds 10M vector scale target; latency SLA requires dedicated index.',
      author: 'Jordan Kim',
      date: '2026-12-14',
      sourceLink: 'https://example.atlassian.net/browse/ENG-429',
      sourceLabel: 'Jira ENG-429 (Supersession)',
    }
  );

  const oldD14 = updated.find((d) => d.id === 'D-14');
  assert.equal(oldD14?.status, 'superseded');
  assert.equal(oldD14?.supersededBy, 'D-19');
  assert.equal(created.supersedes, 'D-14');

  const trace = traceDecisionLineage('Why do we use pgvector?', updated);
  assert.equal(trace.chain.length, 2);
  assert.equal(trace.chain[0].decision.id, 'D-14');
  assert.equal(trace.chain[0].relationship, 'origin');
  assert.equal(trace.chain[1].decision.id, 'D-19');
  assert.equal(trace.chain[1].relationship, 'superseded-by');
});

test('Q3 replay catches all 3 seeded rework tickets', () => {
  for (const ticket of SEEDED_Q3_REPLAY_TICKETS) {
    const flags = detectDriftForIssue(ticket, SEEDED_DECISIONS);
    assert.ok(flags.length >= 1, `Expected ${ticket.key} to be flagged`);
  }
});
