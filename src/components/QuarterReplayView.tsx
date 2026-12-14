import React from 'react';
import { AlertTriangle, Clock, ExternalLink, History } from 'lucide-react';
import { DatasetMetadata, RealIssue } from '../api/client';
import { Decision, detectDriftForIssue } from '../domain/driftEngine';

interface QuarterReplayViewProps {
  issues: RealIssue[];
  decisions: Decision[];
  datasets: DatasetMetadata[];
  isDemoMode: boolean;
}

export const QuarterReplayView: React.FC<QuarterReplayViewProps> = ({
  issues,
  decisions,
  datasets,
  isDemoMode,
}) => {
  if (issues.length === 0 || decisions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-sm">
        <History className="w-8 h-8 text-slate-400 mx-auto" />
        <p className="text-sm font-bold text-slate-800">
          NO REAL DATA AVAILABLE — PLEASE UPLOAD A DATASET.
        </p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Upload a dataset containing historical Jira issues and architectural
          decisions in the <strong>Data Upload</strong> tab to run live drift
          replay analysis.
        </p>
      </div>
    );
  }

  const replayResults = issues.map((ticket) => {
    const flags = detectDriftForIssue(
      {
        key: ticket.key,
        summary: ticket.summary,
        description: ticket.description,
        components: ticket.components,
      },
      decisions
    );
    return { ticket, flags };
  });

  const flaggedCount = replayResults.filter((r) => r.flags.length > 0).length;
  const hasReworkMetrics = issues.some(
    (i) => typeof i.reworkDaysLost === 'number' && i.reworkDaysLost > 0
  );
  const totalDaysSaved = replayResults.reduce(
    (sum, item) =>
      sum +
      (item.flags.length > 0 && typeof item.ticket.reworkDaysLost === 'number'
        ? item.ticket.reworkDaysLost
        : 0),
    0
  );

  const processedDatasets = datasets.filter((d) => d.status === 'processed');
  const latestDataset = processedDatasets[0];

  return (
    <div className="space-y-5">
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <History className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Historical Drift Replay
              </h2>
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                  isDemoMode
                    ? 'bg-amber-200 text-amber-900'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {isDemoMode ? 'Developer Demo Mode' : 'Live SQLite Dataset'}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Replaying {issues.length} persisted issues against{' '}
              {decisions.filter((d) => d.status === 'active').length} active
              decisions ({flaggedCount} flagged).
              {latestDataset && (
                <>
                  {' '}
                  Source: <strong>{latestDataset.name}</strong> (Quality:{' '}
                  {latestDataset.qualityScore}%)
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3.5 py-2">
          <Clock className="w-4 h-4 text-emerald-600" />
          <div className="text-xs">
            {hasReworkMetrics ? (
              <>
                <span className="font-bold text-slate-900">
                  {totalDaysSaved} engineering days
                </span>{' '}
                <span className="text-slate-600">of rework flagged</span>
              </>
            ) : (
              <span className="font-semibold text-slate-700">
                {flaggedCount} / {issues.length} issues flagged
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {replayResults.map(({ ticket, flags }) => (
          <div
            key={ticket.key}
            className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                  {ticket.key}
                </span>
                <span className="text-xs text-slate-500">
                  {ticket.quarter ?? ticket.createdAt}
                </span>
                {flags.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Conflict Detected ({flags[0].decisionId})
                  </span>
                )}
              </div>
              {typeof ticket.reworkDaysLost === 'number' && (
                <span className="text-xs font-semibold text-rose-700">
                  Recorded rework lost: {ticket.reworkDaysLost} days
                </span>
              )}
            </div>

            <h3 className="text-base font-bold text-slate-900">
              {ticket.summary}
            </h3>
            <p className="text-xs text-slate-600">{ticket.description}</p>

            {ticket.actualOutcome && (
              <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-700">
                <span className="font-semibold text-slate-900">
                  Recorded outcome:
                </span>{' '}
                {ticket.actualOutcome}
              </div>
            )}

            {flags.map((flag) => (
              <div
                key={flag.id}
                className="text-xs bg-rose-50 border border-rose-200 rounded-lg p-3 space-y-1.5"
              >
                <div className="font-semibold text-rose-900">
                  Detector Flag: Conflicts with {flag.decisionId} ({flag.author}
                  , {flag.date})
                </div>
                <p className="text-slate-800 italic">
                  &ldquo;{flag.sourceQuote}&rdquo;
                </p>
                {flag.sourceLink && !flag.sourceLink.startsWith('#') && (
                  <a
                    href={flag.sourceLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                  >
                    Source thread
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
