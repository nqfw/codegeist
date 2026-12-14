import { useMemo, useState } from 'react';
import {
  Bot,
  Boxes,
  Database,
  History,
  RotateCcw,
  ShieldAlert,
  Ticket,
} from 'lucide-react';
import {
  SEEDED_DECISIONS,
  SEEDED_ISSUES,
} from './data/seededDataset';
import {
  ConflictFlag,
  Decision,
  JiraIssue,
  detectDriftForIssue,
  parseDecisionBlocks,
  supersedeDecision,
} from './domain/driftEngine';
import { JiraIssueSimulator } from './components/JiraIssueSimulator';
import { DecisionLedgerView } from './components/DecisionLedgerView';
import { RovoAgentPanel } from './components/RovoAgentPanel';
import { QuarterReplayView } from './components/QuarterReplayView';
import { ForgeArchitectureView } from './components/ForgeArchitectureView';

type TabId = 'jira' | 'ledger' | 'rovo' | 'replay' | 'forge';

function buildInitialFlags(
  issues: JiraIssue[],
  decisions: Decision[]
): Record<string, ConflictFlag[]> {
  const map: Record<string, ConflictFlag[]> = {};
  for (const issue of issues) {
    map[issue.key] = detectDriftForIssue(issue, decisions);
  }
  return map;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('jira');
  const [decisions, setDecisions] = useState<Decision[]>(SEEDED_DECISIONS);
  const [issues, setIssues] = useState<JiraIssue[]>(SEEDED_ISSUES);
  const [selectedIssueKey, setSelectedIssueKey] = useState<string>(
    SEEDED_ISSUES[0].key
  );
  const [decisionCounter, setDecisionCounter] = useState<number>(15);
  const [issueCounter, setIssueCounter] = useState<number>(430);
  const [flagsByIssue, setFlagsByIssue] = useState<
    Record<string, ConflictFlag[]>
  >(() => buildInitialFlags(SEEDED_ISSUES, SEEDED_DECISIONS));

  const openFlagCount = useMemo(
    () =>
      Object.values(flagsByIssue)
        .flat()
        .filter((f) => f.status === 'open').length,
    [flagsByIssue]
  );

  const handleResetDemo = () => {
    setDecisions(SEEDED_DECISIONS);
    setIssues(SEEDED_ISSUES);
    setSelectedIssueKey(SEEDED_ISSUES[0].key);
    setDecisionCounter(15);
    setIssueCounter(430);
    setFlagsByIssue(buildInitialFlags(SEEDED_ISSUES, SEEDED_DECISIONS));
  };

  const handleCreateIssue = (input: {
    key?: string;
    summary: string;
    description: string;
    components: string[];
    reporter: string;
  }) => {
    const key = input.key ?? `ENG-${issueCounter}`;
    if (!input.key) setIssueCounter((c) => c + 1);

    const newIssue: JiraIssue = {
      key,
      summary: input.summary,
      description: input.description,
      components: input.components,
      reporter: input.reporter,
      createdAt: new Date().toISOString().slice(0, 10),
      status: 'Open',
      comments: [],
    };

    const detected = detectDriftForIssue(newIssue, decisions);
    setIssues((prev) => [newIssue, ...prev]);
    setFlagsByIssue((prev) => ({ ...prev, [key]: detected }));
    setSelectedIssueKey(key);
  };

  const handleAddComment = (issueKey: string, author: string, body: string) => {
    const today = new Date().toISOString().slice(0, 10);
    setIssues((prev) =>
      prev.map((issue) =>
        issue.key === issueKey
          ? {
              ...issue,
              comments: [
                ...issue.comments,
                {
                  id: `c-${Date.now()}`,
                  author,
                  body,
                  createdAt: today,
                },
              ],
            }
          : issue
      )
    );

    const targetIssue = issues.find((i) => i.key === issueKey);
    const nextId = `D-${decisionCounter}`;
    const parsed = parseDecisionBlocks(body, {
      nextId,
      sourceType: 'jira-comment',
      sourceLabel: `Jira ${issueKey} comment`,
      sourceLink: `https://your-site.atlassian.net/browse/${issueKey}`,
      owner: author,
      date: today,
      components: targetIssue?.components ?? [],
    });

    if (parsed.length > 0) {
      setDecisionCounter((c) => c + parsed.length);
      setDecisions((prev) => [...parsed, ...prev]);
    }
  };

  const handleMarkIssueAsDecision = (issue: JiraIssue) => {
    const nextId = `D-${decisionCounter}`;
    setDecisionCounter((c) => c + 1);

    const newDecision: Decision = {
      id: nextId,
      title: issue.summary,
      text: `Decision: ${issue.summary}. ${issue.description}`,
      sourceQuote: issue.description || issue.summary,
      sourceType: 'jira-issue-action',
      sourceLabel: `Jira ${issue.key} (Marked as Decision)`,
      sourceLink: `https://your-site.atlassian.net/browse/${issue.key}`,
      owner: issue.reporter,
      date: new Date().toISOString().slice(0, 10),
      status: 'active',
      components: issue.components,
      keywords: issue.summary
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4)
        .slice(0, 10),
      chosenApproach: issue.summary,
      forbiddenAlternatives: [],
    };

    setDecisions((prev) => [newDecision, ...prev]);
    setActiveTab('ledger');
  };

  const handleAmendTicket = (
    issueKey: string,
    flagId: string,
    note: string
  ) => {
    setIssues((prev) =>
      prev.map((i) => (i.key === issueKey ? { ...i, status: 'Amended' } : i))
    );
    setFlagsByIssue((prev) => ({
      ...prev,
      [issueKey]: (prev[issueKey] ?? []).map((f) =>
        f.id === flagId
          ? { ...f, status: 'resolved-amended', resolutionNote: note }
          : f
      ),
    }));
  };

  const handleSupersedeDecision = (
    issueKey: string,
    flagId: string,
    decisionId: string,
    input: {
      reason: string;
      newTitle: string;
      chosenApproach: string;
      author: string;
    }
  ) => {
    const newId = `D-${decisionCounter}`;
    setDecisionCounter((c) => c + 1);

    const { decisions: updatedDecisions, created } = supersedeDecision(
      decisions,
      decisionId,
      {
        newId,
        newTitle: input.newTitle,
        newText: `Decision: Adopt ${input.chosenApproach}. Reason: ${input.reason}`,
        chosenApproach: input.chosenApproach,
        forbiddenAlternatives: [],
        reason: input.reason,
        author: input.author,
        date: new Date().toISOString().slice(0, 10),
        sourceLink: `https://your-site.atlassian.net/browse/${issueKey}`,
        sourceLabel: `Jira ${issueKey} (Supersession)`,
      }
    );

    setDecisions(updatedDecisions);
    setFlagsByIssue((prev) => ({
      ...prev,
      [issueKey]: (prev[issueKey] ?? []).map((f) =>
        f.id === flagId
          ? {
              ...f,
              status: 'resolved-superseded',
              resolutionNote: `Superseded ${decisionId} -> ${created.id}: ${input.reason}`,
            }
          : f
      ),
    }));
  };

  const handleDismissFlag = (issueKey: string, flagId: string) => {
    setFlagsByIssue((prev) => ({
      ...prev,
      [issueKey]: (prev[issueKey] ?? []).map((f) =>
        f.id === flagId
          ? {
              ...f,
              status: 'dismissed',
              resolutionNote: 'Dismissed by engineer',
            }
          : f
      ),
    }));
  };

  const handleCaptureDecisionBlock = (input: {
    rawText: string;
    sourceType: 'confluence-page' | 'jira-comment';
    sourceLabel: string;
    owner: string;
    components: string[];
  }) => {
    const nextId = `D-${decisionCounter}`;
    const parsed = parseDecisionBlocks(input.rawText, {
      nextId,
      sourceType: input.sourceType,
      sourceLabel: input.sourceLabel,
      sourceLink: 'https://your-site.atlassian.net/wiki/spaces/ENG/pages/captured',
      owner: input.owner,
      date: new Date().toISOString().slice(0, 10),
      components: input.components,
    });
    if (parsed.length > 0) {
      setDecisionCounter((c) => c + parsed.length);
      setDecisions((prev) => [...parsed, ...prev]);
    }
  };

  const tabs: Array<{
    id: TabId;
    label: string;
    icon: typeof Ticket;
    badge?: number;
  }> = [
    {
      id: 'jira',
      label: 'Jira Issue Panel',
      icon: Ticket,
      badge: openFlagCount > 0 ? openFlagCount : undefined,
    },
    {
      id: 'ledger',
      label: 'Decision Ledger',
      icon: Database,
      badge: decisions.length,
    },
    { id: 'rovo', label: 'Rovo: Trace the Why', icon: Bot },
    { id: 'replay', label: 'Q3 Rework Replay', icon: History },
    { id: 'forge', label: 'Forge App Spec', icon: Boxes },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shadow-sm">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  Decision Drift Detector
                </h1>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  Atlassian Forge + Rovo
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Structured Decision Ledger • Capture → Detect → Resolve → Trace
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
              Seeded Dataset Active
            </span>
            <button
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Demo
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      tab.id === 'jira' && openFlagCount > 0
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {activeTab === 'jira' && (
          <JiraIssueSimulator
            issues={issues}
            decisions={decisions}
            flagsByIssue={flagsByIssue}
            selectedIssueKey={selectedIssueKey}
            onSelectIssue={setSelectedIssueKey}
            onCreateIssue={handleCreateIssue}
            onAddComment={handleAddComment}
            onMarkIssueAsDecision={handleMarkIssueAsDecision}
            onAmendTicket={handleAmendTicket}
            onSupersedeDecision={handleSupersedeDecision}
            onDismissFlag={handleDismissFlag}
          />
        )}

        {activeTab === 'ledger' && (
          <DecisionLedgerView
            decisions={decisions}
            onCaptureDecisionBlock={handleCaptureDecisionBlock}
          />
        )}

        {activeTab === 'rovo' && <RovoAgentPanel decisions={decisions} />}

        {activeTab === 'replay' && <QuarterReplayView />}

        {activeTab === 'forge' && <ForgeArchitectureView />}
      </main>
    </div>
  );
}
