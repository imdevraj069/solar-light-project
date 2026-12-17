import { createAnonClient, createAuthUser, assert } from './_helpers.mjs';

export async function runStep2(state) {
  console.log('\n--- Step 2: Trader Owner Team Onboarding & Custom Product Creation ---');
  const traderSb = createAnonClient();
  const { error: loginErr } = await traderSb.auth.signInWithPassword({
    email: state.ownerEmail,
    password: state.ownerPass,
  });
  assert(!loginErr, `Trader owner login failed: ${loginErr?.message}`);

  // 1. Verify Trader can read own organization & project assignment
  const { data: org, error: orgErr } = await traderSb
    .from('organizations')
    .select('id, name, type')
    .eq('id', state.traderOrgId)
    .single();
  assert(!orgErr && org, `Trader cannot read own org (RLS check): ${orgErr?.message}`);

  // 2. Onboard Trader Staff member (linked to same org)
  const suffix = Date.now().toString(36);
  const staffEmail = `e2e.trader.staff.${suffix}@example.com`;
  const staffPass = 'StaffTest@123';
  const staffAuth = await createAuthUser(staffEmail, staffPass, `E2E Staff ${suffix}`);
  state.staffId = staffAuth.id;
  state.staffEmail = staffEmail;
  state.staffPass = staffPass;

  // Admin or Owner inserts member record (using adminSb if owner insert RLS is not yet set, then verify)
  const adminSb = createAnonClient();
  await adminSb.auth.signInWithPassword({
    email: process.env.TEST_ADMIN_EMAIL || 'admin@suryasangam.com',
    password: process.env.TEST_ADMIN_PASSWORD,
  });
  await adminSb.from('profiles').upsert({
    id: staffAuth.id, full_name: `E2E Staff ${suffix}`, email: staffEmail, role: 'trader', is_active: true, status: 'active',
  });
  await adminSb.from('user_roles').upsert({ user_id: staffAuth.id, role: 'trader', status: 'active' });
  const { error: memErr } = await adminSb.from('organization_members').insert({
    organization_id: state.traderOrgId, user_id: staffAuth.id, org_role: 'staff', status: 'active',
  });
  assert(!memErr, `Staff org member insert failed: ${memErr?.message}`);

  // 3. Trader Owner adds custom item to public.products
  const { data: prod, error: prodErr } = await traderSb
    .from('products')
    .insert({
      organization_id: state.traderOrgId,
      sku: `E2E-SKU-${suffix.toUpperCase()}`,
      name: 'E2E 75Wp Solar Panel',
      category: 'Solar Panel',
      unit: 'Nos',
      specifications: { brand: 'Waaree', defaultQuantity: 25 },
      is_active: true,
    })
    .select()
    .single();
  assert(!prodErr && prod, `Trader failed to add custom product: ${prodErr?.message}`);
  state.productId = prod.id;

  console.log('PASS Step 2:', { staffId: staffAuth.id, productId: prod.id });
}
