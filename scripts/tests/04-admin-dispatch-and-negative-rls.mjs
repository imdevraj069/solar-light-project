import { createAnonClient, createAuthUser, deleteAuthUser, assert } from './_helpers.mjs';

export async function runStep4(state) {
  console.log('\n--- Step 4: Admin Dispatch Approval & Negative Cross-Org RLS Checks ---');
  const adminSb = createAnonClient();
  await adminSb.auth.signInWithPassword({
    email: process.env.TEST_ADMIN_EMAIL || 'admin@suryasangam.com',
    password: process.env.TEST_ADMIN_PASSWORD,
  });

  // Create a temporary test driver
  const suffix = Date.now().toString(36);
  const driverAuth = await createAuthUser(`e2e.driver.${suffix}@example.com`, 'DriverTest@123', 'E2E Driver');
  state.driverId = driverAuth.id;
  await adminSb.from('profiles').upsert({
    id: driverAuth.id, full_name: 'E2E Driver', email: `e2e.driver.${suffix}@example.com`, role: 'driver', is_active: true, status: 'active',
  });
  await adminSb.from('user_roles').upsert({ user_id: driverAuth.id, role: 'driver', status: 'active' });

  // Call transactional approve_consignment_dispatch RPC
  const { data: tripId, error: rpcErr } = await adminSb.rpc('approve_consignment_dispatch', {
    p_consignment_id: state.consignmentId,
    p_driver_id: driverAuth.id,
    p_vehicle_number: 'UP70AB1234',
    p_idempotency_key: `e2e-dispatch-${state.consignmentId}`,
  });
  assert(!rpcErr && tripId, `approve_consignment_dispatch RPC failed: ${rpcErr?.message}`);
  state.tripId = tripId;

  // Negative RLS test: Unrelated user cannot read Test Trader's products or consignments
  const outsider = await createAuthUser(`e2e.outsider.${suffix}@example.com`, 'Outsider@123', 'Outsider');
  try {
    const outSb = createAnonClient();
    await outSb.auth.signInWithPassword({ email: `e2e.outsider.${suffix}@example.com`, password: 'Outsider@123' });
    const { data: leakedProds } = await outSb.from('products').select('id').eq('organization_id', state.traderOrgId);
    assert((leakedProds?.length ?? 0) === 0, 'SECURITY FAIL: Outsider read Trader products');
    const { data: leakedCons } = await outSb.from('consignments').select('id').eq('id', state.consignmentId);
    assert((leakedCons?.length ?? 0) === 0, 'SECURITY FAIL: Outsider read Trader consignment');
  } finally {
    await deleteAuthUser(outsider.id);
  }

  console.log('PASS Step 4:', { tripId, negativeRls: 'PASSED' });
}
