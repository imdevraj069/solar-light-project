import { runStep1 } from './01-admin-onboard-trader.mjs';
import { runStep2 } from './02-trader-team-and-products.mjs';
import { runStep3 } from './03-trader-consignment-and-loading.mjs';
import { runStep4 } from './04-admin-dispatch-and-negative-rls.mjs';
import { deleteAuthUser } from './_helpers.mjs';

const state = {};
try {
  await runStep1(state);
  await runStep2(state);
  await runStep3(state);
  await runStep4(state);
  console.log('\nALL TRADER E2E STEPS PASSED!');
} catch (err) {
  console.error('\nTEST SUITE FAILED:', err.message);
  process.exitCode = 1;
} finally {
  // Clean up ephemeral test Auth users
  for (const uid of [state.ownerId, state.staffId, state.driverId]) {
    if (uid) await deleteAuthUser(uid).catch(() => {});
  }
}
