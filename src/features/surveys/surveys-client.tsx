'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search,
  Eye,
  CheckCircle2,
  XCircle,
  ArrowLeftRight,
  Trash2,
  X,
  ExternalLink,
  Upload,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import type { Project, Village, Survey, SurveyMedia, Profile, ProjectAgent } from '@/types/database';
import { submitSurveyReviewAction, deleteSurveyAction, updateSurveyDetailsAction } from './actions';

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
  const router = useRouter();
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
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({
    pole_id: '',
    site_name: '',
    latitude: '',
    longitude: '',
    recommended_wattage: '',
    shading_status: '',
    remarks: '',
  });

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

      {/* E-Commerce Style Card Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-500">
          No matching surveys found.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((s) => {
            const effectiveProjectId =
              s.project_id ??
              assignments.find((a) => a.agent_id === s.agent_id)?.project_id;
            const proj = projects.find((p) => p.id === effectiveProjectId);
            const vil = villages.find((v) => v.id === s.village_id);
            const ag = agents.find((a) => a.id === s.agent_id);
            const driveId = getDriveId(s);
            const isDeleting = Boolean(deletingIds[s.id]);
            const statusClass =
              s.review_status === 'approved'
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : s.review_status === 'rejected'
                ? 'bg-red-100 text-red-800 border-red-200'
                : s.review_status === 'shifting_requested'
                ? 'bg-purple-100 text-purple-800 border-purple-200'
                : s.review_status === 'under_review'
                ? 'bg-blue-100 text-blue-800 border-blue-200'
                : 'bg-amber-100 text-amber-800 border-amber-200';
            return (
              <div
                key={s.id}
                aria-busy={isDeleting}
                className={`relative group rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm hover:shadow-md transition flex flex-col ${
                  isDeleting ? 'pointer-events-none opacity-50' : ''
                }`}
              >
                {isDeleting && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 backdrop-blur-[1px]">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white shadow">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Deleting...
                    </span>
                  </div>
                )}
                <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden">
                  {driveId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`https://drive.google.com/thumbnail?id=${driveId}&sz=w600`}
                      alt={s.pole_id}
                      loading="lazy"
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                      No photo
                    </div>
                  )}
                  <span
                    className={`absolute top-2.5 right-2.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize shadow-sm ${statusClass}`}
                  >
                    {s.review_status.replace('_', ' ')}
                  </span>
                </div>

                <div className="p-3.5 flex-1 flex flex-col gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900 text-sm truncate">
                      {s.pole_id}
                    </h3>
                    <p className="text-xs text-slate-500 truncate">
                      {s.site_name || vil?.name || 'Unnamed site'}
                    </p>
                  </div>

                  <div className="space-y-1 text-xs text-slate-600">
                    <p className="truncate">
                      <span className="text-slate-400">Project:</span>{' '}
                      <span className="font-medium text-slate-800">{proj?.name ?? '—'}</span>
                    </p>
                    <p className="truncate">
                      <span className="text-slate-400">Village:</span>{' '}
                      <span>{vil?.name ?? '—'}</span>
                    </p>
                    <p className="truncate">
                      <span className="text-slate-400">Agent:</span>{' '}
                      <span>{ag?.full_name ?? 'Agent'}</span>
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 truncate">
                      {s.latitude.toFixed(5)}, {s.longitude.toFixed(5)}
                    </p>
                  </div>

                  <div className="mt-auto pt-2 flex items-center justify-between gap-2 border-t border-slate-100">
                    <span className="text-[11px] font-medium text-slate-500">
                      {s.recommended_wattage ? `${s.recommended_wattage}` : '—'}
                    </span>
                    <button
                      onClick={() => setSelectedSurvey(s)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Review
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Review Modal */}
      {selectedSurvey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    href={`https://drive.google.com/file/d/${getDriveId(selectedSurvey)}/view`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-amber-700 hover:underline"
                  >
                    Open full-resolution in Google Drive
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <label
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800 ${
                      uploadingPhoto ? 'pointer-events-none opacity-60' : ''
                    }`}
                  >
                    {uploadingPhoto ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Uploading...
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        Replace Photo
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingPhoto}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setUploadingPhoto(true);
                        try {
                          const fd = new FormData();
                          fd.append('survey_id', selectedSurvey.id);
                          fd.append('file', f);
                          const res = await fetch('/api/admin/surveys/upload-photo', {
                            method: 'POST',
                            body: fd,
                          });
                          const data = (await res.json()) as {
                            drive_file_id?: string;
                            error?: string;
                          };
                          if (!res.ok || !data.drive_file_id) {
                            toast.error(data.error || 'Upload failed');
                            return;
                          }
                          setSelectedSurvey({
                            ...selectedSurvey,
                            survey_media: [{ drive_file_id: data.drive_file_id, thumbnail_drive_file_id: null }],
                          });
                          toast.success('Photo replaced on Google Drive');
                          router.refresh();
                        } catch {
                          toast.error('Upload failed');
                        } finally {
                          setUploadingPhoto(false);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center space-y-3">
                <p className="text-xs text-slate-500">
                  No Google Drive photo linked yet.
                </p>
                <label
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white ${
                    uploadingPhoto ? 'pointer-events-none opacity-60' : ''
                  }`}
                >
                  {uploadingPhoto ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      Add Photo
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingPhoto}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadingPhoto(true);
                      try {
                        const fd = new FormData();
                        fd.append('survey_id', selectedSurvey.id);
                        fd.append('file', f);
                        const res = await fetch('/api/admin/surveys/upload-photo', {
                          method: 'POST',
                          body: fd,
                        });
                        const data = (await res.json()) as {
                          drive_file_id?: string;
                          error?: string;
                        };
                        if (!res.ok || !data.drive_file_id) {
                          toast.error(data.error || 'Upload failed');
                          return;
                        }
                        setSelectedSurvey({
                          ...selectedSurvey,
                          survey_media: [{ drive_file_id: data.drive_file_id, thumbnail_drive_file_id: null }],
                        });
                        toast.success('Photo uploaded to Google Drive');
                        router.refresh();
                      } catch {
                        toast.error('Upload failed');
                      } finally {
                        setUploadingPhoto(false);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Survey Details</span>
                <button
                  type="button"
                  onClick={() => {
                    if (!editMode) {
                      setEditForm({
                        pole_id: selectedSurvey.pole_id,
                        site_name: selectedSurvey.site_name ?? '',
                        latitude: String(selectedSurvey.latitude),
                        longitude: String(selectedSurvey.longitude),
                        recommended_wattage: selectedSurvey.recommended_wattage ?? '',
                        shading_status: selectedSurvey.shading_status ?? '',
                        remarks: selectedSurvey.remarks ?? '',
                      });
                    }
                    setEditMode(!editMode);
                  }}
                  className="text-xs font-semibold text-amber-700 hover:underline"
                >
                  {editMode ? 'Cancel Edit' : 'Edit Details'}
                </button>
              </div>
              {editMode ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <input
                    placeholder="Pole ID"
                    value={editForm.pole_id}
                    onChange={(e) => setEditForm({ ...editForm, pole_id: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
                  />
                  <input
                    placeholder="Site Name"
                    value={editForm.site_name}
                    onChange={(e) => setEditForm({ ...editForm, site_name: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
                  />
                  <input
                    placeholder="Latitude"
                    value={editForm.latitude}
                    onChange={(e) => setEditForm({ ...editForm, latitude: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900"
                  />
                  <input
                    placeholder="Longitude"
                    value={editForm.longitude}
                    onChange={(e) => setEditForm({ ...editForm, longitude: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900"
                  />
                  <input
                    placeholder="Wattage"
                    value={editForm.recommended_wattage}
                    onChange={(e) => setEditForm({ ...editForm, recommended_wattage: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
                  />
                  <input
                    placeholder="Shading"
                    value={editForm.shading_status}
                    onChange={(e) => setEditForm({ ...editForm, shading_status: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
                  />
                  <input
                    placeholder="Remarks"
                    value={editForm.remarks}
                    onChange={(e) => setEditForm({ ...editForm, remarks: e.target.value })}
                    className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      const lat = Number(editForm.latitude);
                      const lng = Number(editForm.longitude);
                      if (!editForm.pole_id.trim() || Number.isNaN(lat) || Number.isNaN(lng)) {
                        toast.error('Valid Pole ID, Latitude, and Longitude are required');
                        return;
                      }
                      setSubmitting(true);
                      const res = await updateSurveyDetailsAction({
                        survey_id: selectedSurvey.id,
                        pole_id: editForm.pole_id,
                        site_name: editForm.site_name,
                        latitude: lat,
                        longitude: lng,
                        recommended_wattage: editForm.recommended_wattage,
                        shading_status: editForm.shading_status,
                        remarks: editForm.remarks,
                      });
                      setSubmitting(false);
                      if (res.error) toast.error(res.error);
                      else {
                        toast.success('Survey details updated');
                        setSelectedSurvey({
                          ...selectedSurvey,
                          pole_id: editForm.pole_id.trim(),
                          site_name: editForm.site_name.trim() || null,
                          latitude: lat,
                          longitude: lng,
                          recommended_wattage: editForm.recommended_wattage.trim() || null,
                          shading_status: editForm.shading_status.trim() || null,
                          remarks: editForm.remarks.trim() || null,
                        });
                        setEditMode(false);
                      }
                    }}
                    className="col-span-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold py-1.5"
                  >
                    {submitting ? 'Saving...' : 'Save Details'}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 text-xs">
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
                        <span className="text-purple-700 font-medium">Suggested Shift:</span>{' '}
                        <span className="text-purple-800 font-mono">
                          {selectedSurvey.suggested_latitude},{' '}
                          {selectedSurvey.suggested_longitude}
                        </span>
                      </div>
                    )}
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

            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>Or pick the new location visually on the map:</span>
              <a
                href="/admin/locations"
                className="font-semibold text-purple-700 hover:underline"
              >
                Open Locations Map →
              </a>
            </div>

            <textarea
              rows={2}
              placeholder="Review notes / reason (optional for approval, recommended for rejection or shifting)..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />

            <div className="flex flex-wrap gap-2 justify-end">
              <button
                disabled={submitting || Boolean(deletingIds[selectedSurvey.id])}
                onClick={async () => {
                  if (!confirm(`Delete survey ${selectedSurvey.pole_id}?`)) return;
                  const targetId = selectedSurvey.id;
                  setDeletingIds((prev) => ({ ...prev, [targetId]: true }));
                  setSubmitting(true);
                  try {
                    const res = await deleteSurveyAction(targetId);
                    if (res.error) toast.error(res.error);
                    else {
                      toast.success('Survey deleted');
                      setSelectedSurvey(null);
                      router.refresh();
                    }
                  } finally {
                    setSubmitting(false);
                    setDeletingIds((prev) => ({ ...prev, [targetId]: false }));
                  }
                }}
                className="mr-auto inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white px-3 py-2 text-xs font-medium"
              >
                {deletingIds[selectedSurvey.id] ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    Delete Survey
                  </>
                )}
              </button>
              <button
                disabled={submitting}
                onClick={() => handleReview('rejected')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 px-3 py-2 text-xs font-medium"
              >
                <XCircle className="h-4 w-4" />
                Reject
              </button>
              <button
                disabled={submitting}
                onClick={() => handleReview('shifting_requested')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 px-3 py-2 text-xs font-medium"
              >
                <ArrowLeftRight className="h-4 w-4" />
                Request Shifting
              </button>
              <button
                disabled={submitting}
                onClick={() => handleReview('approved')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold"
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
