'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Layers, CheckCircle2, Loader2, Trash2, Pencil, X } from 'lucide-react';
import { toast } from 'sonner';
import type {
  Project,
  Village,
  Survey,
  Cluster,
  ClusterLocation,
  ProjectAgent,
} from '@/types/database';
import { createClusterAction, finalizeClusterAction, deleteClusterAction, updateClusterAction } from './actions';

interface ClustersClientProps {
  projects: Project[];
  villages: Village[];
  approvedSurveys: Survey[];
  clusters: Cluster[];
  clusterLocations: ClusterLocation[];
  assignments: ProjectAgent[];
}

export function ClustersClient({
  projects,
  villages,
  approvedSurveys,
  clusters,
  clusterLocations,
  assignments,
}: ClustersClientProps) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [clusterName, setClusterName] = useState('');
  const [clusterCode, setClusterCode] = useState('');
  const [dropName, setDropName] = useState('');
  const [dropLat, setDropLat] = useState('');
  const [dropLng, setDropLng] = useState('');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingCluster, setEditingCluster] = useState<Cluster | null>(null);
  const [editClName, setEditClName] = useState('');
  const [editClCode, setEditClCode] = useState('');
  const [editClIds, setEditClIds] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const projectSurveys = approvedSurveys.filter((s) => {
    const effectiveProjectId =
      s.project_id ??
      assignments.find((a) => a.agent_id === s.agent_id)?.project_id;
    return effectiveProjectId === projectId;
  });

  function toggleSurvey(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleCreateCluster(e: React.FormEvent) {
    e.preventDefault();
    if (selectedIds.length === 0) {
      toast.error('Select at least one approved location');
      return;
    }
    setCreating(true);
    const res = await createClusterAction({
      project_id: projectId,
      name: clusterName,
      code: clusterCode,
      survey_ids: selectedIds,
      drop_location_name: dropName.trim() || undefined,
      drop_latitude: dropLat.trim() ? Number(dropLat.trim()) : null,
      drop_longitude: dropLng.trim() ? Number(dropLng.trim()) : null,
    });
    setCreating(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    toast.success(`Cluster created with ${selectedIds.length} locations`);
    setClusterName('');
    setClusterCode('');
    setDropName('');
    setDropLat('');
    setDropLng('');
    setSelectedIds([]);
  }

  async function handleFinalize(clusterId: string) {
    const res = await finalizeClusterAction(clusterId);
    if (res.error) toast.error(res.error);
    else toast.success('Cluster finalized');
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Location Clusters</h1>
        <p className="text-sm text-slate-500">
          Group finalized (approved) survey locations into installation clusters.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Select Approved Locations */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">
              Approved Locations ({projectSurveys.length})
            </h2>
            <select
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setSelectedIds([]);
              }}
              className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleCreateCluster} className="flex flex-wrap gap-2">
            <input
              required
              placeholder="Cluster Name (e.g. North Zone Batch 1)"
              value={clusterName}
              onChange={(e) => setClusterName(e.target.value)}
              className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
            />
            <input
              placeholder="Code (opt)"
              value={clusterCode}
              onChange={(e) => setClusterCode(e.target.value)}
              className="w-28 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={creating || selectedIds.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold px-4 py-2 text-sm"
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Create ({selectedIds.length})
            </button>
            <div className="w-full grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
              <input
                placeholder="Drop location name (opt)"
                value={dropName}
                onChange={(e) => setDropName(e.target.value)}
                className="sm:col-span-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-500"
              />
              <input
                placeholder="Drop lat (opt)"
                value={dropLat}
                onChange={(e) => setDropLat(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500"
              />
              <input
                placeholder="Drop lng (opt)"
                value={dropLng}
                onChange={(e) => setDropLng(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-500"
              />
            </div>
          </form>

          <div className="space-y-2 max-h-96 overflow-y-auto">
            {projectSurveys.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No approved locations in this project yet. Approve surveys first.
              </p>
            ) : (
              projectSurveys.map((s) => {
                const vil = villages.find((v) => v.id === s.village_id);
                const checked = selectedIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={`flex items-center justify-between rounded-lg border p-3 cursor-pointer transition ${
                      checked
                        ? 'border-amber-500/50 bg-amber-500/10'
                        : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSurvey(s.id)}
                        className="rounded border-slate-600"
                      />
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          {s.pole_id}
                        </p>
                        <p className="text-xs text-slate-500">
                          {vil?.name ?? '—'} · {s.latitude.toFixed(5)},{' '}
                          {s.longitude.toFixed(5)}
                        </p>
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Existing Clusters */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <Layers className="h-5 w-5 text-amber-400" />
            <h2>Created Clusters ({clusters.length})</h2>
          </div>

          <div className="space-y-3 max-h-[28rem] overflow-y-auto">
            {clusters.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No clusters created yet.
              </p>
            ) : (
              clusters.map((c) => {
                const proj = projects.find((p) => p.id === c.project_id);
                const count = clusterLocations.filter(
                  (cl) => cl.cluster_id === c.id
                ).length;
                return (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-medium text-sm text-slate-900">
                        {c.name}{' '}
                        {c.code && (
                          <span className="text-xs font-mono text-amber-400">
                            ({c.code})
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {proj?.name ?? '—'} · {count} locations ·{' '}
                        <span className="capitalize">{c.status}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCluster(c);
                          setEditClName(c.name);
                          setEditClCode(c.code ?? '');
                          setEditClIds(
                            clusterLocations
                              .filter((cl) => cl.cluster_id === c.id)
                              .map((cl) => cl.survey_id)
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 px-2.5 py-1 text-xs font-medium"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {c.status === 'draft' && (
                        <button
                          onClick={() => handleFinalize(c.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-2.5 py-1 text-xs font-medium"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Finalize
                        </button>
                      )}
                      <button
                        disabled={deletingId === c.id}
                        onClick={async () => {
                          if (!confirm(`Delete cluster "${c.name}"?`)) return;
                          setDeletingId(c.id);
                          const res = await deleteClusterAction(c.id);
                          setDeletingId(null);
                          if (res.error) toast.error(res.error);
                          else {
                            toast.success(`Deleted cluster "${c.name}"`);
                            router.refresh();
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 disabled:opacity-50 px-2.5 py-1 text-xs font-medium"
                      >
                        {deletingId === c.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
      {editingCluster && (
        <div
          onClick={() => setEditingCluster(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Edit Cluster · {editingCluster.name}
              </h3>
              <button onClick={() => setEditingCluster(null)} className="text-slate-500 hover:text-slate-900">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={editClName}
                onChange={(e) => setEditClName(e.target.value)}
                placeholder="Cluster Name"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <input
                value={editClCode}
                onChange={(e) => setEditClCode(e.target.value)}
                placeholder="Code (opt)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto border border-slate-200 rounded-lg p-2">
              {approvedSurveys
                .filter((s) => {
                  const eff = s.project_id ?? assignments.find((a) => a.agent_id === s.agent_id)?.project_id;
                  return eff === editingCluster.project_id;
                })
                .map((s) => {
                  const checked = editClIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-center gap-2 rounded px-2 py-1.5 text-xs cursor-pointer ${
                        checked ? 'bg-amber-50 text-amber-900' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEditClIds((prev) =>
                            prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                          )
                        }
                      />
                      <span className="font-semibold">{s.pole_id}</span>
                      <span className="text-slate-500 font-mono">
                        {s.latitude.toFixed(5)}, {s.longitude.toFixed(5)}
                      </span>
                    </label>
                  );
                })}
            </div>
            <button
              type="button"
              disabled={savingEdit || editClIds.length === 0}
              onClick={async () => {
                setSavingEdit(true);
                const res = await updateClusterAction({
                  id: editingCluster.id,
                  name: editClName,
                  code: editClCode || undefined,
                  survey_ids: editClIds,
                });
                setSavingEdit(false);
                if (res.error) toast.error(res.error);
                else {
                  toast.success(`Updated cluster "${editClName}"`);
                  setEditingCluster(null);
                  router.refresh();
                }
              }}
              className="w-full rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-semibold py-2 text-sm inline-flex items-center justify-center gap-2"
            >
              {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes ({editClIds.length} poles)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
