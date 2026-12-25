'use client';

import { useState } from 'react';
import { FolderPlus, MapPinPlus, Building2, Loader2, Pencil, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Project, Village } from '@/types/database';
import { createProjectAction, updateProjectAction, createVillageAction } from './actions';

interface ProjectsClientProps {
  initialProjects: Project[];
  initialVillages: Village[];
}

export function ProjectsClient({
  initialProjects,
  initialVillages,
}: ProjectsClientProps) {
  const [projects, setProjects] = useState<Project[]>(initialProjects);
  const [villages, setVillages] = useState<Village[]>(initialVillages);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    initialProjects[0]?.id ?? ''
  );

  // New Project Form
  const [pName, setPName] = useState('');
  const [pCode, setPCode] = useState('');
  const [pWhName, setPWhName] = useState('');
  const [pWhLat, setPWhLat] = useState('');
  const [pWhLng, setPWhLng] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);

  // New Village Form
  const [vName, setVName] = useState('');
  const [vCode, setVCode] = useState('');
  const [creatingVillage, setCreatingVillage] = useState(false);

  // Edit Project Modal
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [editPName, setEditPName] = useState('');
  const [editPCode, setEditPCode] = useState('');
  const [editWhName, setEditWhName] = useState('');
  const [editWhUrl, setEditWhUrl] = useState('');
  const [editWhLat, setEditWhLat] = useState('');
  const [editWhLng, setEditWhLng] = useState('');
  const [resolvingWh, setResolvingWh] = useState(false);
  const [savingProject, setSavingProject] = useState(false);

  async function resolveWhMapUrl(url: string) {
    setEditWhUrl(url);
    const direct = url.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (direct) {
      setEditWhLat(direct[1]);
      setEditWhLng(direct[2]);
      return;
    }
    if (!url.startsWith('http')) return;
    setResolvingWh(true);
    try {
      const res = await fetch('/api/resolve-map-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const d = (await res.json()) as { lat?: number; lng?: number };
      if (d.lat != null && d.lng != null) {
        setEditWhLat(String(d.lat));
        setEditWhLng(String(d.lng));
        toast.success('Coordinates resolved from Google Maps URL');
      }
    } catch {
      // ignore
    } finally {
      setResolvingWh(false);
    }
  }

  async function handleSaveProject(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProject) return;
    setSavingProject(true);
    const res = await updateProjectAction({
      id: editingProject.id,
      name: editPName,
      code: editPCode,
      warehouse_name: editWhName.trim() || undefined,
      warehouse_latitude: editWhLat.trim() ? Number(editWhLat.trim()) : null,
      warehouse_longitude: editWhLng.trim() ? Number(editWhLng.trim()) : null,
    });
    setSavingProject(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    if (res.data) {
      setProjects((prev) =>
        prev.map((p) => (p.id === editingProject.id ? (res.data as Project) : p))
      );
      setEditingProject(null);
      toast.success('Project updated');
    }
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setCreatingProject(true);
    const res = await createProjectAction({
      name: pName,
      code: pCode,
      warehouse_name: pWhName.trim() || undefined,
      warehouse_latitude: pWhLat.trim() ? Number(pWhLat.trim()) : null,
      warehouse_longitude: pWhLng.trim() ? Number(pWhLng.trim()) : null,
    });
    setCreatingProject(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }
    if (res.data) {
      setProjects((prev) => [res.data as Project, ...prev]);
      setSelectedProjectId((res.data as Project).id);
      setPName('');
      setPCode('');
      setPWhName('');
      setPWhLat('');
      setPWhLng('');
      toast.success('Project created');
    }
  }

  async function handleCreateVillage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProjectId) {
      toast.error('Please select a project first');
      return;
    }
    setCreatingVillage(true);
    const res = await createVillageAction({
      project_id: selectedProjectId,
      name: vName,
      code: vCode,
    });
    setCreatingVillage(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }
    if (res.data) {
      setVillages((prev) => [...prev, res.data as Village]);
      setVName('');
      setVCode('');
      toast.success('Village added');
    }
  }

  const filteredVillages = villages.filter(
    (v) => v.project_id === selectedProjectId
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Projects & Villages</h1>
        <p className="text-sm text-slate-500">
          Manage solar deployment projects (e.g. Prayagraj, Aurangabad) and their
          villages.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Projects Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <Building2 className="h-5 w-5 text-amber-400" />
            <h2>Projects ({projects.length})</h2>
          </div>

          <form onSubmit={handleCreateProject} className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="Project Name (e.g. Aurangabad)"
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              className="col-span-2 sm:col-span-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <input
              required
              placeholder="Code (e.g. PRJ-AUR)"
              value={pCode}
              onChange={(e) => setPCode(e.target.value)}
              className="col-span-2 sm:col-span-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <div className="col-span-2 grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
              <input
                placeholder="Warehouse name (optional)"
                value={pWhName}
                onChange={(e) => setPWhName(e.target.value)}
                className="sm:col-span-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-500"
              />
              <input
                placeholder="Lat (opt)"
                value={pWhLat}
                onChange={(e) => setPWhLat(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500"
              />
              <input
                placeholder="Lng (opt)"
                value={pWhLng}
                onChange={(e) => setPWhLng(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500"
              />
            </div>
            <button
              type="submit"
              disabled={creatingProject}
              className="col-span-2 flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold py-2 text-sm transition"
            >
              {creatingProject ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FolderPlus className="h-4 w-4" />
              )}
              Add Project
            </button>
          </form>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {projects.map((p) => (
              <button
                key={p.id}
                onClick={() => setSelectedProjectId(p.id)}
                className={`w-full text-left rounded-lg border p-3 transition ${
                  selectedProjectId === p.id
                    ? 'border-amber-500/50 bg-amber-500/10'
                    : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sm text-slate-900">
                    {p.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-amber-400">
                      {p.code ?? 'NO-CODE'}
                    </span>
                    <span
                      role="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingProject(p);
                        setEditPName(p.name);
                        setEditPCode(p.code ?? '');
                      }}
                      className="p-1 rounded hover:bg-slate-100 text-slate-500 hover:text-amber-400"
                      title="Edit project"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
                {(p.district || p.state) && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    {[p.district, p.state].filter(Boolean).join(', ')}
                  </p>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Villages Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-slate-900 font-semibold">
              <MapPinPlus className="h-5 w-5 text-emerald-400" />
              <h2>Villages ({filteredVillages.length})</h2>
            </div>
            <span className="text-xs text-slate-500">
              {projects.find((p) => p.id === selectedProjectId)?.name ??
                'Select a project'}
            </span>
          </div>

          <form onSubmit={handleCreateVillage} className="flex gap-2">
            <input
              required
              placeholder="Village Name"
              value={vName}
              onChange={(e) => setVName(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <input
              placeholder="Code (opt)"
              value={vCode}
              onChange={(e) => setVCode(e.target.value)}
              className="w-28 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingVillage || !selectedProjectId}
              className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold px-4 py-2 text-sm transition"
            >
              {creatingVillage ? '...' : 'Add'}
            </button>
          </form>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {filteredVillages.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No villages in this project yet.
              </p>
            ) : (
              filteredVillages.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
                >
                  <span className="text-sm text-slate-800">{v.name}</span>
                  {v.code && (
                    <span className="text-xs font-mono text-slate-500">
                      {v.code}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {editingProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Edit Project</h3>
              <button
                onClick={() => setEditingProject(null)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProject} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Project Name
                </label>
                <input
                  required
                  value={editPName}
                  onChange={(e) => setEditPName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Project Code
                </label>
                <input
                  required
                  value={editPCode}
                  onChange={(e) => setEditPCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Warehouse Location (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (!navigator.geolocation) {
                        toast.error('Geolocation not supported');
                        return;
                      }
                      navigator.geolocation.getCurrentPosition(
                        (pos) => {
                          setEditWhLat(pos.coords.latitude.toFixed(6));
                          setEditWhLng(pos.coords.longitude.toFixed(6));
                          if (!editWhName.trim()) setEditWhName('Project Warehouse');
                          toast.success('Current location filled');
                        },
                        (err) => toast.error(err.message)
                      );
                    }}
                    className="text-[11px] font-semibold text-amber-700 hover:underline"
                  >
                    Use My Location
                  </button>
                </div>
                <input
                  placeholder="Warehouse Name (e.g. Prayagraj Central Hub)"
                  value={editWhName}
                  onChange={(e) => setEditWhName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                />
                <input
                  placeholder="Paste Google Maps URL (auto-resolves lat/lng)"
                  value={editWhUrl}
                  onChange={(e) => void resolveWhMapUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                />
                {resolvingWh && (
                  <p className="text-[11px] text-amber-700">Resolving Google Maps URL...</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <input
                    placeholder="Latitude"
                    value={editWhLat}
                    onChange={(e) => setEditWhLat(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                  <input
                    placeholder="Longitude"
                    value={editWhLng}
                    onChange={(e) => setEditWhLng(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </div>
                {editWhLat && editWhLng && !Number.isNaN(Number(editWhLat)) && !Number.isNaN(Number(editWhLng)) && (
                  <div className="overflow-hidden rounded-lg border border-slate-200 h-40">
                    <iframe
                      title="Warehouse Location Preview"
                      className="h-full w-full"
                      src={`https://www.openstreetmap.org/export/embed.html?bbox=${Number(editWhLng) - 0.01},${Number(editWhLat) - 0.01},${Number(editWhLng) + 0.01},${Number(editWhLat) + 0.01}&layer=mapnik&marker=${Number(editWhLat)},${Number(editWhLng)}`}
                    />
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProject(null)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProject}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-4 py-2 text-xs"
                >
                  {savingProject ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
