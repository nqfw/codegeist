import React from 'react';
import { Boxes, Cpu, Database, GitMerge, Terminal } from 'lucide-react';

export const ForgeArchitectureView: React.FC = () => {
  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
        <h2 className="text-base font-bold text-slate-900">
          Atlassian Forge App Architecture (<code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">forge/manifest.yml</code>)
        </h2>
        <p className="text-sm text-slate-600">
          This repository includes both the complete Atlassian Forge app in{' '}
          <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">forge/</code>{' '}
          and this interactive Decision Drift Studio (which also compiles to{' '}
          <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">dist/</code>{' '}
          as the Forge Custom UI resource).
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Cpu className="w-4 h-4 text-blue-600" />
              Event Triggers (Capture &amp; Detect)
            </div>
            <ul className="space-y-1 text-slate-700 list-disc list-inside">
              <li>
                <code>avi:jira:created:issue</code> &amp;{' '}
                <code>avi:jira:updated:issue</code> →{' '}
                <code>issueDriftTriggerFunc</code>
              </li>
              <li>
                <code>avi:jira:commented:issue</code> → parses{' '}
                <code>Decision:</code> blocks
              </li>
              <li>
                <code>avi:confluence:created:page</code> &amp;{' '}
                <code>updated:page</code> → parses Confluence decision pages
              </li>
            </ul>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Boxes className="w-4 h-4 text-indigo-600" />
              Jira UI &amp; Rovo Agent Modules
            </div>
            <ul className="space-y-1 text-slate-700 list-disc list-inside">
              <li>
                <code>jira:issuePanel</code> (<code>decision-drift-panel</code>)
              </li>
              <li>
                <code>jira:issueAction</code> (<code>mark-issue-as-decision</code>)
              </li>
              <li>
                <code>jira:projectPage</code> (<code>decision-ledger-page</code>)
              </li>
              <li>
                <code>rovo:agent</code> (<code>decision-historian-agent</code>) +{' '}
                <code>trace-decision-lineage</code> &amp; <code>search-decisions</code>
              </li>
            </ul>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Database className="w-4 h-4 text-emerald-600" />
              Forge Storage Decision Ledger
            </div>
            <p className="text-slate-700">
              Stores structured Decision objects, immutable supersession links
              (<code>supersedes</code> / <code>supersededBy</code>), and per-issue
              conflict flags via <code>@forge/api</code> <code>storage</code>.
            </p>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <GitMerge className="w-4 h-4 text-amber-600" />
              Teamwork Graph (Stretch Hook)
            </div>
            <p className="text-slate-700">
              <code>forge/src/services/teamworkGraph.ts</code> models{' '}
              <code>DECIDES_FOR</code>, <code>SUPERSEDES</code>, and{' '}
              <code>FLAGGED_ON</code> edges behind{' '}
              <code>ENABLE_TEAMWORK_GRAPH=true</code> so it degrades gracefully
              on standard tenants.
            </p>
          </div>
        </div>

        <div className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs font-mono space-y-1.5">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <Terminal className="w-3.5 h-3.5" />
            <span>Deploy to Atlassian Cloud</span>
          </div>
          <div>npm run build</div>
          <div>cd forge &amp;&amp; npm install &amp;&amp; npm run build</div>
          <div>forge register &amp;&amp; forge deploy &amp;&amp; forge install</div>
        </div>
      </div>
    </div>
  );
};
