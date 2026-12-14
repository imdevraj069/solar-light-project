'use client';

import { useState } from 'react';
import { Building2, UserPlus, Link2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Organization, Project, ProjectParticipant } from '@/types/database';
import {
  createOrganizationAction,
  addOrgMemberAction,
  assignOrgToProjectAction,
} from './actions';

interface PartnersClientProps {
  organizations: Organization[];
  projects: Project[];
  participants: ProjectParticipant[];
}

export function PartnersClient({
  organizations,
  projects,
  participants,
}: PartnersClientProps) {
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState<'trader' | 'vendor'>('trader');
  const [gst, setGst] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);

  const [selectedOrgId, setSelectedOrgId] = useState(organizations[0]?.id ?? '');
  const [mName, setMName] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mPassword, setMPassword] = useState('');
  const [mRole, setMRole] = useState<'owner' | 'manager' | 'staff'>('owner');
  const [addingMember, setAddingMember] = useState(false);

  const [assignProjId, setAssignProjId] = useState(projects[0]?.id ?? '');

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setCreatingOrg(true);
    const res = await createOrganizationAction({
      name: orgName,
      type: orgType,
      gst_number: gst,
    });
    setCreatingOrg(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Organization created');
    setOrgName('');
    setGst('');
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    const org = organizations.find((o) => o.id === selectedOrgId);
    if (!org) {
      toast.error('Select an organization first');
      return;
    }
    setAddingMember(true);
    const res = await addOrgMemberAction({
      organization_id: org.id,
      full_name: mName,
      email: mEmail,
      phone: mPhone,
      password: mPassword,
      org_role: mRole,
      org_type: org.type,
    });
    setAddingMember(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Member onboarded');
    setMName('');
    setMEmail('');
    setMPhone('');
    setMPassword('');
  }

  async function handleAssignProject(org: Organization) {
    if (!assignProjId) return;
    const res = await assignOrgToProjectAction({
      project_id: assignProjId,
      organization_id: org.id,
      role: org.type,
    });
    if (res.error) toast.error(res.error);
    else toast.success(`${org.name} assigned to project`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Partners & Organizations
        </h1>
        <p className="text-sm text-slate-500">
          Onboard Trader and Vendor organizations, manage their staff, and assign them to projects.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Create Organization */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <Building2 className="h-5 w-5 text-amber-600" />
            <h2>Onboard Organization</h2>
          </div>
          <form onSubmit={handleCreateOrg} className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="Organization Name"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <select
              value={orgType}
              onChange={(e) => setOrgType(e.target.value as 'trader' | 'vendor')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            >
              <option value="trader">Trader (Supplier)</option>
              <option value="vendor">Vendor (Executor)</option>
            </select>
            <input
              placeholder="GST Number (opt)"
              value={gst}
              onChange={(e) => setGst(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <button
              type="submit"
              disabled={creatingOrg}
              className="col-span-2 flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold py-2 text-sm"
            >
              {creatingOrg && <Loader2 className="h-4 w-4 animate-spin" />}
              Create Organization
            </button>
          </form>
        </div>

        {/* Add Member */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <UserPlus className="h-5 w-5 text-sky-600" />
            <h2>Add Organization Member</h2>
          </div>
          <form onSubmit={handleAddMember} className="grid grid-cols-2 gap-3">
            <select
              required
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            >
              <option value="" disabled>
                Select Organization
              </option>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.type})
                </option>
              ))}
            </select>
            <select
              value={mRole}
              onChange={(e) => setMRole(e.target.value as 'owner' | 'manager' | 'staff')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            >
              <option value="owner">Owner</option>
              <option value="manager">Manager</option>
              <option value="staff">Staff</option>
            </select>
            <input
              required
              placeholder="Full Name"
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <input
              required
              type="email"
              placeholder="Email"
              value={mEmail}
              onChange={(e) => setMEmail(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <input
              placeholder="Phone (opt)"
              value={mPhone}
              onChange={(e) => setMPhone(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <input
              required
              type="password"
              minLength={6}
              placeholder="Temp Password (6+)"
              value={mPassword}
              onChange={(e) => setMPassword(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <button
              type="submit"
              disabled={addingMember || organizations.length === 0}
              className="col-span-2 flex items-center justify-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 text-sm"
            >
              {addingMember && <Loader2 className="h-4 w-4 animate-spin" />}
              Onboard Member
            </button>
          </form>
        </div>
      </div>

      {/* Organizations List & Project Assignment */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-slate-900">
            Organizations ({organizations.length})
          </h2>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Assign to Project:</span>
            <select
              value={assignProjId}
              onChange={(e) => setAssignProjId(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {organizations.map((org) => {
            const orgProjects = participants
              .filter((pp) => pp.organization_id === org.id)
              .map((pp) => projects.find((p) => p.id === pp.project_id)?.name)
              .filter(Boolean);
            return (
              <div
                key={org.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {org.name}{' '}
                    <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] uppercase text-slate-700">
                      {org.type}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Projects: {orgProjects.length > 0 ? orgProjects.join(', ') : 'None assigned'}
                  </p>
                </div>
                <button
                  onClick={() => handleAssignProject(org)}
                  disabled={!assignProjId}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Link2 className="h-3.5 w-3.5 text-amber-600" />
                  Assign to Selected Project
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
