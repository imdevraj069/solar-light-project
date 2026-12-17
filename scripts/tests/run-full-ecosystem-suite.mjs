import crypto from 'node:crypto';
import { createAnonClient, createAuthUser, deleteAuthUser, assert } from './_helpers.mjs';
import { runStep1 } from './01-admin-onboard-trader.mjs';
import { runStep2 } from './02-trader-team-and-products.mjs';
import { runStep3 } from './03-trader-consignment-and-loading.mjs';
import { runStep4 } from './04-admin-dispatch-and-negative-rls.mjs';

async function runVendorDriverInstallerSuite() {
  const state = {};
  try {
    // Reuse Steps 1-4 to establish orgs, project, supply_package, consignment, and cleared trip
    await runStep1(state);
    await runStep2(state);
    await runStep3(state);
    await runStep4(state);

    const suffix = Date.now().toString(36);
    const adminSb = createAnonClient();
    await adminSb.auth.signInWithPassword({
      email: process.env.TEST_ADMIN_EMAIL || 'admin@suryasangam.com',
      password: process.env.TEST_ADMIN_PASSWORD,
    });

    // --- Step 5: Driver Trip Lifecycle (start_trip -> 50s GPS point -> complete_trip) ---
    console.log('\n--- Step 5: Driver Trip Start, 50s GPS History & Trip Completion ---');
    const driverEmail = `e2e.driver2.${suffix}@example.com`;
    // Note: Step 4 created state.driverId; update its password or use a fresh driver?
    // Step 4 already assigned state.driverId to state.tripId — let's query driver email or set password via Auth Admin:
    const { loadEnv } = await import('./_helpers.mjs');
    const env = loadEnv();
    await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users/${state.driverId}`, {
      method: 'PUT',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: 'DriverTest@123' }),
    });
    const { data: drvProf } = await adminSb.from('profiles').select('email').eq('id', state.driverId).single();

    const driverSb = createAnonClient();
    const { error: drvLoginErr } = await driverSb.auth.signInWithPassword({
      email: drvProf.email,
      password: 'DriverTest@123',
    });
    assert(!drvLoginErr, `Driver login failed: ${drvLoginErr?.message}`);

    const { error: startErr } = await driverSb.rpc('start_trip', { p_trip_id: state.tripId });
    assert(!startErr, `start_trip RPC failed: ${startErr?.message}`);

    const { error: ptErr } = await driverSb.from('trip_location_points').insert({
      app_id: 'solar_street_management',
      subject_type: 'trip',
      subject_id: state.tripId,
      trip_id: state.tripId,
      driver_id: state.driverId,
      latitude: 25.4358,
      longitude: 81.8463,
      accuracy_meters: 8.5,
      recorded_at: new Date().toISOString(),
    });
    assert(!ptErr, `Driver GPS history insert failed: ${ptErr?.message}`);

    const { error: compErr } = await driverSb.rpc('complete_trip', { p_trip_id: state.tripId });
    assert(!compErr, `complete_trip RPC failed: ${compErr?.message}`);

    // Verify GPS completion did NOT auto-mark consignment received
    const { data: consAfterTrip } = await adminSb.from('consignments').select('status').eq('id', state.consignmentId).single();
    assert(consAfterTrip?.status === 'in_transit', `Expected consignment in_transit after trip complete, got ${consAfterTrip?.status}`);
    console.log('PASS Step 5: Driver trip completed & consignment remained in_transit');

    // --- Step 6: Vendor Owner Onboarding, Delivery Receipt & Discrepancy ---
    console.log('\n--- Step 6: Vendor Delivery Receipt & Auto-Discrepancy ---');
    const vOwnerEmail = `e2e.vendor.owner.${suffix}@example.com`;
    const vOwnerAuth = await createAuthUser(vOwnerEmail, 'VendorTest@123', 'E2E Vendor Owner');
    state.vendorOwnerId = vOwnerAuth.id;
    await adminSb.from('profiles').upsert({
      id: vOwnerAuth.id, full_name: 'E2E Vendor Owner', email: vOwnerEmail, role: 'vendor', is_active: true, status: 'active',
    });
    await adminSb.from('user_roles').upsert({ user_id: vOwnerAuth.id, role: 'vendor', status: 'active' });
    await adminSb.from('organization_members').insert({
      organization_id: state.vendorOrgId, user_id: vOwnerAuth.id, org_role: 'owner', status: 'active',
    });
    await adminSb.from('project_participants').insert({
      id: crypto.randomUUID(),
      project_id: state.projectId, organization_id: state.vendorOrgId, role: 'vendor',
    });

    const vendorSb = createAnonClient();
    const { error: vLoginErr } = await vendorSb.auth.signInWithPassword({ email: vOwnerEmail, password: 'VendorTest@123' });
    assert(!vLoginErr, `Vendor login failed: ${vLoginErr?.message}`);

    const { data: cItems } = await adminSb.from('consignment_items').select('id').eq('consignment_id', state.consignmentId);
    assert(cItems && cItems.length > 0, 'Missing consignment_items');

    // Submit partial delivery (received 20 vs 25 requested, 2 damaged)
    const { data: receiptId, error: recErr } = await vendorSb.rpc('submit_delivery_receipt', {
      p_consignment_id: state.consignmentId,
      p_items: [{ consignment_item_id: cItems[0].id, received_qty: 20, damage_qty: 2 }],
      p_notes: 'Shortage of 5 units, 2 damaged',
      p_idempotency_key: `e2e-rec-${state.consignmentId}`,
    });
    assert(!recErr && receiptId, `submit_delivery_receipt RPC failed: ${recErr?.message}`);

    const { data: consAfterRec } = await adminSb.from('consignments').select('status').eq('id', state.consignmentId).single();
    assert(consAfterRec?.status === 'partially_received', `Expected partially_received, got ${consAfterRec?.status}`);

    const { data: discRows } = await vendorSb.from('discrepancies').select('id, shortage_qty, damage_qty').eq('consignment_id', state.consignmentId);
    assert(discRows && discRows.length === 1 && discRows[0].shortage_qty === 5 && discRows[0].damage_qty === 2, 'Expected discrepancy with shortage=5, damage=2');
    console.log('PASS Step 6:', { receiptId, discrepancy: discRows[0] });

    // --- Step 7: Installer Task, Evidence, Rework -> Approval -> QC ---
    console.log('\n--- Step 7: Installer Task, Evidence, Rework & QC ---');
    const instEmail = `e2e.installer.${suffix}@example.com`;
    const instAuth = await createAuthUser(instEmail, 'Installer@123', 'E2E Installer');
    state.installerId = instAuth.id;
    await adminSb.from('profiles').upsert({
      id: instAuth.id, full_name: 'E2E Installer', email: instEmail, role: 'installer', is_active: true, status: 'active',
    });
    await adminSb.from('user_roles').upsert({ user_id: instAuth.id, role: 'installer', status: 'active' });
    await adminSb.from('organization_members').insert({
      organization_id: state.vendorOrgId, user_id: instAuth.id, org_role: 'staff', status: 'active',
    });

    // Create an approved survey site for installation
    const { data: survey, error: survErr } = await adminSb.from('surveys').insert({
      id: crypto.randomUUID(),
      project_id: state.projectId,
      agent_id: state.ownerId,
      agent_name: 'E2E Agent',
      captured_at: new Date().toISOString(),
      pole_id: `E2E-POLE-${suffix}`,
      village_name: 'E2E Prayagraj Ward',
      latitude: 25.4358,
      longitude: 81.8463,
      gps_accuracy: 5.0,
      review_status: 'approved',
    }).select('id').single();
    assert(!survErr && survey, `Create approved survey failed: ${survErr?.message}`);

    const { data: iTask, error: itErr } = await adminSb.from('installation_tasks').insert({
      survey_id: survey.id,
      stage_name: 'Foundation Excavation',
      pole_sequence: 1,
      assigned_to: instAuth.id,
      status: 'not_started',
    }).select('id').single();
    assert(!itErr && iTask, `Create installation_task failed: ${itErr?.message}`);

    const instSb = createAnonClient();
    await instSb.auth.signInWithPassword({ email: instEmail, password: 'Installer@123' });

    const { error: evErr } = await instSb.from('installation_evidence').insert({
      task_id: iTask.id,
      uploaded_by: instAuth.id,
      drive_file_id: `mock-drive-${suffix}`,
      media_type: 'photo',
      remarks: 'Foundation pit 1.5m complete',
      idempotency_key: `e2e-ev-${suffix}`,
    });
    assert(!evErr, `Installer evidence insert failed: ${evErr?.message}`);

    const { error: subTaskErr } = await instSb.from('installation_tasks').update({ status: 'submitted_for_review' }).eq('id', iTask.id);
    assert(!subTaskErr, `Installer task status update failed: ${subTaskErr?.message}`);

    // Vendor Supervisor requests rework, then approves
    const { error: rwErr } = await vendorSb.rpc('review_installation_task', {
      p_task_id: iTask.id,
      p_decision: 'rework_required',
      p_notes: 'Need clearer depth measurement',
    });
    assert(!rwErr, `Vendor rework RPC failed: ${rwErr?.message}`);

    const { error: appErr } = await vendorSb.rpc('review_installation_task', {
      p_task_id: iTask.id,
      p_decision: 'approved',
      p_notes: 'Verified depth and curing',
    });
    assert(!appErr, `Vendor approve RPC failed: ${appErr?.message}`);

    const { error: qcErr } = await adminSb.from('qc_inspections').insert({
      survey_id: survey.id,
      inspector_id: (await adminSb.auth.getUser()).data.user.id,
      status: 'approved',
      notes: 'E2E QC Passed',
    });
    assert(!qcErr, `QC inspection insert failed: ${qcErr?.message}`);

    console.log('PASS Step 7: Installer evidence -> Rework -> Vendor Approval -> QC Passed!');
    console.log('\nALL VENDOR, DRIVER & INSTALLER E2E STEPS PASSED!');
  } catch (err) {
    console.error('\nVENDOR/DRIVER/INSTALLER SUITE FAILED:', err.message);
    process.exitCode = 1;
  } finally {
    for (const uid of [state.ownerId, state.staffId, state.driverId, state.vendorOwnerId, state.installerId]) {
      if (uid) await deleteAuthUser(uid).catch(() => {});
    }
  }
}

await runVendorDriverInstallerSuite();
