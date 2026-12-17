import { createAnonClient, createAuthUser, assert } from './_helpers.mjs';

export async function runStep1(state) {
  console.log('\n--- Step 1: Admin Onboards Trader Org, Owner & Project Link ---');
  const adminEmail = process.env.TEST_ADMIN_EMAIL || 'admin@suryasangam.com';
  const adminPassword = process.env.TEST_ADMIN_PASSWORD;
  assert(adminPassword, 'Set TEST_ADMIN_PASSWORD env var to run Admin actions');

  const adminSb = createAnonClient();
  const { error: loginErr } = await adminSb.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  assert(!loginErr, `Admin sign-in failed: ${loginErr?.message}`);

  const suffix = Date.now().toString(36);
  const { data: org, error: orgErr } = await adminSb
    .from('organizations')
    .insert({ name: `E2E-TEST-TRADER-${suffix}`, type: 'trader', status: 'active' })
    .select()
    .single();
  assert(!orgErr && org, `Create org failed: ${orgErr?.message}`);
  state.traderOrgId = org.id;

  const ownerEmail = `e2e.trader.owner.${suffix}@example.com`;
  const ownerPass = 'TraderTest@123';
  const authUser = await createAuthUser(ownerEmail, ownerPass, `E2E Owner ${suffix}`);
  state.ownerId = authUser.id;
  state.ownerEmail = ownerEmail;
  state.ownerPass = ownerPass;

  const { error: profErr } = await adminSb.from('profiles').upsert({
    id: authUser.id, full_name: `E2E Owner ${suffix}`, email: ownerEmail, role: 'trader', is_active: true, status: 'active',
  });
  assert(!profErr, `Profile upsert failed: ${profErr?.message}`);

  const { error: roleErr } = await adminSb.from('user_roles').upsert({ user_id: authUser.id, role: 'trader', status: 'active' });
  assert(!roleErr, `Role upsert failed: ${roleErr?.message}`);

  const { error: memErr } = await adminSb.from('organization_members').insert({
    organization_id: org.id, user_id: authUser.id, org_role: 'owner', status: 'active',
  });
  assert(!memErr, `Org member insert failed: ${memErr?.message}`);

  const { data: proj, error: projErr } = await adminSb
    .from('projects')
    .insert({ name: `E2E-TEST-PROJ-${suffix}`, code: `E2E-${suffix.toUpperCase()}`, status: 'active' })
    .select()
    .single();
  assert(!projErr && proj, `Create project failed: ${projErr?.message}`);
  state.projectId = proj.id;

  const { error: partErr } = await adminSb.from('project_participants').insert({
    project_id: proj.id, organization_id: org.id, role: 'trader',
  });
  assert(!partErr, `Assign trader to project failed: ${partErr?.message}`);

  // Need a placeholder vendor org or existing vendor org to create supply_package
  const { data: vOrg, error: vOrgErr } = await adminSb
    .from('organizations')
    .insert({ name: `E2E-TEST-VENDOR-${suffix}`, type: 'vendor', status: 'active' })
    .select()
    .single();
  assert(!vOrgErr && vOrg, `Create vendor org failed: ${vOrgErr?.message}`);
  state.vendorOrgId = vOrg.id;

  const { data: pkg, error: pkgErr } = await adminSb
    .from('supply_packages')
    .insert({ project_id: proj.id, trader_org_id: org.id, vendor_org_id: vOrg.id, status: 'active' })
    .select()
    .single();
  assert(!pkgErr && pkg, `Create supply_package failed: ${pkgErr?.message}`);
  state.supplyPackageId = pkg.id;

  console.log('PASS Step 1:', { traderOrgId: org.id, ownerId: authUser.id, projectId: proj.id, supplyPackageId: pkg.id });
}
