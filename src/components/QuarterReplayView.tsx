import React from 'react';
import { AlertTriangle, Clock, ExternalLink, History } from 'lucide-react';
import {
  SEEDED_DECISIONS,
  SEEDED_Q3_REPLAY_TICKETS,
} from '../data/seededDataset';
import { detectDriftForIssue } from '../domain/driftEngine';

export const QuarterReplayView: React.FC = () => {
  // Replay against the seeded active decisions as they stood in Q3
  const replayResults = SEEDED_Q3_REPLAY_TICKETS.map((ticket) => {
    const flags = detectDriftForIssue(
      {
        key: ticket.key,
        summary: ticket.summary,
        description: ticket.description,
        components: ticket.components,
      },
      SEEDED_DECISIONS
    );
    return { ticket, flags };
  });

  const totalDaysSaved = replayResults.reduce(
    (sum, item) => sum + (item.flags.length > 0 ? item.ticket.reworkDaysLost : 0),
    0
  );

  return (
    <div className="space-y-5">
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <History className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-amber-950">
                Seeded Q3 Rework Replay
              </h2>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-200 text-amber-900">
                Labelled Seeded Dataset
              </span>
            </div>
            <p className="text-xs text-amber-900 mt-0.5">
              Three rework tickets from last quarter replayed live through the
              Decision Drift Detector. Each would have been flagged at creation
              time with the exact decision quote.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 bg-white border border-amber-200 rounded-lg px-3.5 py-2">
          <Clock className="w-4 h-4 text-emerald-600" />
          <div className="text-xs">
            <span className="font-bold text-slate-900">
              {totalDaysSaved} engineering days
            </span>{' '}
            <span className="text-slate-600">of rework prevented</span>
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
                <span className="text-xs text-slate-500">{ticket.quarter}</span>
                {flags.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Would have been caught ({flags[0].decisionId})
                  </span>
                )}
              </div>
              <span className="text-xs font-semibold text-rose-700">
                Actual rework lost: {ticket.reworkDaysLost} days
              </span>
            </div>

            <h3 className="text-base font-bold text-slate-900">
              {ticket.summary}
            </h3>
            <p className="text-xs text-slate-600">{ticket.description}</p>

            <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-700">
              <span className="font-semibold text-slate-900">
                What actually happened:
              </span>{' '}
              {ticket.actualOutcome}
            </div>

            {flags.map((flag) => (
              <div
                key={flag.id}
                className="text-xs bg-rose-50 border border-rose-200 rounded-lg p-3 space-y-1.5"
              >
                <div className="font-semibold text-rose-900">
                  Detector Flag at Creation: Conflicts with {flag.decisionId} (
                  {flag.author}, {flag.date})
                </div>
                <p className="text-slate-800 italic">
                  &ldquo;{flag.sourceQuote}&rdquo;
                </p>
                <a
                  href={flag.sourceLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                >
                  Source thread
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
