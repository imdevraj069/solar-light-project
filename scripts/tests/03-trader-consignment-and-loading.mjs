import { createAnonClient, assert } from './_helpers.mjs';

export async function runStep3(state) {
  console.log('\n--- Step 3: Consignment Creation, Loading Task & Staff Verification ---');
  const traderSb = createAnonClient();
  await traderSb.auth.signInWithPassword({ email: state.ownerEmail, password: state.ownerPass });

  const consNum = `E2E-C-${Date.now().toString(36).toUpperCase()}`;
  const { data: cons, error: consErr } = await traderSb
    .from('consignments')
    .insert({
      supply_package_id: state.supplyPackageId,
      consignment_number: consNum,
      vehicle_number: 'UP70AB1234',
      eway_bill_no: 'EWB-99887766',
      status: 'draft',
    })
    .select()
    .single();
  assert(!consErr && cons, `Create consignment failed: ${consErr?.message}`);
  state.consignmentId = cons.id;

  const { error: itemErr } = await traderSb.from('consignment_items').insert({
    consignment_id: cons.id,
    item_name: 'E2E 75Wp Solar Panel',
    unit: 'Nos',
    requested_qty: 25,
    loaded_qty: 0,
  });
  assert(!itemErr, `Insert consignment_items failed: ${itemErr?.message}`);

  const { data: lTask, error: ltErr } = await traderSb
    .from('loading_tasks')
    .insert({
      consignment_id: cons.id,
      organization_id: state.traderOrgId,
      assigned_to: state.staffId,
      title: 'Load 25 Solar Panels',
      status: 'pending',
    })
    .select()
    .single();
  assert(!ltErr && lTask, `Create loading_task failed: ${ltErr?.message}`);
  state.loadingTaskId = lTask.id;

  // Staff logs in and completes loading task
  const staffSb = createAnonClient();
  const { error: staffLoginErr } = await staffSb.auth.signInWithPassword({
    email: state.staffEmail,
    password: state.staffPass,
  });
  assert(!staffLoginErr, `Staff login failed: ${staffLoginErr?.message}`);

  const { error: updErr } = await staffSb
    .from('loading_tasks')
    .update({ status: 'loaded', loaded_qty: 25, remarks: 'Loaded in yard' })
    .eq('id', lTask.id);
  assert(!updErr, `Staff loading_task update failed: ${updErr?.message}`);

  // Trader Owner submits consignment for Admin verification
  const { error: subErr } = await traderSb
    .from('consignments')
    .update({ status: 'submitted' })
    .eq('id', cons.id);
  assert(!subErr, `Submit consignment failed: ${subErr?.message}`);

  console.log('PASS Step 3:', { consignmentId: cons.id, loadingTaskId: lTask.id, status: 'submitted' });
}
