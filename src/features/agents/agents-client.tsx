'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UserPlus, Loader2, ShieldCheck, ShieldOff, Pencil, KeyRound, Trash2, X, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import type { Profile, Project, ProjectAgent } from '@/types/database';
import {
  createAgentAction,
  toggleAgentStatusAction,
  assignAgentProjectAction,
  unassignAgentProjectAction,
  updateAgentAction,
  changeAgentPasswordAction,
  deleteUserAction,
} from './actions';

interface AgentsClientProps {
  agents: Profile[];
  projects: Project[];
  assignments: ProjectAgent[];
  isSuperAdmin: boolean;
}

export function AgentsClient({
  agents,
  projects,
  assignments,
  isSuperAdmin,
}: AgentsClientProps) {
  const router = useRouter();
  const [assignmentList, setAssignmentList] = useState<ProjectAgent[]>(assignments);
  useEffect(() => {
    setAssignmentList(assignments);
  }, [assignments]);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [creating, setCreating] = useState(false);

  const [editingAgent, setEditingAgent] = useState<Profile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [passwordAgent, setPasswordAgent] = useState<Profile | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [assignModalAgent, setAssignModalAgent] = useState<Profile | null>(null);
  const [modalProjId, setModalProjId] = useState(projects[0]?.id ?? '');
  const [modalLat, setModalLat] = useState('');
  const [modalLng, setModalLng] = useState('');
  const [modalRadius, setModalRadius] = useState('');
  const [savingAssign, setSavingAssign] = useState(false);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordAgent) return;
    setSavingPassword(true);
    const res = await changeAgentPasswordAction({
      agentId: passwordAgent.id,
      password: newPassword,
    });
    setSavingPassword(false);
    if (res.error) {
      toast.error(res.error);
    } else {
      toast.success('Password updated');
      setPasswordAgent(null);
      setNewPassword('');
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAgent) return;
    setSavingEdit(true);
    const res = await updateAgentAction({
      agentId: editingAgent.id,
      name: editName,
      phone: editPhone,
    });
    setSavingEdit(false);
    if (res.error) {
      toast.error(res.error);
    } else {
      toast.success('Agent updated');
      setEditingAgent(null);
    }
  }

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    const res = await createAgentAction({
      name,
      email,
      phone,
      password,
      project_id: projectId,
    });
    setCreating(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    toast.success('Agent created and assigned to project');
    setName('');
    setEmail('');
    setPhone('');
    setPassword('');
  }

  async function handleToggleStatus(agent: Profile) {
    const next = agent.status === 'active' ? 'inactive' : 'active';
    const res = await toggleAgentStatusAction(agent.id, next);
    if (res.error) {
      toast.error(res.error);
    } else {
      toast.success(`Agent marked ${next}`);
    }
  }

  async function handleAssignProjectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!assignModalAgent || !modalProjId) return;
    setSavingAssign(true);
    const geofence = {
      assigned_latitude: modalLat.trim() ? Number(modalLat) : null,
      assigned_longitude: modalLng.trim() ? Number(modalLng) : null,
      geofence_radius_km: modalRadius.trim() ? Number(modalRadius) : null,
    };
    const res = await assignAgentProjectAction(assignModalAgent.id, modalProjId, geofence);
    setSavingAssign(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setAssignmentList((prev) => [
      ...prev.filter((a) => a.agent_id !== assignModalAgent.id),
      {
        id: `${assignModalAgent.id}-${modalProjId}`,
        agent_id: assignModalAgent.id,
        project_id: modalProjId,
        status: 'active',
        assigned_at: new Date().toISOString(),
        ...geofence,
      } as ProjectAgent,
    ]);
    setAssignModalAgent(null);
    toast.success('Agent project updated');
    router.refresh();
  }

  async function handleUnassignProject(agentId: string) {
    const res = await unassignAgentProjectAction(agentId);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setAssignmentList((prev) =>
      prev.map((a) => (a.agent_id === agentId ? { ...a, status: 'inactive' } : a))
    );
    toast.success('Agent unassigned from project');
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Field Agents</h1>
        <p className="text-sm text-slate-500">
          Onboard field agents, manage account status, and assign them to
          projects.
        </p>
      </div>

      {/* Create Agent Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 text-slate-900 font-semibold mb-4">
          <UserPlus className="h-5 w-5 text-amber-400" />
          <h2>Onboard New Agent</h2>
        </div>

        <form
          onSubmit={handleCreateAgent}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
        >
          <input
            required
            placeholder="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <input
            required
            type="email"
            placeholder="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <input
            placeholder="Phone (optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <input
            required
            type="password"
            minLength={6}
            placeholder="Temp Password (6+ chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <select
            required
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
          >
            <option value="" disabled>
              Select Project
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={creating || projects.length === 0}
            className="sm:col-span-2 lg:col-span-5 flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold py-2 text-sm transition"
          >
            {creating && <Loader2 className="h-4 w-4 animate-spin" />}
            Create Agent Account
          </button>
        </form>
      </div>

      {/* Agents Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Agent</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Assigned Projects</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {agents.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No agents found.
                  </td>
                </tr>
              ) : (
                agents.map((agent) => {
                  const agentAssignments = assignmentList.filter(
                    (a) => a.agent_id === agent.id && a.status === 'active'
                  );
                  const activeAssign = agentAssignments[0];
                  const activeProj = activeAssign
                    ? projects.find((p) => p.id === activeAssign.project_id)
                    : null;
                  return (
                    <tr key={agent.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{agent.full_name}</p>
                        <p className="text-xs text-slate-500">{agent.email}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {agent.phone ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activeAssign ? (
                            <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 border border-amber-500/20">
                              {activeProj?.name ?? 'Unknown'}
                              {(activeAssign as ProjectAgent & { geofence_radius_km?: number | null }).geofence_radius_km ? (
                                <span className="text-[10px] text-amber-200/80">
                                  ({(activeAssign as ProjectAgent & { geofence_radius_km?: number | null }).geofence_radius_km} km)
                                </span>
                              ) : null}
                              <button
                                type="button"
                                title="Unassign agent from project"
                                onClick={() => handleUnassignProject(agent.id)}
                                className="ml-0.5 rounded hover:bg-amber-500/20 p-0.5 text-amber-200"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ) : (
                            <span className="text-xs text-slate-500">Unassigned</span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const ext = activeAssign as (ProjectAgent & {
                                assigned_latitude?: number | null;
                                assigned_longitude?: number | null;
                                geofence_radius_km?: number | null;
                              }) | undefined;
                              setAssignModalAgent(agent);
                              setModalProjId(activeAssign?.project_id ?? projects[0]?.id ?? '');
                              setModalLat(ext?.assigned_latitude != null ? String(ext.assigned_latitude) : '');
                              setModalLng(ext?.assigned_longitude != null ? String(ext.assigned_longitude) : '');
                              setModalRadius(ext?.geofence_radius_km != null ? String(ext.geofence_radius_km) : '');
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                          >
                            <MapPin className="h-3 w-3 text-amber-400" />
                            {activeAssign ? 'Change' : 'Assign Project'}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            agent.status === 'active'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : 'bg-red-500/10 text-red-400 border border-red-500/20'
                          }`}
                        >
                          {agent.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <Link
                          href={`/admin/agents/${agent.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                          View Details
                        </Link>
                        <button
                          onClick={() => {
                            setEditingAgent(agent);
                            setEditName(agent.full_name ?? '');
                            setEditPhone(agent.phone ?? '');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5 text-amber-400" />
                          Edit
                        </button>
                        <button
                          onClick={() => {
                            setPasswordAgent(agent);
                            setNewPassword('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-sky-400" />
                          Password
                        </button>
                        <button
                          onClick={() => handleToggleStatus(agent)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                        >
                          {agent.status === 'active' ? (
                            <>
                              <ShieldOff className="h-3.5 w-3.5 text-red-400" />
                              Deactivate
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                              Activate
                            </>
                          )}
                        </button>
                        {isSuperAdmin && (
                          <button
                            onClick={async () => {
                              if (!confirm(`Delete user ${agent.email}?`)) return;
                              const res = await deleteUserAction(agent.id);
                              if (res.error) toast.error(res.error);
                              else toast.success('User deleted');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs text-red-400 hover:bg-red-500/20"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Agent Modal */}
      {editingAgent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Edit Agent</h3>
              <button
                onClick={() => setEditingAgent(null)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Full Name
                </label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Phone
                </label>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAgent(null)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-4 py-2 text-xs"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {passwordAgent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">
                Change Password: {passwordAgent.full_name}
              </h3>
              <button
                onClick={() => setPasswordAgent(null)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  New Password (min 6 chars)
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPasswordAgent(null)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-4 py-2 text-xs"
                >
                  {savingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Assign / Configure Agent Project & Geofence Modal */}
      {assignModalAgent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">
                Assign Project: {assignModalAgent.full_name}
              </h3>
              <button
                onClick={() => setAssignModalAgent(null)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              An agent can hold 1 active project at a time and can only upload survey images while assigned.
            </p>
            <form onSubmit={handleAssignProjectSubmit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Active Project
                </label>
                <select
                  required
                  value={modalProjId}
                  onChange={(e) => setModalProjId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Target Lat (opt)
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder="25.4358"
                    value={modalLat}
                    onChange={(e) => setModalLat(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Target Lng (opt)
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder="81.8463"
                    value={modalLng}
                    onChange={(e) => setModalLng(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Radius km (opt)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="5"
                    value={modalRadius}
                    onChange={(e) => setModalRadius(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssignModalAgent(null)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAssign}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-4 py-2 text-xs"
                >
                  {savingAssign ? 'Saving...' : 'Save Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
