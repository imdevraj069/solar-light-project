'use client';

import { useState } from 'react';
import {
  Search,
  Eye,
  CheckCircle2,
  XCircle,
  ArrowLeftRight,
  Trash2,
  X,
  ExternalLink,
} from 'lucide-react';
import { toast } from 'sonner';
import type { Project, Village, Survey, SurveyMedia, Profile, ProjectAgent } from '@/types/database';
import { submitSurveyReviewAction, deleteSurveyAction } from './actions';

export interface SurveyWithRelations extends Survey {
  survey_media?: Pick<SurveyMedia, 'drive_file_id' | 'thumbnail_drive_file_id'>[];
}

interface SurveysClientProps {
  surveys: SurveyWithRelations[];
  projects: Project[];
  villages: Village[];
  agents: Profile[];
  assignments: ProjectAgent[];
  isSuperAdmin: boolean;
}

export function SurveysClient({
  surveys,
  projects,
  villages,
  agents,
  assignments,
  isSuperAdmin,
}: SurveysClientProps) {
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedSurvey, setSelectedSurvey] =
    useState<SurveyWithRelations | null>(null);
  const [reason, setReason] = useState('');
  const [suggestedLat, setSuggestedLat] = useState('');
  const [suggestedLng, setSuggestedLng] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filtered = surveys.filter((s) => {
    if (projectFilter !== 'all' && s.project_id !== projectFilter) return false;
    if (agentFilter !== 'all' && s.agent_id !== agentFilter) return false;
    if (statusFilter !== 'all' && s.review_status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchPole = s.pole_id.toLowerCase().includes(q);
      const matchSite = (s.site_name ?? '').toLowerCase().includes(q);
      if (!matchPole && !matchSite) return false;
    }
    return true;
  });

  async function handleReview(
    decision: 'approved' | 'rejected' | 'shifting_requested'
  ) {
    if (!selectedSurvey) return;
    const latNum = suggestedLat.trim() ? Number(suggestedLat.trim()) : undefined;
    const lngNum = suggestedLng.trim() ? Number(suggestedLng.trim()) : undefined;
    if (decision === 'shifting_requested' && (latNum == null || lngNum == null || Number.isNaN(latNum) || Number.isNaN(lngNum))) {
      toast.error('Enter valid Suggested Latitude & Longitude for shifting');
      return;
    }
    setSubmitting(true);
    const res = await submitSurveyReviewAction({
      survey_id: selectedSurvey.id,
      decision,
      reason,
      suggested_latitude: latNum,
      suggested_longitude: lngNum,
    });
    setSubmitting(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    toast.success(`Survey marked as ${decision.replace('_', ' ')}`);
    setSelectedSurvey(null);
    setReason('');
    setSuggestedLat('');
    setSuggestedLng('');
  }

  const getDriveId = (s: SurveyWithRelations) =>
    s.survey_media?.[0]?.drive_file_id ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Surveys & Review</h1>
        <p className="text-sm text-slate-500">
          Inspect geotagged field submissions and approve, reject, or request
          shifting.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            placeholder="Search by Pole ID or site name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        >
          <option value="all">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        >
          <option value="all">All Agents</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.full_name || a.email}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        >
          <option value="all">All Statuses</option>
          <option value="submitted">Submitted</option>
          <option value="under_review">Under Review</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="shifting_requested">Shifting Requested</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Pole ID</th>
                <th className="px-4 py-3">Project / Village</th>
                <th className="px-4 py-3">Agent</th>
                <th className="px-4 py-3">Coordinates</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No matching surveys found.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const effectiveProjectId =
                    s.project_id ??
                    assignments.find((a) => a.agent_id === s.agent_id)?.project_id;
                  const proj = projects.find((p) => p.id === effectiveProjectId);
                  const vil = villages.find((v) => v.id === s.village_id);
                  const ag = agents.find((a) => a.id === s.agent_id);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {s.pole_id}
                        {s.site_name && (
                          <p className="text-xs text-slate-500 font-normal">
                            {s.site_name}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <p>{proj?.name ?? '—'}</p>
                        <p className="text-xs text-slate-500">
                          {vil?.name ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {ag?.full_name ?? 'Agent'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">
                        {s.latitude.toFixed(5)}, {s.longitude.toFixed(5)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-800 capitalize">
                          {s.review_status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => setSelectedSurvey(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-amber-400 hover:bg-slate-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review Modal */}
      {selectedSurvey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">
                Review Survey: {selectedSurvey.pole_id}
              </h3>
              <button
                onClick={() => setSelectedSurvey(null)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {getDriveId(selectedSurvey) ? (
              <div className="space-y-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`https://drive.google.com/thumbnail?id=${getDriveId(selectedSurvey)}&sz=w1200`}
                  alt={selectedSurvey.pole_id}
                  className="w-full max-h-80 object-contain rounded-xl bg-slate-50 border border-slate-200"
                />
                <a
                  href={`https://drive.google.com/file/d/${getDriveId(selectedSurvey)}/view`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-amber-400 hover:underline"
                >
                  Open full-resolution in Google Drive
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                No Google Drive photo linked yet.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <span className="text-slate-500">Coordinates:</span>{' '}
                <span className="text-slate-800 font-mono">
                  {selectedSurvey.latitude}, {selectedSurvey.longitude}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Wattage:</span>{' '}
                <span className="text-slate-800">
                  {selectedSurvey.recommended_wattage ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Shading:</span>{' '}
                <span className="text-slate-800">
                  {selectedSurvey.shading_status ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Remarks:</span>{' '}
                <span className="text-slate-800">
                  {selectedSurvey.remarks ?? '—'}
                </span>
              </div>
              {selectedSurvey.review_status === 'shifting_requested' &&
                selectedSurvey.suggested_latitude != null &&
                selectedSurvey.suggested_longitude != null && (
                  <div className="col-span-2">
                    <span className="text-purple-400">Suggested Shift:</span>{' '}
                    <span className="text-purple-300 font-mono">
                      {selectedSurvey.suggested_latitude},{' '}
                      {selectedSurvey.suggested_longitude}
                    </span>
                  </div>
                )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="Suggested Lat (for shifting)"
                value={suggestedLat}
                onChange={(e) => setSuggestedLat(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-purple-500 focus:outline-none"
              />
              <input
                placeholder="Suggested Lng (for shifting)"
                value={suggestedLng}
                onChange={(e) => setSuggestedLng(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-purple-500 focus:outline-none"
              />
            </div>

            <textarea
              rows={2}
              placeholder="Review notes / reason (optional for approval, recommended for rejection or shifting)..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />

            <div className="flex flex-wrap gap-2 justify-end">
              {isSuperAdmin && (
                <button
                  disabled={submitting}
                  onClick={async () => {
                    if (!confirm(`Delete survey ${selectedSurvey.pole_id}?`)) return;
                    setSubmitting(true);
                    const res = await deleteSurveyAction(selectedSurvey.id);
                    setSubmitting(false);
                    if (res.error) toast.error(res.error);
                    else {
                      toast.success('Survey deleted');
                      setSelectedSurvey(null);
                    }
                  }}
                  className="mr-auto inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white px-3 py-2 text-xs font-medium"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete Survey
                </button>
              )}
              <button
                disabled={submitting}
                onClick={() => handleReview('rejected')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 px-3 py-2 text-xs font-medium"
              >
                <XCircle className="h-4 w-4" />
                Reject
              </button>
              <button
                disabled={submitting}
                onClick={() => handleReview('shifting_requested')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 border border-purple-500/30 px-3 py-2 text-xs font-medium"
              >
                <ArrowLeftRight className="h-4 w-4" />
                Request Shifting
              </button>
              <button
                disabled={submitting}
                onClick={() => handleReview('approved')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2 text-xs font-semibold"
              >
                <CheckCircle2 className="h-4 w-4" />
                Approve
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
