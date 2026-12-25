'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, UserPlus, Link2, Loader2, X, FolderKanban, Users } from 'lucide-react';
import { toast } from 'sonner';
import type { Organization, Project, ProjectParticipant } from '@/types/database';
import {
  createOrganizationAction,
  addOrgMemberAction,
  removeOrgFromProjectAction,
  syncOrgProjectsAction,
  linkSupplyPackageAction,
} from './actions';

interface OrgMemberSummary {
  id: string;
  organization_id: string;
  user_id: string;
  org_role: string;
  status: string;
  profiles: { full_name: string | null; email: string | null } | null;
}

interface SupplyPkgSummary {
  id: string;
  project_id: string;
  trader_org_id: string;
  vendor_org_id: string;
  status: string;
}

interface PartnersClientProps {
  organizations: Organization[];
  projects: Project[];
  participants: ProjectParticipant[];
  members?: OrgMemberSummary[];
  supplyPackages?: SupplyPkgSummary[];
}

export function PartnersClient({
  organizations,
  projects,
  participants,
  members = [],
  supplyPackages = [],
}: PartnersClientProps) {
  const router = useRouter();

  const [participantList, setParticipantList] = useState<ProjectParticipant[]>(participants);
  useEffect(() => {
    setParticipantList(participants);
  }, [participants]);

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

  // Multi-project modal per organization
  const [manageOrg, setManageOrg] = useState<Organization | null>(null);
  const [manageProjectIds, setManageProjectIds] = useState<string[]>([]);
  const [savingProjects, setSavingProjects] = useState(false);

  // Supply package linker state
  const traders = organizations.filter((o) => o.type === 'trader');
  const vendors = organizations.filter((o) => o.type === 'vendor');
  const [spProjectId, setSpProjectId] = useState(projects[0]?.id ?? '');
  const [spTraderId, setSpTraderId] = useState(traders[0]?.id ?? '');
  const [spVendorId, setSpVendorId] = useState(vendors[0]?.id ?? '');
  const [linkingSp, setLinkingSp] = useState(false);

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
    router.refresh();
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    const targetOrg = organizations.find((o) => o.id === selectedOrgId);
    if (!targetOrg) {
      toast.error('Select an organization first');
      return;
    }
    setAddingMember(true);
    const res = await addOrgMemberAction({
      organization_id: targetOrg.id,
      full_name: mName,
      email: mEmail,
      phone: mPhone,
      password: mPassword,
      org_role: mRole,
      org_type: targetOrg.type,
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
    router.refresh();
  }

  async function handleRemoveProject(org: Organization, projectId: string) {
    const res = await removeOrgFromProjectAction(org.id, projectId);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setParticipantList((prev) =>
      prev.filter((pp) => !(pp.organization_id === org.id && pp.project_id === projectId))
    );
    toast.success(`Removed ${org.name} from project`);
    router.refresh();
  }

  async function handleSaveOrgProjects(e: React.FormEvent) {
    e.preventDefault();
    if (!manageOrg) return;
    setSavingProjects(true);
    const res = await syncOrgProjectsAction(manageOrg.id, manageProjectIds);
    setSavingProjects(false);
    if ('error' in res && res.error) {
      toast.error(res.error);
      return;
    }
    setParticipantList((prev) => [
      ...prev.filter((pp) => pp.organization_id !== manageOrg.id),
      ...manageProjectIds.map((pid) => ({
        id: `${manageOrg.id}-${pid}`,
        project_id: pid,
        organization_id: manageOrg.id,
        role: manageOrg.type,
        assigned_at: new Date().toISOString(),
      })),
    ]);
    toast.success(`Updated projects for ${manageOrg.name}`);
    setManageOrg(null);
    router.refresh();
  }

  async function handleLinkSupplyPackage(e: React.FormEvent) {
    e.preventDefault();
    if (!spProjectId || !spTraderId || !spVendorId) {
      toast.error('Select a project, trader, and vendor');
      return;
    }
    setLinkingSp(true);
    const res = await linkSupplyPackageAction({
      project_id: spProjectId,
      trader_org_id: spTraderId,
      vendor_org_id: spVendorId,
    });
    setLinkingSp(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Supply package linked & both partners assigned to project');
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Partners (Traders &amp; Vendors)
        </h1>
        <p className="text-sm text-slate-600">
          Onboard Trader &amp; Vendor organizations, assign multiple projects per partner, manage staff, and link Supply Packages.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Create Organization */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 mb-4">
            <Building2 className="h-5 w-5 text-amber-600" />
            <h2>Create Organization</h2>
          </div>
          <form onSubmit={handleCreateOrg} className="space-y-3">
            <input
              required
              placeholder="Organization Name"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as 'trader' | 'vendor')}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
              >
                <option value="trader">Trader</option>
                <option value="vendor">Vendor</option>
              </select>
              <input
                placeholder="GST Number (Optional)"
                value={gst}
                onChange={(e) => setGst(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={creatingOrg}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {creatingOrg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4" />}
              Create Organization
            </button>
          </form>
        </div>

        {/* Onboard Org Member */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 mb-4">
            <UserPlus className="h-5 w-5 text-emerald-600" />
            <h2>Add Organization Member</h2>
          </div>
          <form onSubmit={handleAddMember} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <select
                required
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
              >
                <option value="">Select Organization...</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.type})
                  </option>
                ))}
              </select>
              <select
                value={mRole}
                onChange={(e) => setMRole(e.target.value as 'owner' | 'manager' | 'staff')}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
              >
                <option value="owner">Owner</option>
                <option value="manager">Manager</option>
                <option value="staff">Staff / Installer</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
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
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="Phone (Optional)"
                value={mPhone}
                onChange={(e) => setMPhone(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <input
                required
                type="password"
                minLength={6}
                placeholder="Password (min 6)"
                value={mPassword}
                onChange={(e) => setMPassword(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={addingMember}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {addingMember ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Onboard Member
            </button>
          </form>
        </div>
      </div>

      {/* Supply Package Linker (Trader <-> Vendor per Project) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <Link2 className="h-5 w-5 text-sky-600" />
          <h2>Project Supply Packages (Trader ↔ Vendor)</h2>
        </div>
        <form onSubmit={handleLinkSupplyPackage} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <select
            required
            value={spProjectId}
            onChange={(e) => setSpProjectId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
          >
            <option value="">Select Project...</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code})
              </option>
            ))}
          </select>
          <select
            required
            value={spTraderId}
            onChange={(e) => setSpTraderId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
          >
            <option value="">Select Trader...</option>
            {traders.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <select
            required
            value={spVendorId}
            onChange={(e) => setSpVendorId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
          >
            <option value="">Select Vendor...</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={linkingSp}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {linkingSp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
            Link Supply Package
          </button>
        </form>

        {supplyPackages.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {supplyPackages.map((sp) => {
              const pName = projects.find((p) => p.id === sp.project_id)?.name ?? 'Project';
              const tName = organizations.find((o) => o.id === sp.trader_org_id)?.name ?? 'Trader';
              const vName = organizations.find((o) => o.id === sp.vendor_org_id)?.name ?? 'Vendor';
              return (
                <span
                  key={sp.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-900"
                >
                  <strong>{pName}:</strong> {tName} → {vName}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Organizations List & Multi-Project Assignment */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <h2 className="font-semibold text-slate-900">
          Organizations ({organizations.length})
        </h2>

        <div className="divide-y divide-slate-100">
          {organizations.map((org) => {
            const orgParticipantRows = participantList.filter(
              (pp) => pp.organization_id === org.id
            );
            const orgMembers = members.filter((m) => m.organization_id === org.id);

            return (
              <div key={org.id} className="py-4 space-y-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {org.name}{' '}
                      <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] uppercase text-slate-700">
                        {org.type}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setManageOrg(org);
                      setManageProjectIds(orgParticipantRows.map((pp) => pp.project_id));
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FolderKanban className="h-3.5 w-3.5 text-amber-600" />
                    + Manage Projects ({orgParticipantRows.length})
                  </button>
                </div>

                {/* Assigned Project Pills with 1-click Remove */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {orgParticipantRows.length === 0 ? (
                    <span className="text-xs text-slate-500">No projects assigned</span>
                  ) : (
                    orgParticipantRows.map((pp) => {
                      const proj = projects.find((p) => p.id === pp.project_id);
                      return (
                        <span
                          key={pp.project_id}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900"
                        >
                          {proj?.name ?? 'Unknown Project'}
                          <button
                            type="button"
                            title="Remove from project"
                            onClick={() => handleRemoveProject(org, pp.project_id)}
                            className="ml-0.5 rounded p-0.5 text-amber-700 hover:bg-amber-200/60"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })
                  )}
                </div>

                {/* Member Roster */}
                {orgMembers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                    <Users className="h-3.5 w-3.5 text-slate-500" />
                    {orgMembers.map((m) => (
                      <span
                        key={m.id}
                        className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                      >
                        {m.profiles?.full_name || m.profiles?.email || m.user_id} ({m.org_role})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Multi-Project Checklist Modal */}
      {manageOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Manage Projects: {manageOrg.name}
              </h3>
              <button
                onClick={() => setManageOrg(null)}
                className="text-slate-500 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Traders and Vendors can be assigned to multiple projects simultaneously.
            </p>
            <form onSubmit={handleSaveOrgProjects} className="space-y-3">
              <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                {projects.map((p) => {
                  const checked = manageProjectIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm cursor-pointer transition ${
                        checked
                          ? 'border-amber-500 bg-amber-50/70 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>
                        <strong>{p.name}</strong>{' '}
                        <span className="text-xs text-slate-500">({p.code})</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setManageProjectIds((prev) =>
                            checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                          )
                        }
                        className="h-4 w-4 accent-amber-600"
                      />
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManageOrg(null)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProjects}
                  className="rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {savingProjects ? 'Saving...' : 'Save Projects'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
