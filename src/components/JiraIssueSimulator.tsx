import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  MessageSquarePlus,
  Plus,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { ConflictFlag, Decision, JiraIssue } from '../domain/driftEngine';
import { DEMO_CONFLICT_PRESET } from '../data/seededDataset';

interface JiraIssueSimulatorProps {
  issues: JiraIssue[];
  decisions: Decision[];
  flagsByIssue: Record<string, ConflictFlag[]>;
  selectedIssueKey: string;
  isDemoMode: boolean;
  onSelectIssue: (key: string) => void;
  onCreateIssue: (issue: {
    key?: string;
    summary: string;
    description: string;
    components: string[];
    reporter: string;
  }) => void;
  onAddComment: (issueKey: string, author: string, body: string) => void;
  onMarkIssueAsDecision: (issue: JiraIssue) => void;
  onAmendTicket: (issueKey: string, flagId: string, note: string) => void;
  onSupersedeDecision: (
    issueKey: string,
    flagId: string,
    decisionId: string,
    input: {
      reason: string;
      newTitle: string;
      chosenApproach: string;
      author: string;
    }
  ) => void;
  onDismissFlag: (issueKey: string, flagId: string) => void;
}

export const JiraIssueSimulator: React.FC<JiraIssueSimulatorProps> = ({
  issues,
  flagsByIssue,
  selectedIssueKey,
  isDemoMode,
  onSelectIssue,
  onCreateIssue,
  onAddComment,
  onMarkIssueAsDecision,
  onAmendTicket,
  onSupersedeDecision,
  onDismissFlag,
}) => {
  const [showNewForm, setShowNewForm] = useState(false);
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [componentsText, setComponentsText] = useState('');
  const [reporterName, setReporterName] = useState('');

  const [commentBody, setCommentBody] = useState('');
  const [supersedeFlagId, setSupersedeFlagId] = useState<string | null>(null);
  const [supersedeReason, setSupersedeReason] = useState('');
  const [supersedeApproach, setSupersedeApproach] = useState('');
  const [supersedeAuthor, setSupersedeAuthor] = useState('');

  const selectedIssue =
    issues.find((i) => i.key === selectedIssueKey) ?? issues[0];
  const flags = selectedIssue ? flagsByIssue[selectedIssue.key] ?? [] : [];
  const openFlags = flags.filter((f) => f.status === 'open');
  const resolvedFlags = flags.filter((f) => f.status !== 'open');

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;
    onCreateIssue({
      summary: summary.trim(),
      description: description.trim(),
      components: componentsText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      reporter: reporterName.trim() || 'Workspace User',
    });
    setSummary('');
    setDescription('');
    setComponentsText('');
    setReporterName('');
    setShowNewForm(false);
  };

  const handleCreateDemoConflict = () => {
    const exists = issues.some((i) => i.key === DEMO_CONFLICT_PRESET.key);
    if (exists) {
      onSelectIssue(DEMO_CONFLICT_PRESET.key);
      return;
    }
    onCreateIssue(DEMO_CONFLICT_PRESET);
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIssue || !commentBody.trim()) return;
    onAddComment(selectedIssue.key, 'Workspace User', commentBody.trim());
    setCommentBody('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Sidebar: Issue Queue & Creation */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800 uppercase tracking-wide">
              Jira Issue Queue
            </h2>
            <button
              onClick={() => setShowNewForm((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Ticket
            </button>
          </div>

          {isDemoMode && (
            <button
              onClick={handleCreateDemoConflict}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              Demo Step 2: Create Conflicting Ticket (ENG-429)
            </button>
          )}

          {showNewForm && (
            <form
              onSubmit={handleCreateCustom}
              className="border-t border-slate-100 pt-3 space-y-2.5"
            >
              <input
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Ticket summary (e.g. Store JWT in localStorage)"
                className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description..."
                rows={3}
                className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                value={componentsText}
                onChange={(e) => setComponentsText(e.target.value)}
                placeholder="Components (comma-separated)"
                className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
                placeholder="Reporter name"
                className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="text-xs px-2.5 py-1.5 text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                >
                  Create &amp; Scan
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-100">
            {issues.map((issue) => {
              const issueOpenFlags = (flagsByIssue[issue.key] ?? []).filter(
                (f) => f.status === 'open'
              );
              const isSelected = issue.key === selectedIssue?.key;
              return (
                <button
                  key={issue.key}
                  onClick={() => onSelectIssue(issue.key)}
                  className={`w-full text-left py-3 px-2.5 rounded-lg transition cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/80 ring-1 ring-blue-200'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-blue-700">
                      {issue.key}
                    </span>
                    {issueOpenFlags.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                        <AlertTriangle className="w-3 h-3" />
                        Drift Flag
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {issue.status}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-800 mt-1 line-clamp-2">
                    {issue.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Main Panel: Selected Issue + Forge Issue Panel */}
      <div className="lg:col-span-8 space-y-5">
        {selectedIssue ? (
          <>
            {/* Jira Ticket Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                      {selectedIssue.key}
                    </span>
                    <span>•</span>
                    <span>Reported by {selectedIssue.reporter}</span>
                    <span>•</span>
                    <span>{selectedIssue.createdAt}</span>
                    {selectedIssue.isSeeded && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-medium">
                        Seeded Ticket
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 mt-2">
                    {selectedIssue.summary}
                  </h3>
                </div>

                <button
                  onClick={() => onMarkIssueAsDecision(selectedIssue)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
                  title="Forge jira:issueAction — Record this ticket as an explicit Decision"
                >
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Mark as Decision
                </button>
              </div>

              <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 border border-slate-100 rounded-lg p-3.5">
                {selectedIssue.description || 'No description provided.'}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Components:
                </span>
                {selectedIssue.components.map((c) => (
                  <span
                    key={c}
                    className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700"
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>

            {/* Forge Issue Panel: Decision Drift Detector */}
            <div className="bg-white border-2 border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="bg-slate-900 text-white px-5 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-semibold tracking-wide uppercase">
                    Forge Issue Panel • Decision Drift Detector
                  </span>
                </div>
                <span className="text-[11px] text-slate-300">
                  Precision-first • Evidence-backed
                </span>
              </div>

              <div className="p-5 space-y-4">
                {openFlags.length === 0 && resolvedFlags.length === 0 && (
                  <div className="flex items-center gap-3 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-4">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        No high-confidence decision conflicts detected
                      </p>
                      <p className="text-xs text-emerald-700 mt-0.5">
                        This ticket aligns with all active decisions in the
                        Decision Ledger. The detector stays silent unless it has
                        explicit contradiction evidence.
                      </p>
                    </div>
                  </div>
                )}

                {openFlags.map((flag) => (
                  <div
                    key={flag.id}
                    className="border border-rose-200 bg-rose-50/60 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-600 text-white text-xs font-bold">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Conflicts with {flag.decisionId}
                        </span>
                        <span className="text-xs font-medium text-slate-600">
                          {flag.author} • {flag.date}
                        </span>
                      </div>
                      <button
                        onClick={() => onDismissFlag(selectedIssue.key, flag.id)}
                        className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-rose-100/60 transition cursor-pointer"
                        title="One-click dismiss"
                      >
                        <X className="w-3.5 h-3.5" />
                        Dismiss
                      </button>
                    </div>

                    <p className="text-sm font-medium text-slate-900">
                      {flag.rationale}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="bg-white border border-rose-200 rounded-lg p-3">
                        <div className="font-semibold text-slate-500 uppercase text-[10px] mb-1">
                          Original Decision ({flag.decisionId})
                        </div>
                        <p className="text-slate-800 italic">
                          &ldquo;{flag.sourceQuote}&rdquo;
                        </p>
                        <a
                          href={flag.sourceLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline mt-2 font-medium"
                        >
                          View original thread
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>

                      <div className="bg-white border border-rose-200 rounded-lg p-3">
                        <div className="font-semibold text-slate-500 uppercase text-[10px] mb-1">
                          Conflicting Ticket Evidence ({selectedIssue.key})
                        </div>
                        <p className="text-slate-800">
                          &ldquo;{flag.ticketEvidence}&rdquo;
                        </p>
                      </div>
                    </div>

                    {/* Resolution Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        onClick={() =>
                          onAmendTicket(
                            selectedIssue.key,
                            flag.id,
                            `Aligned ${selectedIssue.key} with ${flag.decisionId}.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-800 transition cursor-pointer"
                      >
                        Amend Ticket to Match {flag.decisionId}
                      </button>
                      <button
                        onClick={() => setSupersedeFlagId(flag.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white transition cursor-pointer"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        Supersede {flag.decisionId} with Reason
                      </button>
                    </div>

                    {supersedeFlagId === flag.id && (
                      <div className="bg-white border border-slate-300 rounded-lg p-3.5 space-y-2.5 mt-2">
                        <div className="text-xs font-semibold text-slate-800">
                          Supersede {flag.decisionId} (old decision stays in
                          immutable history)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              New Chosen Approach
                            </label>
                            <input
                              type="text"
                              value={supersedeApproach}
                              onChange={(e) =>
                                setSupersedeApproach(e.target.value)
                              }
                              className="w-full text-xs px-2.5 py-1.5 rounded border border-slate-300"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Author
                            </label>
                            <input
                              type="text"
                              value={supersedeAuthor}
                              onChange={(e) => setSupersedeAuthor(e.target.value)}
                              placeholder="Your name"
                              className="w-full text-xs px-2.5 py-1.5 rounded border border-slate-300"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Written Reason (required)
                          </label>
                          <textarea
                            rows={2}
                            value={supersedeReason}
                            onChange={(e) => setSupersedeReason(e.target.value)}
                            className="w-full text-xs px-2.5 py-1.5 rounded border border-slate-300"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => setSupersedeFlagId(null)}
                            className="text-xs px-2.5 py-1 text-slate-600"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={() => {
                              if (!supersedeReason.trim()) return;
                              onSupersedeDecision(
                                selectedIssue.key,
                                flag.id,
                                flag.decisionId,
                                {
                                  reason: supersedeReason.trim(),
                                  newTitle: `Adopt ${supersedeApproach} (supersedes ${flag.decisionId})`,
                                  chosenApproach: supersedeApproach.trim(),
                                  author: supersedeAuthor.trim() || 'Workspace User',
                                }
                              );
                              setSupersedeFlagId(null);
                              setSupersedeReason('');
                              setSupersedeApproach('');
                              setSupersedeAuthor('');
                            }}
                            className="text-xs font-semibold px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                          >
                            Confirm Supersession
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {resolvedFlags.map((flag) => (
                  <div
                    key={flag.id}
                    className="border border-slate-200 bg-slate-50 rounded-lg p-3 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span className="font-semibold text-slate-800">
                        {flag.decisionId} ({flag.status.replace('resolved-', '')})
                      </span>
                      {flag.resolutionNote && (
                        <span className="text-slate-600">
                          — {flag.resolutionNote}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Comments & Explicit Decision Capture */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Comments (start a line with &ldquo;Decision:&rdquo; to capture)
                </h4>
              </div>

              {selectedIssue.comments.length > 0 && (
                <div className="space-y-2">
                  {selectedIssue.comments.map((c) => (
                    <div
                      key={c.id}
                      className="text-xs bg-slate-50 border border-slate-100 rounded-lg p-3"
                    >
                      <div className="font-semibold text-slate-800">
                        {c.author}{' '}
                        <span className="font-normal text-slate-400">
                          • {c.createdAt}
                        </span>
                      </div>
                      <p className="text-slate-700 mt-1 whitespace-pre-wrap">
                        {c.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddComment} className="flex gap-2">
                <input
                  type="text"
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder='e.g. "Decision: Use Redis only for ephemeral rate-limiting; never as primary store."'
                  className="flex-1 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white transition cursor-pointer"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  Comment
                </button>
              </form>
            </div>
          </>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-sm">
            <ShieldAlert className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              NO REAL DATA AVAILABLE — PLEASE UPLOAD A DATASET.
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Upload a CSV, XLSX, JSON, PDF, or ZIP dataset in the{' '}
              <strong>Data Upload</strong> tab, sync from Jira Cloud, or
              create a ticket using <strong>New Ticket</strong>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
