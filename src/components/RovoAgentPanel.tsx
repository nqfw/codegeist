import React, { useMemo, useState } from 'react';
import {
  Bot,
  ExternalLink,
  GitCommitHorizontal,
  Send,
  Sparkles,
} from 'lucide-react';
import { traceRovoLineageApi } from '../api/client';
import {
  Decision,
  LineageTrace,
  traceDecisionLineage,
} from '../domain/driftEngine';

interface RovoAgentPanelProps {
  decisions: Decision[];
  isDemoMode: boolean;
}

interface AgentMessage {
  id: string;
  role: 'user' | 'rovo';
  text: string;
  trace?: LineageTrace;
  modelUsed?: string;
  methodology?: string;
  groundedRecordCount?: number;
}

export const RovoAgentPanel: React.FC<RovoAgentPanelProps> = ({
  decisions,
  isDemoMode,
}) => {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<AgentMessage[]>([
    {
      id: 'init-1',
      role: 'rovo',
      text:
        decisions.length === 0
          ? 'NO REAL DATA AVAILABLE — PLEASE UPLOAD A DATASET. Once you upload or capture decisions, ask me "why do we use X?" to trace the real decision lineage.'
          : 'Hi! I am Decision Historian, backed by the SQLite Decision Ledger. Ask me "why do we use X?" to inspect the recorded decision lineage — owner, date, challenges, and supersession reasons.',
    },
  ]);

  const suggestedQuestions = useMemo(() => {
    if (decisions.length === 0) return [];
    return decisions.slice(0, 4).map((d) => `Trace ${d.id}: ${d.chosenApproach}`);
  }, [decisions]);

  const askQuestion = async (question: string) => {
    const q = question.trim();
    if (!q || loading) return;

    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');

    if (isDemoMode) {
      const trace = traceDecisionLineage(q, decisions);
      setMessages((prev) => [
        ...prev,
        {
          id: `r-${Date.now() + 1}`,
          role: 'rovo',
          text: trace.summary,
          trace,
          modelUsed: 'deterministic-lineage-engine (demo)',
          methodology: 'Client-side lineage traversal over demo dataset',
          groundedRecordCount: trace.chain.length,
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const res = await traceRovoLineageApi(q);
      setMessages((prev) => [
        ...prev,
        {
          id: `r-${Date.now() + 1}`,
          role: 'rovo',
          text: res.trace.summary,
          trace: res.trace,
          modelUsed: res.modelUsed,
          methodology: res.methodology,
          groundedRecordCount: res.groundedRecordCount,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `r-${Date.now() + 1}`,
          role: 'rovo',
          text:
            err instanceof Error
              ? `Error querying Decision Ledger: ${err.message}`
              : 'Failed to query Decision Ledger.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-slate-900 text-white px-5 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-indigo-500/20 border border-indigo-400/30">
            <Bot className="w-5 h-5 text-indigo-300" />
          </div>
          <div>
            <h2 className="text-sm font-bold">
              Rovo Agent: Decision Historian
            </h2>
            <p className="text-xs text-slate-300">
              Grounded in {decisions.length} Decision Ledger records
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
          <Sparkles className="w-3 h-3" />
          Trace the Why
        </span>
      </div>

      <div className="p-5 space-y-4">
        {suggestedQuestions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {suggestedQuestions.map((q) => (
              <button
                key={q}
                onClick={() => void askQuestion(q)}
                className="text-xs px-3 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-medium transition cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <div className="space-y-4 max-h-[480px] overflow-y-auto pr-1">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${
                msg.role === 'user' ? 'justify-end' : 'justify-start'
              }`}
            >
              <div
                className={`max-w-3xl rounded-xl p-4 text-sm ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-50 border border-slate-200 text-slate-800'
                }`}
              >
                <p className="leading-relaxed whitespace-pre-wrap">{msg.text}</p>

                {msg.modelUsed && (
                  <div className="mt-2 text-[10px] text-slate-500 font-mono">
                    Model: {msg.modelUsed} • Grounded records:{' '}
                    {msg.groundedRecordCount ?? 0}
                  </div>
                )}

                {msg.trace && msg.trace.chain.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-200 space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Decision Lineage ({msg.trace.chain.length}{' '}
                      {msg.trace.chain.length === 1 ? 'record' : 'records'})
                    </div>
                    {msg.trace.chain.map((node) => (
                      <div
                        key={node.decision.id}
                        className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <GitCommitHorizontal className="w-4 h-4 text-indigo-600" />
                            <span className="font-mono font-bold text-slate-900">
                              {node.decision.id}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium capitalize">
                              {node.relationship === 'origin'
                                ? 'Original Decision'
                                : 'Superseded By'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold capitalize ${
                                node.decision.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {node.decision.status}
                            </span>
                          </div>
                          <span className="text-slate-500">
                            {node.decision.owner} • {node.decision.date}
                          </span>
                        </div>
                        <p className="text-slate-800">{node.decision.text}</p>
                        {node.decision.supersessionReason &&
                          node.relationship === 'superseded-by' && (
                            <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                              <span className="font-semibold">
                                Why it changed:
                              </span>{' '}
                              {node.decision.supersessionReason}
                            </p>
                          )}
                        {node.decision.sourceLink &&
                          !node.decision.sourceLink.startsWith('#') && (
                            <a
                              href={node.decision.sourceLink}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                            >
                              {node.decision.sourceLabel}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askQuestion(input);
          }}
          className="flex gap-2 pt-2 border-t border-slate-100"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Ask Decision Historian about your recorded decisions...'
            className="flex-1 text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {loading ? 'Tracing...' : 'Ask Rovo'}
          </button>
        </form>
      </div>
    </div>
  );
};
