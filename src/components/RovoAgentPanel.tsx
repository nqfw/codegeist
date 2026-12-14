import React, { useState } from 'react';
import {
  Bot,
  ExternalLink,
  GitCommitHorizontal,
  Send,
  Sparkles,
} from 'lucide-react';
import { Decision, LineageTrace, traceDecisionLineage } from '../domain/driftEngine';

interface RovoAgentPanelProps {
  decisions: Decision[];
}

interface AgentMessage {
  id: string;
  role: 'user' | 'rovo';
  text: string;
  trace?: LineageTrace;
}

const SUGGESTED_QUESTIONS = [
  'Why do we use pgvector instead of Pinecone?',
  'Why do we use AWS SQS instead of Kafka?',
  'Why do we store auth tokens in httpOnly cookies?',
  'Trace D-14',
];

export const RovoAgentPanel: React.FC<RovoAgentPanelProps> = ({ decisions }) => {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<AgentMessage[]>([
    {
      id: 'init-1',
      role: 'rovo',
      text: 'Hi! I am Decision Historian, your Rovo Agent backed by the trace-decision-lineage Forge skill. Ask me "why do we use X?" to inspect the full decision lineage — original owner, date, challenges, and supersession reasons.',
    },
  ]);

  const askQuestion = (question: string) => {
    const q = question.trim();
    if (!q) return;

    const trace = traceDecisionLineage(q, decisions);
    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
    };
    const rovoMsg: AgentMessage = {
      id: `r-${Date.now() + 1}`,
      role: 'rovo',
      text: trace.summary,
      trace,
    };

    setMessages((prev) => [...prev, userMsg, rovoMsg]);
    setInput('');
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
              Forge <code className="text-indigo-300">rovo:agent</code> +{' '}
              <code className="text-indigo-300">trace-decision-lineage</code>{' '}
              skill
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
          <Sparkles className="w-3 h-3" />
          Trace the Why
        </span>
      </div>

      <div className="p-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              onClick={() => askQuestion(q)}
              className="text-xs px-3 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-medium transition cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>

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
                <p className="leading-relaxed">{msg.text}</p>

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
                        <a
                          href={node.decision.sourceLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                        >
                          {node.decision.sourceLabel}
                          <ExternalLink className="w-3 h-3" />
                        </a>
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
            askQuestion(input);
          }}
          className="flex gap-2 pt-2 border-t border-slate-100"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Ask Decision Historian: "Why do we use pgvector?"'
            className="flex-1 text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition cursor-pointer"
          >
            <Send className="w-4 h-4" />
            Ask Rovo
          </button>
        </form>
      </div>
    </div>
  );
};
