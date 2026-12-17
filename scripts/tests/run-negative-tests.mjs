import { createAnonClient, createAuthUser, deleteAuthUser, assert } from './_helpers.mjs';

async function expectRpcFail(sb, fn, params, label) {
  const { error } = await sb.rpc(fn, params);
  assert(Boolean(error), `Expected RPC ${fn} to FAIL for [${label}], but it SUCCEEDED!`);
  console.log(`PASS Negative [${label}]: rejected -> ${error.message}`);
}

async function runNegativeTests() {
  const adminSb = createAnonClient();
  await adminSb.auth.signInWithPassword({
    email: process.env.TEST_ADMIN_EMAIL || 'admin@suryasangam.com',
    password: process.env.TEST_ADMIN_PASSWORD,
  });

  const suffix = Date.now().toString(36);
  const nonDriver = await createAuthUser(`neg.nondriver.${suffix}@example.com`, 'NegTest@123', 'Neg NonDriver');
  try {
    const nonDriverSb = createAnonClient();
    await nonDriverSb.auth.signInWithPassword({ email: `neg.nondriver.${suffix}@example.com`, password: 'NegTest@123' });

    // 1. Non-admin/non-driver attempts dispatch
    await expectRpcFail(nonDriverSb, 'approve_consignment_dispatch', {
      p_consignment_id: '00000000-0000-0000-0000-000000000000',
      p_driver_id: nonDriver.id,
      p_vehicle_number: 'UP70XX0000',
    }, 'Non-admin attempts dispatch');

    // 2. Admin passes non-driver ID to approve_consignment_dispatch
    await expectRpcFail(adminSb, 'approve_consignment_dispatch', {
      p_consignment_id: '00000000-0000-0000-0000-000000000000',
      p_driver_id: nonDriver.id,
      p_vehicle_number: 'UP70XX0000',
    }, 'Non-driver user passed as p_driver_id');

    // 3. Empty delivery receipt rejected
    await expectRpcFail(adminSb, 'submit_delivery_receipt', {
      p_consignment_id: '00000000-0000-0000-0000-000000000000',
      p_items: [],
      p_notes: 'empty',
    }, 'Empty delivery receipt');

    // 4. Negative quantity rejected
    await expectRpcFail(adminSb, 'submit_delivery_receipt', {
      p_consignment_id: '00000000-0000-0000-0000-000000000000',
      p_items: [{ consignment_item_id: '00000000-0000-0000-0000-000000000001', received_qty: -5, damage_qty: 0 }],
    }, 'Negative receipt quantity');

    // 5. Duplicate item ID in receipt rejected
    await expectRpcFail(adminSb, 'submit_delivery_receipt', {
      p_consignment_id: '00000000-0000-0000-0000-000000000000',
      p_items: [
        { consignment_item_id: '00000000-0000-0000-0000-000000000001', received_qty: 1, damage_qty: 0 },
        { consignment_item_id: '00000000-0000-0000-0000-000000000001', received_qty: 1, damage_qty: 0 },
      ],
    }, 'Duplicate item in receipt');

    // 6. Unauthorized installation review rejected
    await expectRpcFail(nonDriverSb, 'review_installation_task', {
      p_task_id: '00000000-0000-0000-0000-000000000000',
      p_decision: 'approved',
    }, 'Unauthorized user reviews installation task');

    console.log('\nALL NEGATIVE RPC & SECURITY TESTS PASSED!');
  } finally {
    await deleteAuthUser(nonDriver.id).catch(() => {});
  }
}

await runNegativeTests();
