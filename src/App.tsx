import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Boxes,
  Database,
  History,
  Loader2,
  ShieldAlert,
  Ticket,
  UploadCloud,
} from 'lucide-react';
import {
  AppStatePayload,
  DatasetMetadata,
  ExternalSyncLog,
  RealIssue,
  addCommentApi,
  captureDecisionBlockApi,
  createIssueApi,
  fetchAppState,
  markIssueAsDecisionApi,
  resolveFlagApi,
} from './api/client';
import { SEEDED_DECISIONS, SEEDED_ISSUES } from './data/seededDataset';
import {
  ConflictFlag,
  Decision,
  JiraIssue,
  detectDriftForIssue,
  parseDecisionBlocks,
  supersedeDecision,
} from './domain/driftEngine';
import { DataUploadView } from './components/DataUploadView';
import { DecisionLedgerView } from './components/DecisionLedgerView';
import { ForgeArchitectureView } from './components/ForgeArchitectureView';
import { JiraIssueSimulator } from './components/JiraIssueSimulator';
import { QuarterReplayView } from './components/QuarterReplayView';
import { RovoAgentPanel } from './components/RovoAgentPanel';

type TabId = 'upload' | 'jira' | 'ledger' | 'rovo' | 'replay' | 'forge';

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
  const [activeTab, setActiveTab] = useState<TabId>('upload');
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  // Real SQLite-backed state
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [issues, setIssues] = useState<RealIssue[]>([]);
  const [flagsByIssue, setFlagsByIssue] = useState<
    Record<string, ConflictFlag[]>
  >({});
  const [datasets, setDatasets] = useState<DatasetMetadata[]>([]);
  const [externalSyncLogs, setExternalSyncLogs] = useState<ExternalSyncLog[]>(
    []
  );
  const [integrations, setIntegrations] = useState<
    AppStatePayload['integrations']
  >({
    geminiConfigured: false,
    jiraConfigured: false,
    jiraBaseUrl: null,
  });

  // Isolated developer demo state
  const [demoDecisions, setDemoDecisions] =
    useState<Decision[]>(SEEDED_DECISIONS);
  const [demoIssues, setDemoIssues] = useState<RealIssue[]>(SEEDED_ISSUES);
  const [demoFlagsByIssue, setDemoFlagsByIssue] = useState<
    Record<string, ConflictFlag[]>
  >(() => buildInitialFlags(SEEDED_ISSUES, SEEDED_DECISIONS));
  const [demoDecisionCounter, setDemoDecisionCounter] = useState<number>(15);
  const [demoIssueCounter, setDemoIssueCounter] = useState<number>(430);

  const [selectedIssueKey, setSelectedIssueKey] = useState<string>('');

  const applyServerState = useCallback((state: AppStatePayload) => {
    setDecisions(state.decisions);
    setIssues(state.issues);
    setFlagsByIssue(state.flagsByIssue);
    setDatasets(state.datasets);
    setExternalSyncLogs(state.externalSyncLogs);
    setIntegrations(state.integrations);
    setSelectedIssueKey((prev) =>
      prev && state.issues.some((i) => i.key === prev)
        ? prev
        : state.issues[0]?.key ?? ''
    );
  }, []);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchAppState()
      .then((state) => {
        if (!mounted) return;
        applyServerState(state);
        setApiError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setApiError(
          err instanceof Error
            ? err.message
            : 'Unable to reach backend API server'
        );
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [applyServerState]);

  const activeDecisions = isDemoMode ? demoDecisions : decisions;
  const activeIssues = isDemoMode ? demoIssues : issues;
  const activeFlagsByIssue = isDemoMode ? demoFlagsByIssue : flagsByIssue;

  const openFlagCount = useMemo(
    () =>
      Object.values(activeFlagsByIssue)
        .flat()
        .filter((f) => f.status === 'open').length,
    [activeFlagsByIssue]
  );

  const processedDatasets = useMemo(
    () => datasets.filter((d) => d.status === 'processed'),
    [datasets]
  );

  const toggleDemoMode = () => {
    const next = !isDemoMode;
    setIsDemoMode(next);
    if (next) {
      setDemoDecisions(SEEDED_DECISIONS);
      setDemoIssues(SEEDED_ISSUES);
      setDemoFlagsByIssue(buildInitialFlags(SEEDED_ISSUES, SEEDED_DECISIONS));
      setSelectedIssueKey(SEEDED_ISSUES[0]?.key ?? '');
    } else {
      setSelectedIssueKey(issues[0]?.key ?? '');
    }
  };

  const handleCreateIssue = async (input: {
    key?: string;
    summary: string;
    description: string;
    components: string[];
    reporter: string;
  }) => {
    if (isDemoMode) {
      const key = input.key ?? `ENG-${demoIssueCounter}`;
      if (!input.key) setDemoIssueCounter((c) => c + 1);
      const newIssue: RealIssue = {
        key,
        summary: input.summary,
        description: input.description,
        components: input.components,
        reporter: input.reporter,
        createdAt: new Date().toISOString().slice(0, 10),
        status: 'Open',
        comments: [],
        isSeeded: true,
      };
      const detected = detectDriftForIssue(newIssue, demoDecisions);
      setDemoIssues((prev) => [newIssue, ...prev]);
      setDemoFlagsByIssue((prev) => ({ ...prev, [key]: detected }));
      setSelectedIssueKey(key);
      return;
    }

    try {
      const res = await createIssueApi(input);
      applyServerState(res.state);
      setSelectedIssueKey(res.issue.key);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to create issue');
    }
  };

  const handleAddComment = async (
    issueKey: string,
    author: string,
    body: string
  ) => {
    if (isDemoMode) {
      const today = new Date().toISOString().slice(0, 10);
      setDemoIssues((prev) =>
        prev.map((issue) =>
          issue.key === issueKey
            ? {
                ...issue,
                comments: [
                  ...issue.comments,
                  { id: `c-${Date.now()}`, author, body, createdAt: today },
                ],
              }
            : issue
        )
      );
      const targetIssue = demoIssues.find((i) => i.key === issueKey);
      const parsed = parseDecisionBlocks(body, {
        nextId: `D-${demoDecisionCounter}`,
        sourceType: 'jira-comment',
        sourceLabel: `Jira ${issueKey} comment`,
        sourceLink: `#issue-${issueKey}`,
        owner: author,
        date: today,
        components: targetIssue?.components ?? [],
      });
      if (parsed.length > 0) {
        setDemoDecisionCounter((c) => c + parsed.length);
        setDemoDecisions((prev) => [...parsed, ...prev]);
      }
      return;
    }

    try {
      const res = await addCommentApi(issueKey, author, body);
      applyServerState(res.state);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to add comment');
    }
  };

  const handleMarkIssueAsDecision = async (issue: JiraIssue) => {
    if (isDemoMode) {
      const nextId = `D-${demoDecisionCounter}`;
      setDemoDecisionCounter((c) => c + 1);
      const newDecision: Decision = {
        id: nextId,
        title: issue.summary,
        text: `Decision: ${issue.summary}. ${issue.description}`,
        sourceQuote: issue.description || issue.summary,
        sourceType: 'jira-issue-action',
        sourceLabel: `Jira ${issue.key} (Marked as Decision)`,
        sourceLink: `#issue-${issue.key}`,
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
      setDemoDecisions((prev) => [newDecision, ...prev]);
      setActiveTab('ledger');
      return;
    }

    try {
      const res = await markIssueAsDecisionApi(issue.key);
      applyServerState(res.state);
      setActiveTab('ledger');
      setApiError(null);
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to mark issue as decision'
      );
    }
  };

  const handleAmendTicket = async (
    issueKey: string,
    flagId: string,
    note: string
  ) => {
    if (isDemoMode) {
      setDemoIssues((prev) =>
        prev.map((i) => (i.key === issueKey ? { ...i, status: 'Amended' } : i))
      );
      setDemoFlagsByIssue((prev) => ({
        ...prev,
        [issueKey]: (prev[issueKey] ?? []).map((f) =>
          f.id === flagId
            ? { ...f, status: 'resolved-amended', resolutionNote: note }
            : f
        ),
      }));
      return;
    }

    try {
      const res = await resolveFlagApi(flagId, {
        issueKey,
        action: 'amend',
        note,
      });
      applyServerState(res.state);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to amend ticket');
    }
  };

  const handleSupersedeDecision = async (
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
    if (isDemoMode) {
      const newId = `D-${demoDecisionCounter}`;
      setDemoDecisionCounter((c) => c + 1);
      const { decisions: updatedDecisions, created } = supersedeDecision(
        demoDecisions,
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
          sourceLink: `#issue-${issueKey}`,
          sourceLabel: `Jira ${issueKey} (Supersession)`,
        }
      );
      setDemoDecisions(updatedDecisions);
      setDemoFlagsByIssue((prev) => ({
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
      return;
    }

    try {
      const res = await resolveFlagApi(flagId, {
        issueKey,
        action: 'supersede',
        decisionId,
        ...input,
      });
      applyServerState(res.state);
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to supersede decision'
      );
    }
  };

  const handleDismissFlag = async (issueKey: string, flagId: string) => {
    if (isDemoMode) {
      setDemoFlagsByIssue((prev) => ({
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
      return;
    }

    try {
      const res = await resolveFlagApi(flagId, {
        issueKey,
        action: 'dismiss',
      });
      applyServerState(res.state);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to dismiss flag');
    }
  };

  const handleCaptureDecisionBlock = async (input: {
    rawText: string;
    sourceType: 'confluence-page' | 'jira-comment';
    sourceLabel: string;
    owner: string;
    components: string[];
  }) => {
    if (isDemoMode) {
      const parsed = parseDecisionBlocks(input.rawText, {
        nextId: `D-${demoDecisionCounter}`,
        sourceType: input.sourceType,
        sourceLabel: input.sourceLabel,
        sourceLink: '#captured-decision',
        owner: input.owner,
        date: new Date().toISOString().slice(0, 10),
        components: input.components,
      });
      if (parsed.length > 0) {
        setDemoDecisionCounter((c) => c + parsed.length);
        setDemoDecisions((prev) => [...parsed, ...prev]);
      }
      return;
    }

    try {
      const res = await captureDecisionBlockApi(input);
      applyServerState(res.state);
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to capture decision'
      );
    }
  };

  const tabs: Array<{
    id: TabId;
    label: string;
    icon: typeof Ticket;
    badge?: number;
  }> = [
    {
      id: 'upload',
      label: 'Data Upload',
      icon: UploadCloud,
      badge: processedDatasets.length > 0 ? processedDatasets.length : undefined,
    },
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
      badge: activeDecisions.length,
    },
    { id: 'rovo', label: 'Rovo: Trace the Why', icon: Bot },
    { id: 'replay', label: 'Historical Replay', icon: History },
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
            {isDemoMode ? (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                Developer Demo Mode (Isolated)
              </span>
            ) : activeDecisions.length > 0 || activeIssues.length > 0 ? (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                Live SQLite Data ({processedDatasets.length} datasets)
              </span>
            ) : (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 border border-slate-300">
                NO REAL DATA AVAILABLE — PLEASE UPLOAD A DATASET
              </span>
            )}
            <button
              onClick={toggleDemoMode}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
            >
              {isDemoMode ? 'Exit Demo Mode' : 'Developer Demo Mode'}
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
        {apiError && (
          <div className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl p-4 text-xs">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Backend Error:</span> {apiError}
            </div>
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-600 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
            Loading persisted Decision Ledger from SQLite...
          </div>
        ) : (
          <>
            {activeTab === 'upload' && (
              <DataUploadView
                datasets={datasets}
                integrations={integrations}
                externalSyncLogs={externalSyncLogs}
                onStateUpdated={applyServerState}
              />
            )}

            {activeTab === 'jira' && (
              <JiraIssueSimulator
                issues={activeIssues}
                decisions={activeDecisions}
                flagsByIssue={activeFlagsByIssue}
                selectedIssueKey={selectedIssueKey}
                isDemoMode={isDemoMode}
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
                decisions={activeDecisions}
                onCaptureDecisionBlock={handleCaptureDecisionBlock}
              />
            )}

            {activeTab === 'rovo' && (
              <RovoAgentPanel
                decisions={activeDecisions}
                isDemoMode={isDemoMode}
              />
            )}

            {activeTab === 'replay' && (
              <QuarterReplayView
                issues={activeIssues}
                decisions={activeDecisions}
                datasets={datasets}
                isDemoMode={isDemoMode}
              />
            )}

            {activeTab === 'forge' && <ForgeArchitectureView />}
          </>
        )}
      </main>
    </div>
  );
}
