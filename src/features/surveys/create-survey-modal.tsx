'use client';

import { useState } from 'react';
import { X, Upload, Loader2, Sparkles, Check, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import type { Project, Village } from '@/types/database';
import type { OcrSurveySuggestion } from '@/app/api/admin/surveys/ocr-photo/route';
import { createSurveyByAdminAction } from './actions';

interface CreateSurveyModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  projects: Project[];
  villages: Village[];
}

export function CreateSurveyModal({
  open,
  onClose,
  onCreated,
  projects,
  villages,
}: CreateSurveyModalProps) {
  const [projectId, setProjectId] = useState('');
  const [villageId, setVillageId] = useState('');
  const [poleId, setPoleId] = useState('');
  const [siteName, setSiteName] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [wattage, setWattage] = useState('Others');
  const [shadingStatus, setShadingStatus] = useState('');
  const [capturedAt, setCapturedAt] = useState('');
  const [remarks, setRemarks] = useState('');
  const [autoApprove, setAutoApprove] = useState(false);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanningOcr, setScanningOcr] = useState(false);
  const [ocrSuggestion, setOcrSuggestion] = useState<OcrSurveySuggestion | null>(null);
  const [ocrWarning, setOcrWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const projectVillages = projectId
    ? villages.filter((v) => v.project_id === projectId)
    : villages;

  const resetAndClose = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setProjectId('');
    setVillageId('');
    setPoleId('');
    setSiteName('');
    setLatitude('');
    setLongitude('');
    setWattage('Others');
    setShadingStatus('');
    setCapturedAt('');
    setRemarks('');
    setAutoApprove(false);
    setPhotoFile(null);
    setPreviewUrl(null);
    setOcrSuggestion(null);
    setOcrWarning(null);
    onClose();
  };

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Image must be 10 MB or smaller');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPhotoFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setOcrSuggestion(null);
    setOcrWarning(null);

    // Run OCR automatically to suggest details (does NOT overwrite fields until confirmed)
    setScanningOcr(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/admin/surveys/ocr-photo', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as {
        suggestion?: OcrSurveySuggestion | null;
        warning?: string;
      };
      if (data.suggestion) {
        setOcrSuggestion(data.suggestion);
      } else if (data.warning) {
        setOcrWarning(data.warning);
      }
    } catch {
      setOcrWarning('OCR scan failed. You can still enter details manually.');
    } finally {
      setScanningOcr(false);
    }
  }

  function applyOcrSuggestion() {
    if (!ocrSuggestion) return;
    if (ocrSuggestion.latitude !== null) setLatitude(String(ocrSuggestion.latitude));
    if (ocrSuggestion.longitude !== null) setLongitude(String(ocrSuggestion.longitude));
    if (ocrSuggestion.site_name) {
      setSiteName(ocrSuggestion.site_name);
    } else if (ocrSuggestion.address && !siteName.trim()) {
      setSiteName(ocrSuggestion.address);
    }
    if (ocrSuggestion.village_name) {
      const match = projectVillages.find(
        (v) => v.name.toLowerCase() === ocrSuggestion.village_name?.toLowerCase()
      );
      if (match) setVillageId(match.id);
    }
    if (ocrSuggestion.captured_at) {
      const parsed = new Date(ocrSuggestion.captured_at);
      if (!Number.isNaN(parsed.getTime())) {
        setCapturedAt(parsed.toISOString().slice(0, 16));
      }
    }
    if (ocrSuggestion.address && !remarks.trim()) {
      setRemarks(`OCR Address: ${ocrSuggestion.address}`);
    }
    toast.success('OCR details applied — please review before saving');
    setOcrSuggestion(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId) {
      toast.error('Please select a project');
      return;
    }
    if (!villageId) {
      toast.error('Please select a village');
      return;
    }
    if (!poleId.trim()) {
      toast.error('Please enter a Pole ID');
      return;
    }
    const latNum = Number(latitude.trim());
    const lngNum = Number(longitude.trim());
    if (
      !latitude.trim() ||
      !longitude.trim() ||
      Number.isNaN(latNum) ||
      Number.isNaN(lngNum) ||
      latNum < -90 ||
      latNum > 90 ||
      lngNum < -180 ||
      lngNum > 180
    ) {
      toast.error('Enter valid Latitude (-90 to 90) and Longitude (-180 to 180)');
      return;
    }

    setSaving(true);
    try {
      const res = await createSurveyByAdminAction({
        project_id: projectId,
        village_id: villageId,
        pole_id: poleId.trim(),
        site_name: siteName.trim() || undefined,
        latitude: latNum,
        longitude: lngNum,
        recommended_wattage: wattage.trim() || 'Others',
        shading_status: shadingStatus.trim() || undefined,
        remarks: remarks.trim() || undefined,
        captured_at: capturedAt ? new Date(capturedAt).toISOString() : undefined,
        auto_approve: autoApprove,
      });

      if (res.error || !res.surveyId) {
        toast.error(res.error ?? 'Failed to create survey');
        return;
      }

      if (photoFile) {
        const fd = new FormData();
        fd.append('survey_id', res.surveyId);
        fd.append('file', photoFile);
        const uploadRes = await fetch('/api/admin/surveys/upload-photo', {
          method: 'POST',
          body: fd,
        });
        if (!uploadRes.ok) {
          const errBody = (await uploadRes.json().catch(() => null)) as { error?: string } | null;
          toast.warning(
            `Survey created, but photo upload failed: ${errBody?.error ?? 'Unknown error'}`
          );
        } else {
          toast.success('Survey and geotagged photo saved');
        }
      } else {
        toast.success('Survey created');
      }

      onCreated();
      resetAndClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">New Survey</h2>
            <p className="text-xs text-slate-500">
              Upload a geotagged photo for OCR suggestions or enter details manually.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Geotagged Photo Upload + OCR */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
              Geotagged Photo
            </label>
            <label className="flex cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-4 transition hover:border-amber-400 hover:bg-amber-50/30">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
              />
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Preview"
                  className="h-20 w-20 rounded-lg border border-slate-200 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                  <Upload className="h-6 w-6" />
                </div>
              )}
              <div className="flex-1">
                <p className="text-sm font-semibold text-slate-800">
                  {photoFile ? photoFile.name : 'Click to upload geotagged photo'}
                </p>
                <p className="text-xs text-slate-500">
                  JPG/PNG up to 10 MB · Automatically scanned with OCR for GPS &amp; address
                </p>
              </div>
              {scanningOcr && (
                <div className="flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Scanning…
                </div>
              )}
            </label>

            {ocrSuggestion && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 text-xs text-amber-950">
                    <p className="flex items-center gap-1.5 font-bold text-amber-900">
                      <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                      OCR Suggestions Detected ({ocrSuggestion.confidence} confidence)
                    </p>
                    {(ocrSuggestion.latitude !== null || ocrSuggestion.longitude !== null) && (
                      <p className="flex items-center gap-1 font-mono">
                        <MapPin className="h-3 w-3 text-amber-600" />
                        Lat: {ocrSuggestion.latitude ?? '—'}, Lng: {ocrSuggestion.longitude ?? '—'}
                      </p>
                    )}
                    {ocrSuggestion.site_name && <p>Site: {ocrSuggestion.site_name}</p>}
                    {ocrSuggestion.village_name && <p>Village: {ocrSuggestion.village_name}</p>}
                    {ocrSuggestion.address && <p>Address: {ocrSuggestion.address}</p>}
                    {ocrSuggestion.captured_at && <p>Captured: {ocrSuggestion.captured_at}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOcrSuggestion(null)}
                      className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      onClick={applyOcrSuggestion}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Confirm &amp; Autofill
                    </button>
                  </div>
                </div>
              </div>
            )}

            {ocrWarning && !ocrSuggestion && (
              <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
                {ocrWarning}
              </p>
            )}
          </div>

          {/* Project & Village */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Project <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setVillageId('');
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              >
                <option value="">Select project…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Village <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={villageId}
                onChange={(e) => setVillageId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              >
                <option value="">Select village…</option>
                {projectVillages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Pole ID & Site Name */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Pole ID <span className="text-rose-500">*</span>
              </label>
              <input
                required
                value={poleId}
                onChange={(e) => setPoleId(e.target.value)}
                placeholder="e.g. POLE-001"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Site Name</label>
              <input
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="e.g. Near Panchayat Bhawan"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Latitude & Longitude */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Latitude <span className="text-rose-500">*</span>
              </label>
              <input
                required
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="e.g. 28.613939"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Longitude <span className="text-rose-500">*</span>
              </label>
              <input
                required
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="e.g. 77.209021"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Wattage, Shading, Captured At */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Wattage</label>
              <input
                value={wattage}
                onChange={(e) => setWattage(e.target.value)}
                placeholder="Others"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Shading</label>
              <input
                value={shadingStatus}
                onChange={(e) => setShadingStatus(e.target.value)}
                placeholder="Clear / Partial"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Captured At</label>
              <input
                type="datetime-local"
                value={capturedAt}
                onChange={(e) => setCapturedAt(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Remarks & Auto-approve */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Remarks</label>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Any observations or notes…"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={autoApprove}
              onChange={(e) => setAutoApprove(e.target.checked)}
              className="h-4 w-4 rounded accent-amber-600"
            />
            Mark as <span className="font-semibold text-emerald-700">approved</span> immediately
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? 'Saving…' : 'Create Survey'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
