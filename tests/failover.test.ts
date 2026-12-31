import assert from 'node:assert/strict';
import {
  type CustomerPlanRef,
  type FailoverConfig,
  type MaskawaPlanRecord,
  type PlanFallbackMapping,
  canPlansMatchExactly,
  computeAutoSuggestedMappings,
  detectJunkPlan,
  executeDataPurchaseWithFailover,
  parseMaskawaCatalog,
} from '../server/maskawaProvider.ts';

const baseCustomerPlan: CustomerPlanRef = {
  id: 'cp_mtn_1gb_30d',
  network: 'MTN',
  type: 'SME',
  name: '1GB',
  sizeMb: 1024,
  validityLabel: '30 Days',
  validityDays: 30,
  providerCost: 260,
  sellingPrice: 350,
};

const baseMaskawaPlan: MaskawaPlanRecord = {
  id: 'mk_mtn_319',
  provider: 'maskawa',
  providerPlanId: '319',
  network: 'MTN',
  networkId: 1,
  planType: 'CORPORATE GIFTING',
  name: 'MTN 1GB CORPORATE GIFTING (30 Days)',
  sizeLabel: '1GB',
  sizeMb: 1024,
  validityLabel: '30 Days',
  validityDays: 30,
  providerCost: 254,
  sellingPrice: 350,
  isActive: true,
  isJunk: false,
  updatedAt: new Date().toISOString(),
};

const baseMapping: PlanFallbackMapping = {
  customerPlanId: baseCustomerPlan.id,
  maskawaPlanId: baseMaskawaPlan.id,
  maskawaPlanCode: '319',
  maskawaNetworkId: 1,
  maskawaCost: 254,
  confirmed: true,
  updatedAt: new Date().toISOString(),
};

const baseConfig: FailoverConfig = {
  inlomaxEnabled: true,
  maskawaEnabled: true,
  priority: 'inlomax_first',
  maskawaTestMode: true,
  maskawaTestScenario: 'success',
  updatedAt: new Date().toISOString(),
  updatedBy: 'test',
};

function assertNoProviderNames(msg: string) {
  assert.ok(
    !/inlomax|plusonedata|plusone|maskawasub|maskawa/i.test(msg),
    `Customer message leaked provider name: "${msg}"`
  );
}

async function runTests() {
  // Test 1: Inlomax succeeds -> Maskawa NOT called
  {
    let maskawaCalls = 0;
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-1',
      phone: '08031234567',
      customerPlan: baseCustomerPlan,
      maskawaPlan: baseMaskawaPlan,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: true,
      callPrimaryInlomax: async () => ({
        state: 'success',
        httpStatus: 200,
        providerTxId: 'INL-100',
        message: 'Successful',
      }),
      checkInlomaxStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'not needed' }),
      callMaskawa: async () => {
        maskawaCalls++;
        return { state: 'success', httpStatus: 201, message: 'should not run' };
      },
      checkMaskawaStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'not needed' }),
    });
    assert.equal(res.finalState, 'success');
    assert.equal(res.providerUsed, 'inlomax');
    assert.equal(res.fallbackAttempted, false);
    assert.equal(res.refunded, false);
    assert.equal(res.profit, 90);
    assert.equal(maskawaCalls, 0);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 1: Inlomax success -> Maskawa not called');
  }

  // Test 2: Inlomax fails -> Maskawa delivers same plan, customer sees no provider name
  {
    let maskawaCalls = 0;
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-2',
      phone: '08031234567',
      customerPlan: baseCustomerPlan,
      maskawaPlan: baseMaskawaPlan,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: true,
      callPrimaryInlomax: async () => ({
        state: 'failed',
        httpStatus: 503,
        message: 'Primary provider out of stock',
      }),
      checkInlomaxStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'not found' }),
      callMaskawa: async (plan) => {
        maskawaCalls++;
        assert.equal(plan.providerPlanId, '319');
        return { state: 'success', httpStatus: 201, providerTxId: 'MK-200', message: 'Delivered' };
      },
      checkMaskawaStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'not needed' }),
    });
    assert.equal(res.finalState, 'success');
    assert.equal(res.providerUsed, 'maskawa');
    assert.equal(res.fallbackAttempted, true);
    assert.equal(res.refunded, false);
    assert.equal(res.providerCost, 254);
    assert.equal(res.profit, 96);
    assert.equal(res.primaryFailureReason, 'Primary provider out of stock');
    assert.equal(maskawaCalls, 1);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 2: Inlomax fail -> Maskawa delivers same plan silently');
  }

  // Test 3: Both fail -> auto-refund, profit 0, cost 0
  {
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-3',
      phone: '08031234567',
      customerPlan: baseCustomerPlan,
      maskawaPlan: baseMaskawaPlan,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: true,
      callPrimaryInlomax: async () => ({
        state: 'failed',
        httpStatus: 500,
        message: 'Inlomax server error',
      }),
      checkInlomaxStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'not found' }),
      callMaskawa: async () => ({
        state: 'failed',
        httpStatus: 400,
        message: 'Maskawa temporary outage',
      }),
      checkMaskawaStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'not found' }),
    });
    assert.equal(res.finalState, 'failed');
    assert.equal(res.fallbackAttempted, true);
    assert.equal(res.refunded, true);
    assert.equal(res.providerCost, 0);
    assert.equal(res.profit, 0);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 3: Both fail -> auto-refund');
  }

  // Test 4a: Invalid phone pre-check -> NO fallback, refunded
  {
    let maskawaCalls = 0;
    let p1Calls = 0;
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-4A',
      phone: '08012',
      customerPlan: baseCustomerPlan,
      maskawaPlan: baseMaskawaPlan,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: false,
      callPrimaryInlomax: async () => {
        p1Calls++;
        return { state: 'failed', httpStatus: 400, message: 'bad' };
      },
      checkInlomaxStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
      callMaskawa: async () => {
        maskawaCalls++;
        return { state: 'success', httpStatus: 201, message: 'should not run' };
      },
      checkMaskawaStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
    });
    assert.equal(res.finalState, 'failed');
    assert.equal(res.refunded, true);
    assert.equal(res.fallbackAttempted, false);
    assert.equal(p1Calls, 0);
    assert.equal(maskawaCalls, 0);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 4a: Invalid phone (pre-check) -> no fallback, refunded');
  }

  // Test 4b: Provider reports invalid phone -> NO fallback, refunded
  {
    let maskawaCalls = 0;
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-4B',
      phone: '08031234567',
      customerPlan: baseCustomerPlan,
      maskawaPlan: baseMaskawaPlan,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: true,
      callPrimaryInlomax: async () => ({
        state: 'failed',
        httpStatus: 400,
        invalidPhone: true,
        message: 'Invalid mobile number for network',
      }),
      checkInlomaxStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
      callMaskawa: async () => {
        maskawaCalls++;
        return { state: 'success', httpStatus: 201, message: 'should not run' };
      },
      checkMaskawaStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
    });
    assert.equal(res.finalState, 'failed');
    assert.equal(res.refunded, true);
    assert.equal(res.fallbackAttempted, false);
    assert.equal(maskawaCalls, 0);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 4b: Invalid phone (provider error) -> no fallback, refunded');
  }

  // Test 5: Maskawa cost > selling price -> fallback blocked, refunded
  {
    let maskawaCalls = 0;
    const expensiveBackup: MaskawaPlanRecord = { ...baseMaskawaPlan, providerCost: 420 };
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-5',
      phone: '08031234567',
      customerPlan: baseCustomerPlan,
      maskawaPlan: expensiveBackup,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: true,
      callPrimaryInlomax: async () => ({ state: 'failed', httpStatus: 500, message: 'down' }),
      checkInlomaxStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
      callMaskawa: async () => {
        maskawaCalls++;
        return { state: 'success', httpStatus: 201, message: 'should not run' };
      },
      checkMaskawaStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
    });
    assert.equal(res.finalState, 'failed');
    assert.equal(res.refunded, true);
    assert.equal(res.fallbackAttempted, false);
    assert.equal(maskawaCalls, 0);
    assert.match(res.fallbackBlockedReason || '', /exceeds selling price/i);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 5: Maskawa cost > selling price -> blocked & refunded');
  }

  // Test 6: Strict size/validity mismatch rejected
  {
    const sevenDay = { ...baseCustomerPlan, validityDays: 7, validityLabel: '7 Days' };
    assert.equal(canPlansMatchExactly(sevenDay, baseMaskawaPlan).ok, false);
    const twoGb = { ...baseMaskawaPlan, sizeMb: 2048, sizeLabel: '2GB' };
    assert.equal(canPlansMatchExactly(baseCustomerPlan, twoGb).ok, false);
    const decimalGb = { ...baseMaskawaPlan, sizeMb: 1000 };
    assert.equal(canPlansMatchExactly(baseCustomerPlan, decimalGb).ok, true);
    console.log('PASS Test 6: Exact size/validity matching enforced (7d!=30d, 1GB!=2GB, 1000MB==1024MB)');
  }

  // Test 7: Inlomax timeout -> stays pending, NO auto-refund, NO retry, NO fallback
  {
    let statusChecked = 0;
    let maskawaCalls = 0;
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-7',
      phone: '08031234567',
      customerPlan: baseCustomerPlan,
      maskawaPlan: baseMaskawaPlan,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: true,
      callPrimaryInlomax: async () => ({
        state: 'timeout',
        httpStatus: null,
        message: 'Timeout after 25s',
      }),
      checkInlomaxStatus: async () => {
        statusChecked++;
        return { state: 'success', httpStatus: 200, providerTxId: 'INL-RECOVERED', message: 'Delivered' };
      },
      callMaskawa: async () => {
        maskawaCalls++;
        return { state: 'success', httpStatus: 201, message: 'double delivery!' };
      },
      checkMaskawaStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
    });
    assert.equal(statusChecked, 0);
    assert.equal(maskawaCalls, 0);
    assert.equal(res.finalState, 'pending');
    assert.equal(res.refunded, false);
    assert.equal(res.providerUsed, 'inlomax');
    assert.equal(res.fallbackAttempted, false);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 7: Inlomax timeout stays pending with no auto-refund or retry');
  }

  // Test 8: Maskawa returns pending -> mark pending, NO refund, NO retry
  {
    let maskawaCalls = 0;
    const res = await executeDataPurchaseWithFailover({
      reference: 'TEST-8',
      phone: '08031234567',
      customerPlan: baseCustomerPlan,
      maskawaPlan: baseMaskawaPlan,
      mapping: baseMapping,
      config: baseConfig,
      isPhoneValid: true,
      callPrimaryInlomax: async () => ({ state: 'failed', httpStatus: 503, message: 'down' }),
      checkInlomaxStatus: async () => ({ state: 'failed', httpStatus: 404, message: 'n/a' }),
      callMaskawa: async () => {
        maskawaCalls++;
        return { state: 'pending', httpStatus: 201, providerTxId: 'MK-PEND-1', message: 'processing' };
      },
      checkMaskawaStatus: async () => ({ state: 'pending', httpStatus: 200, message: 'still pending' }),
    });
    assert.equal(maskawaCalls, 1);
    assert.equal(res.finalState, 'pending');
    assert.equal(res.refunded, false);
    assert.equal(res.providerUsed, 'maskawa');
    assert.equal(res.fallbackAttempted, true);
    assertNoProviderNames(res.customerMessage);
    console.log('PASS Test 8: Maskawa pending -> no refund, no retry');
  }

  // Test 9: Junk plan flagging & all synced plans start disabled
  {
    assert.equal(
      detectJunkPlan({ name: 'MTN 1TB Data', planType: 'GIFTING', sizeMb: 1024 * 1024, price: 20000 }).isJunk,
      true
    );
    assert.equal(
      detectJunkPlan({ name: 'MTN Data Coupon', planType: 'COUPON', sizeMb: 1024, price: 20000000 }).isJunk,
      true
    );
    const catalog = parseMaskawaCatalog({
      Dataplans: {
        MTN_PLAN: {
          ALL: [
            {
              dataplan_id: 319,
              network: 1,
              plan_network: 'MTN',
              plan_type: 'CORPORATE GIFTING',
              plan: '1GB',
              month_validate: '30 Days',
              plan_amount: '254',
            },
            {
              dataplan_id: 999,
              network: 1,
              plan_network: 'MTN',
              plan_type: 'COUPON',
              plan: '1TB',
              month_validate: '30 Days',
              plan_amount: '20000000',
            },
          ],
        },
      },
    });
    assert.equal(catalog.length, 2);
    assert.ok(catalog.every((p) => p.isActive === false), 'All synced Maskawa plans must start disabled');
    assert.equal(catalog.find((p) => p.providerPlanId === '319')?.isJunk, false);
    assert.equal(catalog.find((p) => p.providerPlanId === '999')?.isJunk, true);

    const sugg = computeAutoSuggestedMappings([baseCustomerPlan], catalog, {});
    assert.equal(sugg[baseCustomerPlan.id].suggestedMaskawaPlanId, null, 'Disabled plans must not be auto-suggested');
    console.log('PASS Test 9: Junk plans flagged & newly synced plans start disabled');
  }

  console.log('\nALL 9 FAILOVER & SAFETY TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
