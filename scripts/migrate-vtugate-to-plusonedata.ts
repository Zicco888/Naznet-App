/**
 * One-time PocketBase `data_plans` Migration Script
 * -------------------------------------------------
 * Migrates records with provider="vtugate" -> provider="plusonedata"
 * WITHOUT deleting any record.
 *
 * Rules:
 *  1. Updates `provider` from "vtugate" to "plusonedata".
 *  2. Keeps `selling_price`, `size`, `network`, `validity` (and all other catalog fields) UNCHANGED.
 *  3. Clears all `vtugate_*` field values (strings -> "", numbers -> 0).
 *  4. Ensures `maskawa_plan_id` schema field exists and sets known Maskawa mappings
 *     (starting with exact MTN SME 1GB 30 Days = "319"; never maps 7-day plans to 30-day IDs).
 *  5. Re-reads PocketBase afterwards to prove total record count is unchanged
 *     and zero records still have provider="vtugate".
 *
 * Usage:
 *   # Preview safely (read-only, no admin password required):
 *   npx tsx scripts/migrate-vtugate-to-plusonedata.ts --dry-run
 *
 *   # Execute migration (requires PocketBase superuser env vars):
 *   PB_ADMIN_EMAIL="you@example.com" PB_ADMIN_PASSWORD="your-password" \
 *     npx tsx scripts/migrate-vtugate-to-plusonedata.ts
 */

const PB_BASE = String(
  process.env.PB_URL ||
    process.env.VITE_POCKETBASE_URL ||
    'https://fr7umpmrxb1h59o.pwz5.pocketbasecloud.com'
).replace(/\/+$/, '');

const PB_ADMIN_EMAIL = String(process.env.PB_ADMIN_EMAIL || '').trim();
const PB_ADMIN_PASSWORD = String(process.env.PB_ADMIN_PASSWORD || '').trim();
const DRY_RUN = process.argv.includes('--dry-run');

// Known exact MaskawaSub backup plan mappings (strict network + type + size + validity)
interface KnownMaskawaRule {
  label: string;
  maskawaPlanId: string;
  match: (rec: any) => boolean;
}

function isMtnSme1Gb30Days(rec: any): boolean {
  const network = String(rec?.network || '').trim().toUpperCase();
  const type = String(rec?.type || rec?.subtype || '').trim().toUpperCase();
  const label = `${rec?.size || ''} ${rec?.display_name || ''}`.toUpperCase();
  const validity = String(rec?.validity || '').trim().toLowerCase();
  const sizeMb = Number(rec?.size_mb || 0);

  if (network !== 'MTN') return false;
  // Must be SME (not SME2, not Gifting, not Data Share)
  const isSme = type === 'SME' || (/\bSME\b/.test(label) && !/\bSME2\b/.test(label));
  if (!isSme) return false;
  // Strictly 1GB (never 1.5GB, 11GB, 500MB, 2GB)
  const is1Gb = sizeMb === 1000 || sizeMb === 1024 || /(?:^|\s)1(?:\.0)?\s*GB(?:\s|\(|$)/.test(label);
  if (!is1Gb) return false;
  // Strictly 30 days / monthly (never 7 days / 1 day)
  const is30Days = /\b30\s*d(?:ay|ays)?\b|\b1\s*month\b|\bmonthly\b/.test(validity) || /\b30\s*days?\b/i.test(label);
  return is30Days;
}

const KNOWN_MASKAWA_MAPPINGS: KnownMaskawaRule[] = [
  {
    label: 'MTN SME 1GB (30 Days)',
    maskawaPlanId: '319',
    match: isMtnSme1Gb30Days,
  },
];

function getKnownMaskawaPlanId(rec: any): string | null {
  for (const rule of KNOWN_MASKAWA_MAPPINGS) {
    if (rule.match(rec)) return rule.maskawaPlanId;
  }
  return null;
}

async function authenticateSuperuser(): Promise<string> {
  if (!PB_ADMIN_EMAIL || !PB_ADMIN_PASSWORD) {
    throw new Error(
      'Missing PB_ADMIN_EMAIL or PB_ADMIN_PASSWORD environment variables. Set them and re-run (or pass --dry-run to preview).'
    );
  }
  for (const endpoint of [
    '/api/collections/_superusers/auth-with-password',
    '/api/admins/auth-with-password',
  ]) {
    const res = await fetch(`${PB_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identity: PB_ADMIN_EMAIL, password: PB_ADMIN_PASSWORD }),
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (data?.token) return String(data.token);
    }
  }
  throw new Error('PocketBase admin authentication failed. Verify PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD.');
}

async function ensureMaskawaPlanIdField(headers: Record<string, string>): Promise<boolean> {
  const res = await fetch(`${PB_BASE}/api/collections/data_plans`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch data_plans collection schema (HTTP ${res.status}).`);
  }
  const col = (await res.json()) as any;
  const keyName = Array.isArray(col?.fields) ? 'fields' : 'schema';
  const fields: any[] = Array.isArray(col?.[keyName]) ? [...col[keyName]] : [];
  if (fields.some((f: any) => f?.name === 'maskawa_plan_id')) {
    return false;
  }
  fields.push({ name: 'maskawa_plan_id', type: 'text', required: false });
  const patchRes = await fetch(`${PB_BASE}/api/collections/data_plans`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ [keyName]: fields }),
  });
  if (!patchRes.ok) {
    const txt = await patchRes.text().catch(() => '');
    throw new Error(`Failed to add maskawa_plan_id field (HTTP ${patchRes.status}): ${txt.slice(0, 200)}`);
  }
  return true;
}

async function fetchAllDataPlans(headers: Record<string, string>): Promise<any[]> {
  const all: any[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await fetch(
      `${PB_BASE}/api/collections/data_plans/records?page=${page}&perPage=200`,
      { method: 'GET', headers }
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch data_plans page ${page} (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as any;
    const items: any[] = Array.isArray(data?.items) ? data.items : [];
    all.push(...items);
    if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
  }
  return all;
}

function buildMigrationPatch(rec: any): { patch: Record<string, any>; reasons: string[] } {
  const patch: Record<string, any> = {};
  const reasons: string[] = [];

  const isVtugate = String(rec?.provider || '').trim().toLowerCase() === 'vtugate';
  if (isVtugate) {
    patch.provider = 'plusonedata';
    reasons.push('provider: "vtugate" -> "plusonedata"');
  }

  // Clear every vtugate_* field value without deleting the record or touching catalog pricing
  for (const key of Object.keys(rec || {})) {
    if (!key.toLowerCase().startsWith('vtugate_')) continue;
    const val = rec[key];
    if (typeof val === 'number') {
      if (val !== 0) {
        patch[key] = 0;
        reasons.push(`clear ${key}`);
      }
    } else if (val !== '' && val !== null && val !== undefined) {
      patch[key] = '';
      reasons.push(`clear ${key}`);
    }
  }

  // Add known Maskawa fallback mapping (exact match only)
  const knownMaskawaId = getKnownMaskawaPlanId(rec);
  if (knownMaskawaId && String(rec?.maskawa_plan_id || '').trim() !== knownMaskawaId) {
    patch.maskawa_plan_id = knownMaskawaId;
    reasons.push(`maskawa_plan_id="${knownMaskawaId}"`);
  }

  return { patch, reasons };
}

async function main() {
  console.log(`PocketBase URL: ${PB_BASE}`);
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN (read-only, no changes written)' : 'LIVE MIGRATION (PATCH only, zero deletes)'}`);

  let headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (!DRY_RUN) {
    const token = await authenticateSuperuser();
    headers = { ...headers, Authorization: `Bearer ${token}` };
    const addedField = await ensureMaskawaPlanIdField(headers);
    console.log(
      addedField
        ? 'Schema updated: added optional text field `maskawa_plan_id` to data_plans.'
        : 'Schema check: `maskawa_plan_id` field already exists on data_plans.'
    );
  }

  const beforeRecords = await fetchAllDataPlans(headers);
  const beforeVtugateCount = beforeRecords.filter(
    (r) => String(r?.provider || '').trim().toLowerCase() === 'vtugate'
  ).length;
  console.log(`Records before migration: ${beforeRecords.length} (provider="vtugate": ${beforeVtugateCount})`);

  const planned: Array<{ rec: any; patch: Record<string, any>; reasons: string[] }> = [];
  for (const rec of beforeRecords) {
    const { patch, reasons } = buildMigrationPatch(rec);
    if (Object.keys(patch).length > 0) {
      planned.push({ rec, patch, reasons });
    }
  }

  const maskawaTargets = planned.filter((p) => 'maskawa_plan_id' in p.patch);
  console.log(`Records queued for PATCH: ${planned.length}`);
  console.log(`Records receiving maskawa_plan_id="319" (MTN SME 1GB 30 Days): ${maskawaTargets.length}`);
  for (const t of maskawaTargets) {
    console.log(
      `  - ${t.rec.id} | provider=${JSON.stringify(t.rec.provider)} | ${t.rec.network} | ${t.rec.type} | ${t.rec.size} | ${t.rec.validity} | ₦${t.rec.selling_price}`
    );
  }

  if (DRY_RUN) {
    const sample = planned.find((p) => p.patch.provider === 'plusonedata');
    if (sample) {
      console.log('Sample PATCH payload:', JSON.stringify(sample.patch, null, 2));
      console.log('Preserved fields on sample:', {
        id: sample.rec.id,
        network: sample.rec.network,
        size: sample.rec.size,
        validity: sample.rec.validity,
        selling_price: sample.rec.selling_price,
      });
    }
    console.log('\nDRY RUN COMPLETE — zero records were modified or deleted.');
    return;
  }

  let migrated = 0;
  let failed = 0;
  const errors: Array<{ id: string; status: number; body: string }> = [];
  const nowIso = new Date().toISOString();

  const BATCH_SIZE = 10;
  for (let i = 0; i < planned.length; i += BATCH_SIZE) {
    const batch = planned.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async ({ rec, patch }) => {
        const res = await fetch(
          `${PB_BASE}/api/collections/data_plans/records/${encodeURIComponent(rec.id)}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ ...patch, updated_at: nowIso }),
          }
        );
        if (res.ok) {
          migrated++;
        } else {
          failed++;
          const body = await res.text().catch(() => '');
          errors.push({ id: String(rec.id), status: res.status, body: body.slice(0, 200) });
        }
      })
    );
  }

  const afterRecords = await fetchAllDataPlans(headers);
  const afterVtugateCount = afterRecords.filter(
    (r) => String(r?.provider || '').trim().toLowerCase() === 'vtugate'
  ).length;
  const afterPlusOneCount = afterRecords.filter(
    (r) => String(r?.provider || '').trim().toLowerCase() === 'plusonedata'
  ).length;
  const afterEmptyCount = afterRecords.filter(
    (r) => String(r?.provider || '').trim() === ''
  ).length;
  const afterMaskawa319Count = afterRecords.filter(
    (r) => String(r?.maskawa_plan_id || '').trim() === '319'
  ).length;

  console.log('\n=== MIGRATION RESULT ===');
  console.log(`Total records BEFORE:          ${beforeRecords.length}`);
  console.log(`Total records AFTER:           ${afterRecords.length} (deleted: ${beforeRecords.length - afterRecords.length})`);
  console.log(`Records migrated (PATCH ok):   ${migrated}`);
  console.log(`Records failed:                ${failed}`);
  console.log(`Remaining provider="vtugate":  ${afterVtugateCount}`);
  console.log(`Now provider="plusonedata":    ${afterPlusOneCount}`);
  console.log(`Unchanged provider="":         ${afterEmptyCount}`);
  console.log(`Mapped maskawa_plan_id="319":  ${afterMaskawa319Count}`);

  if (errors.length > 0) {
    console.error('Errors (first 10):', errors.slice(0, 10));
    process.exit(1);
  }
  if (afterRecords.length !== beforeRecords.length) {
    console.error('SAFETY CHECK FAILED: Record count changed!');
    process.exit(1);
  }
  if (afterVtugateCount > 0) {
    console.error(`INCOMPLETE: ${afterVtugateCount} record(s) still have provider="vtugate".`);
    process.exit(1);
  }

  console.log('SUCCESS: Zero records deleted, zero records still have provider="vtugate".');
}

main().catch((err) => {
  console.error('MIGRATION FAILED:', err?.message || err);
  process.exit(1);
});
