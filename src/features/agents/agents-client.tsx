'use client';

import { useState } from 'react';
import { UserPlus, Loader2, ShieldCheck, ShieldOff, Pencil, KeyRound, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Profile, Project, ProjectAgent } from '@/types/database';
import {
  createAgentAction,
  toggleAgentStatusAction,
  assignAgentProjectAction,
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

  async function handleAssignProject(agentId: string, newProjectId: string) {
    if (!newProjectId) return;
    const res = await assignAgentProjectAction(agentId, newProjectId);
    if (res.error) {
      toast.error(res.error);
    } else {
      toast.success('Project assigned');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Field Agents</h1>
        <p className="text-sm text-slate-400">
          Onboard field agents, manage account status, and assign them to
          projects.
        </p>
      </div>

      {/* Create Agent Form */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex items-center gap-2 text-white font-semibold mb-4">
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
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <input
            required
            type="email"
            placeholder="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <input
            placeholder="Phone (optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <input
            required
            type="password"
            minLength={6}
            placeholder="Temp Password (6+ chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <select
            required
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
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
      <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Agent</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Assigned Projects</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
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
                  const agentAssignments = assignments.filter(
                    (a) => a.agent_id === agent.id && a.status === 'active'
                  );
                  return (
                    <tr key={agent.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <p className="font-medium text-white">{agent.full_name}</p>
                        <p className="text-xs text-slate-400">{agent.email}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {agent.phone ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {agentAssignments.map((a) => {
                            const proj = projects.find(
                              (p) => p.id === a.project_id
                            );
                            return (
                              <span
                                key={a.id}
                                className="inline-flex items-center rounded-md bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-300 border border-amber-500/20"
                              >
                                {proj?.name ?? 'Unknown'}
                              </span>
                            );
                          })}
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              handleAssignProject(agent.id, e.target.value);
                              e.target.value = '';
                            }}
                            className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-slate-300"
                          >
                            <option value="" disabled>
                              + Assign
                            </option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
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
                        <button
                          onClick={() => {
                            setEditingAgent(agent);
                            setEditName(agent.full_name ?? '');
                            setEditPhone(agent.phone ?? '');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5 text-amber-400" />
                          Edit
                        </button>
                        <button
                          onClick={() => {
                            setPasswordAgent(agent);
                            setNewPassword('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-sky-400" />
                          Password
                        </button>
                        <button
                          onClick={() => handleToggleStatus(agent)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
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
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Edit Agent</h3>
              <button
                onClick={() => setEditingAgent(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Full Name
                </label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Phone
                </label>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAgent(null)}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300"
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
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">
                Change Password: {passwordAgent.full_name}
              </h3>
              <button
                onClick={() => setPasswordAgent(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  New Password (min 6 chars)
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPasswordAgent(null)}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300"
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
    </div>
  );
}
