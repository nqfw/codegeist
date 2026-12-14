import React, { useState } from 'react';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Plus,
} from 'lucide-react';
import { Decision } from '../domain/driftEngine';

interface DecisionLedgerViewProps {
  decisions: Decision[];
  onCaptureDecisionBlock: (input: {
    rawText: string;
    sourceType: 'confluence-page' | 'jira-comment';
    sourceLabel: string;
    owner: string;
    components: string[];
  }) => void;
}

export const DecisionLedgerView: React.FC<DecisionLedgerViewProps> = ({
  decisions,
  onCaptureDecisionBlock,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'superseded'>(
    'all'
  );
  const [search, setSearch] = useState('');
  const [showCapture, setShowCapture] = useState(false);
  const [rawBlock, setRawBlock] = useState('');
  const [owner, setOwner] = useState('');
  const [componentsText, setComponentsText] = useState('');

  const filtered = decisions.filter((d) => {
    if (filterStatus !== 'all' && d.status !== filterStatus) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        d.id.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        d.text.toLowerCase().includes(q) ||
        d.owner.toLowerCase().includes(q) ||
        d.components.some((c) => c.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const handleCapture = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawBlock.trim()) return;
    onCaptureDecisionBlock({
      rawText: rawBlock.trim(),
      sourceType: 'confluence-page',
      sourceLabel: 'Confluence: Captured Decision Template',
      owner: owner.trim() || 'Workspace Member',
      components: componentsText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
    });
    setShowCapture(false);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by ID, keyword, owner, or component..."
            className="text-xs px-3 py-2 rounded-lg border border-slate-300 w-64 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {(['all', 'active', 'superseded'] as const).map((status) => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg capitalize transition cursor-pointer ${
                filterStatus === status
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowCapture((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Capture Confluence Decision Block
        </button>
      </div>

      {showCapture && (
        <form
          onSubmit={handleCapture}
          className="bg-white border border-blue-200 rounded-xl p-5 shadow-sm space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <BookOpen className="w-4 h-4 text-blue-600" />
            Explicit Decision Capture (Confluence / Jira &ldquo;Decision:&rdquo;
            Parser)
          </div>
          <textarea
            rows={3}
            value={rawBlock}
            onChange={(e) => setRawBlock(e.target.value)}
            placeholder="Decision: Specify the architectural decision and any forbidden alternatives..."
            className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 font-mono"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="Decision Owner"
              className="text-xs px-3 py-2 rounded-lg border border-slate-300"
            />
            <input
              type="text"
              value={componentsText}
              onChange={(e) => setComponentsText(e.target.value)}
              placeholder="Components (comma-separated)"
              className="text-xs px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCapture(false)}
              className="text-xs px-3 py-1.5 text-slate-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="text-xs font-semibold px-4 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
            >
              Parse &amp; Record Decision
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-sm">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              {decisions.length === 0
                ? 'NO REAL DATA AVAILABLE — PLEASE UPLOAD A DATASET.'
                : 'No decisions match your current filter.'}
            </p>
          </div>
        ) : (
          filtered.map((d) => (
          <div
            key={d.id}
            className={`bg-white border rounded-xl p-5 shadow-sm space-y-3 ${
              d.status === 'superseded'
                ? 'border-amber-200 bg-amber-50/20'
                : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold px-2.5 py-1 rounded bg-slate-900 text-white">
                  {d.id}
                </span>
                {d.status === 'active' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Active
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    <Archive className="w-3.5 h-3.5" />
                    Superseded by {d.supersededBy}
                  </span>
                )}
                {d.supersedes && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                    <GitBranch className="w-3 h-3" />
                    Supersedes {d.supersedes}
                  </span>
                )}
                {d.isSeeded && (
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-500">
                    Seeded Dataset
                  </span>
                )}
              </div>

              <span className="text-xs text-slate-500">
                {d.owner}
                {d.ownerRole ? ` (${d.ownerRole})` : ''} • {d.date}
              </span>
            </div>

            <h3 className="text-base font-bold text-slate-900">{d.title}</h3>
            <p className="text-sm text-slate-700 leading-relaxed">{d.text}</p>

            {d.supersessionReason && (
              <div className="text-xs bg-amber-50 border border-amber-200 rounded-lg p-3 text-amber-900">
                <span className="font-semibold">Supersession Reason:</span>{' '}
                {d.supersessionReason}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {d.components.map((c) => (
                  <span
                    key={c}
                    className="font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700"
                  >
                    {c}
                  </span>
                ))}
              </div>
              {d.sourceLink && !d.sourceLink.startsWith('#') ? (
                <a
                  href={d.sourceLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                >
                  {d.sourceLabel}
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-slate-500 font-medium">{d.sourceLabel}</span>
              )}
            </div>
          </div>
        ))
        )}
      </div>
    </div>
  );
};
