'use client';

import { useState } from 'react';
import { Wrench, CheckCircle2, ExternalLink, Plus } from 'lucide-react';
import {
  createInstallationTaskAction,
  reviewInstallationTaskAction,
  submitQcInspectionAction,
} from './actions';

interface OptionItem { id: string; label: string; }
interface TaskRow {
  id: string;
  survey_id: string;
  stage_name: string;
  pole_sequence: number;
  status: string;
  surveys?: { pole_id: string; village_name: string | null } | null;
  installation_evidence?: { id: string; drive_file_id: string | null; remarks: string | null }[];
}
interface QcRow {
  id: string;
  survey_id: string;
  status: string;
  notes: string | null;
}

export function InstallationsClient({
  tasks,
  qc,
  approvedSurveys,
  installers,
}: {
  tasks: TaskRow[];
  qc: QcRow[];
  approvedSurveys: OptionItem[];
  installers: OptionItem[];
}) {
  const [surveyId, setSurveyId] = useState(approvedSurveys[0]?.id ?? '');
  const [stageName, setStageName] = useState('Foundation Excavation');
  const [poleSeq, setPoleSeq] = useState(1);
  const [installerId, setInstallerId] = useState(installers[0]?.id ?? '');
  const [qcSurveyId, setQcSurveyId] = useState(approvedSurveys[0]?.id ?? '');
  const [qcStatus, setQcStatus] = useState<'approved' | 'rework_required'>('approved');
  const [qcNotes, setQcNotes] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!surveyId) return;
    setBusy(true);
    const res = await createInstallationTaskAction({
      survey_id: surveyId,
      stage_name: stageName,
      pole_sequence: poleSeq,
      assigned_to: installerId || undefined,
    });
    setBusy(false);
    setMsg(res.error ? `Error: ${res.error}` : 'Installation task assigned.');
  }

  async function handleReview(taskId: string, decision: 'approved' | 'rework_required') {
    const notes = window.prompt(decision === 'rework_required' ? 'Enter rework reason:' : 'Optional approval note:') ?? '';
    setBusy(true);
    const res = await reviewInstallationTaskAction({ task_id: taskId, decision, notes });
    setBusy(false);
    setMsg(res.error ? `Review Error: ${res.error}` : `Task marked ${decision}.`);
  }

  async function handleQc(e: React.FormEvent) {
    e.preventDefault();
    if (!qcSurveyId) return;
    setBusy(true);
    const res = await submitQcInspectionAction({ survey_id: qcSurveyId, status: qcStatus, notes: qcNotes });
    setBusy(false);
    setMsg(res.error ? `QC Error: ${res.error}` : 'QC inspection recorded.');
  }

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800">
          {msg}
        </div>
      )}

      <form onSubmit={handleAssign} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <Plus className="h-4 w-4 text-amber-600" />
          <h2>Assign Installation Task</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
          <select value={surveyId} onChange={(e) => setSurveyId(e.target.value)} className="border rounded-lg px-3 py-2">
            {approvedSurveys.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select value={stageName} onChange={(e) => setStageName(e.target.value)} className="border rounded-lg px-3 py-2">
            <option>Foundation Excavation</option>
            <option>Concrete Foundation</option>
            <option>Pole Erection</option>
            <option>Panel &amp; Battery Mounting</option>
            <option>Luminaire &amp; Wiring</option>
            <option>Dusk-to-Dawn Commissioning</option>
          </select>
          <input type="number" min={1} value={poleSeq} onChange={(e) => setPoleSeq(Number(e.target.value) || 1)} className="border rounded-lg px-3 py-2" placeholder="Pole #" />
          <select value={installerId} onChange={(e) => setInstallerId(e.target.value)} className="border rounded-lg px-3 py-2">
            <option value="">Unassigned</option>
            {installers.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
          </select>
          <button disabled={busy} type="submit" className="rounded-lg bg-slate-900 text-white px-4 py-2 font-medium">
            Assign Task
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 mb-3">
            <Wrench className="h-5 w-5 text-amber-600" />
            <h2>Installation Tasks &amp; Evidence ({tasks.length})</h2>
          </div>
          {tasks.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No installation tasks assigned yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {tasks.map((t) => (
                <div key={t.id} className="py-3 flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{t.surveys?.pole_id ?? t.survey_id.slice(0, 8)} · {t.stage_name} (Pole #{t.pole_sequence})</div>
                    <div className="text-slate-500">Status: <b>{t.status.replace('_', ' ')}</b></div>
                    {t.installation_evidence?.[0]?.drive_file_id && (
                      <a
                        href={`https://drive.google.com/file/d/${t.installation_evidence[0].drive_file_id}/view`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-indigo-600 underline mt-0.5"
                      >
                        View Drive Evidence <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  {t.status === 'submitted_for_review' && (
                    <div className="flex gap-1.5">
                      <button disabled={busy} onClick={() => void handleReview(t.id, 'approved')} className="px-2.5 py-1 rounded bg-emerald-600 text-white">Approve</button>
                      <button disabled={busy} onClick={() => void handleReview(t.id, 'rework_required')} className="px-2.5 py-1 rounded bg-amber-600 text-white">Rework</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <h2>QC Inspections ({qc.length})</h2>
          </div>
          <form onSubmit={handleQc} className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <select value={qcSurveyId} onChange={(e) => setQcSurveyId(e.target.value)} className="border rounded-lg px-2 py-1.5">
              {approvedSurveys.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <select value={qcStatus} onChange={(e) => setQcStatus(e.target.value as 'approved' | 'rework_required')} className="border rounded-lg px-2 py-1.5">
              <option value="approved">QC Approved</option>
              <option value="rework_required">Rework Required</option>
            </select>
            <button disabled={busy} type="submit" className="rounded-lg bg-emerald-600 text-white px-3 py-1.5 font-medium">
              Record QC
            </button>
            <input value={qcNotes} onChange={(e) => setQcNotes(e.target.value)} placeholder="QC remarks..." className="sm:col-span-3 border rounded-lg px-2 py-1.5" />
          </form>
          <div className="divide-y divide-slate-100 text-xs">
            {qc.map((q) => (
              <div key={q.id} className="py-2 flex justify-between">
                <span className="font-mono text-slate-700">{q.survey_id.slice(0, 8)} {q.notes ? `· ${q.notes}` : ''}</span>
                <span className="capitalize font-medium text-slate-700">{q.status}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
