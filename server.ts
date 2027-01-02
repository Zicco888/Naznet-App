import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { APP_BASE_URL as CONFIG_APP_BASE_URL } from './config/appUrl.js';
import {
  registerEasyBuyStaffRoutes,
  resolveEasyBuyStaffFromRequest,
  onEasyBuyLoanApprovedHook,
  onEasyBuyLoanSubmittedHook,
  lookupEasyBuyStaffByCode,
  isEasyBuyUserBlacklisted,
} from './server/easyBuyStaffRoutes.ts';
import { registerAdminIntegrationsRoutes } from './server/adminIntegrationsRoutes.ts';
import { registerVirtualAccountsRoutes } from './server/virtualAccountsRoutes.ts';
import { registerWithdrawalRoutes } from './server/withdrawalRoutes.ts';
import {
  registerWalletTransferSwapRoutes,
  pushServerInAppNotification,
} from './server/walletTransferSwapRoutes.ts';
import {
  registerStarLevelsRoutes,
  computeStarFromLevels,
  buildServerStarProgress,
  getCachedStarLevels,
  loadStarLevelsFromPb,
  isQualifyingSuccessfulStarTransaction,
  type StarLevelConfigItem,
  type ServerStarProgress,
} from './server/starLevelsRoutes.ts';
import { registerEasyBuyActivityRoutes } from './server/easyBuyActivityRoutes.ts';
import { registerInlomaxRoutes, setDataFailoverBridge } from './server/inlomaxRoutes.ts';
import { registerMaskawaRoutes } from './server/maskawaRoutes.ts';
import {
  registerMonnifyEasyBuyRoutes,
  getServerUserEasyBuyBalance,
  applyServerUserEasyBuyBalanceTransaction,
  getMonnifyEasyBuyLedgerSnapshotForAudit,
  type ServerUserSaleCredit,
} from './server/monnifyEasyBuyRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_VERCEL = Boolean(process.env.VERCEL);

// Fixed, trusted PocketBase Cloud upstream (never user-supplied to prevent SSRF)
const POCKETBASE_UPSTREAM = 'https://fr7umpmrxb1h59o.pwz5.pocketbasecloud.com';
// Fixed, trusted Supabase upstream for Admin Auto Migration (allowlisted tables only)
const SUPABASE_MIGRATION_UPSTREAM = 'https://kugfsbjgafpvdqdsmslo.supabase.co';
const ALLOWED_MIGRATION_TABLES = new Set([
  'vendors',
  'shops',
  'products',
  'orders',
  'order_items',
  'profiles',
  'categories',
]);

let runServerBootChecks: (() => void) | null = null;

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(
    express.json({
      limit: '2mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  // Block public downloads of internal PocketBase schema JSON
  app.all('/pocketbase-collections.json', (_req: Request, res: Response) => {
    res.status(404).json({ message: 'Not found' });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      pocketbase: POCKETBASE_UPSTREAM,
      imageHost: 'cloudinary',
    });
  });

  const TRANSACTIONS_COLLECTION_SCHEMA = {
    name: 'transactions',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'user_id', type: 'text', required: false },
      { name: 'user_phone', type: 'text', required: false },
      { name: 'type', type: 'text', required: false },
      { name: 'service', type: 'text', required: false },
      { name: 'details', type: 'text', required: false },
      { name: 'title', type: 'text', required: false },
      { name: 'category', type: 'text', required: false },
      { name: 'amount', type: 'number', required: false },
      { name: 'profit', type: 'number', required: false },
      { name: 'provider_cost', type: 'number', required: false },
      { name: 'status', type: 'text', required: false },
      { name: 'reference', type: 'text', required: false },
      { name: 'network', type: 'text', required: false },
      { name: 'plan', type: 'text', required: false },
      { name: 'phone', type: 'text', required: false },
      { name: 'token', type: 'text', required: false },
      { name: 'shop_id', type: 'text', required: false },
      { name: 'order_id', type: 'text', required: false },
      { name: 'referrer_code', type: 'text', required: false },
      { name: 'metadata', type: 'json', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  };

  const REFERRAL_SETTINGS_COLLECTION_SCHEMA = {
    name: 'referral_settings',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'amount_per_referral', type: 'number', required: false },
      { name: 'min_withdrawal', type: 'number', required: false },
      { name: 'is_active', type: 'bool', required: false },
      { name: 'updated_at', type: 'text', required: false },
      { name: 'updated_by', type: 'text', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  };

  async function verifyCallerIsPocketBaseAdmin(req: Request): Promise<boolean> {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    const pbAdminHeader =
      typeof req.headers['x-pb-admin-token'] === 'string'
        ? req.headers['x-pb-admin-token'].trim()
        : '';

    const candidateTokens = Array.from(new Set([pbAdminHeader, bearer].filter(Boolean)));
    if (candidateTokens.length === 0) return false;

    // 1. Check PocketBase Superuser token (used by Admin Dashboard via getAdminPocketBase)
    for (const token of candidateTokens) {
      for (const suEndpoint of ['/api/collections/_superusers/auth-refresh', '/api/admins/auth-refresh']) {
        try {
          const suRes = await fetch(`${POCKETBASE_UPSTREAM}${suEndpoint}`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${token}`,
            },
          });
          if (suRes.ok) return true;
        } catch {
          // try next endpoint
        }
      }
    }

    // 2. Check PocketBase `users` collection token with role = admin / super_admin
    if (!bearer) return false;
    try {
      const verifyRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users/auth-refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${bearer}`,
        },
      });
      if (!verifyRes.ok) return false;
      const data = (await verifyRes.json()) as any;
      const role = String(data?.record?.role || '').trim().toLowerCase();
      return role === 'admin' || role === 'super_admin';
    } catch {
      return false;
    }
  }

  async function resolveServerPbSuperuserToken(req: Request, allowIncomingHeader = true): Promise<string> {
    if (allowIncomingHeader) {
      const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
      const suToken = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (suToken) return suToken;
    }

    const envEmail = (process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL || '').trim();
    const envPassword = (process.env.PB_ADMIN_PASSWORD || process.env.POCKETBASE_ADMIN_PASSWORD || '').trim();
    if (!envEmail || !envPassword) return '';

    for (const ep of ['/api/collections/_superusers/auth-with-password', '/api/admins/auth-with-password']) {
      try {
        const authRes = await fetch(`${POCKETBASE_UPSTREAM}${ep}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ identity: envEmail, password: envPassword }),
        });
        if (authRes.ok) {
          const authData = (await authRes.json()) as any;
          if (authData?.token) {
            return String(authData.token);
          }
        }
      } catch {
        // try next endpoint
      }
    }
    return '';
  }

  async function ensurePbTransactionsCollectionOnServer(suToken: string): Promise<{
    ready: boolean;
    created: boolean;
    needsAdminAuth: boolean;
    error?: string;
  }> {
    const probe = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions/records?perPage=1`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
      },
    });
    if (probe.ok) {
      return { ready: true, created: false, needsAdminAuth: false };
    }
    if (!suToken) {
      return { ready: false, created: false, needsAdminAuth: true };
    }

    let createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      },
      body: JSON.stringify(TRANSACTIONS_COLLECTION_SCHEMA),
    });

    if (!createRes.ok && createRes.status === 400) {
      const legacySchema = {
        name: TRANSACTIONS_COLLECTION_SCHEMA.name,
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: '',
        updateRule: '',
        deleteRule: '',
        schema: TRANSACTIONS_COLLECTION_SCHEMA.fields.filter((f) => f.type !== 'autodate'),
      };
      createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify(legacySchema),
      });
    }

    if (createRes.ok) {
      return { ready: true, created: true, needsAdminAuth: false };
    }

    // Re-check in case another concurrent request just created it
    const recheck = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions/records?perPage=1`, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
    });
    if (recheck.ok) {
      return { ready: true, created: false, needsAdminAuth: false };
    }

    return {
      ready: false,
      created: false,
      needsAdminAuth: createRes.status === 401 || createRes.status === 403,
      error: `Failed to create transactions collection (HTTP ${createRes.status})`,
    };
  }

  const DATA_PLANS_COLLECTION_SCHEMA = {
    name: 'data_plans',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'network', type: 'text', required: false },
      { name: 'size', type: 'text', required: false },
      { name: 'size_mb', type: 'number', required: false },
      {
        name: 'type',
        type: 'select',
        required: false,
        maxSelect: 1,
        values: ['SME', 'Gifting', 'Corporate'],
      },
      { name: 'validity', type: 'text', required: false },
      { name: 'provider_cost', type: 'number', required: false },
      { name: 'selling_price', type: 'number', required: false },
      { name: 'is_active', type: 'bool', required: false },
      { name: 'created_at', type: 'text', required: false },
      { name: 'updated_at', type: 'text', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  };

  async function ensurePbReferralsCollectionOnServer(suToken: string): Promise<{
    ready: boolean;
    created: boolean;
    needsAdminAuth: boolean;
    error?: string;
  }> {
    const probe = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/referrals/records?perPage=1`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
      },
    });
    if (probe.ok) {
      // If superuser token is available, ensure open/authenticated rules on existing `referrals` collection
      if (suToken) {
        try {
          const metaRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/referrals`, {
            method: 'GET',
            headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
          });
          if (metaRes.ok) {
            const col = (await metaRes.json()) as any;
            const listRule = col?.listRule;
            const viewRule = col?.viewRule;
            const createRule = col?.createRule;
            const updateRule = col?.updateRule;
            const needsRulePatch =
              listRule === null ||
              (typeof listRule === 'string' && listRule.includes('referrer_id') && !listRule.includes('referrer_code')) ||
              viewRule === null ||
              createRule === null ||
              updateRule === null;
            if (needsRulePatch) {
              await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${col.id || 'referrals'}`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                  Authorization: `Bearer ${suToken}`,
                },
                body: JSON.stringify({
                  listRule: '',
                  viewRule: '',
                  createRule: '',
                  updateRule: '',
                }),
              }).catch(() => {});
            }
          }
        } catch {
          // non-blocking
        }
      }
      return { ready: true, created: false, needsAdminAuth: false };
    }
    if (!suToken) {
      return { ready: false, created: false, needsAdminAuth: true };
    }

    // Resolve PocketBase `users` collectionId so relation fields link cleanly
    let usersCollectionId = '';
    try {
      const uRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users`, {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
      });
      if (uRes.ok) {
        const uData = (await uRes.json()) as any;
        if (uData?.id) usersCollectionId = String(uData.id);
      }
    } catch {
      // fall back to text fields if relation lookup fails
    }

    const buildModernSchema = (useRelations: boolean) => ({
      name: 'referrals',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'referrer_code', type: 'text', required: false },
        useRelations && usersCollectionId
          ? {
              name: 'referrer_id',
              type: 'relation',
              required: false,
              collectionId: usersCollectionId,
              maxSelect: 1,
            }
          : { name: 'referrer_id', type: 'text', required: false },
        useRelations && usersCollectionId
          ? {
              name: 'referred_user_id',
              type: 'relation',
              required: false,
              collectionId: usersCollectionId,
              maxSelect: 1,
            }
          : { name: 'referred_user_id', type: 'text', required: false },
        { name: 'referred_user_name', type: 'text', required: false },
        { name: 'referred_user_phone', type: 'text', required: false },
        {
          name: 'status',
          type: 'select',
          required: false,
          maxSelect: 1,
          values: ['pending', 'qualified', 'paid'],
        },
        { name: 'amount', type: 'number', required: false },
        { name: 'created_at', type: 'text', required: false },
        { name: 'qualified_at', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    });

    const postSchema = async (body: Record<string, any>) =>
      fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify(body),
      });

    let createRes = await postSchema(buildModernSchema(Boolean(usersCollectionId)));
    if (!createRes.ok && createRes.status === 400 && usersCollectionId) {
      createRes = await postSchema(buildModernSchema(false));
    }
    if (!createRes.ok && createRes.status === 400) {
      const legacySchema = {
        name: 'referrals',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: '',
        updateRule: '',
        deleteRule: '',
        schema: [
          { name: 'referrer_code', type: 'text', required: false },
          { name: 'referrer_id', type: 'text', required: false },
          { name: 'referred_user_id', type: 'text', required: false },
          { name: 'referred_user_name', type: 'text', required: false },
          { name: 'referred_user_phone', type: 'text', required: false },
          {
            name: 'status',
            type: 'select',
            required: false,
            options: { maxSelect: 1, values: ['pending', 'qualified', 'paid'] },
          },
          { name: 'amount', type: 'number', required: false },
          { name: 'created_at', type: 'text', required: false },
          { name: 'qualified_at', type: 'text', required: false },
        ],
      };
      createRes = await postSchema(legacySchema);
    }

    if (createRes.ok) {
      return { ready: true, created: true, needsAdminAuth: false };
    }

    const recheck = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/referrals/records?perPage=1`, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
    });
    if (recheck.ok) {
      return { ready: true, created: false, needsAdminAuth: false };
    }

    return {
      ready: false,
      created: false,
      needsAdminAuth: createRes.status === 401 || createRes.status === 403,
      error: `Failed to create referrals collection (HTTP ${createRes.status})`,
    };
  }

  // Automatic PocketBase transactions collection provisioning
  app.post('/api/pb-setup/ensure-transactions-collection', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req);
      const result = await ensurePbTransactionsCollectionOnServer(suToken);
      res.status(200).json({ ok: result.ready, ...result });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        ready: false,
        needsAdminAuth: false,
        error: err?.message || 'PocketBase transactions setup error',
      });
    }
  });

  // Automatic PocketBase referrals collection provisioning
  app.post('/api/pb-setup/ensure-referrals-collection', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req);
      const result = await ensurePbReferralsCollectionOnServer(suToken);
      res.status(200).json({ ok: result.ready, ...result });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        ready: false,
        needsAdminAuth: false,
        error: err?.message || 'PocketBase referrals setup error',
      });
    }
  });

  // Read-only helper: resolve referrer user ID from referral_code during registration (no PII returned)
  app.get('/api/pb-referrals/resolve-referrer', async (req: Request, res: Response) => {
    try {
      const rawCode = String(req.query.code || '').trim().toUpperCase();
      if (!rawCode || !/^(NAZ-)?[A-Z0-9-]{4,20}$/.test(rawCode)) {
        res.status(400).json({ ok: false, referrerId: null });
        return;
      }
      const cleanCode = rawCode.startsWith('NAZ-')
        ? rawCode
        : /^\d{4,6}$/.test(rawCode)
        ? `NAZ-${rawCode}`
        : rawCode;
      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (!suToken) {
        res.status(200).json({ ok: false, referrerId: null });
        return;
      }
      const filter = encodeURIComponent(`referral_code="${cleanCode}"`);
      const uRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/users/records?perPage=1&filter=${filter}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        }
      );
      if (uRes.ok) {
        const data = (await uRes.json()) as any;
        const match = Array.isArray(data?.items) ? data.items[0] : null;
        if (match?.id) {
          res.status(200).json({
            ok: true,
            referrerId: String(match.id),
            referralCode: String(match.referral_code || cleanCode).toUpperCase(),
          });
          return;
        }
      }
      res.status(200).json({ ok: false, referrerId: null });
    } catch {
      res.status(200).json({ ok: false, referrerId: null });
    }
  });

  // Automatic PocketBase data_plans collection provisioning
  app.post('/api/pb-setup/ensure-data-plans-collection', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req);
      const probe = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/data_plans/records?perPage=1`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
        },
      });

      if (probe.ok) {
        res.status(200).json({ ok: true, ready: true, created: false, needsAdminAuth: false });
        return;
      }

      if (!suToken) {
        res.status(200).json({ ok: false, ready: false, created: false, needsAdminAuth: true });
        return;
      }

      let createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify(DATA_PLANS_COLLECTION_SCHEMA),
      });

      if (!createRes.ok && createRes.status === 400) {
        const legacySchema = {
          name: DATA_PLANS_COLLECTION_SCHEMA.name,
          type: 'base',
          listRule: '',
          viewRule: '',
          createRule: '',
          updateRule: '',
          deleteRule: '',
          schema: [
            { name: 'network', type: 'text', required: false },
            { name: 'size', type: 'text', required: false },
            { name: 'size_mb', type: 'number', required: false },
            {
              name: 'type',
              type: 'select',
              required: false,
              options: { maxSelect: 1, values: ['SME', 'Gifting', 'Corporate'] },
            },
            { name: 'validity', type: 'text', required: false },
            { name: 'provider_cost', type: 'number', required: false },
            { name: 'selling_price', type: 'number', required: false },
            { name: 'is_active', type: 'bool', required: false },
            { name: 'created_at', type: 'text', required: false },
            { name: 'updated_at', type: 'text', required: false },
          ],
        };
        createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(legacySchema),
        });
      }

      if (createRes.ok) {
        res.status(200).json({ ok: true, ready: true, created: true, needsAdminAuth: false });
        return;
      }

      const recheck = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/data_plans/records?perPage=1`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
      });
      if (recheck.ok) {
        res.status(200).json({ ok: true, ready: true, created: false, needsAdminAuth: false });
        return;
      }

      const errBody = await createRes.text().catch(() => '');
      res.status(200).json({
        ok: false,
        ready: false,
        created: false,
        needsAdminAuth: createRes.status === 401 || createRes.status === 403,
        error: errBody || 'Failed to create data_plans collection in PocketBase',
      });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        ready: false,
        needsAdminAuth: false,
        error: err?.message || 'PocketBase data_plans setup error',
      });
    }
  });

  // Automatic PocketBase referral_settings collection provisioning & default record seeding
  app.post('/api/pb-setup/ensure-referral-settings-collection', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req);
      const probe = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/referral_settings/records?perPage=1`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
        },
      });

      let created = false;
      if (!probe.ok) {
        if (!suToken) {
          res.status(200).json({ ok: false, ready: false, created: false, needsAdminAuth: true });
          return;
        }

        let createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(REFERRAL_SETTINGS_COLLECTION_SCHEMA),
        });

        if (!createRes.ok && createRes.status === 400) {
          const legacySchema = {
            name: REFERRAL_SETTINGS_COLLECTION_SCHEMA.name,
            type: 'base',
            listRule: '',
            viewRule: '',
            createRule: '',
            updateRule: '',
            deleteRule: '',
            schema: REFERRAL_SETTINGS_COLLECTION_SCHEMA.fields.filter((f) => f.type !== 'autodate'),
          };
          createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify(legacySchema),
          });
        }

        if (createRes.ok) {
          created = true;
        } else {
          const recheck = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/referral_settings/records?perPage=1`, {
            method: 'GET',
            headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
          });
          if (!recheck.ok) {
            res.status(200).json({
              ok: false,
              ready: false,
              created: false,
              needsAdminAuth: createRes.status === 401 || createRes.status === 403,
              error: `Failed to create referral_settings collection (HTTP ${createRes.status})`,
            });
            return;
          }
        }
      }

      // Seed default referral_settings record if empty (50 / 1000 / true)
      try {
        const listRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/referral_settings/records?perPage=1`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
          },
        });
        if (listRes.ok) {
          const listData = (await listRes.json()) as any;
          if (!Array.isArray(listData?.items) || listData.items.length === 0) {
            await fetch(`${POCKETBASE_UPSTREAM}/api/collections/referral_settings/records`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
              },
              body: JSON.stringify({
                amount_per_referral: 50,
                min_withdrawal: 1000,
                is_active: true,
                updated_at: new Date().toISOString(),
                updated_by: 'System',
              }),
            });
          }
        }
      } catch {
        // non-blocking seed
      }

      res.status(200).json({ ok: true, ready: true, created, needsAdminAuth: false });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        ready: false,
        needsAdminAuth: false,
        error: err?.message || 'PocketBase referral_settings setup error',
      });
    }
  });

  // Admin Dashboard superuser token endpoint — strictly requires a server-verified PocketBase admin user session
  app.post('/api/pb-admin/token', async (req: Request, res: Response) => {
    try {
      const isVerifiedAdmin = await verifyCallerIsPocketBaseAdmin(req);
      if (!isVerifiedAdmin) {
        res.status(403).json({ ok: false, error: 'Forbidden: Admin authentication required.' });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (!suToken) {
        res.status(200).json({ ok: false, needsAdminAuth: true });
        return;
      }
      res.status(200).json({ ok: true, token: suToken });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        needsAdminAuth: true,
        error: err?.message || 'Could not authenticate PocketBase superuser',
      });
    }
  });

  // Automatic PocketBase users collection schema check & provisioning (adds transaction_pin & account_number if missing)
  app.post('/api/pb-setup/ensure-users-fields', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req);

      if (!suToken) {
        res.status(200).json({ ok: false, ready: false, needsAdminAuth: true, createdFields: [] });
        return;
      }

      // Fetch current `users` collection schema
      const metaRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
      });

      if (metaRes.status === 401 || metaRes.status === 403) {
        res.status(200).json({ ok: false, ready: false, needsAdminAuth: true, createdFields: [] });
        return;
      }

      if (!metaRes.ok) {
        res.status(502).json({
          ok: false,
          ready: false,
          needsAdminAuth: false,
          error: `PocketBase schema fetch returned HTTP ${metaRes.status}`,
        });
        return;
      }

      const collectionData = (await metaRes.json()) as any;
      const usesModernFields = Array.isArray(collectionData?.fields);
      const existingFields: any[] = usesModernFields
        ? collectionData.fields
        : Array.isArray(collectionData?.schema)
        ? collectionData.schema
        : [];
      const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));

      const requiredTextFields = [
        'transaction_pin',
        'account_number',
        'referral_code',
        'referred_by',
        'referred_by_code',
        'referred_by_id',
        'monnify_account_number',
        'monnify_bank_name',
        'monnify_account_name',
        'monnify_account_ref',
      ];
      const requiredNumberFields = ['referral_balance', 'referral_earnings', 'easybuy_balance'];
      const missingFieldDefs = [
        ...requiredTextFields
          .filter((name) => !existingNames.has(name))
          .map((name) => ({
            name,
            type: 'text',
            required: false,
            hidden: false,
            presentable: false,
          })),
        ...requiredNumberFields
          .filter((name) => !existingNames.has(name))
          .map((name) => ({
            name,
            type: 'number',
            required: false,
            hidden: false,
            presentable: false,
          })),
      ];

      const needsUpdateRuleFix = collectionData?.updateRule === null;
      const needsViewRuleFix = collectionData?.viewRule === null;

      if (missingFieldDefs.length > 0 || needsUpdateRuleFix || needsViewRuleFix) {
        const mergedFields = [...existingFields, ...missingFieldDefs];
        const patchBody: Record<string, any> = usesModernFields
          ? { fields: mergedFields }
          : { schema: mergedFields };
        if (needsUpdateRuleFix) {
          patchBody.updateRule = 'id = @request.auth.id';
        }
        if (needsViewRuleFix) {
          patchBody.viewRule = 'id = @request.auth.id';
        }

        const targetId = encodeURIComponent(String(collectionData?.id || 'users'));
        let patchRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${targetId}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(patchBody),
        });

        // Fallback for legacy PB v0.22 if `fields` was rejected
        if (!patchRes.ok && usesModernFields && patchRes.status === 400) {
          const legacyBody: Record<string, any> = { schema: mergedFields };
          if (needsUpdateRuleFix) legacyBody.updateRule = 'id = @request.auth.id';
          if (needsViewRuleFix) legacyBody.viewRule = 'id = @request.auth.id';
          patchRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${targetId}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify(legacyBody),
          });
        }

        if (!patchRes.ok) {
          const errText = await patchRes.text();
          res.status(502).json({
            ok: false,
            ready: false,
            needsAdminAuth: patchRes.status === 401 || patchRes.status === 403,
            error: errText || `Schema PATCH failed with HTTP ${patchRes.status}`,
          });
          return;
        }
      }

      // Also ensure `transactions` and `referrals` collections exist while we have superuser auth
      await ensurePbTransactionsCollectionOnServer(suToken).catch(() => {});
      await ensurePbReferralsCollectionOnServer(suToken).catch(() => {});

      res.status(200).json({
        ok: true,
        ready: true,
        needsAdminAuth: false,
        createdFields: missingFieldDefs.map((f) => f.name),
      });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        ready: false,
        needsAdminAuth: false,
        error: err?.message || 'PocketBase schema setup error',
      });
    }
  });

  // Ensure PocketBase `vendors` and `shops` collections have isOpen, closedAt, closedReason & shop_open_state fields
  let shopStatusSchemaEnsured = false;
  async function ensureShopStatusFieldsInPocketBase(suToken: string): Promise<string[]> {
    const targetCols = ['vendors', 'shops'];
    const touchedCollections: string[] = [];

    for (const colName of targetCols) {
      try {
        const metaRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${colName}`, {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        });
        if (!metaRes.ok) continue;

        const colData = (await metaRes.json()) as any;
        touchedCollections.push(colName);
        if (shopStatusSchemaEnsured) continue;

        const usesModernFields = Array.isArray(colData?.fields);
        const existingFields: any[] = usesModernFields
          ? colData.fields
          : Array.isArray(colData?.schema)
          ? colData.schema
          : [];
        const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));

        const toAdd: any[] = [];
        const addedIsOpenNow = !existingNames.has('isOpen');
        if (addedIsOpenNow) {
          toAdd.push({ name: 'isOpen', type: 'bool', required: false, hidden: false, presentable: false });
        }
        for (const textField of ['closedAt', 'closedReason', 'shop_open_state']) {
          if (!existingNames.has(textField)) {
            toAdd.push({ name: textField, type: 'text', required: false, hidden: false, presentable: false });
          }
        }

        if (toAdd.length > 0) {
          const mergedFields = [...existingFields, ...toAdd];
          const patchBody = usesModernFields ? { fields: mergedFields } : { schema: mergedFields };
          const targetId = encodeURIComponent(String(colData?.id || colName));
          let patchRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${targetId}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify(patchBody),
          });
          if (!patchRes.ok && usesModernFields && patchRes.status === 400) {
            patchRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${targetId}`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: `Bearer ${suToken}`,
              },
              body: JSON.stringify({ schema: mergedFields }),
            });
          }

          // Backfill existing shops to isOpen: true right when `isOpen` is first added (PocketBase defaults bools to false!)
          if (patchRes.ok && addedIsOpenNow) {
            try {
              const listRes = await fetch(
                `${POCKETBASE_UPSTREAM}/api/collections/${colName}/records?perPage=200`,
                {
                  headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
                }
              );
              if (listRes.ok) {
                const listJson = (await listRes.json()) as any;
                const items: any[] = Array.isArray(listJson?.items) ? listJson.items : [];
                for (const item of items) {
                  if (!item?.id) continue;
                  const alreadyClosed =
                    String(item.shop_open_state || '').toLowerCase() === 'closed' ||
                    Boolean(String(item.closedAt || '').trim());
                  if (!alreadyClosed && item.isOpen !== true) {
                    await fetch(
                      `${POCKETBASE_UPSTREAM}/api/collections/${colName}/records/${encodeURIComponent(String(item.id))}`,
                      {
                        method: 'PATCH',
                        headers: {
                          'Content-Type': 'application/json',
                          Accept: 'application/json',
                          Authorization: `Bearer ${suToken}`,
                        },
                        body: JSON.stringify({ isOpen: true, shop_open_state: 'open' }),
                      }
                    ).catch(() => {});
                  }
                }
              }
            } catch {
              // non-fatal backfill
            }
          }
        }
      } catch {
        // try next collection
      }
    }

    if (touchedCollections.length > 0) {
      shopStatusSchemaEnsured = true;
    }
    return touchedCollections;
  }

  // Authenticated Shop Open / Close (Lock Shop) toggle — accessible by the Shop Owner or Admin/Staff
  app.post('/api/shops/:shopId/status', async (req: Request, res: Response) => {
    try {
      const shopId = String(req.params.shopId || '').trim();
      if (!shopId || !/^[a-zA-Z0-9_-]{6,64}$/.test(shopId)) {
        res.status(400).json({ ok: false, message: 'Invalid shop ID.' });
        return;
      }

      if (typeof req.body?.isOpen !== 'boolean') {
        res.status(400).json({ ok: false, message: 'isOpen boolean is required.' });
        return;
      }

      const nextIsOpen = Boolean(req.body.isOpen);
      const cleanReason = nextIsOpen
        ? ''
        : String(req.body?.closedReason || '').trim().slice(0, 120);
      const nowIso = nextIsOpen ? '' : new Date().toISOString();

      // Verify caller is EITHER authenticated Admin/Staff OR authenticated Shop Owner
      const rawStaffHeader = String(req.headers['x-staff-token'] || '').trim();
      const rawAuthHeader = String(req.headers['authorization'] || '').trim();
      const bearerToken = rawAuthHeader.replace(/^Bearer\s+/i, '').trim();

      const verifiedStaff =
        verifyStaffSessionToken(rawStaffHeader) ||
        (bearerToken.startsWith('nznstaff.') ? verifyStaffSessionToken(bearerToken) : null);
      const isAuthorizedAdmin =
        Boolean(verifiedStaff && ['super_admin', 'admin_manager', 'vendor_manager'].includes(verifiedStaff.role)) ||
        (await verifyCallerIsPocketBaseAdmin(req));

      let verifiedUserId = '';
      if (!isAuthorizedAdmin && bearerToken && !bearerToken.startsWith('nznstaff.')) {
        try {
          const authCheck = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users/auth-refresh`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${bearerToken}`,
            },
          });
          if (authCheck.ok) {
            const authJson = (await authCheck.json()) as any;
            verifiedUserId = String(authJson?.record?.id || '').trim();
          }
        } catch {
          // user token invalid
        }
      }

      if (!isAuthorizedAdmin && !verifiedUserId) {
        res.status(401).json({ ok: false, message: 'Authentication required to change shop status.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (!suToken) {
        res.status(503).json({ ok: false, message: 'Database service unavailable.' });
        return;
      }

      const availableCols = await ensureShopStatusFieldsInPocketBase(suToken);
      const colsToSearch = availableCols.length > 0 ? availableCols : ['vendors', 'shops'];

      let matchedCol = '';
      let existingRecord: any = null;
      for (const colName of colsToSearch) {
        const recRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/${colName}/records/${encodeURIComponent(shopId)}`,
          {
            headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
          }
        );
        if (recRes.ok) {
          existingRecord = await recRes.json();
          matchedCol = colName;
          break;
        }
      }

      if (!existingRecord || !matchedCol) {
        res.status(404).json({ ok: false, message: 'Shop not found.' });
        return;
      }

      // Enforce ownership check when caller is not an admin/vendor_manager
      if (!isAuthorizedAdmin) {
        const ownerId = String(existingRecord.owner_id || existingRecord.user_id || '').trim();
        if (!ownerId || ownerId !== verifiedUserId) {
          res.status(403).json({ ok: false, message: 'Forbidden: Only the shop owner or Admin can open/close this shop.' });
          return;
        }
      }

      const patchPayload = {
        isOpen: nextIsOpen,
        shop_open_state: nextIsOpen ? 'open' : 'closed',
        closedAt: nowIso,
        closedReason: cleanReason,
      };

      const patchRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/${matchedCol}/records/${encodeURIComponent(shopId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(patchPayload),
        }
      );

      if (!patchRes.ok) {
        const errText = await patchRes.text();
        res.status(502).json({
          ok: false,
          message: errText || `Failed to update shop status (HTTP ${patchRes.status})`,
        });
        return;
      }

      const updatedRecord = await patchRes.json();
      res.status(200).json({
        ok: true,
        shopId,
        isOpen: nextIsOpen,
        closedAt: nowIso || null,
        closedReason: cleanReason || null,
        shop: updatedRecord,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || 'Failed to update shop status.' });
    }
  });

  // Allowlisted Supabase REST read proxy — disabled in production, admin-only in dev
  app.get('/api/migrate/supabase/:table', async (req: Request, res: Response) => {
    if (IS_PROD) {
      res.status(404).json({ message: 'Not found' });
      return;
    }
    const isVerifiedAdmin = await verifyCallerIsPocketBaseAdmin(req);
    if (!isVerifiedAdmin) {
      res.status(403).json({ message: 'Forbidden: Admin authentication required.' });
      return;
    }
    try {
      const table = String(req.params.table || '').trim().toLowerCase();
      if (!ALLOWED_MIGRATION_TABLES.has(table)) {
        res.status(400).json({ message: `Table "${table}" is not allowed for migration.` });
        return;
      }

      const apiKey = String(req.headers['apikey'] || '').trim();
      if (!apiKey) {
        res.status(400).json({ message: 'Missing Supabase Publishable Key (apikey header).' });
        return;
      }

      const rangeHeader = typeof req.headers['range'] === 'string' ? req.headers['range'] : '';
      const targetUrl = `${SUPABASE_MIGRATION_UPSTREAM}/rest/v1/${encodeURIComponent(table)}?select=*`;
      const forwardHeaders: Record<string, string> = {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      };
      if (rangeHeader) {
        forwardHeaders.Range = rangeHeader;
      }

      const upstreamRes = await fetch(targetUrl, {
        method: 'GET',
        headers: forwardHeaders,
      });

      const contentType = upstreamRes.headers.get('content-type') || 'application/json';
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }
      const text = await upstreamRes.text();
      res.status(upstreamRes.status).type(contentType).send(text);
    } catch (err: any) {
      res.status(502).json({
        message: `Supabase migration upstream unreachable: ${err?.message || 'Connection failed'}`,
      });
    }
  });

  // Allowlisted Supabase Auth Admin API proxy — disabled in production, admin-only in dev
  app.get('/api/migrate/supabase-auth-users', async (req: Request, res: Response) => {
    if (IS_PROD) {
      res.status(404).json({ message: 'Not found' });
      return;
    }
    const isVerifiedAdmin = await verifyCallerIsPocketBaseAdmin(req);
    if (!isVerifiedAdmin) {
      res.status(403).json({ message: 'Forbidden: Admin authentication required.' });
      return;
    }
    try {
      const apiKey = String(req.headers['apikey'] || '').trim();
      if (!apiKey) {
        res.status(400).json({ message: 'Missing Supabase Service Role Key (apikey header).' });
        return;
      }

      const rawPage = Number.parseInt(String(req.query.page ?? '1'), 10);
      const rawPerPage = Number.parseInt(String(req.query.perPage ?? req.query.per_page ?? '1000'), 10);
      const page = Number.isFinite(rawPage) ? Math.min(Math.max(rawPage, 1), 100) : 1;
      const perPage = Number.isFinite(rawPerPage) ? Math.min(Math.max(rawPerPage, 1), 1000) : 1000;

      const targetUrl = `${SUPABASE_MIGRATION_UPSTREAM}/auth/v1/admin/users?page=${page}&perPage=${perPage}&per_page=${perPage}`;
      const upstreamRes = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
      });

      const contentType = upstreamRes.headers.get('content-type') || 'application/json';
      const text = await upstreamRes.text();
      res.status(upstreamRes.status).type(contentType).send(text);
    } catch (err: any) {
      res.status(502).json({
        message: `Supabase Auth Admin upstream unreachable: ${err?.message || 'Connection failed'}`,
      });
    }
  });

  // =========================================================================
  // NAZNET MARKET STAFF MANAGEMENT SYSTEM (PocketBase `staff` & `staff_logs`)
  // =========================================================================
  const STAFF_SESSION_SECRET =
    (process.env.STAFF_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

  const VALID_STAFF_ROLES = new Set([
    'super_admin',
    'branch_manager',
    'delivery_manager',
    'rider',
    'support_agent',
    'market_manager',
    'finance_officer',
    'inventory_manager',
    'verification_officer',
    // Legacy aliases accepted & normalized smoothly
    'admin_manager',
    'vendor_manager',
    'customer_support',
    'marketing',
    'product_moderator',
  ]);

  function normalizeServerStaffRole(rawRole: unknown): string {
    const r = String(rawRole || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (r === 'super_admin' || r === 'superadmin' || r === 'admin') return 'super_admin';
    if (r === 'branch_manager' || r === 'admin_manager' || r === 'manager') return 'branch_manager';
    if (r === 'delivery_manager') return 'delivery_manager';
    if (r === 'rider') return 'rider';
    if (r === 'support_agent' || r === 'customer_support' || r === 'support') return 'support_agent';
    if (r === 'market_manager' || r === 'vendor_manager' || r === 'marketing') return 'market_manager';
    if (r === 'finance_officer' || r === 'finance') return 'finance_officer';
    if (r === 'inventory_manager' || r === 'product_moderator' || r === 'inventory') return 'inventory_manager';
    if (r === 'verification_officer' || r === 'verification') return 'verification_officer';
    return 'support_agent';
  }

  const SERVER_STAFF_ROLE_LABELS: Record<string, string> = {
    super_admin: 'Super Admin',
    branch_manager: 'Branch Manager',
    delivery_manager: 'Delivery Manager',
    rider: 'Rider',
    support_agent: 'Support Agent',
    market_manager: 'Market Manager',
    finance_officer: 'Finance',
    inventory_manager: 'Inventory Manager',
    verification_officer: 'Verification Officer',
  };

  const STAFF_ROLE_PREFIX: Record<string, string> = {
    super_admin: 'ADM',
    branch_manager: 'BRM',
    admin_manager: 'BRM',
    delivery_manager: 'DLV-MGR',
    rider: 'DLV',
    support_agent: 'SUP',
    customer_support: 'SUP',
    market_manager: 'MKT',
    vendor_manager: 'MKT',
    marketing: 'MKT',
    finance_officer: 'FIN',
    inventory_manager: 'INV',
    product_moderator: 'INV',
    verification_officer: 'VER',
  };

  const NIGERIA_STATE_CODES: Record<string, string> = {
    'fct abuja': 'ABJ',
    abuja: 'ABJ',
    fct: 'ABJ',
    kaduna: 'KD',
    kano: 'KN',
    lagos: 'LAG',
    katsina: 'KT',
    plateau: 'PL',
    jos: 'PL',
    rivers: 'PH',
    oyo: 'IB',
    ogun: 'OG',
    borno: 'BN',
    bauchi: 'BC',
    sokoto: 'SK',
    zamfara: 'ZM',
    kebbi: 'KB',
    jigawa: 'JG',
    yobe: 'YB',
    adamawa: 'AD',
    taraba: 'TR',
    gombe: 'GM',
    niger: 'NG',
    nasarawa: 'NS',
    benue: 'BE',
    kogi: 'KG',
    kwara: 'KW',
    enugu: 'EN',
    anambra: 'AN',
    imo: 'IM',
    abia: 'AB',
    ebonyi: 'EB',
    delta: 'DT',
    edo: 'ED',
    'akwa ibom': 'AK',
    'cross river': 'CR',
    bayelsa: 'BY',
    ondo: 'OD',
    osun: 'OS',
    ekiti: 'EK',
  };

  function getServerStateCode(state: string): string {
    const clean = String(state || '').trim().toLowerCase();
    if (NIGERIA_STATE_CODES[clean]) return NIGERIA_STATE_CODES[clean];
    for (const [key, code] of Object.entries(NIGERIA_STATE_CODES)) {
      if (clean.includes(key)) return code;
    }
    const letters = clean.replace(/[^a-z]/g, '').toUpperCase();
    return letters.slice(0, 3) || 'HQ';
  }

  const BRANCHES_COLLECTION_SCHEMA = {
    name: 'branches',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'branchName', type: 'text', required: true },
      { name: 'branchCode', type: 'text', required: true },
      { name: 'state', type: 'text', required: true },
      { name: 'city', type: 'text', required: false },
      { name: 'address', type: 'text', required: false },
      { name: 'phone', type: 'text', required: false },
      { name: 'managerId', type: 'text', required: false },
      { name: 'managerName', type: 'text', required: false },
      { name: 'status', type: 'text', required: true },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  };

  const STAFF_COLLECTION_SCHEMA = {
    name: 'staff',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'name', type: 'text', required: true },
      { name: 'phone', type: 'text', required: true },
      { name: 'passwordHash', type: 'text', required: true },
      { name: 'role', type: 'text', required: true },
      { name: 'staffCode', type: 'text', required: true },
      { name: 'branchId', type: 'text', required: false },
      { name: 'branchName', type: 'text', required: false },
      { name: 'branchCode', type: 'text', required: false },
      { name: 'state', type: 'text', required: false },
      { name: 'photo', type: 'text', required: false },
      { name: 'status', type: 'text', required: true },
      { name: 'walletBalance', type: 'number', required: false },
      { name: 'totalCommissionEarned', type: 'number', required: false },
      { name: 'totalReferrals', type: 'number', required: false },
      { name: 'totalVendorsInvited', type: 'number', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  };

  const ADMIN_SETTINGS_COLLECTION_SCHEMA = {
    name: 'admin_settings',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'settingKey', type: 'text', required: true },
      { name: 'staffReferralEnabled', type: 'bool', required: false },
      { name: 'staffReferralState', type: 'text', required: false },
      { name: 'staffReferralPercent', type: 'number', required: false },
      { name: 'perRolePercent', type: 'json', required: false },
      { name: 'updatedBy', type: 'text', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  };

  const STAFF_COMMISSIONS_COLLECTION_SCHEMA = {
    name: 'staff_commissions',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'orderId', type: 'text', required: true },
      { name: 'orderRef', type: 'text', required: false },
      { name: 'shopId', type: 'text', required: false },
      { name: 'shopName', type: 'text', required: false },
      { name: 'orderAmount', type: 'number', required: false },
      { name: 'staffId', type: 'text', required: true },
      { name: 'staffCode', type: 'text', required: false },
      { name: 'staffName', type: 'text', required: false },
      { name: 'staffRole', type: 'text', required: false },
      { name: 'naznetFee', type: 'number', required: false },
      { name: 'commissionPercent', type: 'number', required: false },
      { name: 'staffCommission', type: 'number', required: false },
      { name: 'naznetProfit', type: 'number', required: false },
      { name: 'status', type: 'text', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    ],
  };

  const STAFF_TRANSACTIONS_COLLECTION_SCHEMA = {
    name: 'staff_transactions',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'staffId', type: 'text', required: true },
      { name: 'staffCode', type: 'text', required: false },
      { name: 'type', type: 'text', required: true },
      { name: 'title', type: 'text', required: true },
      { name: 'details', type: 'text', required: false },
      { name: 'amount', type: 'number', required: false },
      { name: 'status', type: 'text', required: false },
      { name: 'orderId', type: 'text', required: false },
      { name: 'reference', type: 'text', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    ],
  };

  const STAFF_WITHDRAWALS_COLLECTION_SCHEMA = {
    name: 'staff_withdrawals',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'staffId', type: 'text', required: true },
      { name: 'staffCode', type: 'text', required: false },
      { name: 'staffName', type: 'text', required: false },
      { name: 'staffRole', type: 'text', required: false },
      { name: 'amount', type: 'number', required: true },
      { name: 'bankName', type: 'text', required: true },
      { name: 'accountNumber', type: 'text', required: true },
      { name: 'accountName', type: 'text', required: true },
      { name: 'status', type: 'text', required: true },
      { name: 'reviewedBy', type: 'text', required: false },
      { name: 'reviewNote', type: 'text', required: false },
      { name: 'reviewedAt', type: 'text', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  };

  const STAFF_LOGS_COLLECTION_SCHEMA = {
    name: 'staff_logs',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'staff', type: 'text', required: true },
      { name: 'staffName', type: 'text', required: false },
      { name: 'staffCode', type: 'text', required: false },
      { name: 'role', type: 'text', required: false },
      { name: 'action', type: 'text', required: true },
      { name: 'details', type: 'text', required: false },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    ],
  };

  interface ServerBranchRecord {
    id: string;
    branchName: string;
    branchCode: string;
    state: string;
    city: string;
    address: string;
    phone: string;
    managerId: string;
    managerName: string;
    status: 'Active' | 'Closed';
    created: string;
  }

  interface ServerStaffRecord {
    id: string;
    name: string;
    phone: string;
    passwordHash: string;
    role: string;
    staffCode: string;
    branchId: string;
    branchName: string;
    branchCode: string;
    state: string;
    photo: string;
    status: 'Active' | 'Suspended';
    walletBalance: number;
    totalCommissionEarned: number;
    totalReferrals: number;
    totalVendorsInvited: number;
    created: string;
  }

  interface ServerStaffReferralConfig {
    id?: string;
    settingKey?: string;
    staffReferralEnabled: boolean;
    staffReferralState?: string;
    staffReferralPercent: number;
    perRolePercent: Record<string, number | null>;
    updatedBy?: string;
    updated?: string;
  }

  interface ServerStaffCommissionRecord {
    id: string;
    orderId: string;
    orderRef: string;
    shopId: string;
    shopName: string;
    orderAmount: number;
    staffId: string;
    staffCode: string;
    staffName: string;
    staffRole: string;
    naznetFee: number;
    commissionPercent: number;
    staffCommission: number;
    naznetProfit: number;
    status: string;
    created: string;
  }

  interface ServerStaffTxRecord {
    id: string;
    staffId: string;
    staffCode: string;
    type: string;
    title: string;
    details?: string;
    amount: number;
    status: string;
    orderId: string;
    reference: string;
    created: string;
  }
  type ServerStaffTransactionRecord = ServerStaffTxRecord;

  const escapePbFilterString = (val: string): string =>
    String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  interface ServerStaffWithdrawalRecord {
    id: string;
    staffId: string;
    staffCode: string;
    staffName: string;
    staffRole: string;
    amount: number;
    bankName: string;
    accountNumber: string;
    accountName: string;
    status: 'Pending' | 'Approved' | 'Rejected';
    reviewedBy: string;
    reviewNote: string;
    reviewedAt?: string;
    created: string;
  }

  interface ServerStaffLogRecord {
    id: string;
    staff: string;
    staffName: string;
    staffCode: string;
    role: string;
    action: string;
    details: string;
    created: string;
  }

  // Server-side in-memory fallback stores used ONLY if PocketBase collections are unreachable
  const memoryBranchStore = new Map<string, ServerBranchRecord>();
  const memoryStaffStore = new Map<string, ServerStaffRecord>();
  const memoryStaffLogs: ServerStaffLogRecord[] = [];
  const memoryStaffCommissions = new Map<string, ServerStaffCommissionRecord>();
  const memoryStaffTransactions: ServerStaffTxRecord[] = [];
  const memoryStaffWithdrawals = new Map<string, ServerStaffWithdrawalRecord>();
  let memoryStaffReferralConfig: ServerStaffReferralConfig = {
    staffReferralEnabled: true,
    staffReferralPercent: 20,
    perRolePercent: {
      market_manager: null,
      branch_manager: null,
      delivery_manager: null,
      rider: null,
      support_agent: null,
      finance_officer: null,
      inventory_manager: null,
      verification_officer: null,
      others: null,
    },
    updated: new Date().toISOString(),
  };
  const staffLoginAttempts = new Map<string, { fails: number; lockUntil: number }>();

  function normalizeServerPhone(phone: string): string {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.startsWith('234') && digits.length === 13) return '0' + digits.slice(3);
    return digits;
  }

  function hashStaffPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
  }

  function verifyStaffPassword(password: string, storedHash: string): boolean {
    if (!password || !storedHash || !storedHash.startsWith('scrypt$')) return false;
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hashHex] = parts;
    try {
      const expected = Buffer.from(hashHex, 'hex');
      const actual = crypto.scryptSync(password, salt, 64);
      if (expected.length !== actual.length) return false;
      return crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  function signStaffSessionToken(payload: {
    staffId: string;
    role: string;
    staffCode: string;
    name: string;
    exp: number;
  }): string {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', STAFF_SESSION_SECRET)
      .update(body)
      .digest('base64url');
    return `nznstaff.${body}.${sig}`;
  }

  function verifyStaffSessionToken(token: string): {
    staffId: string;
    role: string;
    staffCode: string;
    name: string;
    exp: number;
  } | null {
    if (!token || !token.startsWith('nznstaff.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [, body, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', STAFF_SESSION_SECRET)
      .update(body)
      .digest('base64url');
    try {
      const a = Buffer.from(sig, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      if (!decoded?.staffId || !decoded?.role || !decoded?.exp || Date.now() > Number(decoded.exp)) {
        return null;
      }
      return decoded;
    } catch {
      return null;
    }
  }

  function stripStaffSecret(rec: ServerStaffRecord) {
    return {
      id: rec.id,
      name: rec.name,
      phone: rec.phone,
      role: normalizeServerStaffRole(rec.role),
      staffCode: rec.staffCode,
      branchId: rec.branchId || '',
      branchName: rec.branchName || '',
      branchCode: rec.branchCode || '',
      state: rec.state || '',
      photo: rec.photo || '',
      status: rec.status === 'Suspended' ? 'Suspended' : 'Active',
      walletBalance: Number(rec.walletBalance || 0),
      totalCommissionEarned: Number(rec.totalCommissionEarned || 0),
      totalReferrals: Number(rec.totalReferrals || 0),
      totalVendorsInvited: Number(rec.totalVendorsInvited || 0),
      created: rec.created || new Date().toISOString(),
    };
  }

  function sanitizePhotoUrl(rawUrl: unknown): string {
    const clean = String(rawUrl || '').trim();
    if (!clean) return '';
    try {
      const parsed = new URL(clean);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      // ignore invalid URL
    }
    return '';
  }

  const TRANSACTION_CHARGE_SETTINGS_SCHEMA = {
    name: 'transaction_charge_settings',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'buyerFee', type: 'number', required: false },
      { name: 'sellerTiers', type: 'json', required: false },
      { name: 'updatedBy', type: 'text', required: false },
    ],
  };

  const NAZNET_LINKS_COLLECTION_SCHEMA = {
    name: 'naznet_links',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'name', type: 'text', required: true },
      { name: 'url', type: 'text', required: false },
      { name: 'category', type: 'text', required: false },
      { name: 'description', type: 'text', required: false },
      { name: 'status', type: 'text', required: false },
      { name: 'isActive', type: 'bool', required: false },
      { name: 'slug', type: 'text', required: false },
      { name: 'appPath', type: 'text', required: false },
      { name: 'isSystem', type: 'bool', required: false },
      { name: 'sortOrder', type: 'number', required: false },
    ],
  };

  const WIDGET_SETTINGS_COLLECTION_SCHEMA = {
    name: 'widget_settings',
    type: 'base',
    listRule: '',
    viewRule: '',
    createRule: '',
    updateRule: '',
    deleteRule: '',
    fields: [
      { name: 'widgetKey', type: 'text', required: true },
      { name: 'label', type: 'text', required: false },
      { name: 'isEnabled', type: 'bool', required: false },
      { name: 'widget_state', type: 'text', required: false },
      { name: 'customMessage', type: 'text', required: false },
      { name: 'updatedBy', type: 'text', required: false },
    ],
  };

  interface ServerWidgetSettingRecord {
    id: string;
    widgetKey: string;
    label: string;
    isEnabled: boolean;
    widget_state: 'enabled' | 'disabled';
    customMessage: string;
    updatedBy: string;
    updated: string;
  }

  const SERVER_DEFAULT_WIDGET_SPECS: Array<{
    widgetKey: string;
    label: string;
    defaultMessage: string;
  }> = [
    { widgetKey: 'buy_data', label: 'Buy Data', defaultMessage: 'Buy Data is temporarily unavailable, please check back later.' },
    { widgetKey: 'airtime', label: 'Airtime', defaultMessage: 'Airtime recharge is temporarily unavailable, please check back later.' },
    { widgetKey: 'electricity', label: 'Electricity', defaultMessage: 'Electricity bill payment is temporarily unavailable, please check back later.' },
    { widgetKey: 'water_bill', label: 'Water Bill', defaultMessage: 'Water Bill payment is temporarily unavailable, please check back later.' },
    { widgetKey: 'exam_pin', label: 'Exam PIN', defaultMessage: 'Exam PIN purchase is temporarily unavailable, please check back later.' },
    { widgetKey: 'cable_tv', label: 'Cable TV', defaultMessage: 'Cable TV renewal is temporarily unavailable, please check back later.' },
    { widgetKey: 'fund_wallet', label: 'Fund Wallet', defaultMessage: 'Fund Wallet is temporarily unavailable, please check back later.' },
    { widgetKey: 'transfer', label: 'Transfer', defaultMessage: 'Transfer service is temporarily unavailable, please check back later.' },
    { widgetKey: 'transactions', label: 'Transactions', defaultMessage: 'Transactions history is temporarily unavailable, please check back later.' },
    { widgetKey: 'naznet_market', label: 'Naznet Market', defaultMessage: 'Naznet Market is temporarily unavailable, please check back later.' },
    { widgetKey: 'buy_direct', label: 'Buy Direct', defaultMessage: 'Buy Direct is temporarily unavailable, please check back later.' },
    { widgetKey: 'naznet_easybuy', label: 'Naznet EasyBuy', defaultMessage: 'Naznet EasyBuy is temporarily unavailable, please check back later.' },
    { widgetKey: 'my_shop', label: 'My Shop (Seller)', defaultMessage: 'My Shop (Seller) is temporarily unavailable, please check back later.' },
    { widgetKey: 'referral', label: 'Referral', defaultMessage: 'Referral page is temporarily unavailable, please check back later.' },
    { widgetKey: 'referral_commission', label: 'Referral Commission / Bonus', defaultMessage: 'Referral Commission / Bonus is temporarily unavailable, please check back later.' },
    { widgetKey: 'support', label: 'Support', defaultMessage: 'Customer Support is temporarily unavailable, please check back later.' },
  ];

  const SERVER_WIDGET_SPEC_MAP = new Map(
    SERVER_DEFAULT_WIDGET_SPECS.map((w) => [w.widgetKey, w])
  );

  let memoryWidgetSettings: Map<string, ServerWidgetSettingRecord> = new Map(
    SERVER_DEFAULT_WIDGET_SPECS.map((spec) => [
      spec.widgetKey,
      {
        id: `mem_widget_${spec.widgetKey}`,
        widgetKey: spec.widgetKey,
        label: spec.label,
        isEnabled: true,
        widget_state: 'enabled',
        customMessage: spec.defaultMessage,
        updatedBy: 'System',
        updated: new Date().toISOString(),
      },
    ])
  );

  function normalizeServerWidgetSetting(raw: any): ServerWidgetSettingRecord | null {
    const key = String(raw?.widgetKey || raw?.widget_key || '').trim();
    const spec = SERVER_WIDGET_SPEC_MAP.get(key);
    if (!spec) return null;
    const explicitState = String(raw?.widget_state || '').trim().toLowerCase();
    let isEnabled = true;
    if (explicitState === 'disabled' || explicitState === 'off' || explicitState === 'locked') {
      isEnabled = false;
    } else if (explicitState === 'enabled' || explicitState === 'on' || explicitState === 'open') {
      isEnabled = true;
    } else if (typeof raw?.isEnabled === 'boolean') {
      isEnabled = raw.isEnabled;
    } else if (typeof raw?.is_enabled === 'boolean') {
      isEnabled = raw.is_enabled;
    }
    const msg = String(raw?.customMessage ?? raw?.custom_message ?? '').trim().slice(0, 280);
    return {
      id: String(raw?.id || `mem_widget_${key}`),
      widgetKey: key,
      label: String(raw?.label || spec.label).trim() || spec.label,
      isEnabled,
      widget_state: isEnabled ? 'enabled' : 'disabled',
      customMessage: msg || spec.defaultMessage,
      updatedBy: String(raw?.updatedBy || 'Admin').trim().slice(0, 80),
      updated: String(raw?.updated || raw?.created || new Date().toISOString()),
    };
  }

  async function fetchOrSeedWidgetSettingsFromServer(
    suToken: string | null
  ): Promise<{ items: ServerWidgetSettingRecord[]; source: 'pocketbase' | 'memory' }> {
    if (suToken) {
      await ensurePbStaffCollectionsOnServer(suToken);
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      try {
        const listRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/widget_settings/records?perPage=100`,
          { method: 'GET', headers }
        );
        if (listRes.ok) {
          const data = (await listRes.json()) as any;
          const rows: any[] = Array.isArray(data?.items) ? data.items : [];
          const byKey = new Map<string, ServerWidgetSettingRecord>();

          for (const row of rows) {
            const norm = normalizeServerWidgetSetting(row);
            if (norm) byKey.set(norm.widgetKey, norm);
          }

          // Seed any missing widget rows into PocketBase so all 16 widgets exist
          for (const spec of SERVER_DEFAULT_WIDGET_SPECS) {
            if (byKey.has(spec.widgetKey)) continue;
            const payload = {
              widgetKey: spec.widgetKey,
              label: spec.label,
              isEnabled: true,
              widget_state: 'enabled',
              customMessage: spec.defaultMessage,
              updatedBy: 'System',
            };
            const createRes = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/widget_settings/records`,
              {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
              }
            ).catch(() => null);
            if (createRes?.ok) {
              const created = normalizeServerWidgetSetting(await createRes.json());
              if (created) byKey.set(created.widgetKey, created);
            } else {
              const fallback = memoryWidgetSettings.get(spec.widgetKey)!;
              byKey.set(spec.widgetKey, fallback);
            }
          }

          memoryWidgetSettings = new Map(byKey);
          const ordered = SERVER_DEFAULT_WIDGET_SPECS.map((s) => byKey.get(s.widgetKey)!);
          return { items: ordered, source: 'pocketbase' };
        }
      } catch {
        // fall through to memory
      }
    }

    const ordered = SERVER_DEFAULT_WIDGET_SPECS.map((s) => memoryWidgetSettings.get(s.widgetKey)!);
    return { items: ordered, source: 'memory' };
  }

  const ALLOWED_NAZNET_LINK_CATEGORIES = new Set([
    'main_app',
    'staff_branch',
    'store_links',
    'other_links',
  ]);

  interface ServerNaznetLinkRecord {
    id: string;
    name: string;
    url: string;
    category: 'main_app' | 'staff_branch' | 'store_links' | 'other_links';
    description: string;
    status: 'Active' | 'Coming Soon';
    isActive: boolean;
    slug: string;
    appPath: string;
    isSystem: boolean;
    sortOrder: number;
    created: string;
    updated: string;
  }

  function isDisallowedServerPreviewHost(hostname: string): boolean {
    const host = String(hostname || '').trim().toLowerCase();
    if (
      !host ||
      host.includes('aistudio') ||
      host.includes('usercontent.goog') ||
      (host.startsWith('ais-dev-') && host.endsWith('.run.app')) ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      /^10\.\d+\.\d+\.\d+$/.test(host) ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^169\.254\.\d+\.\d+$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(host)
    ) {
      return true;
    }
    return false;
  }

  function sanitizeBaseDomainOrigin(raw: unknown): { ok: boolean; origin: string; error?: string } {
    let trimmed = String(raw ?? '').trim();
    if (!trimmed) {
      return { ok: false, origin: '', error: 'Please enter a domain URL (e.g. https://www.naznet.com).' };
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
        trimmed = `https://${trimmed}`;
      } else {
        return {
          ok: false,
          origin: '',
          error: 'Please enter a valid domain starting with https:// (e.g. https://www.naznet.com).',
        };
      }
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, origin: '', error: 'Only https:// or http:// URLs are allowed.' };
      }
      if (isDisallowedServerPreviewHost(parsed.hostname) || !parsed.hostname.includes('.')) {
        return {
          ok: false,
          origin: '',
          error: 'Preview, localhost, or private network domains are not allowed. Use your live app domain.',
        };
      }
      return { ok: true, origin: parsed.origin.replace(/\/+$/, '') };
    } catch {
      return { ok: false, origin: '', error: 'Invalid domain URL format.' };
    }
  }

  let activeNaznetBaseUrl = String(CONFIG_APP_BASE_URL || '').replace(/\/+$/, '');

  function sanitizeNaznetLinkUrl(raw: unknown): { ok: boolean; value: string } {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return { ok: true, value: '' };
    if (trimmed.length > 1000) return { ok: false, value: '' };
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        // Auto-replace private preview origins (aistudio / ais-dev-*.run.app / localhost) with the public app base URL
        if (isDisallowedServerPreviewHost(parsed.hostname)) {
          const publicOrigin = String(activeNaznetBaseUrl || CONFIG_APP_BASE_URL || '').replace(/\/+$/, '');
          const pathAndQuery = `${parsed.pathname || '/'}${parsed.search || ''}`;
          return { ok: true, value: `${publicOrigin}${pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`}` };
        }
        return { ok: true, value: parsed.toString() };
      }
    } catch {
      // invalid URL
    }
    return { ok: false, value: '' };
  }

  function buildDefaultNaznetLinks(baseOrigin: string): Omit<ServerNaznetLinkRecord, 'id' | 'created' | 'updated'>[] {
    const origin = String(baseOrigin || activeNaznetBaseUrl || CONFIG_APP_BASE_URL || '').replace(/\/+$/, '');
    const joinOrigin = (p: string) => {
      if (!p || p === '/') return `${origin}/`;
      return `${origin}${p.startsWith('/') ? p : `/${p}`}`;
    };
    return [
      // 1. MAIN APP LINKS
      {
        slug: 'main_web_app',
        name: 'Naznet Web App (Main Link)',
        url: joinOrigin('/'),
        appPath: '/',
        category: 'main_app',
        description: 'Primary deployed Naznet Web App link for sharing with everyone.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 10,
      },
      {
        slug: 'buyer_register',
        name: 'Buyer Register Link',
        url: joinOrigin('/register?role=buyer'),
        appPath: '/register?role=buyer',
        category: 'main_app',
        description: 'Direct customer registration page to create a new Naznet buyer account.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 20,
      },
      {
        slug: 'buyer_login',
        name: 'Buyer Login Link',
        url: joinOrigin('/login'),
        appPath: '/login',
        category: 'main_app',
        description: 'Direct sign-in page for existing Naznet customers and buyers.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 30,
      },
      {
        slug: 'merchant_register',
        name: 'Merchant / Shop Register Link',
        url: joinOrigin('/merchant-register'),
        appPath: '/merchant-register',
        category: 'main_app',
        description: 'Onboarding link for new shop owners and vendors to register on Naznet Market.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 40,
      },
      {
        slug: 'merchant_login',
        name: 'Merchant Login Link',
        url: joinOrigin('/login?role=merchant'),
        appPath: '/login?role=merchant',
        category: 'main_app',
        description: 'Direct merchant login link to open My Shop & Escrow Dashboard.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 50,
      },
      // 2. STAFF & BRANCH LINKS
      {
        slug: 'staff_login',
        name: 'Staff Login Page',
        url: joinOrigin('/staff-login'),
        appPath: '/staff-login',
        category: 'staff_branch',
        description: 'Unified Naznet Staff login portal using Staff Code or Phone + Password.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 110,
      },
      {
        slug: 'admin_login',
        name: 'Admin Login',
        url: joinOrigin('/staff-login?role=admin'),
        appPath: '/staff-login?role=admin',
        category: 'staff_branch',
        description: 'Super Admin & Admin Staff Login portal (Admin role pre-selected).',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 120,
      },
      {
        slug: 'branch_manager_login',
        name: 'Branch Manager Login',
        url: joinOrigin('/staff-login?role=branch-manager'),
        appPath: '/staff-login?role=branch-manager',
        category: 'staff_branch',
        description: 'Branch Manager sign-in portal (routes automatically to assigned branch dashboard).',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 130,
      },
      {
        slug: 'rider_login',
        name: 'Rider Login',
        url: joinOrigin('/staff-login?role=rider'),
        appPath: '/staff-login?role=rider',
        category: 'staff_branch',
        description: 'Naznet Delivery Rider login portal for pickup & delivery dispatch.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 140,
      },
      {
        slug: 'delivery_manager_login',
        name: 'Delivery Manager Login',
        url: joinOrigin('/staff-login?role=delivery-manager'),
        appPath: '/staff-login?role=delivery-manager',
        category: 'staff_branch',
        description: 'Delivery Manager portal to monitor and assign Naznet Delivery orders.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 150,
      },
      // 3. STORE LINKS (PLAY STORE / APP STORE)
      {
        slug: 'google_play_store',
        name: 'Google Play Store Link',
        url: '',
        appPath: '',
        category: 'store_links',
        description: 'Coming Soon - Not Yet Uploaded',
        status: 'Coming Soon',
        isActive: false,
        isSystem: true,
        sortOrder: 210,
      },
      {
        slug: 'apple_app_store',
        name: 'Apple App Store Link',
        url: '',
        appPath: '',
        category: 'store_links',
        description: 'Coming Soon',
        status: 'Coming Soon',
        isActive: false,
        isSystem: true,
        sortOrder: 220,
      },
      {
        slug: 'direct_apk_download',
        name: 'Direct APK Download Link',
        url: '',
        appPath: '',
        category: 'store_links',
        description: 'Direct Android APK download link (Admin can paste later)',
        status: 'Coming Soon',
        isActive: false,
        isSystem: true,
        sortOrder: 230,
      },
      // 4. OTHER IMPORTANT LINKS
      {
        slug: 'support_whatsapp',
        name: 'Naznet Support WhatsApp Link',
        url: 'https://wa.me/2348166874297?text=Hello%20Naznet%20Support%2C%20I%20need%20help',
        appPath: '',
        category: 'other_links',
        description: 'Official Naznet Support WhatsApp chat link for fast customer resolution.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 310,
      },
      {
        slug: 'customer_support_chat',
        name: 'Naznet Customer Support Chat',
        url: joinOrigin('/support'),
        appPath: '/support',
        category: 'other_links',
        description: 'In-app Naznet Support Center & Live Customer Helpdesk.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 320,
      },
      {
        slug: 'shop_qr_generator',
        name: 'Shop QR Generator Link',
        url: joinOrigin('/shop-qr'),
        appPath: '/shop-qr',
        category: 'other_links',
        description: 'Open Merchant Dashboard Shop QR Code Generator & Standee tool.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 330,
      },
      {
        slug: 'create_invoice',
        name: 'Create Invoice Link (for sharing)',
        url: joinOrigin('/create-invoice'),
        appPath: '/create-invoice',
        category: 'other_links',
        description: 'Direct link for merchants to create and share Naznet Escrow invoices.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 340,
      },
      {
        slug: 'transaction_charges_info',
        name: 'Transaction Charges Info Link',
        url: joinOrigin('/charges'),
        appPath: '/charges',
        category: 'other_links',
        description: 'Public escrow protection and Naznet transaction charges guide.',
        status: 'Active',
        isActive: true,
        isSystem: true,
        sortOrder: 350,
      },
    ];
  }

  let memoryNaznetLinks: ServerNaznetLinkRecord[] = [];

  function normalizeServerNaznetLink(raw: any): ServerNaznetLinkRecord {
    const rawCat = String(raw?.category || 'other_links').trim();
    const category = ALLOWED_NAZNET_LINK_CATEGORIES.has(rawCat)
      ? (rawCat as ServerNaznetLinkRecord['category'])
      : 'other_links';
    const rawUrl = String(raw?.url || '').trim();
    const checkedUrl = sanitizeNaznetLinkUrl(rawUrl);
    const cleanUrl = checkedUrl.ok ? checkedUrl.value : '';
    const statusRaw = String(raw?.status || '').trim();
    const status: 'Active' | 'Coming Soon' =
      statusRaw === 'Coming Soon' || (!cleanUrl && category === 'store_links')
        ? 'Coming Soon'
        : 'Active';
    return {
      id: String(raw?.id || `link_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
      name: String(raw?.name || 'Untitled Link').trim().slice(0, 120),
      url: cleanUrl,
      category,
      description: String(raw?.description || '').trim().slice(0, 300),
      status,
      isActive: typeof raw?.isActive === 'boolean' ? raw.isActive : status === 'Active',
      slug: String(raw?.slug || '').trim().slice(0, 64),
      appPath: String(raw?.appPath || '').trim().slice(0, 120),
      isSystem: Boolean(raw?.isSystem),
      sortOrder: Number.isFinite(Number(raw?.sortOrder)) ? Number(raw.sortOrder) : 500,
      created: String(raw?.created || new Date().toISOString()),
      updated: String(raw?.updated || raw?.created || new Date().toISOString()),
    };
  }

  async function fetchOrSeedNaznetLinksFromServer(
    suToken: string | null,
    overrideBaseOrigin?: string
  ): Promise<{ items: ServerNaznetLinkRecord[]; origin: string; source: 'pocketbase' | 'memory' }> {
    let effectiveOrigin = activeNaznetBaseUrl || String(CONFIG_APP_BASE_URL || '').replace(/\/+$/, '');
    if (overrideBaseOrigin) {
      const checked = sanitizeBaseDomainOrigin(overrideBaseOrigin);
      if (checked.ok && checked.origin) {
        effectiveOrigin = checked.origin;
      }
    }

    if (suToken) {
      await ensurePbStaffCollectionsOnServer(suToken);
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      try {
        const listRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records?perPage=200&sort=sortOrder,created`,
          { method: 'GET', headers }
        );
        if (listRes.ok) {
          const data = (await listRes.json()) as any;
          let rows: any[] = Array.isArray(data?.items) ? data.items : [];

          // Preserve an Admin-configured live custom domain from PocketBase if not overridden
          if (!overrideBaseOrigin) {
            const mainRow = rows.find((r: any) => String(r?.slug || '').trim() === 'main_web_app');
            if (mainRow?.url) {
              const savedCheck = sanitizeBaseDomainOrigin(mainRow.url);
              if (savedCheck.ok && savedCheck.origin) {
                effectiveOrigin = savedCheck.origin;
                activeNaznetBaseUrl = savedCheck.origin;
              }
            }
          }

          const defaults = buildDefaultNaznetLinks(effectiveOrigin);
          const defaultBySlug = new Map(defaults.map((d) => [d.slug, d]));

          // Pre-fill any missing default links into PocketBase automatically
          const existingSlugs = new Set(
            rows.map((r: any) => String(r?.slug || '').trim()).filter(Boolean)
          );
          const existingNames = new Set(
            rows.map((r: any) => String(r?.name || '').trim().toLowerCase()).filter(Boolean)
          );
          let changedAny = false;
          for (const def of defaults) {
            if (
              existingSlugs.has(def.slug) ||
              existingNames.has(def.name.toLowerCase())
            ) {
              continue;
            }
            const createRes = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records`,
              {
                method: 'POST',
                headers,
                body: JSON.stringify(def),
              }
            );
            if (createRes.ok) {
              const created = (await createRes.json()) as any;
              rows.push(created);
              changedAny = true;
            }
          }

          // Auto-heal stale AI Studio / private ais-dev / localhost URLs OR outdated route paths on ALL links
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const slug = String(row?.slug || '').trim();
            const def = defaultBySlug.get(slug);

            const currentUrl = String(row?.url || '').trim();
            let hasBadOrigin = false;
            let currentPathAndQuery = '/';
            if (currentUrl) {
              try {
                const parsed = new URL(currentUrl);
                hasBadOrigin = isDisallowedServerPreviewHost(parsed.hostname);
                currentPathAndQuery = `${parsed.pathname || '/'}${parsed.search || ''}`;
              } catch {
                hasBadOrigin = true;
              }
            }

            if (def && def.appPath) {
              if (!currentUrl) hasBadOrigin = true;
              const expectedUrl =
                def.appPath === '/' ? `${effectiveOrigin}/` : `${effectiveOrigin}${def.appPath}`;
              const currentAppPath = String(row?.appPath || '').trim();

              if (hasBadOrigin || currentAppPath !== def.appPath || currentUrl !== expectedUrl) {
                const patchBody = {
                  url: expectedUrl,
                  appPath: def.appPath,
                  status: 'Active',
                  isActive: true,
                };
                const patchRes = await fetch(
                  `${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records/${encodeURIComponent(String(row.id))}`,
                  {
                    method: 'PATCH',
                    headers,
                    body: JSON.stringify(patchBody),
                  }
                ).catch(() => null);
                if (patchRes?.ok) {
                  rows[i] = await patchRes.json();
                } else {
                  rows[i] = { ...row, ...patchBody };
                }
                changedAny = true;
              }
            } else if (hasBadOrigin && currentUrl) {
              const healedUrl = `${effectiveOrigin}${currentPathAndQuery.startsWith('/') ? currentPathAndQuery : `/${currentPathAndQuery}`}`;
              const patchBody = { url: healedUrl };
              const patchRes = await fetch(
                `${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records/${encodeURIComponent(String(row.id))}`,
                {
                  method: 'PATCH',
                  headers,
                  body: JSON.stringify(patchBody),
                }
              ).catch(() => null);
              if (patchRes?.ok) {
                rows[i] = await patchRes.json();
              } else {
                rows[i] = { ...row, ...patchBody };
              }
              changedAny = true;
            }
          }

          if (changedAny || rows.length > 0) {
            const normalized = rows
              .map(normalizeServerNaznetLink)
              .sort((a, b) => a.sortOrder - b.sortOrder || a.created.localeCompare(b.created));
            memoryNaznetLinks = normalized;
            return { items: normalized, origin: effectiveOrigin, source: 'pocketbase' };
          }
        }
      } catch {
        // fall through to memory fallback
      }
    }

    const defaults = buildDefaultNaznetLinks(effectiveOrigin);
    if (memoryNaznetLinks.length === 0) {
      const now = new Date().toISOString();
      memoryNaznetLinks = defaults.map((def, idx) =>
        normalizeServerNaznetLink({
          ...def,
          id: `mem_link_${def.slug || idx}`,
          created: now,
          updated: now,
        })
      );
    }
    return {
      items: [...memoryNaznetLinks].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.created.localeCompare(b.created)
      ),
      origin: effectiveOrigin,
      source: 'memory',
    };
  }

  interface ServerSellerFeeTier {
    id: string;
    min: number;
    max: number;
    fee: number;
  }

  interface ServerTransactionChargeSettings {
    buyerFee: number;
    sellerTiers: ServerSellerFeeTier[];
    updatedAt: string;
  }

  const DEFAULT_SERVER_TRANSACTION_CHARGES: ServerTransactionChargeSettings = {
    buyerFee: 50,
    sellerTiers: [
      { id: 'tier_1', min: 1000, max: 20000, fee: 100 },
      { id: 'tier_2', min: 20001, max: 50000, fee: 150 },
      { id: 'tier_3', min: 50001, max: 150000, fee: 200 },
      { id: 'tier_4', min: 150001, max: 300000, fee: 250 },
      { id: 'tier_5', min: 300001, max: 500000, fee: 300 },
      { id: 'tier_6', min: 500001, max: 1000000, fee: 400 },
    ],
    updatedAt: new Date().toISOString(),
  };

  let memoryTransactionChargeSettings: ServerTransactionChargeSettings = {
    buyerFee: DEFAULT_SERVER_TRANSACTION_CHARGES.buyerFee,
    sellerTiers: DEFAULT_SERVER_TRANSACTION_CHARGES.sellerTiers.map((t) => ({ ...t })),
    updatedAt: DEFAULT_SERVER_TRANSACTION_CHARGES.updatedAt,
  };

  function sanitizeServerChargeSettings(raw: any): ServerTransactionChargeSettings | null {
    if (!raw || typeof raw !== 'object') return null;
    const rawBuyer = Number(raw.buyerFee ?? raw.buyer_fee);
    if (!Number.isFinite(rawBuyer) || rawBuyer < 0 || rawBuyer > 100000) return null;
    const buyerFee = Math.round(rawBuyer);

    const rawTiers = raw.sellerTiers ?? raw.seller_tiers ?? raw.tiers;
    if (!Array.isArray(rawTiers) || rawTiers.length === 0 || rawTiers.length > 30) return null;

    const cleanTiers: ServerSellerFeeTier[] = [];
    for (let idx = 0; idx < rawTiers.length; idx++) {
      const t = rawTiers[idx];
      if (!t || typeof t !== 'object') return null;
      const min = Number(t.min);
      const max = Number(t.max);
      const fee = Number(t.fee);
      if (
        !Number.isFinite(min) ||
        !Number.isFinite(max) ||
        !Number.isFinite(fee) ||
        min < 0 ||
        max < min ||
        fee < 0 ||
        fee > 500000
      ) {
        return null;
      }
      cleanTiers.push({
        id: String(t.id || `tier_${idx + 1}`).slice(0, 32),
        min: Math.round(min),
        max: Math.round(max),
        fee: Math.round(fee),
      });
    }
    cleanTiers.sort((a, b) => a.min - b.min || a.max - b.max);
    return {
      buyerFee,
      sellerTiers: cleanTiers,
      updatedAt: String(raw.updatedAt || raw.updated || new Date().toISOString()),
    };
  }

  async function ensurePbChargeFieldsOnOrdersAndInvoices(suToken: string): Promise<void> {
    if (!suToken) return;
    const chargeFields = [
      { name: 'buyerFee', type: 'number', required: false },
      { name: 'buyer_fee', type: 'number', required: false },
      { name: 'sellerFee', type: 'number', required: false },
      { name: 'seller_fee', type: 'number', required: false },
      { name: 'naznetEarnings', type: 'number', required: false },
      { name: 'naznet_earnings', type: 'number', required: false },
      { name: 'escrow_released_amount', type: 'number', required: false },
    ];
    for (const colName of ['orders', 'invoices']) {
      try {
        const probe = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${colName}`, {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        });
        if (!probe.ok) continue;
        const col = (await probe.json()) as any;
        const existingFields: any[] = Array.isArray(col?.fields)
          ? col.fields
          : Array.isArray(col?.schema)
          ? col.schema
          : [];
        const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
        const missing = chargeFields.filter((f) => !existingNames.has(f.name));
        if (missing.length > 0 && existingFields.length > 0) {
          const fieldKey = Array.isArray(col?.fields) ? 'fields' : 'schema';
          await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${col.id || colName}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify({
              [fieldKey]: [...existingFields, ...missing],
            }),
          });
        }
      } catch {
        // non-fatal
      }
    }
  }

  async function ensurePbStaffCollectionsOnServer(suToken: string): Promise<boolean> {
    if (!suToken) return false;
    for (const schema of [
      BRANCHES_COLLECTION_SCHEMA,
      STAFF_COLLECTION_SCHEMA,
      STAFF_LOGS_COLLECTION_SCHEMA,
      ADMIN_SETTINGS_COLLECTION_SCHEMA,
      STAFF_COMMISSIONS_COLLECTION_SCHEMA,
      STAFF_TRANSACTIONS_COLLECTION_SCHEMA,
      STAFF_WITHDRAWALS_COLLECTION_SCHEMA,
      TRANSACTION_CHARGE_SETTINGS_SCHEMA,
      NAZNET_LINKS_COLLECTION_SCHEMA,
      WIDGET_SETTINGS_COLLECTION_SCHEMA,
    ]) {
      try {
        const probe = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/${schema.name}`,
          {
            method: 'GET',
            headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
          }
        );
        if (probe.ok) {
          // Ensure newly added branch & commission wallet fields exist on existing `staff` collection
          if (schema.name === 'staff') {
            try {
              const existingCol = (await probe.json()) as any;
              const existingFields: any[] = Array.isArray(existingCol?.fields)
                ? existingCol.fields
                : Array.isArray(existingCol?.schema)
                ? existingCol.schema
                : [];
              const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
              const requiredNewFields = [
                { name: 'branchId', type: 'text', required: false },
                { name: 'branchName', type: 'text', required: false },
                { name: 'branchCode', type: 'text', required: false },
                { name: 'walletBalance', type: 'number', required: false },
                { name: 'totalCommissionEarned', type: 'number', required: false },
                { name: 'totalReferrals', type: 'number', required: false },
                { name: 'totalVendorsInvited', type: 'number', required: false },
              ].filter((f) => !existingNames.has(f.name));
              if (requiredNewFields.length > 0 && existingFields.length > 0) {
                const fieldKey = Array.isArray(existingCol?.fields) ? 'fields' : 'schema';
                await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${existingCol.id || 'staff'}`, {
                  method: 'PATCH',
                  headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    Authorization: `Bearer ${suToken}`,
                  },
                  body: JSON.stringify({
                    [fieldKey]: [...existingFields, ...requiredNewFields],
                  }),
                });
              }
            } catch {
              // non-fatal
            }
          }
          continue;
        }
        let createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(schema),
        });
        if (!createRes.ok && createRes.status === 400) {
          await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify({
              name: schema.name,
              type: 'base',
              listRule: '',
              viewRule: '',
              createRule: '',
              updateRule: '',
              deleteRule: '',
              schema: schema.fields.filter((f) => f.type !== 'autodate'),
            }),
          });
        }
      } catch {
        // non-fatal
      }
    }
    return true;
  }

  async function fetchAllBranchesFromServer(suToken?: string): Promise<{
    items: ServerBranchRecord[];
    source: 'pocketbase' | 'memory';
  }> {
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const res = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/branches/records?perPage=200&sort=created`,
        { method: 'GET', headers }
      );
      if (res.ok) {
        const data = (await res.json()) as any;
        const pbItems: ServerBranchRecord[] = Array.isArray(data?.items)
          ? data.items.map((r: any) => ({
              id: String(r.id),
              branchName: String(r.branchName || r.branch_name || ''),
              branchCode: String(r.branchCode || r.branch_code || ''),
              state: String(r.state || ''),
              city: String(r.city || ''),
              address: String(r.address || ''),
              phone: String(r.phone || ''),
              managerId: String(r.managerId || r.manager_id || ''),
              managerName: String(r.managerName || r.manager_name || ''),
              status: String(r.status || 'Active') === 'Closed' ? 'Closed' : 'Active',
              created: String(r.created || new Date().toISOString()),
            }))
          : [];
        const merged = new Map<string, ServerBranchRecord>();
        for (const item of pbItems) merged.set(item.id, item);
        for (const [k, v] of memoryBranchStore.entries()) {
          if (!merged.has(k)) merged.set(k, v);
        }
        return {
          items: Array.from(merged.values()).sort(
            (a, b) => new Date(a.created).getTime() - new Date(b.created).getTime()
          ),
          source: 'pocketbase',
        };
      }
    } catch {
      // fallback to memory store
    }
    return {
      items: Array.from(memoryBranchStore.values()).sort(
        (a, b) => new Date(a.created).getTime() - new Date(b.created).getTime()
      ),
      source: 'memory',
    };
  }

  function generateUniqueBranchCode(state: string, existingCodes: Set<string>): string {
    const stCode = getServerStateCode(state);
    for (let num = 1; num <= 999; num++) {
      const code = `BR-${stCode}-${String(num).padStart(3, '0')}`;
      if (!existingCodes.has(code.toUpperCase())) return code;
    }
    return `BR-${stCode}-${String(Date.now()).slice(-3)}`;
  }

  async function fetchAllStaffRecordsFromServer(suToken?: string): Promise<{
    items: ServerStaffRecord[];
    source: 'pocketbase' | 'memory';
  }> {
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const res = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/staff/records?perPage=200&sort=-created`,
        { method: 'GET', headers }
      );
      if (res.ok) {
        const data = (await res.json()) as any;
        const pbItems: ServerStaffRecord[] = Array.isArray(data?.items)
          ? data.items.map((r: any) => ({
              id: String(r.id),
              name: String(r.name || ''),
              phone: String(r.phone || ''),
              passwordHash: String(r.passwordHash || r.password_hash || ''),
              role: normalizeServerStaffRole(r.role),
              staffCode: String(r.staffCode || r.staff_code || ''),
              branchId: String(r.branchId || r.branch_id || ''),
              branchName: String(r.branchName || r.branch_name || ''),
              branchCode: String(r.branchCode || r.branch_code || ''),
              state: String(r.state || ''),
              photo: String(r.photo || ''),
              status: String(r.status || 'Active') === 'Suspended' ? 'Suspended' : 'Active',
              walletBalance: Number(r.walletBalance ?? r.wallet_balance ?? 0) || 0,
              totalCommissionEarned: Number(r.totalCommissionEarned ?? r.total_commission_earned ?? 0) || 0,
              totalReferrals: Number(r.totalReferrals ?? r.total_referrals ?? 0) || 0,
              totalVendorsInvited: Number(r.totalVendorsInvited ?? r.total_vendors_invited ?? 0) || 0,
              created: String(r.created || new Date().toISOString()),
            }))
          : [];
        // Merge any memory-only items if PB was unreachable earlier
        const merged = new Map<string, ServerStaffRecord>();
        for (const item of pbItems) merged.set(item.id, item);
        for (const [k, v] of memoryStaffStore.entries()) {
          if (!merged.has(k)) merged.set(k, v);
        }
        return {
          items: Array.from(merged.values()).sort(
            (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
          ),
          source: 'pocketbase',
        };
      }
    } catch {
      // fallback to memory store
    }
    return {
      items: Array.from(memoryStaffStore.values()).sort(
        (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
      ),
      source: 'memory',
    };
  }

  async function appendServerStaffLog(
    entry: {
      staff: string;
      staffName: string;
      staffCode: string;
      role: string;
      action: string;
      details?: string;
    },
    suToken?: string
  ): Promise<void> {
    const created = new Date().toISOString();
    const fallbackLog: ServerStaffLogRecord = {
      id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      staff: entry.staff,
      staffName: entry.staffName,
      staffCode: entry.staffCode,
      role: entry.role,
      action: entry.action,
      details: entry.details || '',
      created,
    };
    memoryStaffLogs.unshift(fallbackLog);
    if (memoryStaffLogs.length > 250) memoryStaffLogs.length = 250;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff_logs/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          staff: entry.staff,
          staffName: entry.staffName,
          staffCode: entry.staffCode,
          role: entry.role,
          action: entry.action,
          details: entry.details || '',
        }),
      });
    } catch {
      // non-fatal; kept in memory log
    }
  }

  async function resolveStaffCaller(req: Request): Promise<{
    authenticated: boolean;
    role: string;
    staffId: string;
    staffName: string;
    staffCode: string;
    branchId: string;
    branchName: string;
    branchCode: string;
    state: string;
    isPbSuperAdmin: boolean;
  } | null> {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    const pbAdminHeader =
      typeof req.headers['x-pb-admin-token'] === 'string'
        ? req.headers['x-pb-admin-token'].trim()
        : '';
    if (!bearer && !pbAdminHeader) return null;

    // 1. Check server-signed Staff Bearer token
    if (bearer && bearer.startsWith('nznstaff.')) {
      const verified = verifyStaffSessionToken(bearer);
      if (!verified) return null;
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items } = await fetchAllStaffRecordsFromServer(suToken);
      const liveRec = items.find((s) => s.id === verified.staffId);
      if (liveRec && liveRec.status === 'Suspended') {
        return null;
      }
      return {
        authenticated: true,
        role: normalizeServerStaffRole(liveRec?.role || verified.role),
        staffId: verified.staffId,
        staffName: liveRec?.name || verified.name,
        staffCode: liveRec?.staffCode || verified.staffCode,
        branchId: liveRec?.branchId || '',
        branchName: liveRec?.branchName || '',
        branchCode: liveRec?.branchCode || '',
        state: liveRec?.state || '',
        isPbSuperAdmin: false,
      };
    }

    // 2. Check PocketBase Admin user Bearer token
    const isPbAdmin = await verifyCallerIsPocketBaseAdmin(req);
    if (isPbAdmin) {
      return {
        authenticated: true,
        role: 'super_admin',
        staffId: 'pb_super_admin',
        staffName: 'Super Admin',
        staffCode: 'NZN-SAD-0001',
        branchId: '',
        branchName: '',
        branchCode: '',
        state: 'Nationwide',
        isPbSuperAdmin: true,
      };
    }
    return null;
  }

  function generateUniqueStaffCode(
    role: string,
    existingCodes: Set<string>,
    branchStateOrCode?: string
  ): string {
    const prefix = STAFF_ROLE_PREFIX[role] || 'STF';
    const branchTag = branchStateOrCode ? getServerStateCode(branchStateOrCode) : '';
    for (let i = 0; i < 40; i++) {
      const num = crypto.randomInt(1000, 10000);
      const code = branchTag ? `NZN-${branchTag}-${prefix}-${num}` : `NZN-${prefix}-${num}`;
      if (!existingCodes.has(code)) return code;
    }
    const tail = String(Date.now()).slice(-4);
    return branchTag ? `NZN-${branchTag}-${prefix}-${tail}` : `NZN-${prefix}-${tail}`;
  }

  // =========================================================================
  // NAZNET BRANCH / OFFICE MANAGEMENT ENDPOINTS
  // =========================================================================

  // Transaction Charges Settings — Public read of current Buyer Fee & Seller Fee Tiers (no PII)
  app.get('/api/transaction-charges/settings', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/transaction_charge_settings/records?perPage=1&sort=-updated`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const first = Array.isArray(data?.items) && data.items.length > 0 ? data.items[0] : null;
        if (first) {
          const parsed = sanitizeServerChargeSettings(first);
          if (parsed) {
            memoryTransactionChargeSettings = parsed;
            res.json({ success: true, source: 'pocketbase', settings: parsed });
            return;
          }
        }
      }
    } catch {
      // fall through to memory defaults
    }
    res.json({ success: true, source: 'memory', settings: memoryTransactionChargeSettings });
  });

  // Transaction Charges Settings — Super Admin update (validates all tiers & persists to PocketBase)
  app.post('/api/transaction-charges/settings', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Super Admin authentication required to update Transaction Charges.' });
        return;
      }
      if (caller.role !== 'super_admin') {
        res.status(403).json({
          message: 'Access Denied: Only Super Admin can modify Transaction Charges Settings.',
        });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, false);

      const validated = sanitizeServerChargeSettings({
        buyerFee: req.body?.buyerFee,
        sellerTiers: req.body?.sellerTiers,
        updatedAt: new Date().toISOString(),
      });

      if (!validated) {
        res.status(400).json({
          message: 'Invalid Transaction Charges configuration. Ensure Buyer Fee and Seller Tiers have valid non-negative amounts with Max >= Min.',
        });
        return;
      }

      memoryTransactionChargeSettings = validated;
      let savedToPocketBase = false;

      if (suToken) {
        await ensurePbStaffCollectionsOnServer(suToken);
        await ensurePbChargeFieldsOnOrdersAndInvoices(suToken);
      }

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;

        const listRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/transaction_charge_settings/records?perPage=1&sort=-updated`,
          { method: 'GET', headers }
        );
        const listData = listRes.ok ? ((await listRes.json()) as any) : null;
        const existingId =
          Array.isArray(listData?.items) && listData.items.length > 0 ? listData.items[0]?.id : null;

        const pbBody = JSON.stringify({
          buyerFee: validated.buyerFee,
          sellerTiers: validated.sellerTiers,
          updatedBy: caller?.staffCode || caller?.staffName || 'SUPER_ADMIN',
        });

        const writeRes = existingId
          ? await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/transaction_charge_settings/records/${encodeURIComponent(String(existingId))}`,
              { method: 'PATCH', headers, body: pbBody }
            )
          : await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/transaction_charge_settings/records`,
              { method: 'POST', headers, body: pbBody }
            );

        if (writeRes.ok) {
          savedToPocketBase = true;
        }
      } catch {
        // non-fatal, memory store already updated
      }

      await appendServerStaffLog(
        {
          staff: caller?.staffId || 'super_admin',
          staffName: caller?.staffName || 'Super Admin',
          staffCode: caller?.staffCode || 'SUPER_ADMIN',
          role: caller?.role || 'super_admin',
          action: 'Updated Transaction Charges Settings',
          details: `Buyer Fee: ₦${validated.buyerFee} • Seller Tiers: ${validated.sellerTiers.length} configured`,
        },
        suToken
      );

      res.json({
        success: true,
        savedToPocketBase,
        settings: validated,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to save Transaction Charges Settings.' });
    }
  });

  // =========================================================================
  // NAZNET LINKS HUB ENDPOINTS (PocketBase `naznet_links` + Auto-Seed)
  // =========================================================================

  // List all Naznet Links (auto-creates collection, seeds defaults, and heals preview URLs to APP_BASE_URL)
  app.get('/api/naznet-links', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items, origin, source } = await fetchOrSeedNaznetLinksFromServer(suToken);
      res.json({ success: true, source, origin, items });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to load Naznet Links.' });
    }
  });

  // Create a custom link (Admin / Manager authenticated)
  app.post('/api/naznet-links', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin authentication required to add links.' });
        return;
      }
      if (!['super_admin', 'admin_manager', 'manager'].includes(caller.role)) {
        res.status(403).json({
          message: 'Access Denied: Only Super Admin or Admin Manager can add links.',
        });
        return;
      }

      const name = String(req.body?.name || '').trim().slice(0, 120);
      if (!name) {
        res.status(400).json({ message: 'Link name is required.' });
        return;
      }

      const urlCheck = sanitizeNaznetLinkUrl(req.body?.url);
      if (!urlCheck.ok) {
        res.status(400).json({
          message: 'Invalid URL. Please enter a valid http:// or https:// URL (or leave empty for Coming Soon).',
        });
        return;
      }

      const rawCategory = String(req.body?.category || 'other_links').trim();
      const category = ALLOWED_NAZNET_LINK_CATEGORIES.has(rawCategory)
        ? (rawCategory as ServerNaznetLinkRecord['category'])
        : 'other_links';
      const description = String(req.body?.description || '').trim().slice(0, 300);
      const status: 'Active' | 'Coming Soon' =
        req.body?.status === 'Coming Soon' || !urlCheck.value ? 'Coming Soon' : 'Active';
      const isActive =
        typeof req.body?.isActive === 'boolean' ? req.body.isActive : status === 'Active';

      const payload = {
        name,
        url: urlCheck.value,
        category,
        description,
        status,
        isActive,
        slug: '',
        appPath: '',
        isSystem: false,
        sortOrder: 600,
      };

      const suToken = await resolveServerPbSuperuserToken(req, false);
      let createdRecord: ServerNaznetLinkRecord | null = null;
      let savedToPocketBase = false;

      if (suToken) {
        await ensurePbStaffCollectionsOnServer(suToken);
        const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(payload),
        });
        if (pbRes.ok) {
          createdRecord = normalizeServerNaznetLink(await pbRes.json());
          savedToPocketBase = true;
        }
      }

      if (!createdRecord) {
        const now = new Date().toISOString();
        createdRecord = normalizeServerNaznetLink({
          ...payload,
          id: `mem_link_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          created: now,
          updated: now,
        });
      }

      memoryNaznetLinks = [
        ...memoryNaznetLinks.filter((l) => l.id !== createdRecord!.id),
        createdRecord,
      ];

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Added Naznet Hub Link',
          details: `${createdRecord.name} (${createdRecord.url || 'Coming Soon'})`,
        },
        suToken
      );

      res.status(201).json({ success: true, savedToPocketBase, item: createdRecord });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to create link.' });
    }
  });

  // Update an existing link (e.g., adding Play Store / App Store / APK link or editing custom link)
  app.patch('/api/naznet-links/:id', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin authentication required to edit links.' });
        return;
      }
      if (!['super_admin', 'admin_manager', 'manager'].includes(caller.role)) {
        res.status(403).json({
          message: 'Access Denied: Only Super Admin or Admin Manager can edit links.',
        });
        return;
      }

      const id = String(req.params.id || '').trim();
      if (!id || id.length > 80) {
        res.status(400).json({ message: 'Invalid link ID.' });
        return;
      }

      const patch: Record<string, any> = {};
      if (req.body?.name !== undefined) {
        const name = String(req.body.name || '').trim().slice(0, 120);
        if (!name) {
          res.status(400).json({ message: 'Link name cannot be empty.' });
          return;
        }
        patch.name = name;
      }
      if (req.body?.url !== undefined) {
        const urlCheck = sanitizeNaznetLinkUrl(req.body.url);
        if (!urlCheck.ok) {
          res.status(400).json({
            message: 'Invalid URL. Please enter a valid http:// or https:// URL (or leave empty for Coming Soon).',
          });
          return;
        }
        patch.url = urlCheck.value;
      }
      if (req.body?.category !== undefined) {
        const cat = String(req.body.category || '').trim();
        if (ALLOWED_NAZNET_LINK_CATEGORIES.has(cat)) {
          patch.category = cat;
        }
      }
      if (req.body?.description !== undefined) {
        patch.description = String(req.body.description || '').trim().slice(0, 300);
      }
      if (req.body?.status !== undefined) {
        patch.status = req.body.status === 'Coming Soon' ? 'Coming Soon' : 'Active';
      } else if (patch.url !== undefined) {
        patch.status = patch.url ? 'Active' : 'Coming Soon';
      }
      if (req.body?.isActive !== undefined) {
        patch.isActive = Boolean(req.body.isActive);
      } else if (patch.status !== undefined) {
        patch.isActive = patch.status === 'Active';
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      let updatedRecord: ServerNaznetLinkRecord | null = null;
      let savedToPocketBase = false;

      if (suToken && !id.startsWith('mem_link_')) {
        const pbRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify(patch),
          }
        );
        if (pbRes.ok) {
          updatedRecord = normalizeServerNaznetLink(await pbRes.json());
          savedToPocketBase = true;
        }
      }

      const existingMem = memoryNaznetLinks.find((l) => l.id === id);
      if (!updatedRecord && existingMem) {
        updatedRecord = normalizeServerNaznetLink({
          ...existingMem,
          ...patch,
          updated: new Date().toISOString(),
        });
      }

      if (!updatedRecord) {
        res.status(404).json({ message: 'Link not found.' });
        return;
      }

      memoryNaznetLinks = memoryNaznetLinks.some((l) => l.id === updatedRecord!.id)
        ? memoryNaznetLinks.map((l) => (l.id === updatedRecord!.id ? updatedRecord! : l))
        : [...memoryNaznetLinks, updatedRecord];

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Updated Naznet Hub Link',
          details: `${updatedRecord.name} -> ${updatedRecord.url || 'Coming Soon'}`,
        },
        suToken
      );

      res.json({ success: true, savedToPocketBase, item: updatedRecord });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to update link.' });
    }
  });

  // Delete a custom link (Admin / Manager authenticated)
  app.delete('/api/naznet-links/:id', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin authentication required to delete links.' });
        return;
      }
      if (!['super_admin', 'admin_manager', 'manager'].includes(caller.role)) {
        res.status(403).json({
          message: 'Access Denied: Only Super Admin or Admin Manager can delete links.',
        });
        return;
      }

      const id = String(req.params.id || '').trim();
      if (!id || id.length > 80) {
        res.status(400).json({ message: 'Invalid link ID.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken && !id.startsWith('mem_link_')) {
        await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records/${encodeURIComponent(id)}`,
          {
            method: 'DELETE',
            headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
          }
        ).catch(() => {});
      }

      memoryNaznetLinks = memoryNaznetLinks.filter((l) => l.id !== id);
      res.json({ success: true, id });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to delete link.' });
    }
  });

  // Sync built-in app route links to an Admin-specified live domain (e.g. https://www.naznet.com)
  app.post('/api/naznet-links/sync-origin', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin authentication required.' });
        return;
      }
      if (!['super_admin', 'admin_manager', 'manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied.' });
        return;
      }

      const domainCheck = sanitizeBaseDomainOrigin(req.body?.origin || activeNaznetBaseUrl);
      if (!domainCheck.ok || !domainCheck.origin) {
        res.status(400).json({
          message: domainCheck.error || 'A valid https:// domain (e.g. https://www.naznet.com) is required.',
        });
        return;
      }
      const cleanOrigin = domainCheck.origin;
      activeNaznetBaseUrl = cleanOrigin;

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items } = await fetchOrSeedNaznetLinksFromServer(suToken, cleanOrigin);

      const updatedItems: ServerNaznetLinkRecord[] = [];
      for (const link of items) {
        if (link.isSystem && link.appPath) {
          const nextUrl =
            link.appPath === '/' ? `${cleanOrigin}/` : `${cleanOrigin}${link.appPath}`;
          if (link.url !== nextUrl) {
            if (suToken && !link.id.startsWith('mem_link_')) {
              await fetch(
                `${POCKETBASE_UPSTREAM}/api/collections/naznet_links/records/${encodeURIComponent(link.id)}`,
                {
                  method: 'PATCH',
                  headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    Authorization: `Bearer ${suToken}`,
                  },
                  body: JSON.stringify({
                    url: nextUrl,
                    appPath: link.appPath,
                    status: 'Active',
                    isActive: true,
                  }),
                }
              ).catch(() => {});
            }
            updatedItems.push({ ...link, url: nextUrl, status: 'Active', isActive: true });
            continue;
          }
        }
        updatedItems.push(link);
      }

      memoryNaznetLinks = updatedItems;
      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Domain Updated - Naznet Links Hub',
          details: `Updated all Naznet app links to ${cleanOrigin}`,
        },
        suToken
      );

      res.json({ success: true, origin: cleanOrigin, items: updatedItems });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to sync app domain.' });
    }
  });

  // =========================================================================
  // ADMIN WIDGET CONTROL / FEATURE CONTROL ENDPOINTS (`widget_settings`)
  // =========================================================================

  // Public read-only endpoint so User Home & direct routes always know live widget ON/OFF state
  app.get('/api/widget-settings', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items, source } = await fetchOrSeedWidgetSettingsFromServer(suToken);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, source, items });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to load widget settings.' });
    }
  });

  // Admin-only: Toggle or update custom message for a single widget
  app.patch('/api/widget-settings/:widgetKey', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const isAllowedStaff =
        Boolean(staffCaller) &&
        ['super_admin', 'branch_manager', 'admin_manager', 'manager'].includes(staffCaller!.role);

      if (!isAllowedStaff && !isPbAdmin) {
        res.status(staffCaller ? 403 : 401).json({
          message: staffCaller
            ? 'Access Denied: Only Super Admin or Admin Manager can control widgets.'
            : 'Admin authentication required to change widget settings.',
        });
        return;
      }

      const widgetKey = String(req.params.widgetKey || '').trim();
      const spec = SERVER_WIDGET_SPEC_MAP.get(widgetKey);
      if (!spec) {
        res.status(400).json({ message: 'Unknown widgetKey.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items: currentItems } = await fetchOrSeedWidgetSettingsFromServer(suToken);
      const existing =
        currentItems.find((i) => i.widgetKey === widgetKey) || memoryWidgetSettings.get(widgetKey)!;

      const nextEnabled =
        typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : existing.isEnabled;
      const nextMessageRaw =
        req.body?.customMessage !== undefined
          ? String(req.body.customMessage || '').trim().slice(0, 280)
          : existing.customMessage;
      const nextMessage = nextMessageRaw || spec.defaultMessage;
      const actorName = staffCaller?.staffName || 'Super Admin';

      const payload = {
        widgetKey,
        label: spec.label,
        isEnabled: nextEnabled,
        widget_state: nextEnabled ? 'enabled' : 'disabled',
        customMessage: nextMessage,
        updatedBy: actorName,
      };

      let savedRecord: ServerWidgetSettingRecord | null = null;
      if (suToken) {
        const pbHeaders = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        };
        if (existing.id && !existing.id.startsWith('mem_widget_')) {
          const patchRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/widget_settings/records/${encodeURIComponent(existing.id)}`,
            { method: 'PATCH', headers: pbHeaders, body: JSON.stringify(payload) }
          ).catch(() => null);
          if (patchRes?.ok) {
            savedRecord = normalizeServerWidgetSetting(await patchRes.json());
          }
        }
        if (!savedRecord) {
          const createRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/widget_settings/records`,
            { method: 'POST', headers: pbHeaders, body: JSON.stringify(payload) }
          ).catch(() => null);
          if (createRes?.ok) {
            savedRecord = normalizeServerWidgetSetting(await createRes.json());
          }
        }
      }

      if (!savedRecord) {
        savedRecord = {
          ...existing,
          ...payload,
          widget_state: nextEnabled ? 'enabled' : 'disabled',
          updated: new Date().toISOString(),
        };
      }

      memoryWidgetSettings.set(widgetKey, savedRecord);

      await appendServerStaffLog(
        {
          staff: staffCaller?.staffId || 'ADMIN',
          staffName: actorName,
          staffCode: staffCaller?.staffCode || 'ADMIN',
          role: staffCaller?.role || 'super_admin',
          action: nextEnabled ? 'Widget Enabled' : 'Widget Locked',
          details: `${spec.label} (${widgetKey}) -> ${nextEnabled ? 'ON' : 'OFF'} | Message: ${nextMessage}`,
        },
        suToken
      );

      const ordered = SERVER_DEFAULT_WIDGET_SPECS.map((s) => memoryWidgetSettings.get(s.widgetKey)!);
      res.json({ success: true, item: savedRecord, items: ordered });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to update widget setting.' });
    }
  });

  // Admin-only: Bulk Close All Widgets (Maintenance Mode) or Open All Widgets
  app.post('/api/widget-settings/bulk', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const isAllowedStaff =
        Boolean(staffCaller) &&
        ['super_admin', 'branch_manager', 'admin_manager', 'manager'].includes(staffCaller!.role);

      if (!isAllowedStaff && !isPbAdmin) {
        res.status(staffCaller ? 403 : 401).json({
          message: staffCaller
            ? 'Access Denied: Only Super Admin or Admin Manager can control widgets.'
            : 'Admin authentication required to bulk update widgets.',
        });
        return;
      }

      if (typeof req.body?.isEnabled !== 'boolean') {
        res.status(400).json({ message: 'isEnabled boolean is required.' });
        return;
      }

      const nextEnabled = req.body.isEnabled;
      const bulkMessage =
        typeof req.body?.customMessage === 'string'
          ? req.body.customMessage.trim().slice(0, 280)
          : '';
      const actorName = staffCaller?.staffName || 'Super Admin';

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items: currentItems } = await fetchOrSeedWidgetSettingsFromServer(suToken);
      const pbHeaders = suToken
        ? {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          }
        : null;

      const updatedList: ServerWidgetSettingRecord[] = [];
      for (const spec of SERVER_DEFAULT_WIDGET_SPECS) {
        const existing =
          currentItems.find((i) => i.widgetKey === spec.widgetKey) ||
          memoryWidgetSettings.get(spec.widgetKey)!;
        const msg = bulkMessage || existing.customMessage || spec.defaultMessage;
        const payload = {
          widgetKey: spec.widgetKey,
          label: spec.label,
          isEnabled: nextEnabled,
          widget_state: nextEnabled ? 'enabled' : 'disabled',
          customMessage: msg,
          updatedBy: actorName,
        };

        let saved: ServerWidgetSettingRecord | null = null;
        if (suToken && pbHeaders) {
          if (existing.id && !existing.id.startsWith('mem_widget_')) {
            const patchRes = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/widget_settings/records/${encodeURIComponent(existing.id)}`,
              { method: 'PATCH', headers: pbHeaders, body: JSON.stringify(payload) }
            ).catch(() => null);
            if (patchRes?.ok) {
              saved = normalizeServerWidgetSetting(await patchRes.json());
            }
          }
          if (!saved) {
            const createRes = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/widget_settings/records`,
              { method: 'POST', headers: pbHeaders, body: JSON.stringify(payload) }
            ).catch(() => null);
            if (createRes?.ok) {
              saved = normalizeServerWidgetSetting(await createRes.json());
            }
          }
        }
        if (!saved) {
          saved = {
            ...existing,
            ...payload,
            widget_state: nextEnabled ? 'enabled' : 'disabled',
            updated: new Date().toISOString(),
          };
        }
        memoryWidgetSettings.set(spec.widgetKey, saved);
        updatedList.push(saved);
      }

      await appendServerStaffLog(
        {
          staff: staffCaller?.staffId || 'ADMIN',
          staffName: actorName,
          staffCode: staffCaller?.staffCode || 'ADMIN',
          role: staffCaller?.role || 'super_admin',
          action: nextEnabled ? 'Opened All Widgets' : 'Closed All Widgets (Maintenance Mode)',
          details: nextEnabled
            ? 'All 16 widgets set to ON'
            : `All 16 widgets set to OFF${bulkMessage ? ` — ${bulkMessage}` : ''}`,
        },
        suToken
      );

      res.json({ success: true, items: updatedList });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to bulk update widgets.' });
    }
  });

  // Public safe list of Active branches for Vendor Registration nearest-branch auto-linking (no PII/phones)
  app.get('/api/branches/public', async (req: Request, res: Response) => {
    const suToken = await resolveServerPbSuperuserToken(req, false);
    const { items } = await fetchAllBranchesFromServer(suToken);
    const publicActive = items
      .filter((b) => b.status === 'Active')
      .map((b) => ({
        id: b.id,
        branchName: b.branchName,
        branchCode: b.branchCode,
        state: b.state,
        city: b.city,
        status: b.status,
      }));
    res.json({ success: true, items: publicActive });
  });

  // List Branches (Super Admin sees all; Branch-scoped Staff see their own branch)
  app.get('/api/branches/list', async (req: Request, res: Response) => {
    const caller = await resolveStaffCaller(req);
    if (!caller) {
      res.status(401).json({ message: 'Admin or Staff authentication required.' });
      return;
    }

    const suToken = await resolveServerPbSuperuserToken(req, false);
    const { items, source } = await fetchAllBranchesFromServer(suToken);

    const visible =
      caller.role === 'super_admin' || !caller.branchId
        ? items
        : items.filter((b) => b.id === caller.branchId || b.managerId === caller.staffId);

    res.json({ success: true, source, items: visible });
  });

  // Seed 4 Standard Starter Branches (Abuja Head Office, Kaduna Branch, Kano Branch, Lagos Branch)
  app.post('/api/branches/seed-defaults', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (
        caller.role !== 'super_admin' &&
        !(['branch_manager', 'admin_manager'].includes(caller.role) && !caller.branchId)
      ) {
        res.status(403).json({ message: 'Access Denied: Only Super Admin can create new branches.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) await ensurePbStaffCollectionsOnServer(suToken);
      const { items: existing } = await fetchAllBranchesFromServer(suToken);
      const existingNames = new Set(existing.map((b) => b.branchName.trim().toLowerCase()));
      const existingCodes = new Set(existing.map((b) => b.branchCode.toUpperCase()));

      const defaults = [
        {
          branchName: 'Abuja Head Office',
          state: 'FCT Abuja',
          city: 'Wuse II, Abuja',
          address: 'Plot 14 Aminu Kano Crescent, Wuse II, Abuja',
          phone: '08000000001',
        },
        {
          branchName: 'Kaduna Branch',
          state: 'Kaduna',
          city: 'Kaduna',
          address: 'No. 22 Ahmadu Bello Way, Kaduna',
          phone: '08000000002',
        },
        {
          branchName: 'Kano Branch',
          state: 'Kano',
          city: 'Kano',
          address: 'No. 18 Ibrahim Taiwo Road, Kano',
          phone: '08000000003',
        },
        {
          branchName: 'Lagos Branch',
          state: 'Lagos',
          city: 'Ikeja, Lagos',
          address: 'No. 45 Obafemi Awolowo Way, Ikeja, Lagos',
          phone: '08000000004',
        },
      ];

      let createdCount = 0;
      for (const def of defaults) {
        if (existingNames.has(def.branchName.toLowerCase())) continue;
        const branchCode = generateUniqueBranchCode(def.state, existingCodes);
        existingCodes.add(branchCode.toUpperCase());
        const created = new Date().toISOString();
        let saved: ServerBranchRecord = {
          id: `br_${crypto.randomBytes(6).toString('hex')}`,
          branchName: def.branchName,
          branchCode,
          state: def.state,
          city: def.city,
          address: def.address,
          phone: def.phone,
          managerId: '',
          managerName: '',
          status: 'Active',
          created,
        };
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          if (suToken) headers.Authorization = `Bearer ${suToken}`;
          const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/branches/records`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              branchName: saved.branchName,
              branchCode: saved.branchCode,
              state: saved.state,
              city: saved.city,
              address: saved.address,
              phone: saved.phone,
              managerId: '',
              managerName: '',
              status: 'Active',
            }),
          });
          if (pbRes.ok) {
            const pbRec = (await pbRes.json()) as any;
            saved = { ...saved, id: String(pbRec.id || saved.id), created: String(pbRec.created || created) };
          } else {
            memoryBranchStore.set(saved.id, saved);
          }
        } catch {
          memoryBranchStore.set(saved.id, saved);
        }
        createdCount++;
      }

      if (createdCount > 0) {
        await appendServerStaffLog(
          {
            staff: caller.staffId,
            staffName: caller.staffName,
            staffCode: caller.staffCode,
            role: caller.role,
            action: 'Initialized Major Branches',
            details: `Added ${createdCount} starter branches (Abuja, Kaduna, Kano, Lagos)`,
          },
          suToken
        );
      }

      const refreshed = await fetchAllBranchesFromServer(suToken);
      res.status(201).json({ success: true, createdCount, items: refreshed.items });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to create starter branches.' });
    }
  });

  // Create New Branch (with optional inline Branch Manager creation)
  app.post('/api/branches/create', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (
        caller.role !== 'super_admin' &&
        !(['branch_manager', 'admin_manager'].includes(caller.role) && !caller.branchId)
      ) {
        res.status(403).json({ message: 'Access Denied: Only Super Admin can create new branches.' });
        return;
      }

      const branchName = String(req.body?.branchName || '').trim();
      const state = String(req.body?.state || '').trim();
      const city = String(req.body?.city || '').trim();
      const address = String(req.body?.address || '').trim();
      const phone = normalizeServerPhone(String(req.body?.phone || ''));
      const status: 'Active' | 'Closed' =
        String(req.body?.status || 'Active') === 'Closed' ? 'Closed' : 'Active';

      let managerId = String(req.body?.managerId || '').trim();
      let managerName = String(req.body?.managerName || '').trim();
      const newManager = req.body?.newManager as
        | { name?: string; phone?: string; password?: string }
        | undefined;

      if (!branchName || branchName.length < 2) {
        res.status(400).json({ message: 'Branch Name is required.' });
        return;
      }
      if (!state) {
        res.status(400).json({ message: 'Branch State is required.' });
        return;
      }
      if (!address) {
        res.status(400).json({ message: 'Full Branch Address is required.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) await ensurePbStaffCollectionsOnServer(suToken);

      const [{ items: existingBranches }, { items: existingStaff }] = await Promise.all([
        fetchAllBranchesFromServer(suToken),
        fetchAllStaffRecordsFromServer(suToken),
      ]);

      if (
        existingBranches.some(
          (b) => b.branchName.trim().toLowerCase() === branchName.toLowerCase()
        )
      ) {
        res.status(409).json({ message: `Branch "${branchName}" already exists.` });
        return;
      }

      // Validate inline new manager if provided
      if (newManager && (newManager.name || newManager.phone || newManager.password)) {
        const mgrName = String(newManager.name || '').trim();
        const mgrPhone = normalizeServerPhone(String(newManager.phone || ''));
        const mgrPass = String(newManager.password || '');
        if (!mgrName || mgrPhone.length < 10 || mgrPass.length < 6) {
          res.status(400).json({
            message: 'New Branch Manager requires Full Name, valid Phone (10+ digits), and Password (6+ chars).',
          });
          return;
        }
        if (existingStaff.some((s) => normalizeServerPhone(s.phone) === mgrPhone)) {
          res.status(409).json({
            message: `Manager phone ${mgrPhone} is already registered to another staff member.`,
          });
          return;
        }
      }

      const existingBranchCodes = new Set(existingBranches.map((b) => b.branchCode.toUpperCase()));
      const branchCode = generateUniqueBranchCode(state, existingBranchCodes);
      const created = new Date().toISOString();

      // If existing managerId was selected, resolve name
      let existingMgrRec: ServerStaffRecord | undefined;
      if (managerId) {
        existingMgrRec = existingStaff.find((s) => s.id === managerId);
        if (existingMgrRec) {
          managerName = existingMgrRec.name;
        }
      }

      let savedBranch: ServerBranchRecord = {
        id: `br_${crypto.randomBytes(6).toString('hex')}`,
        branchName,
        branchCode,
        state,
        city,
        address,
        phone,
        managerId,
        managerName,
        status,
        created,
      };

      let savedToPocketBase = false;
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/branches/records`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            branchName,
            branchCode,
            state,
            city,
            address,
            phone,
            managerId,
            managerName,
            status,
          }),
        });
        if (pbRes.ok) {
          const pbRec = (await pbRes.json()) as any;
          savedBranch = {
            ...savedBranch,
            id: String(pbRec.id || savedBranch.id),
            created: String(pbRec.created || created),
          };
          savedToPocketBase = true;
        } else {
          memoryBranchStore.set(savedBranch.id, savedBranch);
        }
      } catch {
        memoryBranchStore.set(savedBranch.id, savedBranch);
      }

      // Optional inline Branch Manager staff creation
      let createdManagerStaff: ReturnType<typeof stripStaffSecret> | null = null;
      if (newManager && newManager.name && newManager.phone && newManager.password) {
        const mgrName = String(newManager.name).trim();
        const mgrPhone = normalizeServerPhone(String(newManager.phone));
        const mgrPass = String(newManager.password);
        const existingStaffCodes = new Set(existingStaff.map((s) => s.staffCode.toUpperCase()));
        const mgrStaffCode = generateUniqueStaffCode('branch_manager', existingStaffCodes, state);
        const passwordHash = hashStaffPassword(mgrPass);

        let mgrRec: ServerStaffRecord = {
          id: `stf_${crypto.randomBytes(6).toString('hex')}`,
          name: mgrName,
          phone: mgrPhone,
          passwordHash,
          role: 'branch_manager',
          staffCode: mgrStaffCode,
          branchId: savedBranch.id,
          branchName: savedBranch.branchName,
          branchCode: savedBranch.branchCode,
          state: savedBranch.state,
          photo: '',
          status: 'Active',
          walletBalance: 0,
          totalCommissionEarned: 0,
          totalReferrals: 0,
          totalVendorsInvited: 0,
          created: new Date().toISOString(),
        };

        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          if (suToken) headers.Authorization = `Bearer ${suToken}`;
          const pbMgrRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff/records`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              name: mgrRec.name,
              phone: mgrRec.phone,
              passwordHash: mgrRec.passwordHash,
              role: mgrRec.role,
              staffCode: mgrRec.staffCode,
              branchId: mgrRec.branchId,
              branchName: mgrRec.branchName,
              branchCode: mgrRec.branchCode,
              state: mgrRec.state,
              photo: '',
              status: 'Active',
              walletBalance: 0,
              totalCommissionEarned: 0,
              totalReferrals: 0,
              totalVendorsInvited: 0,
            }),
          });
          if (pbMgrRes.ok) {
            const pbMgr = (await pbMgrRes.json()) as any;
            mgrRec = { ...mgrRec, id: String(pbMgr.id || mgrRec.id) };
          } else {
            memoryStaffStore.set(mgrRec.id, mgrRec);
          }
        } catch {
          memoryStaffStore.set(mgrRec.id, mgrRec);
        }

        createdManagerStaff = stripStaffSecret(mgrRec);
        savedBranch = {
          ...savedBranch,
          managerId: mgrRec.id,
          managerName: mgrRec.name,
        };
        if (memoryBranchStore.has(savedBranch.id)) {
          memoryBranchStore.set(savedBranch.id, savedBranch);
        }
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          if (suToken) headers.Authorization = `Bearer ${suToken}`;
          await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/branches/records/${encodeURIComponent(savedBranch.id)}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ managerId: mgrRec.id, managerName: mgrRec.name }),
            }
          );
        } catch {
          // non-fatal
        }
      } else if (existingMgrRec) {
        // Assign selected existing manager to this branch
        const updatedMgr: ServerStaffRecord = {
          ...existingMgrRec,
          branchId: savedBranch.id,
          branchName: savedBranch.branchName,
          branchCode: savedBranch.branchCode,
          state: savedBranch.state,
        };
        if (memoryStaffStore.has(existingMgrRec.id)) {
          memoryStaffStore.set(existingMgrRec.id, updatedMgr);
        }
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          if (suToken) headers.Authorization = `Bearer ${suToken}`;
          await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/staff/records/${encodeURIComponent(existingMgrRec.id)}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({
                branchId: savedBranch.id,
                branchName: savedBranch.branchName,
                branchCode: savedBranch.branchCode,
                state: savedBranch.state,
              }),
            }
          );
        } catch {
          // non-fatal
        }
      }

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Created Branch',
          details: `Created ${savedBranch.branchName} (${savedBranch.branchCode}) in ${savedBranch.state}`,
        },
        suToken
      );

      res.status(201).json({
        success: true,
        savedToPocketBase,
        branch: savedBranch,
        createdManagerStaff,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to create branch.' });
    }
  });

  // Update Branch (status Active/Closed, Manager, Address, Phone)
  app.patch('/api/branches/:id', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied: Insufficient permissions to update branches.' });
        return;
      }

      const branchId = String(req.params.id || '').trim();
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items } = await fetchAllBranchesFromServer(suToken);
      const target = items.find((b) => b.id === branchId);
      if (!target) {
        res.status(404).json({ message: 'Branch not found.' });
        return;
      }

      if (caller.role !== 'super_admin' && caller.branchId && caller.branchId !== target.id) {
        res.status(403).json({ message: 'Access Denied: You can only update your assigned branch.' });
        return;
      }

      const updated: ServerBranchRecord = {
        ...target,
        branchName: req.body?.branchName ? String(req.body.branchName).trim() : target.branchName,
        city: req.body?.city !== undefined ? String(req.body.city).trim() : target.city,
        address: req.body?.address !== undefined ? String(req.body.address).trim() : target.address,
        phone: req.body?.phone !== undefined ? normalizeServerPhone(String(req.body.phone)) : target.phone,
        managerId: req.body?.managerId !== undefined ? String(req.body.managerId).trim() : target.managerId,
        managerName: req.body?.managerName !== undefined ? String(req.body.managerName).trim() : target.managerName,
        status:
          req.body?.status === 'Closed'
            ? 'Closed'
            : req.body?.status === 'Active'
            ? 'Active'
            : target.status,
      };

      if (memoryBranchStore.has(branchId)) {
        memoryBranchStore.set(branchId, updated);
      }

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/branches/records/${encodeURIComponent(branchId)}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              branchName: updated.branchName,
              city: updated.city,
              address: updated.address,
              phone: updated.phone,
              managerId: updated.managerId,
              managerName: updated.managerName,
              status: updated.status,
            }),
          }
        );
      } catch {
        // non-fatal
      }

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Updated Branch',
          details: `Updated ${updated.branchName} (${updated.branchCode}) • Status: ${updated.status}`,
        },
        suToken
      );

      res.json({ success: true, branch: updated });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to update branch.' });
    }
  });

  // Public bootstrap check: tells Staff Management UI if a first-run Super Admin claim is needed
  app.get('/api/staff/bootstrap-status', async (req: Request, res: Response) => {
    const suToken = await resolveServerPbSuperuserToken(req, false);
    const { items } = await fetchAllStaffRecordsFromServer(suToken);
    const hasSuperAdmin = items.some((s) => s.role === 'super_admin');
    res.json({ hasSuperAdmin, staffCount: items.length });
  });

  // One-time Super Admin claim (locks automatically once ANY super_admin exists)
  app.post('/api/staff/bootstrap-super-admin', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) await ensurePbStaffCollectionsOnServer(suToken);
      const { items } = await fetchAllStaffRecordsFromServer(suToken);
      if (items.some((s) => s.role === 'super_admin')) {
        res.status(409).json({
          message: 'Super Admin account already exists. Please sign in with your Staff Code or Phone.',
        });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const phone = normalizeServerPhone(String(req.body?.phone || ''));
      const password = String(req.body?.password || '');
      const state = String(req.body?.state || 'Nationwide').trim();
      if (!name || phone.length < 10 || password.length < 6) {
        res.status(400).json({
          message: 'Full name, valid phone number (10+ digits), and password (6+ chars) are required.',
        });
        return;
      }

      const existingCodes = new Set(items.map((s) => s.staffCode.toUpperCase()));
      const staffCode = generateUniqueStaffCode('super_admin', existingCodes);
      const passwordHash = hashStaffPassword(password);
      const created = new Date().toISOString();

      let savedRecord: ServerStaffRecord = {
        id: `stf_${crypto.randomBytes(6).toString('hex')}`,
        name,
        phone,
        passwordHash,
        role: 'super_admin',
        staffCode,
        branchId: '',
        branchName: 'Head Office (All Branches)',
        branchCode: 'HQ',
        state,
        photo: '',
        status: 'Active',
        walletBalance: 0,
        totalCommissionEarned: 0,
        totalReferrals: 0,
        totalVendorsInvited: 0,
        created,
      };

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff/records`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name,
            phone,
            passwordHash,
            role: 'super_admin',
            staffCode,
            branchId: '',
            branchName: 'Head Office (All Branches)',
            branchCode: 'HQ',
            state,
            photo: '',
            status: 'Active',
            walletBalance: 0,
            totalCommissionEarned: 0,
            totalReferrals: 0,
            totalVendorsInvited: 0,
          }),
        });
        if (pbRes.ok) {
          const createdPb = (await pbRes.json()) as any;
          savedRecord = {
            ...savedRecord,
            id: String(createdPb.id || savedRecord.id),
            created: String(createdPb.created || created),
          };
        } else {
          memoryStaffStore.set(savedRecord.id, savedRecord);
        }
      } catch {
        memoryStaffStore.set(savedRecord.id, savedRecord);
      }

      await appendServerStaffLog(
        {
          staff: savedRecord.id,
          staffName: savedRecord.name,
          staffCode: savedRecord.staffCode,
          role: 'super_admin',
          action: 'Super Admin Initialized',
          details: `Created primary Super Admin (${savedRecord.staffCode})`,
        },
        suToken
      );

      const token = signStaffSessionToken({
        staffId: savedRecord.id,
        role: savedRecord.role,
        staffCode: savedRecord.staffCode,
        name: savedRecord.name,
        exp: Date.now() + 1000 * 60 * 60 * 12,
      });

      res.status(201).json({
        success: true,
        token,
        staff: stripStaffSecret(savedRecord),
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to initialize Super Admin.' });
    }
  });

  // Staff Login (Phone + Password OR Staff Code + Password)
  app.post('/api/staff/login', async (req: Request, res: Response) => {
    try {
      const rawIdentifier = String(req.body?.identifier || '').trim();
      const password = String(req.body?.password || '');
      if (!rawIdentifier || !password) {
        res.status(400).json({ message: 'Please enter your Phone or Staff Code and password.' });
        return;
      }

      const rateKey = `${req.ip || 'ip'}:${rawIdentifier.toLowerCase()}`;
      const attempt = staffLoginAttempts.get(rateKey);
      if (attempt && attempt.lockUntil > Date.now()) {
        const secs = Math.ceil((attempt.lockUntil - Date.now()) / 1000);
        res.status(429).json({ message: `Too many login attempts. Try again in ${secs}s.` });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items } = await fetchAllStaffRecordsFromServer(suToken);

      const cleanCode = rawIdentifier.toUpperCase();
      const cleanPhone = normalizeServerPhone(rawIdentifier);

      const matched = items.find(
        (s) =>
          (s.staffCode && s.staffCode.toUpperCase() === cleanCode) ||
          (cleanPhone.length >= 10 && normalizeServerPhone(s.phone) === cleanPhone)
      );

      if (!matched || !verifyStaffPassword(password, matched.passwordHash)) {
        const fails = (attempt?.fails || 0) + 1;
        staffLoginAttempts.set(rateKey, {
          fails,
          lockUntil: fails >= 5 ? Date.now() + 60_000 : 0,
        });
        res.status(401).json({ message: 'Invalid Phone / Staff Code or Password.' });
        return;
      }

      if (matched.status === 'Suspended') {
        res.status(403).json({
          message: 'Your staff account has been suspended. Please contact Super Admin.',
          suspended: true,
        });
        return;
      }

      staffLoginAttempts.delete(rateKey);

      const token = signStaffSessionToken({
        staffId: matched.id,
        role: matched.role,
        staffCode: matched.staffCode,
        name: matched.name,
        exp: Date.now() + 1000 * 60 * 60 * 12,
      });

      await appendServerStaffLog(
        {
          staff: matched.id,
          staffName: matched.name,
          staffCode: matched.staffCode,
          role: matched.role,
          action: 'Staff Login',
          details: `Signed in via ${cleanCode.startsWith('NZN-') ? 'Staff Code' : 'Phone'}${matched.branchName ? ` • ${matched.branchName}` : ''}`,
        },
        suToken
      );

      res.json({
        success: true,
        token,
        staff: stripStaffSecret(matched),
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Staff authentication failed.' });
    }
  });

  // Verify active Staff Session token (also enforces immediate kickout if Suspended)
  app.get('/api/staff/me', async (req: Request, res: Response) => {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    const verified = verifyStaffSessionToken(bearer);
    if (!verified) {
      res.status(401).json({ message: 'Invalid or expired staff session.' });
      return;
    }
    const suToken = await resolveServerPbSuperuserToken(req, false);
    const { items } = await fetchAllStaffRecordsFromServer(suToken);
    const liveRec = items.find((s) => s.id === verified.staffId);
    if (!liveRec) {
      res.status(401).json({ message: 'Staff account no longer exists.' });
      return;
    }
    if (liveRec.status === 'Suspended') {
      res.status(403).json({
        message: 'Your staff account has been suspended. Please contact Super Admin.',
        suspended: true,
      });
      return;
    }
    res.json({ success: true, staff: stripStaffSecret(liveRec) });
  });

  // Public safe Staff Referral Code verification (supports NZN-MKT-5001, NZN-DLV-MGR-3001, NZN-BRANCH-ROLE-XXXX)
  app.get('/api/staff/referral/:code', async (req: Request, res: Response) => {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    if (!/^NZN-(?:[A-Z]{2,5}-){1,3}\d{4}$/.test(rawCode)) {
      res.status(404).json({ found: false, message: 'Invalid Staff Code, please check or leave empty.' });
      return;
    }
    const suToken = await resolveServerPbSuperuserToken(req, false);
    const { items } = await fetchAllStaffRecordsFromServer(suToken);
    const matched = items.find((s) => s.staffCode.toUpperCase() === rawCode && s.status === 'Active');
    if (!matched) {
      res.status(404).json({ found: false, message: 'Invalid Staff Code, please check or leave empty.' });
      return;
    }
    const normRole = normalizeServerStaffRole(matched.role);
    res.json({
      found: true,
      staff: {
        id: matched.id,
        name: matched.name,
        staffCode: matched.staffCode,
        role: normRole,
        roleLabel: SERVER_STAFF_ROLE_LABELS[normRole] || normRole,
      },
    });
  });

  // List Staff (Super Admin sees all; Branch Manager sees their branch; Delivery Manager sees riders; Finance sees all for payouts)
  app.get('/api/staff/list', async (req: Request, res: Response) => {
    const caller = await resolveStaffCaller(req);
    if (!caller) {
      res.status(401).json({ message: 'Admin or Staff authentication required.' });
      return;
    }
    if (
      !['super_admin', 'branch_manager', 'admin_manager', 'delivery_manager', 'finance_officer'].includes(
        caller.role
      )
    ) {
      res.status(403).json({ message: 'Access Denied: Insufficient role permissions.' });
      return;
    }

    const suToken = await resolveServerPbSuperuserToken(req, false);
    const { items, source } = await fetchAllStaffRecordsFromServer(suToken);

    let filtered = items;
    if (caller.role === 'delivery_manager') {
      filtered = items.filter((s) => {
        if (normalizeServerStaffRole(s.role) !== 'rider') return false;
        if (caller.branchId) {
          return s.branchId === caller.branchId || (!s.branchId && s.state === caller.state);
        }
        return true;
      });
    } else if (['branch_manager', 'admin_manager'].includes(caller.role) && caller.branchId) {
      filtered = items.filter(
        (s) => s.branchId === caller.branchId || (!s.branchId && s.state === caller.state)
      );
    }

    res.json({
      success: true,
      source,
      items: filtered.map(stripStaffSecret),
    });
  });

  // Create New Staff (REQUIRES branchId; generates NZN-[BRANCH]-[ROLE]-XXXX)
  app.post('/api/staff/create', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied: Only Super Admin or Branch Manager can create staff.' });
        return;
      }

      const branchId = String(req.body?.branchId || '').trim();
      const name = String(req.body?.name || '').trim();
      const phone = normalizeServerPhone(String(req.body?.phone || ''));
      const password = String(req.body?.password || '');
      const rawRole = String(req.body?.role || '').trim().toLowerCase();
      const role = normalizeServerStaffRole(rawRole);
      const photo = sanitizePhotoUrl(req.body?.photo);

      if (!branchId) {
        res.status(400).json({ message: 'Please select a Branch first. Staff cannot be created without a Branch.' });
        return;
      }
      if (!name || name.length < 2) {
        res.status(400).json({ message: 'Full Name is required.' });
        return;
      }
      if (!phone || phone.length < 10) {
        res.status(400).json({ message: 'Valid Phone Number (at least 10 digits) is required.' });
        return;
      }
      if (!password || password.length < 6) {
        res.status(400).json({ message: 'Password must be at least 6 characters.' });
        return;
      }
      if (!VALID_STAFF_ROLES.has(rawRole) && !VALID_STAFF_ROLES.has(role)) {
        res.status(400).json({ message: 'Invalid staff role selected.' });
        return;
      }
      if (role === 'super_admin' && caller.role !== 'super_admin') {
        res.status(403).json({
          message: 'Access Denied: Branch Manager cannot create a Super Admin account.',
        });
        return;
      }
      if (['branch_manager', 'admin_manager'].includes(caller.role) && caller.branchId && branchId !== caller.branchId) {
        res.status(403).json({
          message: 'Access Denied: Branch Manager can only create staff within their assigned branch.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) await ensurePbStaffCollectionsOnServer(suToken);

      const [{ items: branches }, { items }] = await Promise.all([
        fetchAllBranchesFromServer(suToken),
        fetchAllStaffRecordsFromServer(suToken),
      ]);

      const targetBranch = branches.find((b) => b.id === branchId);
      if (!targetBranch) {
        res.status(400).json({ message: 'Selected Branch not found. Please create or pick a valid Branch.' });
        return;
      }
      if (targetBranch.status === 'Closed') {
        res.status(400).json({ message: `Cannot assign new staff to closed branch "${targetBranch.branchName}".` });
        return;
      }

      if (items.some((s) => normalizeServerPhone(s.phone) === phone)) {
        res.status(409).json({ message: `Phone number ${phone} is already registered to another staff member.` });
        return;
      }

      const state = String(req.body?.state || targetBranch.state || 'Nationwide').trim();
      const existingCodes = new Set(items.map((s) => s.staffCode.toUpperCase()));
      const requestedCode = String(req.body?.staffCode || '').trim().toUpperCase();
      const staffCode =
        requestedCode && /^NZN-(?:[A-Z]{2,5}-){1,3}\d{4}$/.test(requestedCode) && !existingCodes.has(requestedCode)
          ? requestedCode
          : generateUniqueStaffCode(role, existingCodes, targetBranch.state);
      const passwordHash = hashStaffPassword(password);
      const created = new Date().toISOString();

      let savedRecord: ServerStaffRecord = {
        id: `stf_${crypto.randomBytes(6).toString('hex')}`,
        name,
        phone,
        passwordHash,
        role,
        staffCode,
        branchId: targetBranch.id,
        branchName: targetBranch.branchName,
        branchCode: targetBranch.branchCode,
        state,
        photo,
        status: 'Active',
        walletBalance: 0,
        totalCommissionEarned: 0,
        totalReferrals: 0,
        totalVendorsInvited: 0,
        created,
      };

      let savedToPocketBase = false;
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff/records`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name,
            phone,
            passwordHash,
            role,
            staffCode,
            branchId: targetBranch.id,
            branchName: targetBranch.branchName,
            branchCode: targetBranch.branchCode,
            state,
            photo,
            status: 'Active',
            walletBalance: 0,
            totalCommissionEarned: 0,
            totalReferrals: 0,
            totalVendorsInvited: 0,
          }),
        });
        if (pbRes.ok) {
          const createdPb = (await pbRes.json()) as any;
          savedRecord = {
            ...savedRecord,
            id: String(createdPb.id || savedRecord.id),
            created: String(createdPb.created || created),
          };
          savedToPocketBase = true;
        } else {
          memoryStaffStore.set(savedRecord.id, savedRecord);
        }
      } catch {
        memoryStaffStore.set(savedRecord.id, savedRecord);
      }

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Created Staff',
          details: `Created ${savedRecord.name} (${savedRecord.staffCode}) as ${savedRecord.role} in ${targetBranch.branchName}`,
        },
        suToken
      );

      res.status(201).json({
        success: true,
        savedToPocketBase,
        staff: stripStaffSecret(savedRecord),
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to create staff member.' });
    }
  });

  // Transfer Staff to Another Branch (Super Admin or Admin Manager)
  app.patch('/api/staff/:id/transfer', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied: Insufficient permissions to transfer staff.' });
        return;
      }

      const targetId = String(req.params.id || '').trim();
      const targetBranchId = String(req.body?.branchId || req.body?.targetBranchId || '').trim();
      if (!targetBranchId) {
        res.status(400).json({ message: 'Please select a destination branch.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const [{ items: staffItems }, { items: branches }] = await Promise.all([
        fetchAllStaffRecordsFromServer(suToken),
        fetchAllBranchesFromServer(suToken),
      ]);

      const targetStaff = staffItems.find((s) => s.id === targetId);
      if (!targetStaff) {
        res.status(404).json({ message: 'Staff member not found.' });
        return;
      }
      if (targetStaff.role === 'super_admin' && caller.role !== 'super_admin') {
        res.status(403).json({ message: 'Access Denied: Admin Manager cannot transfer a Super Admin.' });
        return;
      }
      if (caller.role !== 'super_admin' && caller.branchId && targetStaff.branchId !== caller.branchId) {
        res.status(403).json({ message: 'Access Denied: You can only transfer staff assigned to your own branch.' });
        return;
      }

      const nextBranch = branches.find((b) => b.id === targetBranchId);
      if (!nextBranch) {
        res.status(404).json({ message: 'Destination branch not found.' });
        return;
      }
      if (nextBranch.status === 'Closed') {
        res.status(400).json({ message: `Cannot transfer staff into closed branch "${nextBranch.branchName}".` });
        return;
      }

      const prevBranchLabel = targetStaff.branchName || 'Unassigned';
      const updatedStaff: ServerStaffRecord = {
        ...targetStaff,
        branchId: nextBranch.id,
        branchName: nextBranch.branchName,
        branchCode: nextBranch.branchCode,
        state: nextBranch.state,
      };

      if (memoryStaffStore.has(targetId)) {
        memoryStaffStore.set(targetId, updatedStaff);
      }

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/staff/records/${encodeURIComponent(targetId)}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              branchId: nextBranch.id,
              branchName: nextBranch.branchName,
              branchCode: nextBranch.branchCode,
              state: nextBranch.state,
            }),
          }
        );
      } catch {
        // non-fatal
      }

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Transferred Staff Branch',
          details: `Transferred ${targetStaff.name} (${targetStaff.staffCode}) from ${prevBranchLabel} to ${nextBranch.branchName} (${nextBranch.branchCode})`,
        },
        suToken
      );

      res.json({
        success: true,
        staff: stripStaffSecret(updatedStaff),
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to transfer staff to branch.' });
    }
  });

  // Update Staff Status (Active / Suspended) — Super Admin can suspend any staff; Admin Manager cannot suspend Super Admin
  app.patch('/api/staff/:id/status', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied: Insufficient permissions to update staff status.' });
        return;
      }

      const targetId = String(req.params.id || '').trim();
      const nextStatus: 'Active' | 'Suspended' =
        String(req.body?.status || '') === 'Suspended' ? 'Suspended' : 'Active';

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items } = await fetchAllStaffRecordsFromServer(suToken);
      const target = items.find((s) => s.id === targetId);
      if (!target) {
        res.status(404).json({ message: 'Staff record not found.' });
        return;
      }

      if (target.role === 'super_admin' && caller.role !== 'super_admin') {
        res.status(403).json({
          message: 'Access Denied: Admin Manager cannot modify or suspend a Super Admin.',
        });
        return;
      }

      if (target.id === caller.staffId && nextStatus === 'Suspended') {
        res.status(400).json({ message: 'You cannot suspend your own active account.' });
        return;
      }

      if (memoryStaffStore.has(targetId)) {
        memoryStaffStore.set(targetId, { ...target, status: nextStatus });
      }

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/staff/records/${encodeURIComponent(targetId)}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ status: nextStatus }),
          }
        );
      } catch {
        // non-fatal if memory-only
      }

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: nextStatus === 'Suspended' ? 'Suspended Staff' : 'Activated Staff',
          details: `${target.name} (${target.staffCode}) set to ${nextStatus}`,
        },
        suToken
      );

      res.json({
        success: true,
        staff: stripStaffSecret({ ...target, status: nextStatus }),
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to update staff status.' });
    }
  });

  // Delete Staff (Super Admin can delete any non-self staff; Admin Manager cannot delete Super Admin)
  app.delete('/api/staff/:id', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied: Insufficient permissions.' });
        return;
      }

      const targetId = String(req.params.id || '').trim();
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items } = await fetchAllStaffRecordsFromServer(suToken);
      const target = items.find((s) => s.id === targetId);
      if (!target) {
        res.status(404).json({ message: 'Staff record not found.' });
        return;
      }
      if (target.role === 'super_admin' && caller.role !== 'super_admin') {
        res.status(403).json({ message: 'Access Denied: Admin Manager cannot remove a Super Admin.' });
        return;
      }
      if (target.id === caller.staffId) {
        res.status(400).json({ message: 'You cannot delete your own active account.' });
        return;
      }

      memoryStaffStore.delete(targetId);
      try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/staff/records/${encodeURIComponent(targetId)}`,
          { method: 'DELETE', headers }
        );
      } catch {
        // non-fatal
      }

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Removed Staff',
          details: `Removed ${target.name} (${target.staffCode})`,
        },
        suToken
      );

      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to delete staff.' });
    }
  });

  // Staff Activity Logs (Super Admin & Admin Manager only)
  app.get('/api/staff/logs', async (req: Request, res: Response) => {
    const caller = await resolveStaffCaller(req);
    if (!caller) {
      res.status(401).json({ message: 'Admin or Staff authentication required.' });
      return;
    }
    if (!['super_admin', 'branch_manager', 'admin_manager', 'finance_officer'].includes(caller.role)) {
      res.status(403).json({ message: 'Access Denied: Only Super Admin, Branch Manager, or Finance can view staff logs.' });
      return;
    }

    const suToken = await resolveServerPbSuperuserToken(req, false);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/staff_logs/records?perPage=100&sort=-created`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const pbLogs: ServerStaffLogRecord[] = Array.isArray(data?.items)
          ? data.items.map((l: any) => ({
              id: String(l.id),
              staff: String(l.staff || ''),
              staffName: String(l.staffName || ''),
              staffCode: String(l.staffCode || ''),
              role: String(l.role || ''),
              action: String(l.action || ''),
              details: String(l.details || ''),
              created: String(l.created || new Date().toISOString()),
            }))
          : [];
        res.json({ success: true, items: pbLogs });
        return;
      }
    } catch {
      // fallback below
    }
    res.json({ success: true, items: memoryStaffLogs.slice(0, 100) });
  });

  // Record a Staff Activity Log entry (any authenticated staff member)
  app.post('/api/staff/log', async (req: Request, res: Response) => {
    const caller = await resolveStaffCaller(req);
    if (!caller) {
      res.status(401).json({ message: 'Authentication required.' });
      return;
    }
    const action = String(req.body?.action || '').trim().slice(0, 140);
    const details = String(req.body?.details || '').trim().slice(0, 400);
    if (!action) {
      res.status(400).json({ message: 'Action is required.' });
      return;
    }
    const suToken = await resolveServerPbSuperuserToken(req, false);
    await appendServerStaffLog(
      {
        staff: caller.staffId,
        staffName: caller.staffName,
        staffCode: caller.staffCode,
        role: caller.role,
        action,
        details,
      },
      suToken
    );
    res.json({ success: true });
  });

  // =========================================================================
  // 9 STAFF ROLES SEEDING, EDIT, PASSWORD RESET, REFERRAL % CONFIG & COMMISSIONS
  // =========================================================================

  const NINE_STAFF_ROLE_TEMPLATES: Array<{
    role: string;
    name: string;
    staffCode: string;
    phone: string;
  }> = [
    { role: 'super_admin', name: 'Super Admin', staffCode: 'NZN-ADM-1001', phone: '08090001001' },
    { role: 'branch_manager', name: 'Branch Manager', staffCode: 'NZN-BRM-2001', phone: '08090002001' },
    { role: 'delivery_manager', name: 'Delivery Manager', staffCode: 'NZN-DLV-MGR-3001', phone: '08090003001' },
    { role: 'rider', name: 'Dispatch Rider', staffCode: 'NZN-DLV-8812', phone: '08090008812' },
    { role: 'support_agent', name: 'Support Agent', staffCode: 'NZN-SUP-4001', phone: '08090004001' },
    { role: 'market_manager', name: 'Market Manager', staffCode: 'NZN-MKT-5001', phone: '08090005001' },
    { role: 'finance_officer', name: 'Finance Officer', staffCode: 'NZN-FIN-6001', phone: '08090006001' },
    { role: 'inventory_manager', name: 'Inventory Manager', staffCode: 'NZN-INV-7001', phone: '08090007001' },
    { role: 'verification_officer', name: 'Verification Officer', staffCode: 'NZN-VER-8001', phone: '08090008001' },
  ];

  async function ensurePbShopsReferralFields(suToken: string): Promise<void> {
    if (!suToken) return;
    try {
      const probe = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/shops`, {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
      });
      if (!probe.ok) return;
      const col = (await probe.json()) as any;
      const existingFields: any[] = Array.isArray(col?.fields)
        ? col.fields
        : Array.isArray(col?.schema)
        ? col.schema
        : [];
      const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
      const needed = [
        { name: 'referredByStaffId', type: 'text', required: false },
        { name: 'referredByStaffCode', type: 'text', required: false },
        { name: 'referredBy', type: 'text', required: false },
        { name: 'referred_by', type: 'text', required: false },
        { name: 'referredByCode', type: 'text', required: false },
        { name: 'verificationStatus', type: 'text', required: false },
        { name: 'verificationNote', type: 'text', required: false },
        { name: 'kyc_number', type: 'text', required: false },
      ];
      const missing = needed.filter((f) => !existingNames.has(f.name));
      if (missing.length > 0 && existingFields.length > 0) {
        const fieldKey = Array.isArray(col?.fields) ? 'fields' : 'schema';
        await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${col.id || 'shops'}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify({ [fieldKey]: [...existingFields, ...missing] }),
        });
      }
    } catch {
      // non-fatal
    }
  }

  function normalizeStaffReferralConfigRow(raw: any): ServerStaffReferralConfig {
    const stateStr = String(raw?.staffReferralState || '').trim().toLowerCase();
    const enabled =
      stateStr === 'disabled'
        ? false
        : stateStr === 'enabled'
        ? true
        : typeof raw?.staffReferralEnabled === 'boolean'
        ? raw.staffReferralEnabled
        : true;
    const rawPct = Number(raw?.staffReferralPercent);
    const pct = Number.isFinite(rawPct) ? Math.min(100, Math.max(0, rawPct)) : 20;
    let perRole: Record<string, number> = {};
    try {
      const parsed =
        typeof raw?.perRolePercentJson === 'string' && raw.perRolePercentJson.trim()
          ? JSON.parse(raw.perRolePercentJson)
          : raw?.perRolePercent && typeof raw.perRolePercent === 'object'
          ? raw.perRolePercent
          : {};
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const num = Number(v);
          if (Number.isFinite(num) && num >= 0 && num <= 100) {
            perRole[String(k)] = num;
          }
        }
      }
    } catch {
      perRole = {};
    }
    return {
      id: String(raw?.id || memoryStaffReferralConfig.id),
      settingKey: 'staff_referral_config',
      staffReferralEnabled: enabled,
      staffReferralState: enabled ? 'enabled' : 'disabled',
      staffReferralPercent: pct,
      perRolePercent: perRole,
      updatedBy: String(raw?.updatedBy || 'System'),
      updated: String(raw?.updated || new Date().toISOString()),
    };
  }

  async function fetchStaffReferralConfigFromServer(
    suToken: string | null
  ): Promise<ServerStaffReferralConfig> {
    if (suToken) {
      await ensurePbStaffCollectionsOnServer(suToken);
    }
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const filter = encodeURIComponent(`settingKey = "staff_referral_config"`);
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/admin_settings/records?perPage=5&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const first = Array.isArray(data?.items) ? data.items[0] : null;
        if (first) {
          memoryStaffReferralConfig = normalizeStaffReferralConfigRow(first);
          return memoryStaffReferralConfig;
        }
      }
    } catch {
      // fallback to memory
    }
    return memoryStaffReferralConfig;
  }

  async function fetchAllStaffCommissionsFromServer(
    suToken: string | null
  ): Promise<ServerStaffCommissionRecord[]> {
    const map = new Map<string, ServerStaffCommissionRecord>();
    for (const c of memoryStaffCommissions.values()) {
      map.set(c.orderId || c.id, c);
    }
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/staff_commissions/records?perPage=500&sort=-created`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        for (const r of items) {
          const rec: ServerStaffCommissionRecord = {
            id: String(r.id),
            orderId: String(r.orderId || ''),
            orderRef: String(r.orderRef || ''),
            staffId: String(r.staffId || ''),
            staffCode: String(r.staffCode || ''),
            staffName: String(r.staffName || ''),
            staffRole: normalizeServerStaffRole(String(r.staffRole || '')),
            shopId: String(r.shopId || ''),
            shopName: String(r.shopName || ''),
            orderAmount: Number(r.orderAmount || 0),
            naznetFee: Number(r.naznetFee || 0),
            commissionPercent: Number(r.commissionPercent || 0),
            staffCommission: Number(r.staffCommission || 0),
            naznetProfit: Number(r.naznetProfit || 0),
            status: String(r.status || 'Paid'),
            created: String(r.created || new Date().toISOString()),
          };
          map.set(rec.orderId || rec.id, rec);
        }
      }
    } catch {
      // keep memory items
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
    );
  }

  async function fetchAllStaffTransactionsFromServer(
    suToken: string | null,
    staffIdFilter?: string
  ): Promise<ServerStaffTransactionRecord[]> {
    const map = new Map<string, ServerStaffTransactionRecord>();
    for (const t of memoryStaffTransactions) {
      if (!staffIdFilter || t.staffId === staffIdFilter) {
        map.set(t.id, t);
      }
    }
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const safeId = staffIdFilter ? escapePbFilterString(staffIdFilter) : '';
      const filterParam = safeId ? `&filter=${encodeURIComponent(`staffId = "${safeId}"`)}` : '';
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/staff_transactions/records?perPage=300&sort=-created${filterParam}`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        for (const r of items) {
          const rec: ServerStaffTransactionRecord = {
            id: String(r.id),
            staffId: String(r.staffId || ''),
            staffCode: String(r.staffCode || ''),
            type: r.type === 'withdrawal' ? 'withdrawal' : r.type === 'reversal' ? 'reversal' : 'commission',
            title: String(r.title || ''),
            amount: Number(r.amount || 0),
            status: String(r.status || 'Successful'),
            reference: String(r.reference || ''),
            orderId: String(r.orderId || ''),
            created: String(r.created || new Date().toISOString()),
          };
          map.set(rec.id, rec);
        }
      }
    } catch {
      // keep memory items
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
    );
  }

  async function fetchAllStaffWithdrawalsFromServer(
    suToken: string | null,
    staffIdFilter?: string
  ): Promise<ServerStaffWithdrawalRecord[]> {
    const map = new Map<string, ServerStaffWithdrawalRecord>();
    for (const w of memoryStaffWithdrawals.values()) {
      if (!staffIdFilter || w.staffId === staffIdFilter) {
        map.set(w.id, w);
      }
    }
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const safeId = staffIdFilter ? escapePbFilterString(staffIdFilter) : '';
      const filterParam = safeId ? `&filter=${encodeURIComponent(`staffId = "${safeId}"`)}` : '';
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/staff_withdrawals/records?perPage=300&sort=-created${filterParam}`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        for (const r of items) {
          const st =
            r.status === 'Approved' ? 'Approved' : r.status === 'Rejected' ? 'Rejected' : 'Pending';
          const rec: ServerStaffWithdrawalRecord = {
            id: String(r.id),
            staffId: String(r.staffId || ''),
            staffCode: String(r.staffCode || ''),
            staffName: String(r.staffName || ''),
            staffRole: normalizeServerStaffRole(String(r.staffRole || '')),
            amount: Number(r.amount || 0),
            bankName: String(r.bankName || ''),
            accountNumber: String(r.accountNumber || ''),
            accountName: String(r.accountName || ''),
            status: st,
            reviewedBy: String(r.reviewedBy || ''),
            reviewNote: String(r.reviewNote || ''),
            created: String(r.created || new Date().toISOString()),
          };
          map.set(rec.id, rec);
        }
      }
    } catch {
      // keep memory items
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
    );
  }

  async function patchStaffRecordOnServer(
    staffId: string,
    patch: Record<string, any>,
    suToken: string | null
  ): Promise<void> {
    const mem = memoryStaffStore.get(staffId);
    if (mem) {
      memoryStaffStore.set(staffId, { ...mem, ...patch });
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/staff/records/${encodeURIComponent(staffId)}`,
        { method: 'PATCH', headers, body: JSON.stringify(patch) }
      );
    } catch {
      // non-fatal
    }
  }

  // Seed all 9 canonical Staff Roles (Super Admin / PB Admin only; uses admin-provided initial password)
  app.post('/api/staff/seed-9-roles', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      if (!(staffCaller?.role === 'super_admin' || isPbAdmin)) {
        res.status(staffCaller ? 403 : 401).json({
          message: 'Access Denied: Only Super Admin can initialize the 9 staff roles.',
        });
        return;
      }

      const initialPassword = String(req.body?.initialPassword || '').trim();
      if (initialPassword.length < 6) {
        res.status(400).json({
          message: 'Please provide an initial password (minimum 6 characters) for the new staff accounts.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) {
        await ensurePbStaffCollectionsOnServer(suToken);
        await ensurePbShopsReferralFields(suToken);
      }

      const [{ items: branches }, { items: existingStaff }] = await Promise.all([
        fetchAllBranchesFromServer(suToken),
        fetchAllStaffRecordsFromServer(suToken),
      ]);

      const defaultBranch = branches.find((b) => b.status === 'Active') || branches[0];
      const existingByCode = new Set(existingStaff.map((s) => s.staffCode.toUpperCase()));
      const existingByRole = new Set(existingStaff.map((s) => normalizeServerStaffRole(s.role)));
      const existingPhones = new Set(existingStaff.map((s) => normalizeServerPhone(s.phone)));

      const createdStaff: Array<ReturnType<typeof stripStaffSecret>> = [];
      for (let i = 0; i < NINE_STAFF_ROLE_TEMPLATES.length; i++) {
        const tpl = NINE_STAFF_ROLE_TEMPLATES[i];
        if (existingByCode.has(tpl.staffCode.toUpperCase()) || existingByRole.has(tpl.role)) {
          continue;
        }
        let candidatePhone = tpl.phone;
        let bump = 0;
        while (existingPhones.has(candidatePhone) && bump < 50) {
          bump++;
          candidatePhone = `0809${String(1000000 + i * 100 + bump).slice(-7)}`;
        }
        existingPhones.add(candidatePhone);
        existingByCode.add(tpl.staffCode.toUpperCase());
        existingByRole.add(tpl.role);

        const passwordHash = hashStaffPassword(initialPassword);
        const created = new Date().toISOString();
        let rec: ServerStaffRecord = {
          id: `stf_${crypto.randomBytes(6).toString('hex')}`,
          name: tpl.name,
          phone: candidatePhone,
          passwordHash,
          role: tpl.role,
          staffCode: tpl.staffCode,
          branchId: tpl.role === 'super_admin' ? '' : defaultBranch?.id || '',
          branchName:
            tpl.role === 'super_admin'
              ? 'Head Office (All Branches)'
              : defaultBranch?.branchName || 'Head Office',
          branchCode: tpl.role === 'super_admin' ? 'HQ' : defaultBranch?.branchCode || 'HQ',
          state: defaultBranch?.state || 'Nationwide',
          photo: '',
          status: 'Active',
          walletBalance: 0,
          totalCommissionEarned: 0,
          totalReferrals: 0,
          totalVendorsInvited: 0,
          created,
        };

        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          if (suToken) headers.Authorization = `Bearer ${suToken}`;
          const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff/records`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              name: rec.name,
              phone: rec.phone,
              passwordHash: rec.passwordHash,
              role: rec.role,
              staffCode: rec.staffCode,
              branchId: rec.branchId,
              branchName: rec.branchName,
              branchCode: rec.branchCode,
              state: rec.state,
              photo: '',
              status: 'Active',
              walletBalance: 0,
              totalCommissionEarned: 0,
              totalReferrals: 0,
              totalVendorsInvited: 0,
            }),
          });
          if (pbRes.ok) {
            const pbRec = (await pbRes.json()) as any;
            rec = { ...rec, id: String(pbRec.id || rec.id), created: String(pbRec.created || created) };
          } else {
            memoryStaffStore.set(rec.id, rec);
          }
        } catch {
          memoryStaffStore.set(rec.id, rec);
        }
        createdStaff.push(stripStaffSecret(rec));
      }

      if (createdStaff.length > 0) {
        await appendServerStaffLog(
          {
            staff: staffCaller?.staffId || 'ADMIN',
            staffName: staffCaller?.staffName || 'Super Admin',
            staffCode: staffCaller?.staffCode || 'ADMIN',
            role: staffCaller?.role || 'super_admin',
            action: 'Seeded 9 Staff Roles',
            details: `Created ${createdStaff.length} staff accounts: ${createdStaff.map((s) => s.staffCode).join(', ')}`,
          },
          suToken
        );
      }

      const refreshed = await fetchAllStaffRecordsFromServer(suToken);
      res.status(201).json({
        success: true,
        createdCount: createdStaff.length,
        created: createdStaff,
        items: refreshed.items.map(stripStaffSecret),
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to seed 9 staff roles.' });
    }
  });

  // Edit Staff details (Name, Phone, Role, State, Branch)
  app.patch('/api/staff/:id', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied: Insufficient permissions to edit staff.' });
        return;
      }

      const targetId = String(req.params.id || '').trim();
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const [{ items }, { items: branches }] = await Promise.all([
        fetchAllStaffRecordsFromServer(suToken),
        fetchAllBranchesFromServer(suToken),
      ]);
      const target = items.find((s) => s.id === targetId);
      if (!target) {
        res.status(404).json({ message: 'Staff record not found.' });
        return;
      }
      if (target.role === 'super_admin' && caller.role !== 'super_admin') {
        res.status(403).json({ message: 'Access Denied: Cannot edit a Super Admin.' });
        return;
      }

      const nextName =
        req.body?.name !== undefined ? String(req.body.name).trim() : target.name;
      const nextPhone =
        req.body?.phone !== undefined ? normalizeServerPhone(String(req.body.phone)) : target.phone;
      const nextRawRole =
        req.body?.role !== undefined ? String(req.body.role).trim().toLowerCase() : target.role;
      const nextRole = normalizeServerStaffRole(nextRawRole);
      const nextState =
        req.body?.state !== undefined ? String(req.body.state).trim() : target.state;

      if (!nextName || nextName.length < 2) {
        res.status(400).json({ message: 'Full Name is required.' });
        return;
      }
      if (!nextPhone || nextPhone.length < 10) {
        res.status(400).json({ message: 'Valid Phone Number (10+ digits) is required.' });
        return;
      }
      if (!VALID_STAFF_ROLES.has(nextRawRole) && !VALID_STAFF_ROLES.has(nextRole)) {
        res.status(400).json({ message: 'Invalid staff role.' });
        return;
      }
      if (nextRole === 'super_admin' && caller.role !== 'super_admin') {
        res.status(403).json({ message: 'Only Super Admin can assign the Super Admin role.' });
        return;
      }
      if (
        items.some((s) => s.id !== targetId && normalizeServerPhone(s.phone) === nextPhone)
      ) {
        res.status(409).json({ message: `Phone ${nextPhone} is already used by another staff member.` });
        return;
      }

      let nextBranchId = target.branchId;
      let nextBranchName = target.branchName;
      let nextBranchCode = target.branchCode;
      if (req.body?.branchId !== undefined) {
        const reqBranchId = String(req.body.branchId || '').trim();
        if (reqBranchId) {
          const br = branches.find((b) => b.id === reqBranchId);
          if (br) {
            nextBranchId = br.id;
            nextBranchName = br.branchName;
            nextBranchCode = br.branchCode;
          }
        }
      }

      const patch = {
        name: nextName,
        phone: nextPhone,
        role: nextRole,
        state: nextState || target.state,
        branchId: nextBranchId,
        branchName: nextBranchName,
        branchCode: nextBranchCode,
      };
      await patchStaffRecordOnServer(targetId, patch, suToken);

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Edited Staff',
          details: `Updated ${nextName} (${target.staffCode}) • Role: ${nextRole}`,
        },
        suToken
      );

      res.json({
        success: true,
        staff: stripStaffSecret({ ...target, ...patch }),
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to update staff member.' });
    }
  });

  // Reset Staff Password (Super Admin or Branch Manager)
  app.post('/api/staff/:id/reset-password', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Admin or Staff authentication required.' });
        return;
      }
      if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
        res.status(403).json({ message: 'Access Denied: Insufficient permissions to reset passwords.' });
        return;
      }

      const targetId = String(req.params.id || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      if (newPassword.length < 6) {
        res.status(400).json({ message: 'New password must be at least 6 characters.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const { items } = await fetchAllStaffRecordsFromServer(suToken);
      const target = items.find((s) => s.id === targetId);
      if (!target) {
        res.status(404).json({ message: 'Staff record not found.' });
        return;
      }
      if (target.role === 'super_admin' && caller.role !== 'super_admin') {
        res.status(403).json({ message: 'Access Denied: Cannot reset a Super Admin password.' });
        return;
      }

      const passwordHash = hashStaffPassword(newPassword);
      await patchStaffRecordOnServer(targetId, { passwordHash }, suToken);

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Reset Staff Password',
          details: `Reset password for ${target.name} (${target.staffCode})`,
        },
        suToken
      );

      res.json({ success: true, message: `Password updated for ${target.name} (${target.staffCode}).` });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to reset staff password.' });
    }
  });

  // Get Staff Referral Percentage Configuration (`admin_settings`)
  app.get('/api/admin-settings/staff-referral', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const config = await fetchStaffReferralConfigFromServer(suToken);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, config });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to load staff referral settings.' });
    }
  });

  // Update Staff Referral Percentage Configuration (Super Admin / PB Admin only)
  app.put('/api/admin-settings/staff-referral', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      if (!(staffCaller?.role === 'super_admin' || isPbAdmin)) {
        res.status(staffCaller ? 403 : 401).json({
          message: 'Access Denied: Only Super Admin can update Staff Referral Percentage settings.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const existing = await fetchStaffReferralConfigFromServer(suToken);

      const nextEnabled =
        typeof req.body?.staffReferralEnabled === 'boolean'
          ? req.body.staffReferralEnabled
          : existing.staffReferralEnabled;
      const rawPct = Number(
        req.body?.staffReferralPercent !== undefined
          ? req.body.staffReferralPercent
          : existing.staffReferralPercent
      );
      if (!Number.isFinite(rawPct) || rawPct < 0 || rawPct > 100) {
        res.status(400).json({ message: 'Staff Referral Percentage must be between 0% and 100%.' });
        return;
      }

      const nextPerRole: Record<string, number> = {};
      if (req.body?.perRolePercent && typeof req.body.perRolePercent === 'object') {
        for (const [roleKey, val] of Object.entries(req.body.perRolePercent)) {
          if (val === '' || val === null || val === undefined) continue;
          const n = Number(val);
          if (Number.isFinite(n) && n >= 0 && n <= 100) {
            nextPerRole[String(roleKey)] = Math.round(n * 100) / 100;
          }
        }
      }

      const actorName = staffCaller?.staffName || 'Super Admin';
      const pbPayload = {
        settingKey: 'staff_referral_config',
        staffReferralEnabled: nextEnabled,
        staffReferralState: nextEnabled ? 'enabled' : 'disabled',
        staffReferralPercent: Math.round(rawPct * 100) / 100,
        perRolePercentJson: JSON.stringify(nextPerRole),
        updatedBy: actorName,
      };

      let savedConfig: ServerStaffReferralConfig | null = null;
      if (suToken) {
        const pbHeaders = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        };
        if (existing.id && !existing.id.startsWith('mem_')) {
          const patchRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/admin_settings/records/${encodeURIComponent(existing.id)}`,
            { method: 'PATCH', headers: pbHeaders, body: JSON.stringify(pbPayload) }
          ).catch(() => null);
          if (patchRes?.ok) {
            savedConfig = normalizeStaffReferralConfigRow(await patchRes.json());
          }
        }
        if (!savedConfig) {
          const createRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/admin_settings/records`,
            { method: 'POST', headers: pbHeaders, body: JSON.stringify(pbPayload) }
          ).catch(() => null);
          if (createRes?.ok) {
            savedConfig = normalizeStaffReferralConfigRow(await createRes.json());
          }
        }
      }

      const finalConfig: ServerStaffReferralConfig = savedConfig ?? {
        ...existing,
        staffReferralEnabled: nextEnabled,
        staffReferralState: nextEnabled ? 'enabled' : 'disabled',
        staffReferralPercent: Math.round(rawPct * 100) / 100,
        perRolePercent: nextPerRole,
        updatedBy: actorName,
        updated: new Date().toISOString(),
      };
      memoryStaffReferralConfig = finalConfig;

      await appendServerStaffLog(
        {
          staff: staffCaller?.staffId || 'ADMIN',
          staffName: actorName,
          staffCode: staffCaller?.staffCode || 'ADMIN',
          role: staffCaller?.role || 'super_admin',
          action: 'Updated Staff Referral %',
          details: `Enabled: ${nextEnabled ? 'ON' : 'OFF'} | Global: ${finalConfig.staffReferralPercent}% | Per-role overrides: ${Object.keys(nextPerRole).length}`,
        },
        suToken
      );

      res.json({ success: true, config: finalConfig });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to save staff referral settings.' });
    }
  });

  // Automatic Staff Referral Commission Settlement (Called on Escrow Release; IDEMPOTENT by orderId)
  app.post('/api/staff-commissions/settle', async (req: Request, res: Response) => {
    try {
      const orderId = String(req.body?.orderId || '').trim();
      const orderRef = String(req.body?.orderRef || orderId.slice(-6).toUpperCase()).trim();
      const shopId = String(req.body?.shopId || '').trim();
      const shopNameInput = String(req.body?.shopName || '').trim();
      const orderAmount = Math.max(0, Number(req.body?.orderAmount || 0));
      const sellerFee = Math.max(0, Number(req.body?.sellerFee || 0));
      const hintStaffId = String(req.body?.referredByStaffId || '').trim();
      const hintStaffCode = String(req.body?.referredByStaffCode || '').trim().toUpperCase();

      if (!orderId) {
        res.status(400).json({ message: 'orderId is required.' });
        return;
      }
      if (sellerFee <= 0) {
        res.json({
          success: true,
          skipped: true,
          reason: 'No Naznet Seller Fee on this order.',
          staffCommission: 0,
          naznetProfit: 0,
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) await ensurePbStaffCollectionsOnServer(suToken);

      // Idempotency check: never pay commission twice for the same orderId
      const existingCommissions = await fetchAllStaffCommissionsFromServer(suToken);
      const already = existingCommissions.find((c) => c.orderId === orderId);
      if (already) {
        res.json({
          success: true,
          alreadyProcessed: true,
          commission: already,
          staffCommission: already.staffCommission,
          naznetProfit: already.naznetProfit,
        });
        return;
      }

      const config = await fetchStaffReferralConfigFromServer(suToken);
      if (!config.staffReferralEnabled) {
        res.json({
          success: true,
          skipped: true,
          reason: 'Staff Referral Commission is disabled by Admin.',
          staffCommission: 0,
          naznetProfit: sellerFee,
        });
        return;
      }

      // Resolve vendor shop record from PocketBase to verify referredByStaffId / referredByStaffCode
      let resolvedStaffId = hintStaffId;
      let resolvedStaffCode = hintStaffCode;
      let resolvedShopName = shopNameInput || 'Vendor Shop';

      if (shopId) {
        try {
          const headers: Record<string, string> = { Accept: 'application/json' };
          if (suToken) headers.Authorization = `Bearer ${suToken}`;
          const shopRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/shops/records/${encodeURIComponent(shopId)}`,
            { method: 'GET', headers }
          );
          if (shopRes.ok) {
            const shopRec = (await shopRes.json()) as any;
            resolvedShopName = String(shopRec.name || resolvedShopName);
            resolvedStaffId =
              String(
                shopRec.referredByStaffId ||
                  shopRec.referredBy ||
                  shopRec.referred_by ||
                  resolvedStaffId ||
                  ''
              ).trim();
            resolvedStaffCode = String(
              shopRec.referredByStaffCode || shopRec.referredByCode || resolvedStaffCode || ''
            )
              .trim()
              .toUpperCase();
          }
        } catch {
          // use payload hints if shop fetch fails
        }
      }

      if (!resolvedStaffId && !resolvedStaffCode) {
        res.json({
          success: true,
          skipped: true,
          reason: 'Vendor has no Staff Referral Code — full Naznet fee retained by Naznet.',
          staffCommission: 0,
          naznetProfit: sellerFee,
        });
        return;
      }

      const { items: allStaff } = await fetchAllStaffRecordsFromServer(suToken);
      const staff = allStaff.find(
        (s) =>
          (resolvedStaffId && (s.id === resolvedStaffId || s.staffCode.toUpperCase() === resolvedStaffId.toUpperCase())) ||
          (resolvedStaffCode && s.staffCode.toUpperCase() === resolvedStaffCode)
      );

      if (!staff || staff.status !== 'Active') {
        res.json({
          success: true,
          skipped: true,
          reason: 'Referring staff member not found or inactive — full fee retained by Naznet.',
          staffCommission: 0,
          naznetProfit: sellerFee,
        });
        return;
      }

      const normRole = normalizeServerStaffRole(staff.role);
      const roleOverride =
        typeof config.perRolePercent?.[normRole] === 'number'
          ? config.perRolePercent[normRole]
          : typeof config.perRolePercent?.others === 'number'
          ? config.perRolePercent.others
          : null;
      const pct = roleOverride !== null ? roleOverride : config.staffReferralPercent;

      const staffCommission = Math.round(((sellerFee * pct) / 100) * 100) / 100;
      const naznetProfit = Math.round((sellerFee - staffCommission) * 100) / 100;
      const nowIso = new Date().toISOString();

      let savedComm: ServerStaffCommissionRecord = {
        id: `scom_${crypto.randomBytes(6).toString('hex')}`,
        orderId,
        orderRef,
        staffId: staff.id,
        staffCode: staff.staffCode,
        staffName: staff.name,
        staffRole: normRole,
        shopId,
        shopName: resolvedShopName,
        orderAmount,
        naznetFee: sellerFee,
        commissionPercent: pct,
        staffCommission,
        naznetProfit,
        status: 'Paid',
        created: nowIso,
      };

      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (suToken) pbHeaders.Authorization = `Bearer ${suToken}`;

      try {
        const commRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff_commissions/records`, {
          method: 'POST',
          headers: pbHeaders,
          body: JSON.stringify({
            orderId: savedComm.orderId,
            orderRef: savedComm.orderRef,
            staffId: savedComm.staffId,
            staffCode: savedComm.staffCode,
            staffName: savedComm.staffName,
            staffRole: savedComm.staffRole,
            shopId: savedComm.shopId,
            shopName: savedComm.shopName,
            orderAmount: savedComm.orderAmount,
            naznetFee: savedComm.naznetFee,
            commissionPercent: savedComm.commissionPercent,
            staffCommission: savedComm.staffCommission,
            naznetProfit: savedComm.naznetProfit,
            status: 'Paid',
          }),
        });
        if (commRes.ok) {
          const createdPb = (await commRes.json()) as any;
          savedComm = { ...savedComm, id: String(createdPb.id || savedComm.id), created: String(createdPb.created || nowIso) };
        }
      } catch {
        // non-fatal, keep in memory
      }
      memoryStaffCommissions.set(savedComm.orderId || savedComm.id, savedComm);

      // Update Staff Wallet + Stats
      const distinctShops = new Set(
        existingCommissions.filter((c) => c.staffId === staff.id && c.shopId).map((c) => c.shopId)
      );
      if (shopId) distinctShops.add(shopId);

      const nextWallet = Math.round((Number(staff.walletBalance || 0) + staffCommission) * 100) / 100;
      const nextTotalEarned =
        Math.round((Number(staff.totalCommissionEarned || 0) + staffCommission) * 100) / 100;
      const nextTotalReferrals = Number(staff.totalReferrals || 0) + 1;
      const nextVendorsInvited = Math.max(Number(staff.totalVendorsInvited || 0), distinctShops.size);

      await patchStaffRecordOnServer(
        staff.id,
        {
          walletBalance: nextWallet,
          totalCommissionEarned: nextTotalEarned,
          totalReferrals: nextTotalReferrals,
          totalVendorsInvited: nextVendorsInvited,
        },
        suToken
      );

      // Create Staff Transaction: "Referral Commission - Order #... from <ShopName>"
      const staffTxTitle = `Referral Commission - Order #${orderRef} from ${resolvedShopName}`;
      let savedStaffTx: ServerStaffTransactionRecord = {
        id: `stx_${crypto.randomBytes(6).toString('hex')}`,
        staffId: staff.id,
        staffCode: staff.staffCode,
        type: 'commission',
        title: staffTxTitle,
        amount: staffCommission,
        status: 'Successful',
        reference: `STF-COM-${orderRef}`,
        orderId,
        created: nowIso,
      };
      try {
        const stxRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff_transactions/records`, {
          method: 'POST',
          headers: pbHeaders,
          body: JSON.stringify({
            staffId: savedStaffTx.staffId,
            staffCode: savedStaffTx.staffCode,
            type: 'commission',
            title: savedStaffTx.title,
            amount: savedStaffTx.amount,
            status: 'Successful',
            reference: savedStaffTx.reference,
            orderId: savedStaffTx.orderId,
          }),
        });
        if (stxRes.ok) {
          const createdTx = (await stxRes.json()) as any;
          savedStaffTx = { ...savedStaffTx, id: String(createdTx.id || savedStaffTx.id) };
        }
      } catch {
        // memory fallback
      }
      memoryStaffTransactions.unshift(savedStaffTx);

      // Create Admin Transaction: "Naznet Fee after Staff Commission"
      try {
        await fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions/records`, {
          method: 'POST',
          headers: pbHeaders,
          body: JSON.stringify({
            type: 'admin_fee_net',
            service: 'Naznet Fee after Staff Commission',
            details: `Naznet Net Fee +₦${naznetProfit.toLocaleString()} (Seller Fee ₦${sellerFee.toLocaleString()} minus ${pct}% Staff Commission ₦${staffCommission.toLocaleString()} to ${staff.name} ${staff.staffCode}) • Order #${orderRef} (${resolvedShopName})`,
            amount: naznetProfit,
            status: 'Successful',
            reference: `NZN-NET-${orderRef}`,
            order_id: orderId,
          }),
        });
      } catch {
        // non-fatal
      }

      res.json({
        success: true,
        alreadyProcessed: false,
        commission: savedComm,
        staffWalletBalance: nextWallet,
        staffCommission,
        naznetProfit,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to settle staff referral commission.' });
    }
  });

  // Authenticated Staff: My Wallet, Referral Earnings, Vendors I Invited, Referral History & Withdrawals
  app.get('/api/staff/me/wallet', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Staff authentication required.' });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const [{ items: allStaff }, config, allCommissions, myTxs, myWithdrawals] = await Promise.all([
        fetchAllStaffRecordsFromServer(suToken),
        fetchStaffReferralConfigFromServer(suToken),
        fetchAllStaffCommissionsFromServer(suToken),
        fetchAllStaffTransactionsFromServer(suToken, caller.staffId),
        fetchAllStaffWithdrawalsFromServer(suToken, caller.staffId),
      ]);

      const me = allStaff.find((s) => s.id === caller.staffId);
      const myCommissions = allCommissions.filter(
        (c) =>
          c.staffId === caller.staffId ||
          (caller.staffCode && c.staffCode.toUpperCase() === caller.staffCode.toUpperCase())
      );

      // Fetch shops invited by this staff member from PocketBase
      let invitedShops: any[] = [];
      try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        const shopsRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/shops/records?perPage=300&sort=-created`,
          { method: 'GET', headers }
        );
        if (shopsRes.ok) {
          const data = (await shopsRes.json()) as any;
          const allShops = Array.isArray(data?.items) ? data.items : [];
          const myCodeUp = caller.staffCode.toUpperCase();
          invitedShops = allShops.filter((sh: any) => {
            const refId = String(sh.referredByStaffId || sh.referredBy || sh.referred_by || '').trim();
            const refCode = String(sh.referredByStaffCode || sh.referredByCode || '').trim().toUpperCase();
            return (
              refId === caller.staffId ||
              (myCodeUp && (refCode === myCodeUp || refId.toUpperCase() === myCodeUp))
            );
          });
        }
      } catch {
        invitedShops = [];
      }

      const vendorMap = new Map<
        string,
        {
          shopId: string;
          shopName: string;
          status: string;
          totalSales: number;
          totalOrders: number;
          totalCommission: number;
          created: string;
        }
      >();

      for (const sh of invitedShops) {
        const sid = String(sh.id);
        vendorMap.set(sid, {
          shopId: sid,
          shopName: String(sh.name || 'Vendor Shop'),
          status: String(sh.status || 'Active'),
          totalSales: 0,
          totalOrders: 0,
          totalCommission: 0,
          created: String(sh.created || ''),
        });
      }
      for (const c of myCommissions) {
        const key = c.shopId || c.shopName || 'unknown';
        const prev = vendorMap.get(key) || {
          shopId: c.shopId || key,
          shopName: c.shopName || 'Vendor Shop',
          status: 'Active',
          totalSales: 0,
          totalOrders: 0,
          totalCommission: 0,
          created: c.created,
        };
        prev.totalSales = Math.round((prev.totalSales + Number(c.orderAmount || 0)) * 100) / 100;
        prev.totalOrders += 1;
        prev.totalCommission =
          Math.round((prev.totalCommission + Number(c.staffCommission || 0)) * 100) / 100;
        vendorMap.set(key, prev);
      }

      const normRole = normalizeServerStaffRole(caller.role);
      const effectivePercent =
        typeof config.perRolePercent?.[normRole] === 'number'
          ? config.perRolePercent[normRole]
          : typeof config.perRolePercent?.others === 'number'
          ? config.perRolePercent.others
          : config.staffReferralPercent;

      const computedTotalCommission =
        Math.round(myCommissions.reduce((acc, c) => acc + Number(c.staffCommission || 0), 0) * 100) /
        100;
      const pendingWithdrawTotal = myWithdrawals
        .filter((w) => w.status === 'Pending' || w.status === 'Approved')
        .reduce((acc, w) => acc + Number(w.amount || 0), 0);
      const liveWalletBalance =
        me && Number(me.walletBalance || 0) > 0
          ? Number(me.walletBalance)
          : Math.max(0, Math.round((computedTotalCommission - pendingWithdrawTotal) * 100) / 100);

      res.json({
        success: true,
        walletBalance: liveWalletBalance,
        totalCommissionEarned: Math.max(Number(me?.totalCommissionEarned || 0), computedTotalCommission),
        totalReferrals: Math.max(Number(me?.totalReferrals || 0), myCommissions.length),
        totalVendorsInvited: vendorMap.size,
        effectivePercent,
        referralEnabled: config.staffReferralEnabled,
        vendorsInvited: Array.from(vendorMap.values()),
        commissions: myCommissions,
        transactions: myTxs,
        withdrawals: myWithdrawals,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to load staff wallet summary.' });
    }
  });

  // Authenticated Staff: Submit Withdrawal Request (sends to Finance for approval)
  app.post('/api/staff/withdrawals', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      if (!caller) {
        res.status(401).json({ message: 'Staff authentication required.' });
        return;
      }

      const amount = Math.round(Number(req.body?.amount || 0) * 100) / 100;
      const bankName = String(req.body?.bankName || '').trim();
      const accountNumber = String(req.body?.accountNumber || '').replace(/\D/g, '').trim();
      const accountName = String(req.body?.accountName || '').trim();

      if (!Number.isFinite(amount) || amount < 100) {
        res.status(400).json({ message: 'Minimum staff withdrawal amount is ₦100.' });
        return;
      }
      if (!bankName || accountNumber.length < 10 || !accountName) {
        res.status(400).json({
          message: 'Please provide Bank Name, valid 10-digit Account Number, and Account Name.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) await ensurePbStaffCollectionsOnServer(suToken);
      const { items: allStaff } = await fetchAllStaffRecordsFromServer(suToken);
      const me = allStaff.find((s) => s.id === caller.staffId);
      if (!me) {
        res.status(404).json({ message: 'Staff account not found.' });
        return;
      }

      const currentBal = Number(me.walletBalance || 0);
      if (amount > currentBal) {
        res.status(400).json({
          message: `Insufficient Staff Wallet balance. Available: ₦${currentBal.toLocaleString()}.`,
        });
        return;
      }

      const nextBal = Math.round((currentBal - amount) * 100) / 100;
      await patchStaffRecordOnServer(me.id, { walletBalance: nextBal }, suToken);

      const nowIso = new Date().toISOString();
      let savedW: ServerStaffWithdrawalRecord = {
        id: `swd_${crypto.randomBytes(6).toString('hex')}`,
        staffId: me.id,
        staffCode: me.staffCode,
        staffName: me.name,
        staffRole: normalizeServerStaffRole(me.role),
        amount,
        bankName,
        accountNumber,
        accountName,
        status: 'Pending',
        reviewedBy: '',
        reviewNote: '',
        created: nowIso,
      };

      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (suToken) pbHeaders.Authorization = `Bearer ${suToken}`;

      try {
        const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff_withdrawals/records`, {
          method: 'POST',
          headers: pbHeaders,
          body: JSON.stringify({
            staffId: savedW.staffId,
            staffCode: savedW.staffCode,
            staffName: savedW.staffName,
            staffRole: savedW.staffRole,
            amount: savedW.amount,
            bankName: savedW.bankName,
            accountNumber: savedW.accountNumber,
            accountName: savedW.accountName,
            status: 'Pending',
            reviewedBy: '',
            reviewNote: '',
          }),
        });
        if (pbRes.ok) {
          const rec = (await pbRes.json()) as any;
          savedW = { ...savedW, id: String(rec.id || savedW.id), created: String(rec.created || nowIso) };
        }
      } catch {
        // memory fallback
      }
      memoryStaffWithdrawals.set(savedW.id, savedW);

      const txRec: ServerStaffTransactionRecord = {
        id: `stx_${crypto.randomBytes(6).toString('hex')}`,
        staffId: me.id,
        staffCode: me.staffCode,
        type: 'withdrawal',
        title: `Withdrawal Request to ${bankName} (${accountNumber})`,
        amount: -amount,
        status: 'Pending',
        reference: `SWD-${savedW.id.slice(-6).toUpperCase()}`,
        orderId: savedW.id,
        created: nowIso,
      };
      try {
        await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff_transactions/records`, {
          method: 'POST',
          headers: pbHeaders,
          body: JSON.stringify({
            staffId: txRec.staffId,
            staffCode: txRec.staffCode,
            type: txRec.type,
            title: txRec.title,
            amount: txRec.amount,
            status: txRec.status,
            reference: txRec.reference,
            orderId: txRec.orderId,
          }),
        });
      } catch {
        // non-fatal
      }
      memoryStaffTransactions.unshift(txRec);

      res.status(201).json({
        success: true,
        withdrawal: savedW,
        walletBalance: nextBal,
        message: 'Withdrawal request submitted and sent to Finance for approval.',
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to submit withdrawal request.' });
    }
  });

  // List Staff Withdrawals (Finance & Super Admin see all; other staff see own)
  app.get('/api/staff/withdrawals', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      const isPbAdmin = caller ? false : await verifyCallerIsPocketBaseAdmin(req);
      if (!caller && !isPbAdmin) {
        res.status(401).json({ message: 'Authentication required.' });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const seeAll =
        isPbAdmin || ['super_admin', 'finance_officer', 'branch_manager'].includes(caller!.role);
      const items = await fetchAllStaffWithdrawalsFromServer(
        suToken,
        seeAll ? undefined : caller!.staffId
      );
      res.json({ success: true, items });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to load staff withdrawals.' });
    }
  });

  // Approve / Reject Staff Withdrawal (Finance Officer or Super Admin only)
  app.patch('/api/staff/withdrawals/:id', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      const isPbAdmin = caller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const canReview =
        isPbAdmin || (Boolean(caller) && ['super_admin', 'finance_officer'].includes(caller!.role));
      if (!canReview) {
        res.status(caller ? 403 : 401).json({
          message: 'Access Denied: Only Finance Officer or Super Admin can approve or reject staff withdrawals.',
        });
        return;
      }

      const wId = String(req.params.id || '').trim();
      const decision = String(req.body?.decision || '').trim();
      const reviewNote = String(req.body?.reviewNote || '').trim().slice(0, 280);
      if (decision !== 'Approved' && decision !== 'Rejected') {
        res.status(400).json({ message: 'decision must be Approved or Rejected.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const allW = await fetchAllStaffWithdrawalsFromServer(suToken);
      const target = allW.find((w) => w.id === wId);
      if (!target) {
        res.status(404).json({ message: 'Withdrawal request not found.' });
        return;
      }
      if (target.status !== 'Pending') {
        res.status(409).json({ message: `Withdrawal is already ${target.status}.` });
        return;
      }

      const reviewer = caller?.staffName || 'Super Admin';
      const updatedW: ServerStaffWithdrawalRecord = {
        ...target,
        status: decision,
        reviewedBy: reviewer,
        reviewNote,
      };

      memoryStaffWithdrawals.set(wId, updatedW);

      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (suToken) pbHeaders.Authorization = `Bearer ${suToken}`;

      try {
        await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/staff_withdrawals/records/${encodeURIComponent(wId)}`,
          {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({ status: decision, reviewedBy: reviewer, reviewNote }),
          }
        );
      } catch {
        // non-fatal
      }

      // If Rejected, refund staff wallet balance automatically
      if (decision === 'Rejected') {
        const { items: allStaff } = await fetchAllStaffRecordsFromServer(suToken);
        const st = allStaff.find((s) => s.id === target.staffId);
        if (st) {
          const restored = Math.round((Number(st.walletBalance || 0) + Number(target.amount || 0)) * 100) / 100;
          await patchStaffRecordOnServer(st.id, { walletBalance: restored }, suToken);
        }
        const revTx: ServerStaffTransactionRecord = {
          id: `stx_${crypto.randomBytes(6).toString('hex')}`,
          staffId: target.staffId,
          staffCode: target.staffCode,
          type: 'reversal',
          title: `Withdrawal Rejected & Refunded${reviewNote ? ` — ${reviewNote}` : ''}`,
          amount: target.amount,
          status: 'Successful',
          reference: `SWD-REV-${wId.slice(-6).toUpperCase()}`,
          orderId: wId,
          created: new Date().toISOString(),
        };
        memoryStaffTransactions.unshift(revTx);
        try {
          await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff_transactions/records`, {
            method: 'POST',
            headers: pbHeaders,
            body: JSON.stringify({
              staffId: revTx.staffId,
              staffCode: revTx.staffCode,
              type: revTx.type,
              title: revTx.title,
              amount: revTx.amount,
              status: revTx.status,
              reference: revTx.reference,
              orderId: revTx.orderId,
            }),
          });
        } catch {
          // non-fatal
        }
      }

      await appendServerStaffLog(
        {
          staff: caller?.staffId || 'ADMIN',
          staffName: reviewer,
          staffCode: caller?.staffCode || 'ADMIN',
          role: caller?.role || 'super_admin',
          action: decision === 'Approved' ? 'Approved Staff Withdrawal' : 'Rejected Staff Withdrawal',
          details: `${decision} ₦${target.amount.toLocaleString()} for ${target.staffName} (${target.staffCode}) to ${target.bankName} ${target.accountNumber}${reviewNote ? ` • Note: ${reviewNote}` : ''}`,
        },
        suToken
      );

      res.json({ success: true, withdrawal: updatedW });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to process staff withdrawal.' });
    }
  });

  // Admin / Finance Report: Staff Commission Payouts + Per-Staff Referral Stats
  app.get('/api/staff/commissions/report', async (req: Request, res: Response) => {
    try {
      const caller = await resolveStaffCaller(req);
      const isPbAdmin = caller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        (Boolean(caller) &&
          ['super_admin', 'finance_officer', 'branch_manager', 'admin_manager'].includes(caller!.role));
      if (!allowed) {
        res.status(caller ? 403 : 401).json({
          message: 'Access Denied: Only Admin, Branch Manager, or Finance can view Staff Commission Payouts.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const [commissions, { items: staffList }, withdrawals] = await Promise.all([
        fetchAllStaffCommissionsFromServer(suToken),
        fetchAllStaffRecordsFromServer(suToken),
        fetchAllStaffWithdrawalsFromServer(suToken),
      ]);

      // Count invited shops directly from shops collection as well
      const invitedShopsCountByStaff = new Map<string, Set<string>>();
      try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (suToken) headers.Authorization = `Bearer ${suToken}`;
        const shopsRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/shops/records?perPage=500`,
          { method: 'GET', headers }
        );
        if (shopsRes.ok) {
          const data = (await shopsRes.json()) as any;
          const allShops = Array.isArray(data?.items) ? data.items : [];
          for (const sh of allShops) {
            const refId = String(sh.referredByStaffId || sh.referredBy || sh.referred_by || '').trim();
            const refCode = String(sh.referredByStaffCode || sh.referredByCode || '').trim().toUpperCase();
            if (!refId && !refCode) continue;
            const matched = staffList.find(
              (s) =>
                (refId && (s.id === refId || s.staffCode.toUpperCase() === refId.toUpperCase())) ||
                (refCode && s.staffCode.toUpperCase() === refCode)
            );
            if (matched) {
              if (!invitedShopsCountByStaff.has(matched.id)) {
                invitedShopsCountByStaff.set(matched.id, new Set());
              }
              invitedShopsCountByStaff.get(matched.id)!.add(String(sh.id));
            }
          }
        }
      } catch {
        // non-fatal
      }

      const perStaffStats: Record<
        string,
        {
          staffId: string;
          staffCode: string;
          staffName: string;
          staffRole: string;
          vendorsInvited: number;
          totalCommissionPaid: number;
          totalReferredSales: number;
          totalOrders: number;
          walletBalance: number;
        }
      > = {};

      for (const s of staffList) {
        perStaffStats[s.id] = {
          staffId: s.id,
          staffCode: s.staffCode,
          staffName: s.name,
          staffRole: normalizeServerStaffRole(s.role),
          vendorsInvited: Math.max(
            Number(s.totalVendorsInvited || 0),
            invitedShopsCountByStaff.get(s.id)?.size || 0
          ),
          totalCommissionPaid: Number(s.totalCommissionEarned || 0),
          totalReferredSales: 0,
          totalOrders: 0,
          walletBalance: Number(s.walletBalance || 0),
        };
      }

      let totalNaznetFees = 0;
      let totalStaffCommissions = 0;
      let totalNetNaznetProfit = 0;
      let totalReferredSales = 0;

      for (const c of commissions) {
        totalNaznetFees += Number(c.naznetFee || 0);
        totalStaffCommissions += Number(c.staffCommission || 0);
        totalNetNaznetProfit += Number(c.naznetProfit || 0);
        totalReferredSales += Number(c.orderAmount || 0);

        const bucket = perStaffStats[c.staffId];
        if (bucket) {
          bucket.totalOrders += 1;
          bucket.totalReferredSales =
            Math.round((bucket.totalReferredSales + Number(c.orderAmount || 0)) * 100) / 100;
          if (c.shopId) {
            if (!invitedShopsCountByStaff.has(c.staffId)) {
              invitedShopsCountByStaff.set(c.staffId, new Set());
            }
            invitedShopsCountByStaff.get(c.staffId)!.add(c.shopId);
            bucket.vendorsInvited = Math.max(
              bucket.vendorsInvited,
              invitedShopsCountByStaff.get(c.staffId)!.size
            );
          }
        }
      }

      res.json({
        success: true,
        summary: {
          totalNaznetFees: Math.round(totalNaznetFees * 100) / 100,
          totalStaffCommissions: Math.round(totalStaffCommissions * 100) / 100,
          totalNetNaznetProfit: Math.round(totalNetNaznetProfit * 100) / 100,
          totalReferredSales: Math.round(totalReferredSales * 100) / 100,
          totalCommissionCount: commissions.length,
          pendingWithdrawalsCount: withdrawals.filter((w) => w.status === 'Pending').length,
        },
        commissions,
        withdrawals,
        perStaffStats,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to generate staff commissions report.' });
    }
  });

  // Helper: ensure refund idempotency fields exist on PocketBase orders & transactions
  async function ensurePbRefundSchemaFields(suToken: string): Promise<void> {
    if (!suToken) return;
    const targets: Array<{
      col: string;
      fields: Array<{ name: string; type: string; required: boolean }>;
    }> = [
      {
        col: 'orders',
        fields: [
          { name: 'refundProcessed', type: 'bool', required: false },
          { name: 'refund_processed', type: 'bool', required: false },
          { name: 'escrow_status', type: 'text', required: false },
        ],
      },
      {
        col: 'transactions',
        fields: [
          { name: 'idempotency_key', type: 'text', required: false },
          { name: 'order_id', type: 'text', required: false },
        ],
      },
    ];

    for (const target of targets) {
      try {
        const probe = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${target.col}`, {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        });
        if (!probe.ok) continue;
        const col = (await probe.json()) as any;
        const existingFields: any[] = Array.isArray(col?.fields)
          ? col.fields
          : Array.isArray(col?.schema)
          ? col.schema
          : [];
        const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
        const missing = target.fields.filter((f) => !existingNames.has(f.name));
        if (missing.length > 0 && existingFields.length > 0) {
          const fieldKey = Array.isArray(col?.fields) ? 'fields' : 'schema';
          await fetch(`${POCKETBASE_UPSTREAM}/api/collections/${col.id || target.col}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify({ [fieldKey]: [...existingFields, ...missing] }),
          });
        }
      } catch {
        // non-fatal
      }
    }
  }

  async function fetchAllPbCollectionRecords(
    collectionName: string,
    suToken: string,
    sort?: string
  ): Promise<any[]> {
    const all: any[] = [];
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const sortQuery = sort ? `&sort=${encodeURIComponent(sort)}` : '';
    for (let page = 1; page <= 50; page++) {
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/${collectionName}/records?page=${page}&perPage=500${sortQuery}`,
        { method: 'GET', headers }
      );
      if (!pbRes.ok) break;
      const data = (await pbRes.json()) as any;
      const items = Array.isArray(data?.items) ? data.items : [];
      all.push(...items);
      const totalPages = Number(data?.totalPages || 1);
      if (page >= totalPages || items.length < 500) break;
    }
    return all;
  }

  function normalizeServerRefundRefToken(val: unknown): string {
    return String(val || '')
      .trim()
      .toUpperCase()
      .replace(/^REFUND-(SELLER-)?/, '')
      .replace(/^CANCEL-(SELLER-)?/, '')
      .replace(/^INV-/, '');
  }

  function extractServerOrderRefTokens(row: any): string[] {
    const out: string[] = [];
    const push = (v: unknown) => {
      const tk = normalizeServerRefundRefToken(v);
      if (tk && tk.length >= 4) out.push(tk);
    };
    push(row?.idempotency_key);
    push(row?.reference);
    push(row?.order_id);
    const combinedText = `${String(row?.details || '')} ${String(row?.description || '')}`;
    const matches = combinedText.match(/(?:INV|ORD|MKT|NZ)-[A-Z0-9-]+/gi) || [];
    for (const m of matches) push(m);
    return Array.from(new Set(out));
  }

  function isServerSellerCancelRow(row: any): boolean {
    const txType = String(row?.type || '').trim().toLowerCase();
    const refUpper = String(row?.reference || '').trim().toUpperCase();
    return (
      txType === 'seller_escrow_refund' ||
      txType === 'order_cancelled' ||
      txType === 'order cancelled by you' ||
      refUpper.startsWith('REFUND-SELLER-') ||
      refUpper.startsWith('CANCEL-SELLER-')
    );
  }

  function computeServerWalletBalanceFromTransactions(
    txs: any[],
    dbWalletBal?: number | null
  ): number {
    const hasDbWallet =
      dbWalletBal !== undefined &&
      dbWalletBal !== null &&
      Number.isFinite(Number(dbWalletBal));
    const safeDbWallet = hasDbWallet ? Math.max(0, Number(dbWalletBal)) : 0;
    if (!Array.isArray(txs) || txs.length === 0) return safeDbWallet;

    const isBuyerPositiveRefund = (row: any): boolean => {
      if (isServerSellerCancelRow(row)) return false;
      const statusLower = String(row?.status || '').trim().toLowerCase();
      if (
        ['failed', 'cancelled', 'canceled', 'rolled_back', 'rejected', 'void'].includes(
          statusLower
        )
      ) {
        return false;
      }
      const txType = String(row?.type || '').trim().toLowerCase();
      const service = String(row?.service || '').trim().toLowerCase();
      const refUpper = String(row?.reference || '').trim().toUpperCase();
      const amt = Number(row?.amount || 0);
      return (
        Number.isFinite(amt) &&
        amt > 0 &&
        (txType === 'escrow_refund' ||
          txType === 'refund' ||
          txType.includes('escrow refund') ||
          service.startsWith('escrow refund') ||
          refUpper.startsWith('REFUND-'))
      );
    };

    const countedRefundIndices = new Set<number>();
    const refundedTokens = new Set<string>();
    const refundAmountPool = new Map<number, number>();

    for (let idx = 0; idx < txs.length; idx++) {
      const t = txs[idx];
      if (!isBuyerPositiveRefund(t)) continue;
      const amt = Math.abs(Number(t.amount || 0));
      const tokens = extractServerOrderRefTokens(t);
      const alreadyCounted = tokens.length > 0 && tokens.some((tk) => refundedTokens.has(tk));
      if (alreadyCounted) continue;
      countedRefundIndices.add(idx);
      tokens.forEach((tk) => refundedTokens.add(tk));
      const roundedAmt = Math.round(amt);
      refundAmountPool.set(roundedAmt, (refundAmountPool.get(roundedAmt) || 0) + 1);
    }

    let totalCredits = 0;
    let totalDebits = 0;

    for (let idx = 0; idx < txs.length; idx++) {
      const t = txs[idx];
      if (isServerSellerCancelRow(t)) continue;

      const statusLower = String(t.status || '').trim().toLowerCase();
      const txType = String(t.type || '').trim().toLowerCase();
      const txWallet = String(t?.wallet || t?.metadata?.wallet || '').trim().toLowerCase();
      const metaSource = String(t?.metadata?.source || '').trim().toLowerCase();
      const service = String(t.service || '').trim().toLowerCase();
      const details = String(t.details || '').trim().toLowerCase();
      const refUpper = String(t.reference || '').trim().toUpperCase();
      const amt = Number(t.amount || 0);
      if (!Number.isFinite(amt) || amt === 0) continue;

      // Strictly scope to VTU wallet: ignore transactions explicitly tagged for another wallet
      if (txWallet === 'easybuy' || txWallet === 'bonus' || txWallet === 'commission') {
        continue;
      }

      const isAnyRefundLike =
        txType === 'escrow_refund' ||
        txType === 'refund' ||
        txType.includes('escrow refund') ||
        service.startsWith('escrow refund') ||
        refUpper.startsWith('REFUND-');

      if (isAnyRefundLike) {
        if (countedRefundIndices.has(idx)) {
          totalCredits += Math.abs(amt);
        }
        continue;
      }

      if (
        statusLower === 'cancelled' ||
        statusLower === 'canceled' ||
        statusLower === 'escrow refunded'
      ) {
        if (txType === 'deposit' || txType === 'wallet_funding' || txType === 'shop_withdraw_credit' || txType === 'credit') {
          continue;
        }
        const tokens = extractServerOrderRefTokens(t);
        const roundedAmt = Math.round(Math.abs(amt));
        const matchedByToken = tokens.some((tk) => refundedTokens.has(tk));
        const poolCount = refundAmountPool.get(roundedAmt) || 0;
        if (matchedByToken || poolCount > 0) {
          if (poolCount > 0) refundAmountPool.set(roundedAmt, poolCount - 1);
          totalDebits += Math.abs(amt);
        }
        continue;
      }

      if (['failed', 'rolled_back', 'rejected', 'void'].includes(statusLower)) {
        continue;
      }

      const explicitDir = String(t?.direction || '').trim().toUpperCase();
      const metaSwapDir = String(t?.metadata?.swap_direction || t?.metadata?.direction || '').trim().toLowerCase();

      if (
        txType === 'deposit' ||
        txType === 'wallet_funding' ||
        txType === 'shop_withdraw_credit' ||
        txType === 'credit' ||
        txType === 'transfer_in' ||
        txType === 'wallet_swap_in'
      ) {
        totalCredits += Math.abs(amt);
        continue;
      }

      if (txType === 'wallet_swap') {
        const isCreditSwap =
          explicitDir === 'CREDIT' ||
          metaSwapDir === 'easybuy_to_vtu' ||
          (explicitDir === '' && /easybuy\s*(?:→|->|to)\s*vtu/.test(`${service} ${details}`));
        if (isCreditSwap) totalCredits += Math.abs(amt);
        else totalDebits += Math.abs(amt);
        continue;
      }

      if (txType === 'referral_signup') continue;
      if (txType === 'referral_bonus') {
        if (service.includes('transfer')) totalCredits += Math.abs(amt);
        continue;
      }

      if (txType === 'naznet p2p' || txType === 'p2p_transfer') {
        const isCredit =
          explicitDir === 'CREDIT' ||
          (amt > 0 &&
            (service.includes('received') ||
              service.includes('credit') ||
              details.startsWith('received')));
        if (isCredit) totalCredits += Math.abs(amt);
        else totalDebits += Math.abs(amt);
        continue;
      }

      if (txType === 'adjustment') {
        const isCreditAdj = explicitDir === 'CREDIT' || (explicitDir === '' && amt > 0);
        if (isCreditAdj) totalCredits += Math.abs(amt);
        else totalDebits += Math.abs(amt);
        continue;
      }

      if (txType === 'easybuy_payment') {
        // EasyBuy auto-deducts taken from the dedicated EasyBuy wallet MUST NOT debit VTU.
        // Only legacy Dec 2026 EasyBuy payments that were actually deducted from VTU
        // (no EasyBuy-wallet tag or source) count as VTU debits, so reclassification from
        // 'sale' -> 'EASYBUY_PAYMENT' NEVER shifts any balance!
        const paidFromEasyBuyWallet =
          txWallet === 'easybuy' ||
          [
            'scheduled_check',
            'monnify_webhook',
            'swap_in',
            'admin_credit',
            'easybuy_wallet',
            'easybuy_auto_deduct',
            'manual_easybuy',
          ].includes(metaSource);
        if (!paidFromEasyBuyWallet) {
          totalDebits += Math.abs(amt);
        }
        continue;
      }

      if (
        txType === 'sale' ||
        txType === 'data' ||
        txType === 'airtime' ||
        txType === 'cable' ||
        txType === 'electricity' ||
        txType === 'exam' ||
        txType === 'exam_pin' ||
        txType === 'water' ||
        txType === 'purchase' ||
        txType === 'transfer' ||
        txType === 'transfer_out' ||
        txType === 'wallet_swap_out' ||
        txType === 'bank transfer' ||
        txType === 'bank_transfer' ||
        txType === 'withdrawal' ||
        txType === 'shop_order' ||
        txType === 'escrow held' ||
        txType === 'escrow_held' ||
        txType === 'escrow' ||
        txType === 'escrow_payment' ||
        txType === 'market_order' ||
        txType === 'invoice' ||
        amt < 0
      ) {
        totalDebits += Math.abs(amt);
      }
    }

    if (totalCredits === 0 && hasDbWallet) return safeDbWallet;
    return Math.max(0, totalCredits - totalDebits);
  }

  // ==================== EASYBUY SETTINGS & UNION LOAN ENGINE ====================
  interface ServerEasyBuyDurationOption {
    weeks: 2 | 4 | 6 | 8 | 12;
    enabled: boolean;
    interestPercent: number;
  }
  interface ServerEasyBuyStarLimit {
    stars: 1 | 2 | 3 | 4 | 5;
    eligible: boolean;
    minAmount: number;
    maxAmount: number;
  }
  interface ServerEasyBuyPriceStarMapping {
    star2Max: number;
    star3Max: number;
    star4Max: number;
    star5Max: number;
  }
  type ServerEasyBuyDurationByStar = Record<2 | 3 | 4 | 5, Array<2 | 4 | 6 | 8 | 12>>;

  const DEFAULT_SERVER_DURATION_BY_STAR: ServerEasyBuyDurationByStar = {
    2: [4],
    3: [4, 6],
    4: [4, 6, 8],
    5: [4, 6, 8, 12],
  };

  interface ServerEasyBuySettings {
    id?: string;
    downPercent: number;
    durationWeeks: number;
    durations: ServerEasyBuyDurationOption[];
    durationByStar: ServerEasyBuyDurationByStar;
    autoDeductEnabled: boolean;
    autoDeductTime: string;
    autoDeductLastRunAt?: string;
    overdueGraceHours: number;
    starLimits: ServerEasyBuyStarLimit[];
    priceStarMapping: ServerEasyBuyPriceStarMapping;
    lateFee: number;
    minTransactions: number;
    minSpent: number;
    adminPhones: string[];
    updatedAt: string;
    updatedBy: string;
  }
  interface ServerEasyBuyUnionMember {
    userId: string;
    uid: string;
    name: string;
    phone: string;
    photo?: string;
    stars: number;
    level: string;
    isCreator: boolean;
    inviteStatus: 'approved' | 'pending' | 'rejected';
    respondedAt?: string;
  }
  interface ServerEasyBuyUnion {
    id: string;
    name: string;
    creatorUserId: string;
    creatorUid: string;
    creatorName: string;
    creatorPhone: string;
    members: ServerEasyBuyUnionMember[];
    minMembers: number;
    status: 'waiting_members' | 'pending_admin' | 'active' | 'rejected' | 'closed';
    rejectionReason?: string;
    reviewedBy?: string;
    reviewedAt?: string;
    createdAt: string;
    updatedAt: string;
  }

  const DEFAULT_SERVER_EASYBUY_SETTINGS: ServerEasyBuySettings = {
    downPercent: 20,
    durationWeeks: 12,
    durations: [
      { weeks: 2, enabled: true, interestPercent: 0 },
      { weeks: 4, enabled: true, interestPercent: 0 },
      { weeks: 6, enabled: true, interestPercent: 0 },
      { weeks: 8, enabled: true, interestPercent: 0 },
      { weeks: 12, enabled: true, interestPercent: 0 },
    ],
    durationByStar: { ...DEFAULT_SERVER_DURATION_BY_STAR },
    autoDeductEnabled: true,
    autoDeductTime: '00:00',
    overdueGraceHours: 2,
    starLimits: [
      { stars: 1, eligible: false, minAmount: 0, maxAmount: 0 },
      { stars: 2, eligible: true, minAmount: 1000, maxAmount: 20000 },
      { stars: 3, eligible: true, minAmount: 1000, maxAmount: 70000 },
      { stars: 4, eligible: true, minAmount: 1000, maxAmount: 250000 },
      { stars: 5, eligible: true, minAmount: 1000, maxAmount: 600000 },
    ],
    priceStarMapping: {
      star2Max: 20000,
      star3Max: 70000,
      star4Max: 250000,
      star5Max: 600000,
    },
    lateFee: 0,
    minTransactions: 5,
    minSpent: 5000,
    adminPhones: ['08166874297', '08130000003', '08050000005', '08020000002'],
    updatedAt: new Date().toISOString(),
    updatedBy: 'System',
  };

  let memoryEasyBuySettings: ServerEasyBuySettings = { ...DEFAULT_SERVER_EASYBUY_SETTINGS };
  const memoryEasyBuyUnions = new Map<string, ServerEasyBuyUnion>();
  let pbEasyBuyCollectionsEnsured = false;

  function computeServerUserStars(
    txCount: number,
    levels?: StarLevelConfigItem[]
  ): { stars: 1 | 2 | 3 | 4 | 5; level: string } {
    return computeStarFromLevels(txCount, levels);
  }

  function sanitizeEasyBuyPhotoUrl(raw?: string): string | undefined {
    const s = String(raw || '').trim();
    if (!s) return undefined;
    if (/^https?:\/\//i.test(s) || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(s)) {
      return s;
    }
    return undefined;
  }

  function normalizeServerEasyBuySettings(raw: any): ServerEasyBuySettings {
    const src = raw && typeof raw === 'object' ? raw : {};
    const rawDown = Number(src.downPercent);
    const downPercent = Number.isFinite(rawDown) ? Math.min(80, Math.max(5, Math.round(rawDown))) : 20;

    const validWeeks: Array<2 | 4 | 6 | 8 | 12> = [2, 4, 6, 8, 12];
    const rawDurs = Array.isArray(src.durations) ? src.durations : [];
    const durations: ServerEasyBuyDurationOption[] = validWeeks.map((weeks) => {
      const def = DEFAULT_SERVER_EASYBUY_SETTINGS.durations.find((d) => d.weeks === weeks)!;
      const found = rawDurs.find((d: any) => Number(d?.weeks) === weeks);
      if (!found) return { ...def };
      const pct = Number(found.interestPercent);
      return {
        weeks,
        enabled: typeof found.enabled === 'boolean' ? found.enabled : def.enabled,
        interestPercent: Number.isFinite(pct) ? Math.min(100, Math.max(0, Math.round(pct * 100) / 100)) : def.interestPercent,
      };
    });
    if (!durations.some((d) => d.enabled)) {
      durations[durations.length - 1].enabled = true;
    }

    const rawByStar = src.durationByStar && typeof src.durationByStar === 'object' ? src.durationByStar : {};
    const durationByStar: ServerEasyBuyDurationByStar = {
      2: [...DEFAULT_SERVER_DURATION_BY_STAR[2]],
      3: [...DEFAULT_SERVER_DURATION_BY_STAR[3]],
      4: [...DEFAULT_SERVER_DURATION_BY_STAR[4]],
      5: [...DEFAULT_SERVER_DURATION_BY_STAR[5]],
    };
    ([2, 3, 4, 5] as const).forEach((star) => {
      const arr = rawByStar[star] ?? rawByStar[String(star)];
      if (Array.isArray(arr)) {
        const cleaned = Array.from(
          new Set(
            arr
              .map((v: any) => Number(v))
              .filter((n: number): n is 2 | 4 | 6 | 8 | 12 => validWeeks.includes(n as any))
          )
        ).sort((a, b) => a - b);
        durationByStar[star] = cleaned.length > 0 ? cleaned : [...DEFAULT_SERVER_DURATION_BY_STAR[star]];
      }
    });

    const autoDeductEnabled =
      typeof src.autoDeductEnabled === 'boolean' ? src.autoDeductEnabled : true;
    const rawTime = typeof src.autoDeductTime === 'string' ? src.autoDeductTime.trim() : '';
    const autoDeductTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '00:00';

    const rawGrace = Number(src.overdueGraceHours);
    const overdueGraceHours = Number.isFinite(rawGrace)
      ? Math.min(72, Math.max(0, Math.round(rawGrace * 10) / 10))
      : 2;

    const rawLimits = Array.isArray(src.starLimits) ? src.starLimits : [];
    const starLimits: ServerEasyBuyStarLimit[] = ([1, 2, 3, 4, 5] as const).map((star) => {
      const def = DEFAULT_SERVER_EASYBUY_SETTINGS.starLimits.find((l) => l.stars === star)!;
      if (star === 1) return { stars: 1, eligible: false, minAmount: 0, maxAmount: 0 };
      const found = rawLimits.find((l: any) => Number(l?.stars) === star);
      if (!found) return { ...def };
      const minAmount = Math.max(0, Math.round(Number(found.minAmount ?? def.minAmount) || 0));
      const maxAmount = Math.max(minAmount, Math.round(Number(found.maxAmount ?? def.maxAmount) || def.maxAmount));
      return {
        stars: star,
        eligible: typeof found.eligible === 'boolean' ? found.eligible : true,
        minAmount,
        maxAmount,
      };
    });

    const rawMap = src.priceStarMapping || {};
    const star2Max = Math.max(1000, Math.round(Number(rawMap.star2Max ?? 20000) || 20000));
    const star3Max = Math.max(star2Max, Math.round(Number(rawMap.star3Max ?? 70000) || 70000));
    const star4Max = Math.max(star3Max, Math.round(Number(rawMap.star4Max ?? 250000) || 250000));
    const star5Max = Math.max(star4Max, Math.round(Number(rawMap.star5Max ?? 600000) || 600000));

    return {
      id: typeof src.id === 'string' ? src.id : memoryEasyBuySettings.id,
      downPercent,
      durationWeeks: 12,
      durations,
      durationByStar,
      autoDeductEnabled,
      autoDeductTime,
      autoDeductLastRunAt:
        typeof src.autoDeductLastRunAt === 'string' ? src.autoDeductLastRunAt : undefined,
      overdueGraceHours,
      starLimits,
      priceStarMapping: { star2Max, star3Max, star4Max, star5Max },
      lateFee: 0,
      minTransactions: Math.max(0, Math.round(Number(src.minTransactions ?? 5) || 5)),
      minSpent: Math.max(0, Math.round(Number(src.minSpent ?? 5000) || 5000)),
      adminPhones:
        Array.isArray(src.adminPhones) && src.adminPhones.length > 0
          ? src.adminPhones.map((p: any) => String(p))
          : DEFAULT_SERVER_EASYBUY_SETTINGS.adminPhones,
      updatedAt: String(src.updatedAt || new Date().toISOString()),
      updatedBy: String(src.updatedBy || 'Admin'),
    };
  }

  function formatServerEasyBuyDueDateTime(iso?: string | null): string {
    if (!iso) return '-';
    const ms = Date.parse(String(iso));
    if (!Number.isFinite(ms)) return String(iso);
    // Format deterministically in Africa/Lagos (UTC+1) -> e.g. "Mon, Dec 14 - 10:00 AM"
    const lagos = new Date(ms + 60 * 60 * 1000);
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dName = days[lagos.getUTCDay()];
    const mName = months[lagos.getUTCMonth()];
    const dayNum = lagos.getUTCDate();
    const h24 = lagos.getUTCHours();
    const mins = String(lagos.getUTCMinutes()).padStart(2, '0');
    const suffix = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${dName}, ${mName} ${dayNum} - ${h12}:${mins} ${suffix}`;
  }

  function getServerAllowedDurationsByStar(
    userStars: number,
    settings: ServerEasyBuySettings
  ): ServerEasyBuyDurationOption[] {
    const s = Math.floor(Number(userStars) || 0);
    if (s < 2) return [];
    const clamped = Math.min(5, s) as 2 | 3 | 4 | 5;
    const allowedWeeks =
      settings.durationByStar?.[clamped] || DEFAULT_SERVER_DURATION_BY_STAR[clamped];
    const filtered = settings.durations.filter(
      (d) => d.enabled && allowedWeeks.includes(d.weeks)
    );
    if (filtered.length > 0) return filtered;
    return settings.durations.filter((d) => allowedWeeks.includes(d.weeks));
  }

  async function ensurePbEasyBuyCollectionsOnServer(suToken: string | null) {
    if (!suToken || pbEasyBuyCollectionsEnsured) return;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const schemas = [
      {
        name: 'easybuy_settings',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'settingKey', type: 'text', required: true },
          { name: 'settingsJson', type: 'text', required: false },
          { name: 'updatedBy', type: 'text', required: false },
        ],
      },
      {
        name: 'easybuy_unions',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'name', type: 'text', required: true },
          { name: 'creatorUserId', type: 'text', required: false },
          { name: 'creatorUid', type: 'text', required: false },
          { name: 'creatorName', type: 'text', required: false },
          { name: 'creatorPhone', type: 'text', required: false },
          { name: 'membersJson', type: 'text', required: false },
          { name: 'minMembers', type: 'number', required: false },
          { name: 'status', type: 'text', required: false },
          { name: 'rejectionReason', type: 'text', required: false },
          { name: 'reviewedBy', type: 'text', required: false },
          { name: 'reviewedAt', type: 'text', required: false },
        ],
      },
      {
        name: 'easybuy_applications',
        type: 'base',
        listRule: '@request.auth.id != "" && userId = @request.auth.id',
        viewRule: '@request.auth.id != "" && userId = @request.auth.id',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'appCode', type: 'text', required: false },
          { name: 'userId', type: 'text', required: true },
          { name: 'userUID', type: 'text', required: false },
          { name: 'userName', type: 'text', required: false },
          { name: 'customerPhone', type: 'text', required: false },
          { name: 'nin', type: 'text', required: false },
          { name: 'homeAddress', type: 'text', required: false },
          { name: 'occupation', type: 'text', required: false },
          { name: 'guarantorName', type: 'text', required: false },
          { name: 'guarantorPhone', type: 'text', required: false },
          { name: 'guarantorRelationship', type: 'text', required: false },
          { name: 'productId', type: 'text', required: false },
          { name: 'productName', type: 'text', required: true },
          { name: 'productImage', type: 'text', required: false },
          { name: 'sellPrice', type: 'number', required: false },
          { name: 'downPercent', type: 'number', required: false },
          { name: 'downPaymentAmount', type: 'number', required: false },
          { name: 'downPaymentPaid', type: 'bool', required: false },
          { name: 'downPaymentDate', type: 'text', required: false },
          { name: 'downPaymentTxRef', type: 'text', required: false },
          { name: 'mainBalanceAtSubmit', type: 'number', required: false },
          { name: 'principalBalance', type: 'number', required: false },
          { name: 'interestPercent', type: 'number', required: false },
          { name: 'interestFee', type: 'number', required: false },
          { name: 'totalRepayableBalance', type: 'number', required: false },
          { name: 'weeklyAmount', type: 'number', required: false },
          { name: 'weeksDuration', type: 'number', required: false },
          { name: 'loanType', type: 'text', required: false },
          { name: 'unionId', type: 'text', required: false },
          { name: 'unionName', type: 'text', required: false },
          { name: 'applicantStars', type: 'number', required: false },
          { name: 'customerTxCount', type: 'number', required: false },
          { name: 'status', type: 'text', required: false },
          { name: 'rejectionReason', type: 'text', required: false },
          { name: 'refunded', type: 'bool', required: false },
          { name: 'refundTxRef', type: 'text', required: false },
          { name: 'reviewedBy', type: 'text', required: false },
          { name: 'reviewedAt', type: 'text', required: false },
          { name: 'itemsJson', type: 'text', required: false },
          { name: 'receiptNo', type: 'text', required: false },
          { name: 'receiptJson', type: 'text', required: false },
          { name: 'staff_code', type: 'text', required: false },
          { name: 'staff_name', type: 'text', required: false },
          { name: 'staff_id', type: 'text', required: false },
          { name: 'staff_role', type: 'text', required: false },
          { name: 'staff_phone', type: 'text', required: false },
          { name: 'face_photo_url', type: 'text', required: false },
          { name: 'createdAt', type: 'text', required: false },
        ],
      },
      {
        name: 'easybuy_orders',
        type: 'base',
        listRule: '@request.auth.id != "" && userId = @request.auth.id',
        viewRule: '@request.auth.id != "" && userId = @request.auth.id',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'orderCode', type: 'text', required: false },
          { name: 'applicationId', type: 'text', required: false },
          { name: 'userId', type: 'text', required: true },
          { name: 'userUID', type: 'text', required: false },
          { name: 'userName', type: 'text', required: false },
          { name: 'customerPhone', type: 'text', required: false },
          { name: 'loanType', type: 'text', required: false },
          { name: 'unionId', type: 'text', required: false },
          { name: 'unionName', type: 'text', required: false },
          { name: 'productId', type: 'text', required: false },
          { name: 'productName', type: 'text', required: true },
          { name: 'productImage', type: 'text', required: false },
          { name: 'sellPrice', type: 'number', required: false },
          { name: 'downPercent', type: 'number', required: false },
          { name: 'downPaymentAmount', type: 'number', required: false },
          { name: 'principalBalance', type: 'number', required: false },
          { name: 'interestPercent', type: 'number', required: false },
          { name: 'interestFee', type: 'number', required: false },
          { name: 'weeklyAmount', type: 'number', required: false },
          { name: 'totalWeeks', type: 'number', required: false },
          { name: 'paidWeeks', type: 'number', required: false },
          { name: 'remainingBalance', type: 'number', required: false },
          { name: 'penaltyAmount', type: 'number', required: false },
          { name: 'overdueWeeksApplied', type: 'number', required: false },
          { name: 'nextDueDate', type: 'text', required: false },
          { name: 'lastPaymentDate', type: 'text', required: false },
          { name: 'status', type: 'text', required: false },
          { name: 'scheduleJson', type: 'text', required: false },
          { name: 'itemsJson', type: 'text', required: false },
          { name: 'receiptNo', type: 'text', required: false },
          { name: 'receiptJson', type: 'text', required: false },
          { name: 'startDate', type: 'text', required: false },
          { name: 'approvedDate', type: 'text', required: false },
          { name: 'completedAt', type: 'text', required: false },
          { name: 'staff_code', type: 'text', required: false },
          { name: 'staff_name', type: 'text', required: false },
          { name: 'staff_id', type: 'text', required: false },
          { name: 'staff_role', type: 'text', required: false },
          { name: 'staff_phone', type: 'text', required: false },
          { name: 'face_photo_url', type: 'text', required: false },
          { name: 'createdAt', type: 'text', required: false },
        ],
      },
      {
        name: 'easybuy_products',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.role = "super_admin")',
        updateRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.role = "super_admin")',
        deleteRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.role = "super_admin")',
        fields: [
          { name: 'name', type: 'text', required: true },
          { name: 'category', type: 'text', required: false },
          { name: 'buying_cost', type: 'number', required: false },
          { name: 'selling_price', type: 'number', required: false },
          { name: 'stock_quantity', type: 'number', required: false },
          { name: 'description', type: 'text', required: false },
          { name: 'images', type: 'json', required: false },
          { name: 'main_image', type: 'text', required: false },
          { name: 'status', type: 'text', required: false },
          { name: 'is_visible', type: 'bool', required: false },
          { name: 'star_required', type: 'number', required: false },
          { name: 'default_duration_weeks', type: 'number', required: false },
          { name: 'down_percent_override', type: 'number', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      },
    ];
    for (const schema of schemas) {
      try {
        const check = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/${encodeURIComponent(schema.name)}`,
          { method: 'GET', headers }
        );
        if (check.status === 404) {
          let createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
            method: 'POST',
            headers,
            body: JSON.stringify(schema),
          }).catch(() => null);
          if (createRes && !createRes.ok && createRes.status === 400) {
            const legacy = {
              name: schema.name,
              type: 'base',
              listRule: schema.listRule,
              viewRule: schema.viewRule,
              createRule: schema.createRule,
              updateRule: schema.updateRule,
              deleteRule: schema.deleteRule,
              schema: schema.fields.filter((f: any) => f.type !== 'autodate'),
            };
            await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
              method: 'POST',
              headers,
              body: JSON.stringify(legacy),
            }).catch(() => {});
          }
        } else if (check.ok) {
          // Ensure newly added fields and open read/admin write rules exist on pre-existing collections
          const existing = (await check.json().catch(() => null)) as any;
          const existingFields: any[] = Array.isArray(existing?.fields) ? existing.fields : [];
          const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
          const missing = schema.fields.filter((f) => !existingNames.has(f.name));
          const patchBody: Record<string, any> = {};
          if (missing.length > 0) {
            patchBody.fields = [...existingFields, ...missing];
          }
          if (schema.name === 'easybuy_products') {
            if (existing?.listRule !== schema.listRule) patchBody.listRule = schema.listRule;
            if (existing?.viewRule !== schema.viewRule) patchBody.viewRule = schema.viewRule;
            if (existing?.createRule === null) patchBody.createRule = schema.createRule;
            if (existing?.updateRule === null) patchBody.updateRule = schema.updateRule;
            if (existing?.deleteRule === null) patchBody.deleteRule = schema.deleteRule;
          }
          if (Object.keys(patchBody).length > 0 && existing?.id) {
            await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/${encodeURIComponent(existing.id)}`,
              {
                method: 'PATCH',
                headers,
                body: JSON.stringify(patchBody),
              }
            ).catch(() => {});
          }
        }
      } catch {
        // non-fatal
      }
    }
    pbEasyBuyCollectionsEnsured = true;
  }

  let pbEasyBuyProductsEnsured = false;

  async function ensurePbEasyBuyProductsCollectionOnServer(suToken: string | null): Promise<{
    ready: boolean;
    error?: string;
  }> {
    if (pbEasyBuyProductsEnsured) return { ready: true };
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
    };
    const productSchema = {
      name: 'easybuy_products',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.role = "super_admin")',
      updateRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.role = "super_admin")',
      deleteRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.role = "super_admin")',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'category', type: 'text', required: false },
        { name: 'buying_cost', type: 'number', required: false },
        { name: 'selling_price', type: 'number', required: false },
        { name: 'stock_quantity', type: 'number', required: false },
        { name: 'description', type: 'text', required: false },
        { name: 'images', type: 'json', required: false },
        { name: 'main_image', type: 'text', required: false },
        { name: 'status', type: 'text', required: false },
        { name: 'is_visible', type: 'bool', required: false },
        { name: 'star_required', type: 'number', required: false },
        { name: 'default_duration_weeks', type: 'number', required: false },
        { name: 'down_percent_override', type: 'number', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    };

    try {
      const probe = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_products/records?perPage=1`,
        { method: 'GET', headers }
      );
      if (probe.ok) {
        if (suToken) {
          const metaRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/easybuy_products`, {
            method: 'GET',
            headers,
          }).catch(() => null);
          if (metaRes?.ok) {
            const existing = (await metaRes.json().catch(() => null)) as any;
            const existingFields: any[] = Array.isArray(existing?.fields) ? existing.fields : [];
            const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
            const missing = productSchema.fields.filter((f) => !existingNames.has(f.name));
            const patchBody: Record<string, any> = {};
            if (missing.length > 0) patchBody.fields = [...existingFields, ...missing];
            if (existing?.listRule !== '') patchBody.listRule = '';
            if (existing?.viewRule !== '') patchBody.viewRule = '';
            if (existing?.createRule === null) patchBody.createRule = productSchema.createRule;
            if (existing?.updateRule === null) patchBody.updateRule = productSchema.updateRule;
            if (existing?.deleteRule === null) patchBody.deleteRule = productSchema.deleteRule;
            if (Object.keys(patchBody).length > 0 && existing?.id) {
              await fetch(
                `${POCKETBASE_UPSTREAM}/api/collections/${encodeURIComponent(existing.id)}`,
                { method: 'PATCH', headers, body: JSON.stringify(patchBody) }
              ).catch(() => {});
            }
          }
        }
        pbEasyBuyProductsEnsured = true;
        return { ready: true };
      }

      if (!suToken) {
        return {
          ready: false,
          error:
            'PocketBase collection "easybuy_products" does not exist yet and no PocketBase superuser token is available to auto-create it.',
        };
      }

      let createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
        method: 'POST',
        headers,
        body: JSON.stringify(productSchema),
      });

      if (!createRes.ok && createRes.status === 400) {
        const legacy = {
          name: productSchema.name,
          type: 'base',
          listRule: productSchema.listRule,
          viewRule: productSchema.viewRule,
          createRule: productSchema.createRule,
          updateRule: productSchema.updateRule,
          deleteRule: productSchema.deleteRule,
          schema: productSchema.fields.filter((f) => f.type !== 'autodate'),
        };
        createRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections`, {
          method: 'POST',
          headers,
          body: JSON.stringify(legacy),
        });
      }

      if (createRes.ok) {
        pbEasyBuyProductsEnsured = true;
        return { ready: true };
      }

      const errBody = await createRes.text().catch(() => '');
      const recheck = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_products/records?perPage=1`,
        { method: 'GET', headers }
      );
      if (recheck.ok) {
        pbEasyBuyProductsEnsured = true;
        return { ready: true };
      }
      return {
        ready: false,
        error: `Failed to create PocketBase collection "easybuy_products" (HTTP ${createRes.status}): ${errBody.slice(0, 220)}`,
      };
    } catch (err: any) {
      return { ready: false, error: err?.message || 'PocketBase unreachable' };
    }
  }

  async function resolvePbSuperuserForEasyBuy(req: Request): Promise<string> {
    const serverSu = await resolveServerPbSuperuserToken(req, false);
    if (serverSu) return serverSu;

    const candidates: string[] = [];
    const xAdmin = typeof req.headers['x-pb-admin-token'] === 'string'
      ? req.headers['x-pb-admin-token'].trim()
      : '';
    if (xAdmin) candidates.push(xAdmin);

    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer && !bearer.startsWith('ebstaff.')) candidates.push(bearer);

    for (const token of candidates) {
      for (const ep of ['/api/collections/_superusers/auth-refresh', '/api/admins/auth-refresh']) {
        try {
          const check = await fetch(`${POCKETBASE_UPSTREAM}${ep}`, {
            method: 'POST',
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
          });
          if (check.ok) return token;
        } catch {
          // try next
        }
      }
    }
    return '';
  }

  function isSafeEasyBuyProductImageUrl(url: string): boolean {
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('data:image/')) return trimmed.length < 700_000;
    try {
      const u = new URL(trimmed);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function mapPbRecordToEasyBuyProduct(rec: any) {
    let parsedImages: string[] = [];
    if (Array.isArray(rec?.images)) {
      parsedImages = rec.images.map((u: any) => String(u || '').trim()).filter(Boolean);
    } else if (typeof rec?.images === 'string' && rec.images.trim()) {
      try {
        const arr = JSON.parse(rec.images);
        if (Array.isArray(arr)) {
          parsedImages = arr.map((u: any) => String(u || '').trim()).filter(Boolean);
        } else {
          parsedImages = [rec.images.trim()];
        }
      } catch {
        parsedImages = [rec.images.trim()];
      }
    }
    const mainImg = parsedImages[0] || String(rec?.main_image || rec?.image || '').trim();
    if (mainImg && !parsedImages.includes(mainImg)) {
      parsedImages.unshift(mainImg);
    }
    const status = String(rec?.status || 'active').trim().toLowerCase() || 'active';
    const isVisible = rec?.is_visible !== false && status !== 'hidden';
    const myCost = Number(rec?.buying_cost ?? rec?.myCost ?? 0) || 0;
    const sellPrice = Number(rec?.selling_price ?? rec?.sellPrice ?? 0) || 0;
    const stock = Number(rec?.stock_quantity ?? rec?.stock ?? 0) || 0;
    const starRequired = [2, 3, 4, 5].includes(Number(rec?.star_required))
      ? (Number(rec.star_required) as 2 | 3 | 4 | 5)
      : undefined;

    return {
      id: String(rec?.id || ''),
      name: String(rec?.name || '').trim(),
      category: String(rec?.category || 'Clothes').trim(),
      myCost,
      sellPrice,
      stock,
      buying_cost: myCost,
      selling_price: sellPrice,
      stock_quantity: stock,
      image: mainImg,
      mainImage: mainImg,
      images: parsedImages.slice(0, 5),
      imageCount: Math.min(5, parsedImages.length),
      description: String(rec?.description || '').trim(),
      status,
      isVisible,
      is_visible: isVisible,
      star_required: starRequired,
      requiredStarsOverride: starRequired,
      defaultDurationWeeks: [4, 6, 8, 12].includes(Number(rec?.default_duration_weeks))
        ? (Number(rec.default_duration_weeks) as 4 | 6 | 8 | 12)
        : undefined,
      downPercentOverride:
        Number(rec?.down_percent_override) > 0 ? Number(rec.down_percent_override) : undefined,
      created: rec?.created || undefined,
      updated: rec?.updated || undefined,
    };
  }

  function computeEasyBuyStarRequiredForPrice(sellPrice: number): 2 | 3 | 4 | 5 {
    const map = memoryEasyBuySettings?.priceStarMapping || {
      star2Max: 20000,
      star3Max: 70000,
      star4Max: 250000,
      star5Max: 600000,
    };
    if (sellPrice <= map.star2Max) return 2;
    if (sellPrice <= map.star3Max) return 3;
    if (sellPrice <= map.star4Max) return 4;
    return 5;
  }

  async function fetchEasyBuyProductsFromPb(
    suToken: string | null,
    options?: { includeHidden?: boolean }
  ): Promise<{ ok: boolean; products: any[]; error?: string }> {
    const ensured = await ensurePbEasyBuyProductsCollectionOnServer(suToken);
    if (!ensured.ready) {
      return { ok: false, products: [], error: ensured.error };
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    try {
      let pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_products/records?perPage=500&sort=-created`,
        { method: 'GET', headers }
      );
      if (pbRes.status === 400) {
        pbRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/easybuy_products/records?perPage=500`,
          { method: 'GET', headers }
        );
      }
      if (!pbRes.ok) {
        const text = await pbRes.text().catch(() => '');
        return {
          ok: false,
          products: [],
          error: `PocketBase read failed (HTTP ${pbRes.status}): ${text.slice(0, 200)}`,
        };
      }
      const data = (await pbRes.json().catch(() => ({}))) as any;
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      const mapped = rawItems.map(mapPbRecordToEasyBuyProduct);
      const filtered = options?.includeHidden
        ? mapped
        : mapped.filter((p: any) => p.status === 'active' && p.isVisible !== false);
      return { ok: true, products: filtered };
    } catch (err: any) {
      return {
        ok: false,
        products: [],
        error: err?.message || 'Failed to read easybuy_products from PocketBase.',
      };
    }
  }

  async function createEasyBuyProductInPb(
    input: any,
    writeToken: string | null,
    suToken: string | null
  ): Promise<{ ok: boolean; product?: any; status?: number; error?: string }> {
    const ensured = await ensurePbEasyBuyProductsCollectionOnServer(suToken);
    if (!ensured.ready) {
      return { ok: false, status: 503, error: ensured.error };
    }
    const name = String(input?.name || '').trim();
    const category = String(input?.category || 'Clothes').trim();
    const buyingCost = Math.max(0, Math.round(Number(input?.buying_cost ?? input?.myCost) || 0));
    const sellingPrice = Math.max(0, Math.round(Number(input?.selling_price ?? input?.sellPrice) || 0));
    const stockQuantity = Math.max(0, Math.round(Number(input?.stock_quantity ?? input?.stock) || 0));
    const description = String(input?.description || '').trim();
    const rawImages: string[] = Array.isArray(input?.images)
      ? input.images
      : input?.main_image || input?.image
      ? [String(input.main_image || input.image)]
      : [];
    const images = rawImages
      .map((u) => String(u || '').trim())
      .filter((u) => isSafeEasyBuyProductImageUrl(u))
      .slice(0, 5);

    if (!name) {
      return { ok: false, status: 400, error: 'Product Name is required.' };
    }
    if (sellingPrice <= 0) {
      return { ok: false, status: 400, error: 'Selling Price must be greater than 0.' };
    }
    if (images.length === 0) {
      return { ok: false, status: 400, error: 'At least 1 valid product image URL is required.' };
    }

    const isVisible =
      input?.is_visible !== undefined
        ? Boolean(input.is_visible)
        : input?.isVisible !== undefined
        ? Boolean(input.isVisible)
        : true;
    const status = String(input?.status || 'active').trim().toLowerCase() || 'active';
    const rawStar = Number(input?.star_required ?? input?.requiredStarsOverride);
    const starRequired = [2, 3, 4, 5].includes(rawStar)
      ? rawStar
      : computeEasyBuyStarRequiredForPrice(sellingPrice);

    const pbPayload: Record<string, any> = {
      name,
      category,
      buying_cost: buyingCost > 0 ? buyingCost : Math.round(sellingPrice * 0.7),
      selling_price: sellingPrice,
      stock_quantity: stockQuantity,
      description,
      images,
      main_image: images[0],
      status,
      is_visible: isVisible,
      star_required: starRequired,
    };
    if ([4, 6, 8, 12].includes(Number(input?.default_duration_weeks ?? input?.defaultDurationWeeks))) {
      pbPayload.default_duration_weeks = Number(
        input?.default_duration_weeks ?? input?.defaultDurationWeeks
      );
    }
    if (Number(input?.down_percent_override ?? input?.downPercentOverride) > 0) {
      pbPayload.down_percent_override = Number(
        input?.down_percent_override ?? input?.downPercentOverride
      );
    }

    const tokenToUse = suToken || writeToken || '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(tokenToUse ? { Authorization: `Bearer ${tokenToUse}` } : {}),
    };

    try {
      const pbRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/easybuy_products/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify(pbPayload),
      });
      const json = (await pbRes.json().catch(() => ({}))) as any;
      if (!pbRes.ok || !json?.id) {
        const detail = json?.message || JSON.stringify(json?.data || {}) || `HTTP ${pbRes.status}`;
        return {
          ok: false,
          status: pbRes.status || 500,
          error: `DB Save Failed: ${detail}`,
        };
      }
      return { ok: true, product: mapPbRecordToEasyBuyProduct(json) };
    } catch (err: any) {
      return {
        ok: false,
        status: 502,
        error: `DB Save Failed: ${err?.message || 'PocketBase connection error'}`,
      };
    }
  }

  async function updateEasyBuyProductInPb(
    productId: string,
    input: any,
    writeToken: string | null,
    suToken: string | null
  ): Promise<{ ok: boolean; product?: any; status?: number; error?: string }> {
    const ensured = await ensurePbEasyBuyProductsCollectionOnServer(suToken);
    if (!ensured.ready) {
      return { ok: false, status: 503, error: ensured.error };
    }
    const pbPayload: Record<string, any> = {};
    if (input?.name !== undefined) pbPayload.name = String(input.name).trim();
    if (input?.category !== undefined) pbPayload.category = String(input.category).trim();
    if (input?.buying_cost !== undefined || input?.myCost !== undefined) {
      pbPayload.buying_cost = Math.max(0, Math.round(Number(input.buying_cost ?? input.myCost) || 0));
    }
    if (input?.selling_price !== undefined || input?.sellPrice !== undefined) {
      const sell = Math.max(1, Math.round(Number(input.selling_price ?? input.sellPrice) || 0));
      pbPayload.selling_price = sell;
      if (input?.star_required === undefined && input?.requiredStarsOverride === undefined) {
        pbPayload.star_required = computeEasyBuyStarRequiredForPrice(sell);
      }
    }
    if (input?.stock_quantity !== undefined || input?.stock !== undefined) {
      pbPayload.stock_quantity = Math.max(
        0,
        Math.round(Number(input.stock_quantity ?? input.stock) || 0)
      );
    }
    if (input?.description !== undefined) pbPayload.description = String(input.description).trim();
    if (input?.status !== undefined) pbPayload.status = String(input.status).trim().toLowerCase();
    if (typeof input?.is_visible === 'boolean' || typeof input?.isVisible === 'boolean') {
      pbPayload.is_visible =
        typeof input?.is_visible === 'boolean' ? input.is_visible : Boolean(input.isVisible);
    }
    const rawStar = Number(input?.star_required ?? input?.requiredStarsOverride);
    if ([2, 3, 4, 5].includes(rawStar)) pbPayload.star_required = rawStar;
    if ([4, 6, 8, 12].includes(Number(input?.default_duration_weeks ?? input?.defaultDurationWeeks))) {
      pbPayload.default_duration_weeks = Number(
        input?.default_duration_weeks ?? input?.defaultDurationWeeks
      );
    }
    if (Number(input?.down_percent_override ?? input?.downPercentOverride) > 0) {
      pbPayload.down_percent_override = Number(
        input?.down_percent_override ?? input?.downPercentOverride
      );
    }
    if (Array.isArray(input?.images)) {
      const valid = input.images
        .map((u: any) => String(u || '').trim())
        .filter((u: string) => isSafeEasyBuyProductImageUrl(u))
        .slice(0, 5);
      if (valid.length > 0) {
        pbPayload.images = valid;
        pbPayload.main_image = valid[0];
      }
    } else if (typeof input?.image === 'string' && isSafeEasyBuyProductImageUrl(input.image)) {
      pbPayload.images = [input.image.trim()];
      pbPayload.main_image = input.image.trim();
    }

    const tokenToUse = suToken || writeToken || '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(tokenToUse ? { Authorization: `Bearer ${tokenToUse}` } : {}),
    };

    try {
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_products/records/${encodeURIComponent(
          String(productId)
        )}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify(pbPayload),
        }
      );
      const json = (await pbRes.json().catch(() => ({}))) as any;
      if (!pbRes.ok || !json?.id) {
        const detail = json?.message || JSON.stringify(json?.data || {}) || `HTTP ${pbRes.status}`;
        return {
          ok: false,
          status: pbRes.status || 500,
          error: `DB Save Failed: ${detail}`,
        };
      }
      return { ok: true, product: mapPbRecordToEasyBuyProduct(json) };
    } catch (err: any) {
      return {
        ok: false,
        status: 502,
        error: `DB Save Failed: ${err?.message || 'PocketBase connection error'}`,
      };
    }
  }

  async function deleteEasyBuyProductInPb(
    productId: string,
    writeToken: string | null,
    suToken: string | null
  ): Promise<{ ok: boolean; status?: number; error?: string }> {
    const ensured = await ensurePbEasyBuyProductsCollectionOnServer(suToken);
    if (!ensured.ready) {
      return { ok: false, status: 503, error: ensured.error };
    }
    const tokenToUse = suToken || writeToken || '';
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(tokenToUse ? { Authorization: `Bearer ${tokenToUse}` } : {}),
    };
    try {
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_products/records/${encodeURIComponent(
          String(productId)
        )}`,
        { method: 'DELETE', headers }
      );
      if (!pbRes.ok) {
        const text = await pbRes.text().catch(() => '');
        return {
          ok: false,
          status: pbRes.status || 500,
          error: `DB Delete Failed (HTTP ${pbRes.status}): ${text.slice(0, 200)}`,
        };
      }
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        status: 502,
        error: `DB Delete Failed: ${err?.message || 'PocketBase connection error'}`,
      };
    }
  }

  async function isAuthorizedForEasyBuyProductWrite(req: Request): Promise<{
    allowed: boolean;
    actorName: string;
    isAdminSession: boolean;
  }> {
    const ebStaff = resolveEasyBuyStaffFromRequest(req);
    if (ebStaff) {
      const ok = ebStaff.role === 'easybuy_ceo' || ebStaff.role === 'easybuy_products' || ebStaff.role === 'easybuy_warehouse';
      return { allowed: ok, actorName: `${ebStaff.personalCode} (${ebStaff.name})`, isAdminSession: true };
    }
    const staffCaller = await resolveStaffCaller(req);
    if (
      staffCaller &&
      (staffCaller.isPbSuperAdmin ||
        ['super_admin', 'admin_manager', 'admin', 'branch_manager', 'manager', 'finance_officer'].includes(
          staffCaller.role
        ))
    ) {
      return { allowed: true, actorName: staffCaller.staffName || 'Super Admin', isAdminSession: true };
    }
    const isPbAdmin = await verifyCallerIsPocketBaseAdmin(req);
    if (isPbAdmin) {
      return { allowed: true, actorName: 'Super Admin', isAdminSession: true };
    }
    return { allowed: false, actorName: '', isAdminSession: false };
  }

  // =========================================================================
  // EASYBUY PRODUCTS — DIRECT POCKETBASE `easybuy_products` CRUD (NO DUMMY DATA)
  // =========================================================================
  app.get('/api/easybuy/products', async (req: Request, res: Response) => {
    try {
      const suToken = await resolvePbSuperuserForEasyBuy(req);
      const includeHidden = String(req.query.all || '') === '1';
      const result = await fetchEasyBuyProductsFromPb(suToken, { includeHidden });
      if (!result.ok) {
        res.status(503).json({
          success: false,
          products: [],
          message: result.error || 'Failed to read easybuy_products from PocketBase.',
        });
        return;
      }
      res.json({ success: true, products: result.products, source: 'pocketbase' });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        products: [],
        message: err?.message || 'Failed to load EasyBuy products.',
      });
    }
  });

  app.post('/api/easybuy/products', async (req: Request, res: Response) => {
    try {
      const auth = await isAuthorizedForEasyBuyProductWrite(req);
      if (!auth.allowed) {
        res.status(auth.isAdminSession ? 403 : 401).json({
          success: false,
          message: 'Admin or EasyBuy Product Manager sign-in required to add EasyBuy products.',
        });
        return;
      }
      const suToken = await resolvePbSuperuserForEasyBuy(req);
      const authHeader =
        typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
      const rawBearer = authHeader.replace(/^Bearer\s+/i, '').trim();
      const writeToken = rawBearer && !rawBearer.startsWith('ebstaff.') ? rawBearer : null;

      const created = await createEasyBuyProductInPb(req.body, writeToken, suToken);
      if (!created.ok || !created.product) {
        res.status(created.status || 500).json({
          success: false,
          message: created.error || 'DB Save Failed: Could not save product to PocketBase.',
        });
        return;
      }
      console.log('[EasyBuy DB] Created easybuy_products record:', created.product.id, created.product.name);
      res.status(201).json({
        success: true,
        id: created.product.id,
        product: created.product,
        message: `Saved "${created.product.name}" to PocketBase (ID: ${created.product.id}).`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: `DB Save Failed: ${err?.message || 'Unexpected error'}`,
      });
    }
  });

  app.patch('/api/easybuy/products/:id', async (req: Request, res: Response) => {
    try {
      const auth = await isAuthorizedForEasyBuyProductWrite(req);
      if (!auth.allowed) {
        res.status(auth.isAdminSession ? 403 : 401).json({
          success: false,
          message: 'Admin or EasyBuy Product Manager sign-in required to update EasyBuy products.',
        });
        return;
      }
      const suToken = await resolvePbSuperuserForEasyBuy(req);
      const authHeader =
        typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
      const rawBearer = authHeader.replace(/^Bearer\s+/i, '').trim();
      const writeToken = rawBearer && !rawBearer.startsWith('ebstaff.') ? rawBearer : null;

      const updated = await updateEasyBuyProductInPb(String(req.params.id), req.body, writeToken, suToken);
      if (!updated.ok || !updated.product) {
        res.status(updated.status || 500).json({
          success: false,
          message: updated.error || 'DB Save Failed: Could not update product in PocketBase.',
        });
        return;
      }
      res.json({
        success: true,
        id: updated.product.id,
        product: updated.product,
        message: `Updated "${updated.product.name}" in PocketBase.`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: `DB Save Failed: ${err?.message || 'Unexpected error'}`,
      });
    }
  });

  app.delete('/api/easybuy/products/:id', async (req: Request, res: Response) => {
    try {
      const auth = await isAuthorizedForEasyBuyProductWrite(req);
      if (!auth.allowed) {
        res.status(auth.isAdminSession ? 403 : 401).json({
          success: false,
          message: 'Admin or EasyBuy Product Manager sign-in required to delete EasyBuy products.',
        });
        return;
      }
      const suToken = await resolvePbSuperuserForEasyBuy(req);
      const authHeader =
        typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
      const rawBearer = authHeader.replace(/^Bearer\s+/i, '').trim();
      const writeToken = rawBearer && !rawBearer.startsWith('ebstaff.') ? rawBearer : null;

      const deleted = await deleteEasyBuyProductInPb(String(req.params.id), writeToken, suToken);
      if (!deleted.ok) {
        res.status(deleted.status || 500).json({
          success: false,
          message: deleted.error || 'DB Delete Failed.',
        });
        return;
      }
      res.json({ success: true, id: String(req.params.id), message: 'Deleted product from PocketBase.' });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: `DB Delete Failed: ${err?.message || 'Unexpected error'}`,
      });
    }
  });

  async function fetchEasyBuySettingsFromPb(suToken: string | null): Promise<ServerEasyBuySettings> {
    if (suToken) await ensurePbEasyBuyCollectionsOnServer(suToken);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const filter = encodeURIComponent(`settingKey = "default"`);
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records?perPage=5&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const first = Array.isArray(data?.items) ? data.items[0] : null;
        if (first) {
          let parsed: any = {};
          try {
            parsed = first.settingsJson ? JSON.parse(first.settingsJson) : {};
          } catch {
            parsed = {};
          }
          memoryEasyBuySettings = normalizeServerEasyBuySettings({
            ...parsed,
            id: String(first.id),
            updatedBy: first.updatedBy || parsed.updatedBy || 'Admin',
            updatedAt: first.updated || parsed.updatedAt || new Date().toISOString(),
          });
          return memoryEasyBuySettings;
        }
      }
    } catch {
      // keep memory fallback
    }
    return memoryEasyBuySettings;
  }

  function parsePbUnionRow(r: any): ServerEasyBuyUnion {
    let members: ServerEasyBuyUnionMember[] = [];
    try {
      const parsed = typeof r.membersJson === 'string' && r.membersJson.trim()
        ? JSON.parse(r.membersJson)
        : Array.isArray(r.members)
        ? r.members
        : [];
      if (Array.isArray(parsed)) members = parsed;
    } catch {
      members = [];
    }
    const rawStatus = String(r.status || 'waiting_members').trim().toLowerCase();
    const minMembers = Math.max(5, Number(r.minMembers) || 5);
    const allApproved =
      members.length >= minMembers &&
      members.every((m) => String(m?.inviteStatus || (m as any)?.status || '').toLowerCase() === 'approved');
    let status: ServerEasyBuyUnion['status'] =
      rawStatus === 'active' ||
      rawStatus === 'pending_admin' ||
      rawStatus === 'rejected' ||
      rawStatus === 'closed'
        ? rawStatus
        : 'waiting_members';
    // Guarantee status consistency: if all 5+ members are approved and not yet active/rejected/closed, treat as pending_admin
    if (status === 'waiting_members' && allApproved) {
      status = 'pending_admin';
    }
    return {
      id: String(r.id),
      name: String(r.name || r.unionName || 'Unnamed Union'),
      creatorUserId: String(r.creatorUserId || r.creatorId || ''),
      creatorUid: String(r.creatorUid || r.creatorUID || ''),
      creatorName: String(r.creatorName || ''),
      creatorPhone: String(r.creatorPhone || ''),
      members: members.map((m: any) => ({
        userId: String(m.userId || ''),
        uid: String(m.uid || '').toUpperCase(),
        name: String(m.name || 'Member'),
        phone: String(m.phone || ''),
        photo: m.photo ? String(m.photo) : undefined,
        stars: Number(m.stars || 2),
        level: String(m.level || 'BRONZE'),
        isCreator: Boolean(m.isCreator),
        inviteStatus: (String(m.inviteStatus || m.status || 'pending').toLowerCase() as
          | 'approved'
          | 'pending'
          | 'rejected'),
        respondedAt: m.respondedAt ? String(m.respondedAt) : undefined,
      })),
      minMembers,
      status,
      rejectionReason: String(r.rejectionReason || ''),
      reviewedBy: String(r.reviewedBy || ''),
      reviewedAt: String(r.reviewedAt || ''),
      createdAt: String(r.created || r.createdAt || r.reviewedAt || new Date().toISOString()),
      updatedAt: String(r.updated || r.updatedAt || r.reviewedAt || new Date().toISOString()),
    };
  }

  async function fetchAllEasyBuyUnionsFromPb(suToken: string | null): Promise<ServerEasyBuyUnion[]> {
    if (suToken) await ensurePbEasyBuyCollectionsOnServer(suToken);
    const map = new Map<string, ServerEasyBuyUnion>();
    let pbFetchedOk = false;

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      // IMPORTANT: Do NOT pass &sort=-created because PocketBase v0.23+ base collections
      // without an explicit autodate `created` field reject `sort=-created` with 400 Bad Request!
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_unions/records?perPage=200`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        pbFetchedOk = true;
        const data = (await pbRes.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        for (const r of items) {
          const parsed = parsePbUnionRow(r);
          map.set(parsed.id, parsed);
        }
      }
    } catch {
      // keep fallback below if PocketBase is unreachable
    }

    // Only include unsynced memory entries when PB failed or for items not yet persisted
    if (!pbFetchedOk) {
      for (const u of memoryEasyBuyUnions.values()) {
        if (!map.has(u.id)) map.set(u.id, u);
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async function persistEasyBuyUnionToPb(
    union: ServerEasyBuyUnion,
    isCreate: boolean,
    suToken: string | null
  ): Promise<ServerEasyBuyUnion> {
    if (suToken) {
      await ensurePbEasyBuyCollectionsOnServer(suToken);
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    const body = JSON.stringify({
      name: union.name,
      creatorUserId: union.creatorUserId,
      creatorUid: union.creatorUid,
      creatorName: union.creatorName,
      creatorPhone: union.creatorPhone,
      membersJson: JSON.stringify(union.members),
      minMembers: union.minMembers,
      status: union.status,
      rejectionReason: union.rejectionReason || '',
      reviewedBy: union.reviewedBy || '',
      reviewedAt: union.reviewedAt || '',
    });
    try {
      if (isCreate) {
        const res = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/easybuy_unions/records`, {
          method: 'POST',
          headers,
          body,
        });
        if (res.ok) {
          const rec = (await res.json()) as any;
          const saved = parsePbUnionRow(rec);
          memoryEasyBuyUnions.delete(union.id);
          memoryEasyBuyUnions.set(saved.id, saved);
          return saved;
        }
      } else {
        const res = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/easybuy_unions/records/${encodeURIComponent(union.id)}`,
          { method: 'PATCH', headers, body }
        );
        if (res.ok) {
          const rec = (await res.json()) as any;
          const saved = parsePbUnionRow(rec);
          memoryEasyBuyUnions.set(saved.id, saved);
          return saved;
        }
      }
    } catch {
      // fallback below
    }
    memoryEasyBuyUnions.set(union.id, union);
    return union;
  }

  async function notifyUnionMembersInPb(
    union: ServerEasyBuyUnion,
    title: string,
    message: string,
    suToken: string | null
  ): Promise<void> {
    if (!suToken || !Array.isArray(union.members) || union.members.length === 0) return;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    await Promise.allSettled(
      union.members.map(async (m) => {
        if (!m.userId) return;
        await fetch(`${POCKETBASE_UPSTREAM}/api/collections/notifications/records`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            user_id: m.userId,
            title,
            message,
            type: 'easybuy_union',
            read: false,
          }),
        }).catch(() => {});
      })
    );
  }

  let usersStarSchemaEnsured = false;

  async function ensureUsersStarFieldsInPb(suToken: string | null): Promise<void> {
    if (usersStarSchemaEnsured || !suToken) return;
    try {
      const colRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${suToken}`, Accept: 'application/json' },
      });
      if (!colRes.ok) return;
      const colData = (await colRes.json()) as any;
      const existingFields: any[] = Array.isArray(colData?.fields)
        ? colData.fields
        : Array.isArray(colData?.schema)
        ? colData.schema
        : [];
      const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
      const needed: Array<{ name: string; type: string }> = [
        { name: 'stars', type: 'number' },
        { name: 'star_level', type: 'text' },
        { name: 'star_level_celebrated', type: 'number' },
        { name: 'total_transactions', type: 'number' },
        { name: 'total_referrals', type: 'number' },
        { name: 'wallet_balance', type: 'number' },
        { name: 'easybuy_balance', type: 'number' },
      ].filter((f) => !existingNames.has(f.name));

      if (needed.length === 0) {
        usersStarSchemaEnsured = true;
        return;
      }

      const payloadKey = Array.isArray(colData?.fields) ? 'fields' : 'schema';
      const patchRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${suToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          [payloadKey]: [...existingFields, ...needed],
        }),
      });
      if (patchRes.ok) {
        usersStarSchemaEnsured = true;
      }
    } catch {
      // non-fatal
    }
  }

  async function persistUserStarsToPb(
    userRecord: any,
    stars: 1 | 2 | 3 | 4 | 5,
    level: string,
    totalTransactions: number,
    totalReferrals: number,
    suToken: string | null
  ): Promise<boolean> {
    if (!suToken || !userRecord?.id) return false;
    const prevStars = Number(userRecord.stars ?? 0);
    const prevLevel = String(userRecord.star_level || '');
    const prevTx = Number(userRecord.total_transactions ?? -1);
    const prevRef = Number(userRecord.total_referrals ?? -1);
    if (
      prevStars === stars &&
      prevLevel === level &&
      prevTx === totalTransactions &&
      prevRef === totalReferrals
    ) {
      return false;
    }
    try {
      await ensureUsersStarFieldsInPb(suToken);
      const updRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(String(userRecord.id))}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${suToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            stars,
            star_level: level,
            total_transactions: totalTransactions,
            total_referrals: totalReferrals,
          }),
        }
      );
      return updRes.ok;
    } catch {
      return false;
    }
  }

  async function computeUserStarMetricsFromPb(
    matched: any,
    suToken: string | null,
    syncBackToUsers = true
  ) {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    const safeUserId = escapePbFilterString(String(matched.id));

    // Always read live singleton star settings from PocketBase — never trust stale memory cache
    const starStore = await loadStarLevelsFromPb(POCKETBASE_UPSTREAM, suToken, true);

    // Fetch qualifying SUCCESSFUL transactions (Buy Data, Airtime, Electricity, Exam PIN, Fund Wallet, EasyBuy payment) & referrals
    let totalTransactions = 0;
    let totalReferrals = 0;

    const [txResult, refResult] = await Promise.all([
      (async () => {
        try {
          const txFilter = encodeURIComponent(`user_id = "${safeUserId}"`);
          let page = 1;
          let count = 0;
          while (page <= 10) {
            const txRes = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/transactions/records?page=${page}&perPage=200&fields=id,status,type,category,service,title&filter=${txFilter}`,
              { method: 'GET', headers }
            );
            if (!txRes.ok) break;
            const txData = (await txRes.json()) as any;
            const items = Array.isArray(txData?.items) ? txData.items : [];
            for (const item of items) {
              if (isQualifyingSuccessfulStarTransaction(item)) count++;
            }
            const totalPages = Number(txData?.totalPages || 1);
            if (page >= totalPages || items.length < 200) break;
            page++;
          }
          return count;
        } catch {
          // non-fatal
        }
        return 0;
      })(),
      (async () => {
        try {
          const refFilter = encodeURIComponent(`referrer_id = "${safeUserId}"`);
          const refRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/referrals/records?perPage=1&fields=id&filter=${refFilter}`,
            { method: 'GET', headers }
          );
          if (refRes.ok) {
            const refData = (await refRes.json()) as any;
            const totalItems = Number(refData?.totalItems);
            if (Number.isFinite(totalItems) && totalItems >= 0) return totalItems;
            if (Array.isArray(refData?.items)) return refData.items.length;
          }
        } catch {
          // non-fatal
        }
        return 0;
      })(),
    ]);

    totalTransactions = txResult;
    totalReferrals = refResult;

    const prevStars = Math.max(0, Math.floor(Number(matched.stars ?? 0)));
    const prevLevel = String(matched.star_level || '').trim();
    const lastCelebratedStar = Math.max(0, Math.floor(Number(matched.star_level_celebrated ?? 0)));

    // Single Source of Truth formula using live PocketBase singleton Star Levels
    const activeLevels = starStore.starLevels;
    const starProgress = buildServerStarProgress(totalTransactions, starStore);
    const finalStars = starProgress.stars;
    const finalLevel = starProgress.level;

    // Only treat as a genuine level-up when star exceeds BOTH previous stored star AND last celebrated star!
    // Prevents repeat LEVEL UP popups after recalculation flips or page reloads.
    const genuineIncrease =
      (prevStars >= 1 && finalStars > prevStars) || (lastCelebratedStar >= 1 && finalStars > lastCelebratedStar);
    const upgraded = genuineIncrease && finalStars > lastCelebratedStar && finalStars > 1;

    if (syncBackToUsers && suToken) {
      await persistUserStarsToPb(
        matched,
        finalStars,
        finalLevel,
        totalTransactions,
        totalReferrals,
        suToken
      ).catch(() => false);

      // Initialize star_level_celebrated on first sync for Star 1+ users who haven't been tracked yet
      // so existing Star 2+ users don't get spammed with a fake LEVEL UP popup on first load.
      if (lastCelebratedStar === 0 && !upgraded && finalStars >= 1) {
        ensureUsersStarFieldsInPb(suToken)
          .then(() =>
            fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(String(matched.id))}`,
              {
                method: 'PATCH',
                headers: {
                  Authorization: `Bearer ${suToken}`,
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                },
                body: JSON.stringify({ star_level_celebrated: finalStars }),
              }
            )
          )
          .catch(() => {});
      }

      if (upgraded && prevStars >= 1 && finalStars > prevStars) {
        fetch(`${POCKETBASE_UPSTREAM}/api/collections/notifications/records`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${suToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            user_id: String(matched.id),
            title: `Congratulations! You reached ${finalLevel} - Star ${finalStars}`,
            message: `Congratulations! You are now ${finalLevel} - Star ${finalStars} with ${totalTransactions} successful transactions.`,
            type: 'star_upgrade',
            read: false,
          }),
        }).catch(() => {});
      }
    }

    return {
      stars: finalStars,
      level: finalLevel,
      totalTransactions,
      totalReferrals,
      upgraded,
      lastCelebratedStar: lastCelebratedStar || finalStars,
      previousStars: prevStars >= 1 ? prevStars : undefined,
      previousLevel: prevLevel || undefined,
      starLevels: activeLevels,
      starProgress,
      settingsVersion: starStore.version,
      settingsUpdatedAt: starStore.updatedAt,
      settingsUpdatedBy: starStore.updatedBy,
    };
  }

  async function lookupUserByUidOnServer(rawUid: string, suToken: string | null) {
    const clean = String(rawUid || '').trim();
    if (!clean) return null;
    const upper = clean.toUpperCase();
    const digits = clean.replace(/\D/g, '');
    const last10 = digits.length >= 10 ? digits.slice(-10) : '';

    try {
      const users = await fetchAllPbCollectionRecords('users', suToken || '');
      const matched = users.find((u: any) => {
        const refCode = String(u.referral_code || u.referralCode || u.uid || '').trim().toUpperCase();
        const uId = String(u.id || '').trim().toUpperCase();
        const uPhoneDigits = String(u.phone || u.phone_number || '').replace(/\D/g, '');
        const fallbackCode = uPhoneDigits.length >= 4 ? `NAZ-${uPhoneDigits.slice(-4)}` : '';
        return (
          (refCode && refCode === upper) ||
          (fallbackCode && fallbackCode === upper) ||
          (uId && uId === upper) ||
          (last10 && uPhoneDigits.endsWith(last10))
        );
      });

      if (!matched) return null;

      const metrics = await computeUserStarMetricsFromPb(matched, suToken, true);
      const phoneStr = String(matched.phone || matched.phone_number || '');
      const resolvedUid =
        String(matched.referral_code || matched.referralCode || matched.uid || '').trim().toUpperCase() ||
        (phoneStr.replace(/\D/g, '').length >= 4 ? `NAZ-${phoneStr.replace(/\D/g, '').slice(-4)}` : String(matched.id));

      return {
        found: true,
        userId: String(matched.id),
        uid: resolvedUid,
        name: String(matched.full_name || matched.name || 'Naznet User').trim(),
        phone: phoneStr,
        photo: sanitizeEasyBuyPhotoUrl(matched.avatar_url || matched.avatar || matched.photo),
        stars: metrics.stars,
        level: metrics.level,
        txCount: metrics.totalTransactions,
        totalTransactions: metrics.totalTransactions,
        totalReferrals: metrics.totalReferrals,
        upgraded: metrics.upgraded,
        lastCelebratedStar: metrics.lastCelebratedStar,
        previousStars: metrics.previousStars,
        previousLevel: metrics.previousLevel,
        starLevels: metrics.starLevels,
        starProgress: metrics.starProgress,
        settingsVersion: metrics.settingsVersion,
        settingsUpdatedAt: metrics.settingsUpdatedAt,
        settingsUpdatedBy: metrics.settingsUpdatedBy,
        eligible: metrics.stars >= 2,
        message:
          metrics.stars < 2
            ? `User Not Eligible - User has ${metrics.stars} Star, Minimum is 2 Stars to join Union`
            : 'Eligible',
      };
    } catch {
      return null;
    }
  }

  // GET EasyBuy Settings (Public read so EasyBuy app & Market cards render star badges & plans)
  app.get('/api/easybuy/settings', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const settings = await fetchEasyBuySettingsFromPb(suToken);
      res.json({ success: true, settings });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to load EasyBuy settings.' });
    }
  });

  // PUT EasyBuy Settings (EasyBuy CEO / Super Admin only among EasyBuy staff)
  app.put('/api/easybuy/settings', async (req: Request, res: Response) => {
    try {
      const ebStaff = resolveEasyBuyStaffFromRequest(req);
      const staffCaller = ebStaff ? null : await resolveStaffCaller(req);
      const isPbAdmin = ebStaff || staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        ebStaff?.role === 'easybuy_ceo' ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(ebStaff || staffCaller ? 403 : 401).json({
          message: 'Access Denied: Only EasyBuy CEO / Super Admin can update EasyBuy settings.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const existing = await fetchEasyBuySettingsFromPb(suToken);
      const actorName = ebStaff?.name || staffCaller?.staffName || 'Super Admin';
      const nextSettings = normalizeServerEasyBuySettings({
        ...existing,
        ...(req.body || {}),
        updatedBy: actorName,
        updatedAt: new Date().toISOString(),
      });

      if (suToken) {
        await ensurePbEasyBuyCollectionsOnServer(suToken);
        const pbHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        };
        const pbPayload = {
          settingKey: 'default',
          settingsJson: JSON.stringify(nextSettings),
          updatedBy: actorName,
        };
        let persisted = false;
        if (existing.id) {
          const patchRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records/${encodeURIComponent(existing.id)}`,
            { method: 'PATCH', headers: pbHeaders, body: JSON.stringify(pbPayload) }
          ).catch(() => null);
          if (patchRes?.ok) {
            const rec = (await patchRes.json()) as any;
            nextSettings.id = String(rec.id || existing.id);
            persisted = true;
          }
        }
        if (!persisted) {
          const createRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records`,
            { method: 'POST', headers: pbHeaders, body: JSON.stringify(pbPayload) }
          ).catch(() => null);
          if (createRes?.ok) {
            const rec = (await createRes.json()) as any;
            nextSettings.id = String(rec.id || '');
          }
        }
      }

      memoryEasyBuySettings = nextSettings;
      await appendServerStaffLog(
        {
          staff: staffCaller?.staffId || 'ADMIN',
          staffName: actorName,
          staffCode: staffCaller?.staffCode || 'ADMIN',
          role: staffCaller?.role || 'super_admin',
          action: 'Updated EasyBuy Settings',
          details: `Down: ${nextSettings.downPercent}% | Active Durations: ${nextSettings.durations
            .filter((d) => d.enabled)
            .map((d) => `${d.weeks}w(${d.interestPercent}%)`)
            .join(', ')}`,
        },
        suToken
      );

      res.json({ success: true, settings: nextSettings });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to save EasyBuy settings.' });
    }
  });

  // Lookup Union Member by UID (e.g. NAZ-818899) -> returns Name + Photo + Stars + Eligibility
  app.get('/api/easybuy/lookup-member/:uid', async (req: Request, res: Response) => {
    try {
      const uid = String(req.params.uid || '').trim();
      if (!uid || uid.length < 3 || uid.length > 64) {
        res.status(400).json({ found: false, message: 'Enter a valid Member UID (e.g. NAZ-818899).' });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const found = await lookupUserByUidOnServer(uid, suToken);
      if (!found) {
        res.status(404).json({ found: false, message: `No Naznet member found with UID "${uid.toUpperCase()}".` });
        return;
      }
      res.json(found);
    } catch (err: any) {
      res.status(500).json({ found: false, message: err?.message || 'Member lookup failed.' });
    }
  });

  // Sync a single user's calculated stars into PocketBase `users` (called on login & Home load)
  // Always calculates strictly on the server from PocketBase records — never trusts client star values
  app.post('/api/users/sync-stars', async (req: Request, res: Response) => {
    try {
      const targetKey = String(req.body?.userId || req.body?.uid || '').trim();
      if (!targetKey || targetKey.length < 3 || targetKey.length > 64) {
        res.status(400).json({ success: false, message: 'Valid userId or uid is required.' });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const found = await lookupUserByUidOnServer(targetKey, suToken);
      if (!found) {
        res.status(404).json({ success: false, message: 'User not found.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        userId: found.userId,
        uid: found.uid,
        stars: found.stars,
        level: found.level,
        totalTransactions: found.totalTransactions,
        totalReferrals: found.totalReferrals,
        upgraded: Boolean((found as any).upgraded),
        lastCelebratedStar: Number((found as any).lastCelebratedStar || 0),
        previousStars: (found as any).previousStars,
        previousLevel: (found as any).previousLevel,
        starLevels: (found as any).starLevels || getCachedStarLevels(),
        starProgress: (found as any).starProgress,
        settingsVersion: (found as any).settingsVersion,
        settingsUpdatedAt: (found as any).settingsUpdatedAt,
        settingsUpdatedBy: (found as any).settingsUpdatedBy,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to sync user stars.' });
    }
  });

  // Persists the highest star tier whose LEVEL UP popup the user has already seen (shared across web & app)
  app.post('/api/users/acknowledge-star-upgrade', async (req: Request, res: Response) => {
    try {
      const userId = String(req.body?.userId || '').trim();
      const stars = Math.floor(Number(req.body?.stars || 0));
      if (!userId || userId.length < 3 || userId.length > 64 || !Number.isFinite(stars) || stars < 1 || stars > 5) {
        res.status(400).json({ success: false, message: 'Valid userId and stars (1-5) are required.' });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (!suToken) {
        res.status(503).json({ success: false, message: 'Database connection unavailable.' });
        return;
      }
      await ensureUsersStarFieldsInPb(suToken);
      const getRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(userId)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${suToken}`, Accept: 'application/json' },
          cache: 'no-store',
        }
      );
      if (!getRes.ok) {
        res.status(404).json({ success: false, message: 'User not found.' });
        return;
      }
      const uRec = (await getRes.json()) as any;
      const existing = Math.max(0, Math.floor(Number(uRec?.star_level_celebrated ?? 0)));
      const nextCelebrated = Math.max(existing, stars);
      if (nextCelebrated !== existing) {
        const patchRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(userId)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${suToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({ star_level_celebrated: nextCelebrated }),
          }
        );
        if (!patchRes.ok) {
          res.status(500).json({ success: false, message: 'Failed to save celebrated star level.' });
          return;
        }
      }
      res.json({ success: true, starLevelCelebrated: nextCelebrated });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to acknowledge star upgrade.' });
    }
  });

  // Ensure PocketBase `users` collection has `preferred_theme` text column for EasyBuy & Market theme persistence
  let preferredThemeColumnEnsured = false;
  async function ensurePreferredThemeFieldOnUsers(suToken: string): Promise<void> {
    if (preferredThemeColumnEnsured || !suToken) return;
    try {
      const colRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
      });
      if (!colRes.ok) return;
      const colJson = (await colRes.json()) as any;
      const existingFields: any[] = Array.isArray(colJson?.fields)
        ? colJson.fields
        : Array.isArray(colJson?.schema)
        ? colJson.schema
        : [];
      const hasField = existingFields.some((f: any) => f?.name === 'preferred_theme');
      if (hasField) {
        preferredThemeColumnEnsured = true;
        return;
      }
      const fieldKey = Array.isArray(colJson?.fields) ? 'fields' : 'schema';
      const nextFields = [
        ...existingFields,
        {
          name: 'preferred_theme',
          type: 'text',
          required: false,
          presentable: false,
        },
      ];
      const patchRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users`, {
        method: 'PATCH',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify({ [fieldKey]: nextFields }),
      });
      if (patchRes.ok) {
        preferredThemeColumnEnsured = true;
      }
    } catch {
      // Non-fatal; schema may already include field or DB may be temporarily unreachable
    }
  }

  async function resolveAuthenticatedPbUserFromReq(
    req: Request
  ): Promise<{ id: string; record: any; token: string } | null> {
    const rawAuthHeader = String(req.headers['authorization'] || '').trim();
    const bearerToken = rawAuthHeader.replace(/^Bearer\s+/i, '').trim();
    if (!bearerToken || bearerToken.startsWith('nznstaff.')) return null;
    try {
      const authCheck = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users/auth-refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
      });
      if (!authCheck.ok) return null;
      const authJson = (await authCheck.json()) as any;
      const id = String(authJson?.record?.id || '').trim();
      if (!id) return null;
      return { id, record: authJson.record, token: bearerToken };
    } catch {
      return null;
    }
  }

  // GET user's saved EasyBuy & Naznet Market theme (`dark-purple` | `milk`)
  app.get('/api/users/preferred-theme', async (req: Request, res: Response) => {
    try {
      const caller = await resolveAuthenticatedPbUserFromReq(req);
      if (!caller) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }
      const rawTheme = String(caller.record?.preferred_theme || '').trim().toLowerCase();
      const preferred_theme = rawTheme === 'milk' ? 'milk' : 'dark-purple';
      res.json({ success: true, preferred_theme });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load theme preference.' });
    }
  });

  // POST user's chosen EasyBuy & Naznet Market theme (`dark-purple` | `milk`) into PocketBase `users.preferred_theme`
  app.post('/api/users/preferred-theme', async (req: Request, res: Response) => {
    try {
      const requested = String(req.body?.preferred_theme || '').trim().toLowerCase();
      if (requested !== 'dark-purple' && requested !== 'milk') {
        res.status(400).json({
          success: false,
          message: 'preferred_theme must be "dark-purple" or "milk".',
        });
        return;
      }

      const caller = await resolveAuthenticatedPbUserFromReq(req);
      if (!caller) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (suToken) {
        await ensurePreferredThemeFieldOnUsers(suToken);
      }

      const patchToken = suToken || caller.token;
      const patchRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(caller.id)}`,
        {
          method: 'PATCH',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${patchToken}`,
          },
          body: JSON.stringify({ preferred_theme: requested }),
        }
      );

      if (!patchRes.ok) {
        const errText = await patchRes.text().catch(() => '');
        res.status(502).json({
          success: false,
          message: errText || 'Failed to persist theme preference.',
        });
        return;
      }

      res.json({ success: true, preferred_theme: requested });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to save theme preference.' });
    }
  });

  // Admin-only: Recalculate and sync star ratings for ALL users in PocketBase `users`
  app.post('/api/admin/recalculate-all-stars', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(staffCaller ? 403 : 401).json({
          success: false,
          message: 'Access Denied: Only Admin can recalculate all user stars.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      if (!suToken) {
        res.status(503).json({
          success: false,
          message: 'PocketBase Admin connection required to persist recalculated stars.',
        });
        return;
      }

      await ensureUsersStarFieldsInPb(suToken);

      const [users, allTransactions, allReferrals] = await Promise.all([
        fetchAllPbCollectionRecords('users', suToken),
        fetchAllPbCollectionRecords('transactions', suToken),
        fetchAllPbCollectionRecords('referrals', suToken),
      ]);

      // Always force-reload the single database star settings record and pin its version for this run
      const starStore = await loadStarLevelsFromPb(POCKETBASE_UPSTREAM, suToken, true);
      const runVersion = starStore.version;
      const activeLevels = starStore.starLevels;

      const txCountByUser = new Map<string, number>();
      for (const tx of allTransactions) {
        const uid = String(tx?.user_id || '').trim();
        if (!uid) continue;
        if (!isQualifyingSuccessfulStarTransaction(tx)) continue;
        txCountByUser.set(uid, (txCountByUser.get(uid) || 0) + 1);
      }

      const refCountByUser = new Map<string, number>();
      for (const ref of allReferrals) {
        const rid = String(ref?.referrer_id || '').trim();
        if (!rid) continue;
        refCountByUser.set(rid, (refCountByUser.get(rid) || 0) + 1);
      }

      let updatedCount = 0;
      let upgradedCount = 0;
      for (const u of users) {
        const uid = String(u?.id || '').trim();
        if (!uid) continue;
        // Guard against stale recalculation overwriting newer admin settings
        const liveCheck = await loadStarLevelsFromPb(POCKETBASE_UPSTREAM, suToken, true);
        if (liveCheck.version > runVersion) {
          res.status(409).json({
            success: false,
            message: `Recalculation aborted because newer Star Levels settings (v${liveCheck.version}) were saved mid-run.`,
          });
          return;
        }
        const prevStars = Math.max(0, Math.floor(Number(u.stars ?? 0)));
        const txCount = txCountByUser.get(uid) || 0;
        const refCount = refCountByUser.get(uid) || 0;
        const computed = computeServerUserStars(txCount, activeLevels);
        const changed = await persistUserStarsToPb(
          u,
          computed.stars,
          computed.level,
          txCount,
          refCount,
          suToken
        );
        if (changed) updatedCount++;
        if (prevStars >= 1 && computed.stars > prevStars) {
          upgradedCount++;
          fetch(`${POCKETBASE_UPSTREAM}/api/collections/notifications/records`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${suToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              user_id: uid,
              title: `Congratulations! You reached ${computed.level} - Star ${computed.stars}`,
              message: `Congratulations! You are now ${computed.level} - Star ${computed.stars} with ${txCount} successful transactions.`,
              type: 'star_upgrade',
              read: false,
            }),
          }).catch(() => {});
        }
      }

      res.json({
        success: true,
        totalUsers: users.length,
        updatedCount,
        upgradedCount,
        starLevels: activeLevels,
        message: `Recalculated stars for ${users.length} users (${updatedCount} updated, ${upgradedCount} upgraded).`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to recalculate all user stars.',
      });
    }
  });

  // List EasyBuy Unions (Admin sees all when all=1; User sees unions they created or belong to)
  app.get('/api/easybuy/unions', async (req: Request, res: Response) => {
    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const allUnions = await fetchAllEasyBuyUnionsFromPb(suToken);
      const wantsAll = String(req.query.all || '') === '1';

      if (wantsAll) {
        const staffCaller = await resolveStaffCaller(req);
        const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
        const canSeeAll =
          isPbAdmin ||
          (Boolean(staffCaller) &&
            ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
        if (!canSeeAll) {
          res.status(staffCaller ? 403 : 401).json({ message: 'Admin authentication required.' });
          return;
        }
        const adminSuToken =
          suToken || (isPbAdmin ? await resolveServerPbSuperuserToken(req, true) : '');
        const adminUnions =
          adminSuToken && adminSuToken !== suToken
            ? await fetchAllEasyBuyUnionsFromPb(adminSuToken)
            : allUnions;
        res.setHeader('Cache-Control', 'no-store');
        const statusFilter = String(req.query.status || '').trim().toLowerCase();
        const filteredItems =
          statusFilter && statusFilter !== 'all'
            ? adminUnions.filter((u) => u.status === statusFilter)
            : adminUnions;
        res.json({ success: true, items: filteredItems });
        return;
      }

      const userId = String(req.query.userId || '').trim();
      const uid = String(req.query.uid || '').trim().toUpperCase();
      const phoneDigits = String(req.query.phone || '').replace(/\D/g, '').slice(-10);

      res.setHeader('Cache-Control', 'no-store');
      if (!userId && !uid && !phoneDigits) {
        res.json({ success: true, items: [] });
        return;
      }

      const mine = allUnions.filter((u) => {
        const creatorMatch =
          (userId && u.creatorUserId === userId) ||
          (uid && u.creatorUid.toUpperCase() === uid) ||
          (phoneDigits && u.creatorPhone.replace(/\D/g, '').endsWith(phoneDigits));
        const memberMatch = u.members.some(
          (m) =>
            (userId && m.userId === userId) ||
            (uid && m.uid.toUpperCase() === uid) ||
            (phoneDigits && m.phone.replace(/\D/g, '').endsWith(phoneDigits))
        );
        return creatorMatch || memberMatch;
      });
      res.json({ success: true, items: mine });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to load unions.' });
    }
  });

  // Admin-only: Sync / Recover Unions in PocketBase `easybuy_unions`
  // Normalizes statuses (waiting_members / pending_admin / active / rejected) and migrates any legacy unions
  app.post('/api/easybuy/unions/sync-recover', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(staffCaller ? 403 : 401).json({
          success: false,
          message: 'Access Denied: Only Admin can sync or recover Unions.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
      if (suToken) await ensurePbEasyBuyCollectionsOnServer(suToken);

      const existing = await fetchAllEasyBuyUnionsFromPb(suToken);
      const existingByNameAndCreator = new Set(
        existing.map((u) => `${u.name.trim().toLowerCase()}::${u.creatorUid.trim().toUpperCase()}`)
      );

      let recoveredCount = 0;
      let fixedCount = 0;

      // 1. Migrate any legacy local unions passed in body if not already in PocketBase
      const legacyList: any[] = Array.isArray(req.body?.legacyUnions) ? req.body.legacyUnions : [];
      for (const raw of legacyList) {
        const unionName = String(raw?.name || raw?.unionName || '').trim();
        const creatorUid = String(raw?.creatorUid || raw?.creatorUID || '').trim().toUpperCase();
        if (!unionName) continue;
        const key = `${unionName.toLowerCase()}::${creatorUid}`;
        if (existingByNameAndCreator.has(key)) continue;
        const parsed = parsePbUnionRow({ ...raw, id: `legacy_${Date.now()}` });
        await persistEasyBuyUnionToPb(parsed, true, suToken);
        existingByNameAndCreator.add(key);
        recoveredCount++;
      }

      // 2. Audit every union in PocketBase and fix any stale `forming` or unpromoted 5/5 approved union
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_unions/records?perPage=200`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const rawItems = Array.isArray(data?.items) ? data.items : [];
        for (const r of rawItems) {
          const parsed = parsePbUnionRow(r);
          const rawStatus = String(r.status || '').trim().toLowerCase();
          if (rawStatus !== parsed.status) {
            await persistEasyBuyUnionToPb(parsed, false, suToken);
            fixedCount++;
          }
        }
      }

      const refreshed = await fetchAllEasyBuyUnionsFromPb(suToken);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        totalUnions: refreshed.length,
        pendingAdminCount: refreshed.filter((u) => u.status === 'pending_admin').length,
        recoveredCount,
        fixedCount,
        items: refreshed,
        message: `Synced ${refreshed.length} union(s) from PocketBase (${recoveredCount} recovered, ${fixedCount} status fixed).`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to sync/recover unions.',
      });
    }
  });

  // Create Union Loan (Requires >= 5 members including creator; every member >= 2 stars)
  app.post('/api/easybuy/unions', async (req: Request, res: Response) => {
    try {
      const name = String(req.body?.name || '').trim().slice(0, 100);
      const creatorInput = req.body?.creator || {};
      const memberUids: string[] = Array.isArray(req.body?.memberUids)
        ? req.body.memberUids.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];

      if (!name || name.length < 3) {
        res.status(400).json({ message: 'Please enter a Union Name (at least 3 characters).' });
        return;
      }

      const creatorUid = String(creatorInput.uid || '').trim().toUpperCase();
      const creatorUserId = String(creatorInput.userId || '').trim();
      const creatorPhone = String(creatorInput.phone || '').trim();
      if (!creatorUid && !creatorUserId && !creatorPhone) {
        res.status(400).json({ message: 'Creator account information is required.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const existingUnions = await fetchAllEasyBuyUnionsFromPb(suToken);

      const isUserInLiveUnion = (
        identity: { userId?: string; uid?: string; phone?: string },
        excludeUnionId?: string
      ): { union: ServerEasyBuyUnion; role: 'creator' | 'member' } | null => {
        const uId = String(identity.userId || '').trim();
        const uUid = String(identity.uid || '').trim().toUpperCase();
        const uPhone = String(identity.phone || '').replace(/\D/g, '').slice(-10);
        for (const u of existingUnions) {
          if (excludeUnionId && u.id === excludeUnionId) continue;
          if (u.status === 'rejected' || u.status === 'closed') continue;
          const isCreatorMatch =
            (uId && u.creatorUserId === uId) ||
            (uUid && u.creatorUid.toUpperCase() === uUid) ||
            (uPhone && u.creatorPhone.replace(/\D/g, '').endsWith(uPhone));
          if (isCreatorMatch) return { union: u, role: 'creator' };
          const isMemberMatch = u.members.some((m) => {
            if (m.inviteStatus === 'rejected') return false;
            return (
              (uId && m.userId === uId) ||
              (uUid && m.uid.toUpperCase() === uUid) ||
              (uPhone && m.phone.replace(/\D/g, '').endsWith(uPhone))
            );
          });
          if (isMemberMatch) return { union: u, role: 'member' };
        }
        return null;
      };

      // Verify creator on server if found in PB, otherwise use submitted verified profile
      const creatorLookup =
        (creatorUid ? await lookupUserByUidOnServer(creatorUid, suToken) : null) ||
        (creatorPhone ? await lookupUserByUidOnServer(creatorPhone, suToken) : null);

      // ONE GROUP PER USER: Block creating a second union if creator already leads or belongs to any active/pending union
      const creatorExistingUnion = isUserInLiveUnion({
        userId: creatorLookup?.userId || creatorUserId,
        uid: creatorLookup?.uid || creatorUid,
        phone: creatorLookup?.phone || creatorPhone,
      });
      if (creatorExistingUnion) {
        res.status(409).json({
          success: false,
          message: `You already belong to a union (${creatorExistingUnion.union.name}). Leave your current union first.`,
        });
        return;
      }

      const creatorStars = creatorLookup
        ? creatorLookup.stars
        : Math.max(1, Math.min(5, Math.floor(Number(creatorInput.stars) || 1)));
      if (creatorStars < 2) {
        res.status(400).json({
          message: `User Not Eligible - Creator has ${creatorStars} Star, Minimum is 2 Stars to create a Union.`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const members: ServerEasyBuyUnionMember[] = [
        {
          userId: creatorLookup?.userId || creatorUserId || `usr_${Date.now()}`,
          uid: creatorLookup?.uid || creatorUid,
          name: creatorLookup?.name || String(creatorInput.name || 'Union Creator').trim(),
          phone: creatorLookup?.phone || creatorPhone,
          photo: creatorLookup?.photo || sanitizeEasyBuyPhotoUrl(creatorInput.photo),
          stars: creatorStars,
          level: creatorLookup?.level || String(creatorInput.level || 'BRONZE'),
          isCreator: true,
          inviteStatus: 'approved',
          respondedAt: nowIso,
        },
      ];

      const seenUids = new Set<string>([members[0].uid.toUpperCase()]);
      for (const rawUid of memberUids) {
        const found = await lookupUserByUidOnServer(rawUid, suToken);
        if (!found) {
          res.status(400).json({ message: `Member UID "${rawUid.toUpperCase()}" was not found.` });
          return;
        }
        if (seenUids.has(found.uid.toUpperCase())) continue;
        if (found.stars < 2) {
          res.status(400).json({
            message: `User Not Eligible - ${found.name} has ${found.stars} Star, Minimum is 2 Stars to join Union.`,
          });
          return;
        }
        const memberExisting = isUserInLiveUnion({
          userId: found.userId,
          uid: found.uid,
          phone: found.phone,
        });
        if (memberExisting) {
          res.status(409).json({
            message: `${found.name} (${found.uid}) already belongs to union "${memberExisting.union.name}". Each user can only be in one union at a time.`,
          });
          return;
        }
        seenUids.add(found.uid.toUpperCase());
        members.push({
          userId: found.userId,
          uid: found.uid,
          name: found.name,
          phone: found.phone,
          photo: found.photo,
          stars: found.stars,
          level: found.level,
          isCreator: false,
          inviteStatus: 'pending',
        });
      }

      if (members.length < 5) {
        res.status(400).json({
          message: `Add at least 5 members - Currently ${members.length}/5`,
        });
        return;
      }

      const draft: ServerEasyBuyUnion = {
        id: `ebun_${crypto.randomBytes(6).toString('hex')}`,
        name,
        creatorUserId: members[0].userId,
        creatorUid: members[0].uid,
        creatorName: members[0].name,
        creatorPhone: members[0].phone,
        members,
        minMembers: 5,
        status: 'waiting_members',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const saved = await persistEasyBuyUnionToPb(draft, true, suToken);
      res.status(201).json({
        success: true,
        union: saved,
        message: `Union "${saved.name}" created! Invitations sent to ${saved.members.length - 1} members.`,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to create Union Loan.' });
    }
  });

  // Member Approve or Reject Union Invitation (works for BOTH forming & already-ACTIVE unions!)
  app.post('/api/easybuy/unions/:id/respond', async (req: Request, res: Response) => {
    try {
      const unionId = String(req.params.id || '').trim();
      const decision = String(req.body?.decision || '').trim().toLowerCase();
      const authCaller = await resolveAuthenticatedPbUser(req);
      const userId = String(authCaller?.id || req.body?.userId || '').trim();
      const uid = String(authCaller?.uid || req.body?.uid || '').trim().toUpperCase();
      const phoneDigits = String(authCaller?.phone || req.body?.phone || '').replace(/\D/g, '').slice(-10);

      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ message: 'decision must be approve or reject.' });
        return;
      }
      if (!userId && !uid && !phoneDigits) {
        res.status(400).json({ message: 'Member identity is required.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const all = await fetchAllEasyBuyUnionsFromPb(suToken);
      const target = all.find((u) => u.id === unionId);
      if (!target) {
        res.status(404).json({ message: 'Union not found.' });
        return;
      }

      const memberIdx = target.members.findIndex(
        (m) =>
          (userId && m.userId === userId) ||
          (uid && m.uid.toUpperCase() === uid) ||
          (phoneDigits && m.phone.replace(/\D/g, '').endsWith(phoneDigits))
      );
      if (memberIdx < 0) {
        res.status(403).json({ message: 'You are not a member of this union.' });
        return;
      }
      if (target.members[memberIdx].isCreator) {
        res.status(400).json({ message: 'Union creator is automatically approved.' });
        return;
      }
      if (target.status === 'active' && target.members[memberIdx].inviteStatus === 'approved') {
        res.status(400).json({ message: 'You are already an approved member of this active union.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const wasActive = target.status === 'active';
      let nextMembers = [...target.members];
      let nextStatus: ServerEasyBuyUnion['status'] = target.status;

      if (decision === 'reject') {
        // Remove declined invitee; keep active union active if it was already active
        nextMembers = nextMembers.filter((_, i) => i !== memberIdx);
        nextStatus = wasActive ? 'active' : 'waiting_members';
      } else {
        // ONE GROUP PER USER: ensure responder does not already belong to another active/pending union
        const otherLiveUnion = all.find((u) => {
          if (u.id === target.id) return false;
          if (u.status === 'rejected' || u.status === 'closed') return false;
          const isOtherCreator =
            (userId && u.creatorUserId === userId) ||
            (uid && u.creatorUid.toUpperCase() === uid) ||
            (phoneDigits && u.creatorPhone.replace(/\D/g, '').endsWith(phoneDigits));
          if (isOtherCreator) return true;
          return u.members.some(
            (m) =>
              m.inviteStatus === 'approved' &&
              ((userId && m.userId === userId) ||
                (uid && m.uid.toUpperCase() === uid) ||
                (phoneDigits && m.phone.replace(/\D/g, '').endsWith(phoneDigits)))
          );
        });
        if (otherLiveUnion) {
          res.status(409).json({
            message: `You already belong to union "${otherLiveUnion.name}". Leave your current union first.`,
          });
          return;
        }
        nextMembers[memberIdx] = {
          ...nextMembers[memberIdx],
          inviteStatus: 'approved',
          respondedAt: nowIso,
        };
        if (wasActive) {
          nextStatus = 'active';
        } else {
          const allApproved =
            nextMembers.length >= target.minMembers &&
            nextMembers.every((m) => m.inviteStatus === 'approved');
          nextStatus = allApproved ? 'pending_admin' : 'waiting_members';
        }
      }

      const updated: ServerEasyBuyUnion = {
        ...target,
        members: nextMembers,
        status: nextStatus,
        updatedAt: nowIso,
      };
      const saved = await persistEasyBuyUnionToPb(updated, false, suToken);

      res.json({
        success: true,
        union: saved,
        message:
          decision === 'reject'
            ? wasActive
              ? `You declined the invitation to join "${saved.name}".`
              : `You declined the invitation to "${saved.name}". Creator will need to add a replacement member.`
            : wasActive
            ? `Welcome! You are now an active member of Union "${saved.name}".`
            : saved.status === 'pending_admin'
            ? 'All members approved! Union is now pending Admin approval.'
            : `You approved your membership in "${saved.name}".`,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to respond to union invite.' });
    }
  });

  // Leader adds a replacement or additional member by UID (allowed EVEN AFTER Union is ACTIVE!)
  app.post('/api/easybuy/unions/:id/add-member', async (req: Request, res: Response) => {
    try {
      const unionId = String(req.params.id || '').trim();
      const memberUid = String(req.body?.memberUid || '').trim();
      const authCaller = await resolveAuthenticatedPbUser(req);
      const creatorUserId = String(authCaller?.id || req.body?.creatorUserId || '').trim();
      const creatorUid = String(authCaller?.uid || req.body?.creatorUid || '').trim().toUpperCase();
      const creatorPhone = String(authCaller?.phone || req.body?.creatorPhone || '').replace(/\D/g, '').slice(-10);

      if (!memberUid) {
        res.status(400).json({ message: 'Enter a Member UID to add.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const all = await fetchAllEasyBuyUnionsFromPb(suToken);
      const target = all.find((u) => u.id === unionId);
      if (!target) {
        res.status(404).json({ message: 'Union not found.' });
        return;
      }

      const isCreator =
        (creatorUserId && target.creatorUserId === creatorUserId) ||
        (creatorUid && target.creatorUid.toUpperCase() === creatorUid) ||
        (creatorPhone && target.creatorPhone.replace(/\D/g, '').endsWith(creatorPhone));
      if (!isCreator) {
        res.status(403).json({ message: 'Only the Union Leader (Creator) can add members.' });
        return;
      }
      if (target.status === 'rejected' || target.status === 'closed') {
        res.status(400).json({ message: 'Cannot add members to a closed or rejected union.' });
        return;
      }

      const found = await lookupUserByUidOnServer(memberUid, suToken);
      if (!found) {
        res.status(404).json({ message: `No user found with UID "${memberUid.toUpperCase()}".` });
        return;
      }
      if (found.stars < 2) {
        res.status(400).json({
          message: `User Not Eligible - User has ${found.stars} Star, Minimum is 2 Stars to join Union`,
        });
        return;
      }
      if (target.members.some((m) => m.uid.toUpperCase() === found.uid.toUpperCase() || m.userId === found.userId)) {
        res.status(409).json({ message: `${found.name} is already in this union.` });
        return;
      }
      // ONE GROUP PER USER: block inviting someone who already belongs to another active/pending union
      const otherUnionForInvitee = all.find((u) => {
        if (u.id === target.id) return false;
        if (u.status === 'rejected' || u.status === 'closed') return false;
        const foundPhone = found.phone.replace(/\D/g, '').slice(-10);
        if (
          u.creatorUserId === found.userId ||
          u.creatorUid.toUpperCase() === found.uid.toUpperCase() ||
          (foundPhone && u.creatorPhone.replace(/\D/g, '').endsWith(foundPhone))
        ) {
          return true;
        }
        return u.members.some(
          (m) =>
            m.inviteStatus !== 'rejected' &&
            (m.userId === found.userId ||
              m.uid.toUpperCase() === found.uid.toUpperCase() ||
              (foundPhone && m.phone.replace(/\D/g, '').endsWith(foundPhone)))
        );
      });
      if (otherUnionForInvitee) {
        res.status(409).json({
          message: `${found.name} (${found.uid}) already belongs to union "${otherUnionForInvitee.name}". Each user can only be in one union at a time.`,
        });
        return;
      }

      const nextMembers: ServerEasyBuyUnionMember[] = [
        ...target.members,
        {
          userId: found.userId,
          uid: found.uid,
          name: found.name,
          phone: found.phone,
          photo: found.photo,
          stars: found.stars,
          level: found.level,
          isCreator: false,
          inviteStatus: 'pending',
        },
      ];

      // Preserve ACTIVE status when adding new members to an already-active union!
      const nextStatus: ServerEasyBuyUnion['status'] =
        target.status === 'active' ? 'active' : 'waiting_members';

      const updated: ServerEasyBuyUnion = {
        ...target,
        members: nextMembers,
        status: nextStatus,
        rejectionReason: '',
        updatedAt: new Date().toISOString(),
      };
      const saved = await persistEasyBuyUnionToPb(updated, false, suToken);

      // Send PocketBase notification to the invited member
      if (found.userId) {
        notifySingleEasyBuyUserInPb(
          found.userId,
          `Union Invitation — ${saved.name}`,
          `You were invited to join Union ${saved.name} by Leader ${saved.creatorName}. Open EasyBuy > Union Tab to Accept or Reject.`,
          suToken
        ).catch(() => {});
      }

      res.json({
        success: true,
        union: saved,
        message: `Invite sent to ${found.name} (${found.uid}) for "${saved.name}". They will join once they Accept.`,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to add member.' });
    }
  });

  // Leader removes ONLY a pending invited member (never creator, never approved/active loan member)
  app.post('/api/easybuy/unions/:id/remove-member', async (req: Request, res: Response) => {
    try {
      const caller = await resolveAuthenticatedPbUser(req);
      if (!caller) {
        res.status(401).json({ success: false, message: 'Sign in required.' });
        return;
      }
      const unionId = String(req.params.id || '').trim();
      const memberUid = String(req.body?.memberUid || '').trim().toUpperCase();
      if (!memberUid) {
        res.status(400).json({ success: false, message: 'memberUid is required.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const all = await fetchAllEasyBuyUnionsFromPb(suToken);
      const target = all.find((u) => u.id === unionId);
      if (!target) {
        res.status(404).json({ success: false, message: 'Union not found.' });
        return;
      }

      const callerPhoneDigits = caller.phone.replace(/\D/g, '').slice(-10);
      const isLeader =
        target.creatorUserId === caller.id ||
        (caller.uid && target.creatorUid.toUpperCase() === caller.uid.toUpperCase()) ||
        (callerPhoneDigits && target.creatorPhone.replace(/\D/g, '').endsWith(callerPhoneDigits));
      if (!isLeader) {
        res.status(403).json({
          success: false,
          message: 'Access Denied: Only the Union Leader can remove pending members.',
        });
        return;
      }

      const member = target.members.find((m) => m.uid.toUpperCase() === memberUid);
      if (!member) {
        res.status(404).json({ success: false, message: 'Member not found in this union.' });
        return;
      }
      if (member.isCreator) {
        res.status(400).json({ success: false, message: 'Cannot remove the Union Leader.' });
        return;
      }
      if (member.inviteStatus !== 'pending') {
        res.status(400).json({
          success: false,
          message: 'Only pending invited members can be removed. Approved members cannot be removed.',
        });
        return;
      }

      const nextMembers = target.members.filter((m) => m.uid.toUpperCase() !== memberUid);
      const updated: ServerEasyBuyUnion = {
        ...target,
        members: nextMembers,
        updatedAt: new Date().toISOString(),
      };
      const saved = await persistEasyBuyUnionToPb(updated, false, suToken);
      res.json({
        success: true,
        union: saved,
        message: `Removed pending invite for ${member.name} (${member.uid}).`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to remove pending member.' });
    }
  });

  // LEADER-ONLY UNION DASHBOARD (Also accessible to EasyBuy Union Manager, General Manager & CEO)
  app.get('/api/easybuy/unions/:id/leader-dashboard', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const ebStaff = resolveEasyBuyStaffFromRequest(req);
      const isUnionStaffViewer = Boolean(
        ebStaff && ['easybuy_ceo', 'easybuy_manager', 'easybuy_unions'].includes(ebStaff.role)
      );
      const caller = isUnionStaffViewer ? null : await resolveAuthenticatedPbUser(req);
      if (!isUnionStaffViewer && !caller) {
        res.status(401).json({
          success: false,
          message: 'Please sign in to access the Union Leader Dashboard.',
        });
        return;
      }

      const unionId = String(req.params.id || '').trim();
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const all = await fetchAllEasyBuyUnionsFromPb(suToken);
      const target = all.find((u) => u.id === unionId);
      if (!target) {
        res.status(404).json({ success: false, message: 'Union not found.' });
        return;
      }

      if (!isUnionStaffViewer && caller) {
        const callerPhoneDigits = caller.phone.replace(/\D/g, '').slice(-10);
        const isLeader =
          target.creatorUserId === caller.id ||
          (caller.uid && target.creatorUid.toUpperCase() === caller.uid.toUpperCase()) ||
          (callerPhoneDigits && target.creatorPhone.replace(/\D/g, '').endsWith(callerPhoneDigits));

        if (!isLeader) {
          res.status(403).json({
            success: false,
            message: 'Access Denied: Only the Union Leader can view member payment statuses.',
          });
          return;
        }
      }

      const [settings, allOrders] = await Promise.all([
        fetchEasyBuySettingsFromPb(suToken),
        fetchEasyBuyOrdersFromPb(suToken),
      ]);

      const graceHours = Math.max(0, Number(settings.overdueGraceHours ?? 2));
      const graceMs = graceHours * 60 * 60 * 1000;
      const nowMs = Date.now();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      const approvedMembers = target.members.filter((m) => m.inviteStatus === 'approved');
      const pendingMemberCount = target.members.filter((m) => m.inviteStatus === 'pending').length;

      let totalExpected = 0;
      let totalCollected = 0;
      let totalOutstanding = 0;
      let overdueCount = 0;

      const memberRows = approvedMembers.map((m) => {
        const mUid = m.uid.toUpperCase();
        const mPhone = m.phone.replace(/\D/g, '').slice(-10);
        const allMemberOrders = allOrders.filter((o) => {
          return (
            (m.userId && o.userId === m.userId) ||
            (mUid && String(o.userUID || '').toUpperCase() === mUid) ||
            (mPhone && String(o.customerPhone || '').replace(/\D/g, '').endsWith(mPhone))
          );
        });
        const memberOrders = allMemberOrders.filter(
          (o) => (o.status === 'active' || o.status === 'overdue') && Number(o.remainingBalance || 0) > 0
        );

        const remainingBalance = memberOrders.reduce(
          (s, o) => s + Math.max(0, Number(o.remainingBalance) || 0),
          0
        );

        let amountDue = 0;
        let earliestUnpaidDueMs = Number.POSITIVE_INFINITY;
        let paidThisWeekAmount = 0;
        let lastPaidMs = 0;
        let paidOnTimeRecently = false;
        let hasRecentPayment = false;

        for (const o of memberOrders) {
          const unpaidItem = (o.schedule || []).find((it) => !it.paid);
          const itemDueAmt = Math.max(0, Number(unpaidItem?.amount ?? o.weeklyAmount) || 0);
          amountDue += itemDueAmt;

          const rawDueStr = unpaidItem?.dueDate || o.nextDueDate;
          const parsedDueMs = rawDueStr ? Date.parse(String(rawDueStr)) : NaN;
          if (Number.isFinite(parsedDueMs) && parsedDueMs < earliestUnpaidDueMs) {
            earliestUnpaidDueMs = parsedDueMs;
          }
        }

        // Check payment history across this member's orders for current 7-day cycle
        for (const o of allMemberOrders) {
          for (const item of o.schedule || []) {
            if (!item.paid || !item.paidAt) continue;
            const pMs = Date.parse(item.paidAt);
            if (!Number.isFinite(pMs)) continue;
            if (pMs > lastPaidMs) lastPaidMs = pMs;
            if (nowMs - pMs <= sevenDaysMs) {
              hasRecentPayment = true;
              paidThisWeekAmount += Math.max(0, Number(item.amount) || 0);
              const itemDueMs = Date.parse(String(item.dueDate || ''));
              if (!Number.isFinite(itemDueMs) || pMs <= itemDueMs + graceMs) {
                paidOnTimeRecently = true;
              }
            }
          }
        }

        const hasActiveLoan = memberOrders.length > 0 && remainingBalance > 0;
        const hasValidDue = Number.isFinite(earliestUnpaidDueMs);
        const nextDueIso = hasActiveLoan && hasValidDue ? new Date(earliestUnpaidDueMs).toISOString() : null;
        const nextDueLabel = nextDueIso ? formatServerEasyBuyDueDateTime(nextDueIso) : '-';

        let statusForThisWeek: 'paid_on_time' | 'paid' | 'overdue' | 'pending' | 'no_loan' = 'no_loan';
        let isOverdue = false;
        let isInGracePeriod = false;

        if (!hasActiveLoan) {
          statusForThisWeek = 'no_loan';
        } else if (hasValidDue && nowMs > earliestUnpaidDueMs + graceMs) {
          // Member's own due date + grace period has passed without paying this installment
          statusForThisWeek = 'overdue';
          isOverdue = true;
        } else if (hasRecentPayment && (!hasValidDue || earliestUnpaidDueMs > nowMs)) {
          // Member already paid their installment for this cycle and next due is in the future
          statusForThisWeek = paidOnTimeRecently ? 'paid_on_time' : 'paid';
        } else {
          // Not yet paid, and still before (or within grace period of) their own due date/time
          statusForThisWeek = 'pending';
          if (hasValidDue && nowMs > earliestUnpaidDueMs && nowMs <= earliestUnpaidDueMs + graceMs) {
            isInGracePeriod = true;
          }
        }

        if (hasActiveLoan) {
          if (statusForThisWeek === 'paid_on_time' || statusForThisWeek === 'paid') {
            const cycleAmt = Math.max(amountDue, paidThisWeekAmount);
            totalExpected += cycleAmt;
            totalCollected += Math.min(cycleAmt, paidThisWeekAmount);
          } else {
            totalExpected += amountDue;
            totalOutstanding += amountDue;
          }
          if (isOverdue) overdueCount += 1;
        }

        return {
          userId: m.userId,
          uid: m.uid,
          name: m.name,
          phone: m.phone,
          photo: m.photo,
          stars: m.stars,
          level: m.level,
          isCreator: m.isCreator,
          inviteStatus: m.inviteStatus,
          nextDueDate: nextDueIso,
          nextDueLabel,
          amountDue: hasActiveLoan ? amountDue : 0,
          paidThisWeekAmount,
          activeLoanCount: memberOrders.length,
          remainingBalance,
          statusForThisWeek,
          isInGracePeriod,
          isOverdue,
          lastPaidDate: lastPaidMs > 0 ? new Date(lastPaidMs).toISOString() : null,
        };
      });

      res.json({
        success: true,
        unionId: target.id,
        unionName: target.name,
        overdueGraceHours: graceHours,
        scheduleRule: 'Weekly Due = 7 days from Loan Approval Date',
        summary: {
          totalExpected,
          totalCollected,
          totalOutstanding,
          overdueCount,
          approvedMemberCount: approvedMembers.length,
          pendingMemberCount,
        },
        members: memberRows,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to load Union Leader Dashboard.',
      });
    }
  });

  // Admin Approve or Reject Union Loan
  app.post('/api/easybuy/unions/:id/admin-review', async (req: Request, res: Response) => {
    try {
      const ebStaff = resolveEasyBuyStaffFromRequest(req);
      const staffCaller = ebStaff ? null : await resolveStaffCaller(req);
      const isPbAdmin = ebStaff || staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        Boolean(ebStaff && ['easybuy_ceo', 'easybuy_manager', 'easybuy_unions'].includes(ebStaff.role)) ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(ebStaff || staffCaller ? 403 : 401).json({
          message: 'Access Denied: Only EasyBuy Union Manager, General Manager, or CEO can approve/reject Unions.',
        });
        return;
      }

      const unionId = String(req.params.id || '').trim();
      const decision = String(req.body?.decision || '').trim().toLowerCase();
      const reason = String(req.body?.reason || '').trim().slice(0, 300);
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ message: 'decision must be approve or reject.' });
        return;
      }
      if (decision === 'reject' && !reason) {
        res.status(400).json({ message: 'Please enter a rejection reason.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
      const all = await fetchAllEasyBuyUnionsFromPb(suToken);
      const target = all.find((u) => u.id === unionId);
      if (!target) {
        res.status(404).json({ message: 'Union not found.' });
        return;
      }

      if (decision === 'approve') {
        const approvedCount = target.members.filter((m) => m.inviteStatus === 'approved').length;
        if (target.members.length < target.minMembers || approvedCount < target.members.length) {
          res.status(400).json({
            message: `Cannot approve yet: All ${target.minMembers}+ members must approve first (${approvedCount}/${target.members.length} approved).`,
          });
          return;
        }
      }

      const reviewer = staffCaller?.staffName || 'Super Admin';
      const nowIso = new Date().toISOString();
      const updated: ServerEasyBuyUnion = {
        ...target,
        status: decision === 'approve' ? 'active' : 'rejected',
        rejectionReason: decision === 'reject' ? reason : '',
        reviewedBy: reviewer,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      };
      const saved = await persistEasyBuyUnionToPb(updated, false, suToken);

      // Notify all union members in PocketBase
      if (decision === 'approve') {
        notifyUnionMembersInPb(
          saved,
          `Union "${saved.name}" Approved`,
          `Your Union ${saved.name} is now ACTIVE, you can apply for loan.`,
          suToken
        ).catch(() => {});
      } else {
        notifyUnionMembersInPb(
          saved,
          `Union "${saved.name}" Rejected`,
          `Your Union ${saved.name} was rejected by Admin: ${reason}`,
          suToken
        ).catch(() => {});
      }

      await appendServerStaffLog(
        {
          staff: staffCaller?.staffId || 'ADMIN',
          staffName: reviewer,
          staffCode: staffCaller?.staffCode || 'ADMIN',
          role: staffCaller?.role || 'super_admin',
          action: decision === 'approve' ? 'Approved EasyBuy Union' : 'Rejected EasyBuy Union',
          details: `Union "${saved.name}" (${saved.members.length} members)${reason ? ` — ${reason}` : ''}`,
        },
        suToken
      );

      res.json({
        success: true,
        union: saved,
        message:
          decision === 'approve'
            ? `Union "${saved.name}" is now ACTIVE! Members can take Union Loans within their personal star limits.`
            : `Union "${saved.name}" rejected.`,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || 'Failed to process union review.' });
    }
  });

  // ==================== EASYBUY APPLICATIONS & ORDERS (POCKETBASE + MAIN BALANCE) ====================
  type ServerEasyBuyInstallmentStatus = 'UNPAID' | 'OVERDUE' | 'PARTIALLY PAID' | 'PAID';

  interface ServerEasyBuyScheduleItem {
    week: number;
    amount: number;
    amount_paid: number;
    amount_remaining: number;
    status: ServerEasyBuyInstallmentStatus;
    dueDate: string;
    paid: boolean;
    paidAt?: string;
    lastPaidAt?: string;
    txRef?: string;
    txRefs?: string[];
    penalty?: number;
  }

  interface ServerEasyBuyReceiptItem {
    productId: string;
    name: string;
    qty: number;
    price: number;
    total: number;
  }

  interface ServerEasyBuyReceiptData {
    receiptNo: string;
    date: string;
    userName: string;
    userUID: string;
    unionName?: string;
    loanType: 'personal' | 'union';
    items: ServerEasyBuyReceiptItem[];
    totalAmount: number;
    downPercent: number;
    firstDepositPaid: number;
    remainingBalance: number;
    interestFee: number;
    durationWeeks: number;
    weeklyPayment: number;
    nextDueLabel: string;
    nextDueDate: string;
    orderCode: string;
    appCode: string;
    approvedBy?: string;
  }

  interface ServerEasyBuyApplication {
    id: string;
    appCode: string;
    userId: string;
    userUID: string;
    userName: string;
    customerName: string;
    customerUid: string;
    customerPhone: string;
    phone: string;
    nin: string;
    homeAddress: string;
    occupation: string;
    guarantorName: string;
    guarantorPhone: string;
    guarantorRelationship: string;
    productId: string;
    productName: string;
    productImage: string;
    sellPrice: number;
    downPercent: number;
    downAmount: number;
    downPayment: number;
    downPaymentAmount: number;
    downPaymentPaid: boolean;
    downPaymentDate: string;
    downPaymentTxRef: string;
    mainBalanceAtSubmit?: number;
    principalBalance: number;
    interestPercent: number;
    interestFee: number;
    totalRepayableBalance: number;
    weeklyAmount: number;
    weeklyPayment: number;
    weeksDuration: number;
    loanType: 'personal' | 'union';
    unionId?: string;
    unionName?: string;
    applicantStars: number;
    customerTxCount: number;
    status: 'pending_admin' | 'approved' | 'rejected';
    rejectionReason?: string;
    refunded: boolean;
    refundTxRef?: string;
    reviewedBy?: string;
    reviewedAt?: string;
    approvedAt?: string;
    items?: ServerEasyBuyReceiptItem[];
    receiptNo?: string;
    receiptData?: ServerEasyBuyReceiptData;
    staff_code?: string;
    staff_name?: string;
    staff_id?: string;
    staff_role?: string;
    staff_phone?: string;
    face_photo_url?: string;
    createdAt: string;
  }

  interface ServerEasyBuyOrder {
    id: string;
    orderCode: string;
    applicationId: string;
    userId: string;
    userUID: string;
    userName: string;
    customerName: string;
    customerUid: string;
    customerPhone: string;
    phone: string;
    loanType: 'personal' | 'union';
    unionId?: string;
    unionName?: string;
    productId: string;
    productName: string;
    productImage: string;
    sellPrice: number;
    downPercent: number;
    downAmount: number;
    downPayment: number;
    downPaymentAmount: number;
    principalBalance: number;
    interestPercent: number;
    interestFee: number;
    weeklyAmount: number;
    weeklyPayment: number;
    totalWeeks: number;
    paidWeeks: number;
    remainingAmount: number;
    remainingBalance: number;
    penaltyAmount: number;
    overdueWeeksApplied: number;
    daysOverdue: number;
    nextDue: string;
    nextDueDate: string;
    lastPaymentDate?: string;
    status: 'active' | 'overdue' | 'completed' | 'repossessed';
    schedule: ServerEasyBuyScheduleItem[];
    items?: ServerEasyBuyReceiptItem[];
    receiptNo?: string;
    receiptData?: ServerEasyBuyReceiptData;
    startDate: string;
    approvedDate: string;
    completedAt?: string;
    staff_code?: string;
    staff_name?: string;
    staff_id?: string;
    staff_role?: string;
    staff_phone?: string;
    face_photo_url?: string;
    createdAt: string;
  }

  interface AuthenticatedPbUser {
    id: string;
    uid: string;
    name: string;
    phone: string;
    email: string;
    walletBalance: number;
    role: string;
    isFrozen: boolean;
    token: string;
  }

  const easyBuyOpLocks = new Set<string>();
  const memoryEasyBuyApplications: ServerEasyBuyApplication[] = [];
  const memoryEasyBuyOrders: ServerEasyBuyOrder[] = [];

  function escapePbFilterLiteral(val: string): string {
    return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  async function resolveAuthenticatedPbUser(req: Request): Promise<AuthenticatedPbUser | null> {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!bearer) return null;
    try {
      let verifyRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users/auth-refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${bearer}`,
        },
      });
      if (!verifyRes.ok && (verifyRes.status === 502 || verifyRes.status === 503 || verifyRes.status === 504)) {
        await new Promise((r) => setTimeout(r, 500));
        verifyRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/users/auth-refresh`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${bearer}`,
          },
        });
      }
      if (!verifyRes.ok) return null;
      const data = (await verifyRes.json()) as any;
      const rec = data?.record;
      if (!rec?.id) return null;
      const phone = String(rec.phone || '').trim();
      const digits = phone.replace(/\D/g, '');
      const uid =
        String(rec.referral_code || '').trim().toUpperCase() ||
        (digits.length >= 4 ? `NAZ-${digits.slice(-4)}` : 'NAZ-0000');
      const acctStatus = String(rec.account_status || rec.status || '').toLowerCase();
      return {
        id: String(rec.id),
        uid,
        name: String(rec.full_name || rec.name || rec.username || 'Naznet Member').trim(),
        phone,
        email: String(rec.email || '').trim(),
        walletBalance: Number(rec.wallet_balance ?? rec.balance ?? 0) || 0,
        role: String(rec.role || 'user').trim().toLowerCase(),
        isFrozen: Boolean(rec.is_frozen) || acctStatus === 'frozen' || acctStatus === 'suspended',
        token: bearer,
      };
    } catch {
      return null;
    }
  }

  async function getServerUserMainBalance(
    userId: string,
    suToken: string | null,
    userToken?: string
  ): Promise<{
    balance: number;
    txCount: number;
    rawTxCount: number;
    stars: 1 | 2 | 3 | 4 | 5;
    starLevel: string;
    starProgress: ServerStarProgress;
    userRow: any | null;
  }> {
    const authTok = suToken || userToken || '';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (authTok) headers.Authorization = `Bearer ${authTok}`;

    let userRow: any = null;
    try {
      const uRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(userId)}`,
        { method: 'GET', headers, cache: 'no-store' }
      );
      if (uRes.ok) userRow = await uRes.json();
    } catch {
      // ignore
    }

    const txs: any[] = [];
    try {
      const filter = encodeURIComponent(`user_id="${escapePbFilterLiteral(userId)}"`);
      for (let page = 1; page <= 10; page++) {
        const txRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/transactions/records?page=${page}&perPage=200&filter=${filter}`,
          { method: 'GET', headers, cache: 'no-store' }
        );
        if (!txRes.ok) break;
        const data = (await txRes.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        txs.push(...items);
        if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
      }
    } catch {
      // ignore
    }

    const rawDbBal = userRow?.wallet_balance;
    const dbBal =
      rawDbBal !== undefined && rawDbBal !== null && rawDbBal !== '' && Number.isFinite(Number(rawDbBal))
        ? Math.max(0, Number(rawDbBal))
        : null;

    const balance = computeServerWalletBalanceFromTransactions(txs, dbBal);

    // Count ONLY qualifying successful transactions for star calculation (NEVER raw txs.length!)
    let qualifyingTxCount = 0;
    for (const item of txs) {
      if (isQualifyingSuccessfulStarTransaction(item)) qualifyingTxCount++;
    }

    // Always load live singleton star settings from PocketBase (never stale cache)
    const starStore = await loadStarLevelsFromPb(POCKETBASE_UPSTREAM, suToken, true);
    const starProgress = buildServerStarProgress(qualifyingTxCount, starStore);
    const starComputed = { stars: starProgress.stars, level: starProgress.level };

    // NEVER silently overwrite `users.wallet_balance` during a read!
    // Only sync star metadata (stars, star_level, total_transactions).
    if (suToken && userRow?.id) {
      const patchBody: Record<string, any> = {};
      if (Number(userRow.stars ?? 0) !== starComputed.stars) {
        patchBody.stars = starComputed.stars;
      }
      if (String(userRow.star_level || '') !== starComputed.level) {
        patchBody.star_level = starComputed.level;
      }
      if (Number(userRow.total_transactions ?? -1) !== qualifyingTxCount) {
        patchBody.total_transactions = qualifyingTxCount;
      }
      if (Object.keys(patchBody).length > 0) {
        await ensureUsersStarFieldsInPb(suToken)
          .then(() =>
            fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(userId)}`,
              {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                  Authorization: `Bearer ${suToken}`,
                },
                body: JSON.stringify(patchBody),
                cache: 'no-store',
              }
            )
          )
          .catch(() => {});
      }
    }

    return {
      balance,
      txCount: qualifyingTxCount,
      rawTxCount: txs.length,
      stars: starComputed.stars,
      starLevel: starComputed.level,
      starProgress,
      userRow,
    };
  }

  async function applyServerUserMainBalanceTransaction(
    params: {
      userId: string;
      userPhone?: string;
      type: 'sale' | 'refund';
      service: string;
      details: string;
      amount: number;
      reference: string;
      orderId?: string;
    },
    suToken: string | null,
    userToken?: string
  ): Promise<{ ok: boolean; newBalance: number; txId?: string; error?: string }> {
    const authTok = suToken || userToken || '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (authTok) headers.Authorization = `Bearer ${authTok}`;

    const cleanAmt = Math.max(0, Math.round(Number(params.amount) || 0));
    if (cleanAmt <= 0) {
      const cur = await getServerUserMainBalance(params.userId, suToken, userToken);
      return { ok: true, newBalance: cur.balance };
    }

    const nowIso = new Date().toISOString();
    const txPayload: Record<string, any> = {
      user_id: params.userId,
      user_phone: params.userPhone || '',
      type: params.type,
      service: params.service,
      details: params.details,
      amount: cleanAmt,
      profit: 0,
      provider_cost: params.type === 'sale' ? cleanAmt : 0,
      status: 'completed',
      reference: params.reference,
      created_at: nowIso,
    };
    if (params.orderId) txPayload.order_id = params.orderId;

    let txId = '';
    try {
      const txRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify(txPayload),
      });
      if (!txRes.ok) {
        const errBody = await txRes.text().catch(() => '');
        return {
          ok: false,
          newBalance: 0,
          error: `Failed to record Main Balance transaction (${txRes.status}): ${errBody.slice(0, 140)}`,
        };
      }
      const createdTx = (await txRes.json().catch(() => ({}))) as any;
      txId = String(createdTx?.id || params.reference);
    } catch (err: any) {
      return { ok: false, newBalance: 0, error: err?.message || 'Transaction network error' };
    }

    const after = await getServerUserMainBalance(params.userId, suToken, userToken);
    const exactNewBalance = after.balance;

    // Persist exact updated Main Balance directly to PocketBase `users.wallet_balance`
    try {
      await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(params.userId)}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ wallet_balance: exactNewBalance }),
        }
      );
    } catch {
      // non-fatal, calculated balance is authoritative
    }

    return { ok: true, newBalance: exactNewBalance, txId };
  }

  function parsePbEasyBuyApplicationRow(r: any): ServerEasyBuyApplication {
    const rawStatus = String(r.status || 'pending_admin').trim().toLowerCase();
    const status: ServerEasyBuyApplication['status'] =
      rawStatus === 'approved'
        ? 'approved'
        : rawStatus === 'rejected'
        ? 'rejected'
        : 'pending_admin';
    const downPaymentAmount = Number(r.downPaymentAmount ?? r.downAmount ?? r.downPayment ?? 0) || 0;
    const weeklyAmount = Number(r.weeklyAmount ?? r.weeklyPayment ?? 0) || 0;
    const sellPrice = Number(r.sellPrice ?? 0) || 0;
    const principalBalance =
      Number(r.principalBalance ?? Math.max(0, sellPrice - downPaymentAmount)) || 0;
    const interestFee = Number(r.interestFee ?? 0) || 0;
    const totalRepayableBalance =
      Number(r.totalRepayableBalance ?? principalBalance + interestFee) || 0;
    const userName = String(r.userName || r.customerName || 'Naznet Member');
    const userUID = String(r.userUID || r.customerUid || '');
    const phone = String(r.customerPhone || r.phone || '');
    let items: ServerEasyBuyReceiptItem[] | undefined;
    try {
      const parsedItems =
        typeof r.itemsJson === 'string' && r.itemsJson.trim()
          ? JSON.parse(r.itemsJson)
          : Array.isArray(r.items)
          ? r.items
          : null;
      if (Array.isArray(parsedItems) && parsedItems.length > 0) {
        items = parsedItems;
      }
    } catch {
      items = undefined;
    }
    let receiptData: ServerEasyBuyReceiptData | undefined;
    try {
      const parsedReceipt =
        typeof r.receiptJson === 'string' && r.receiptJson.trim()
          ? JSON.parse(r.receiptJson)
          : r.receiptData && typeof r.receiptData === 'object'
          ? r.receiptData
          : null;
      if (parsedReceipt && typeof parsedReceipt === 'object') {
        receiptData = parsedReceipt;
      }
    } catch {
      receiptData = undefined;
    }
    return {
      id: String(r.id || r.appCode || ''),
      appCode: String(r.appCode || r.id || ''),
      userId: String(r.userId || ''),
      userUID,
      userName,
      customerName: userName,
      customerUid: userUID,
      customerPhone: phone,
      phone,
      nin: String(r.nin || ''),
      homeAddress: String(r.homeAddress || ''),
      occupation: String(r.occupation || 'Business Owner / Trader'),
      guarantorName: String(r.guarantorName || ''),
      guarantorPhone: String(r.guarantorPhone || ''),
      guarantorRelationship: String(r.guarantorRelationship || 'Relative / Colleague'),
      productId: String(r.productId || ''),
      productName: String(r.productName || 'EasyBuy Item'),
      productImage: String(r.productImage || ''),
      sellPrice,
      downPercent: Number(r.downPercent ?? 20) || 20,
      downAmount: downPaymentAmount,
      downPayment: downPaymentAmount,
      downPaymentAmount,
      downPaymentPaid: Boolean(r.downPaymentPaid),
      downPaymentDate: String(r.downPaymentDate || ''),
      downPaymentTxRef: String(r.downPaymentTxRef || ''),
      mainBalanceAtSubmit:
        r.mainBalanceAtSubmit !== undefined && r.mainBalanceAtSubmit !== null
          ? Number(r.mainBalanceAtSubmit) || 0
          : undefined,
      principalBalance,
      interestPercent: Number(r.interestPercent ?? 0) || 0,
      interestFee,
      totalRepayableBalance,
      weeklyAmount,
      weeklyPayment: weeklyAmount,
      weeksDuration: Math.max(2, Number(r.weeksDuration ?? 4) || 4),
      loanType: String(r.loanType || '').toLowerCase() === 'union' ? 'union' : 'personal',
      unionId: r.unionId ? String(r.unionId) : undefined,
      unionName: r.unionName ? String(r.unionName) : undefined,
      applicantStars: Number(r.applicantStars ?? 0) || 0,
      customerTxCount: Number(r.customerTxCount ?? 0) || 0,
      status,
      rejectionReason: r.rejectionReason ? String(r.rejectionReason) : undefined,
      refunded: Boolean(r.refunded),
      refundTxRef: r.refundTxRef ? String(r.refundTxRef) : undefined,
      reviewedBy: r.reviewedBy ? String(r.reviewedBy) : undefined,
      reviewedAt: r.reviewedAt ? String(r.reviewedAt) : undefined,
      approvedAt: status === 'approved' ? String(r.reviewedAt || r.approvedAt || '') : undefined,
      items,
      receiptNo: r.receiptNo ? String(r.receiptNo) : receiptData?.receiptNo,
      receiptData,
      staff_code: r.staff_code ? String(r.staff_code) : undefined,
      staff_name: r.staff_name ? String(r.staff_name) : undefined,
      staff_id: r.staff_id ? String(r.staff_id) : undefined,
      staff_role: r.staff_role ? String(r.staff_role) : undefined,
      staff_phone: r.staff_phone ? String(r.staff_phone) : undefined,
      face_photo_url: r.face_photo_url ? String(r.face_photo_url) : undefined,
      createdAt: String(r.createdAt || r.created || new Date().toISOString()),
    };
  }

  function normalizeServerScheduleItem(
    raw: any,
    fallbackWeek: number,
    fallbackAmount: number,
    fallbackDueDate: string,
    nowMs: number
  ): ServerEasyBuyScheduleItem {
    const week = Math.max(1, Math.round(Number(raw?.week ?? fallbackWeek) || fallbackWeek));
    const amount = Math.max(0, Math.round(Number(raw?.amount ?? fallbackAmount) || fallbackAmount));
    const dueDate = String(raw?.dueDate || fallbackDueDate);
    const hasExplicitPaidAmt =
      raw?.amount_paid !== undefined && raw?.amount_paid !== null && raw?.amount_paid !== '';
    const amount_paid = hasExplicitPaidAmt
      ? Math.min(amount, Math.max(0, Math.round(Number(raw.amount_paid) || 0)))
      : Boolean(raw?.paid)
      ? amount
      : 0;
    const amount_remaining = Math.max(0, amount - amount_paid);
    const paid = amount_remaining <= 0;
    const dueMs = Date.parse(dueDate);
    const isPastDue = Number.isFinite(dueMs) && nowMs > dueMs;
    const status: ServerEasyBuyInstallmentStatus = paid
      ? 'PAID'
      : amount_paid > 0
      ? 'PARTIALLY PAID'
      : isPastDue
      ? 'OVERDUE'
      : 'UNPAID';
    const txRefs = Array.isArray(raw?.txRefs)
      ? raw.txRefs.map((t: any) => String(t)).filter(Boolean)
      : raw?.txRef
      ? [String(raw.txRef)]
      : undefined;
    return {
      week,
      amount,
      amount_paid,
      amount_remaining,
      status,
      dueDate,
      paid,
      ...(raw?.paidAt ? { paidAt: String(raw.paidAt) } : {}),
      ...(raw?.lastPaidAt ? { lastPaidAt: String(raw.lastPaidAt) } : {}),
      ...(raw?.txRef ? { txRef: String(raw.txRef) } : {}),
      ...(txRefs && txRefs.length > 0 ? { txRefs } : {}),
    };
  }

  function buildInitialSchedule(
    totalWeeks: number,
    weeklyAmount: number,
    totalRepayable: number,
    startMs: number
  ): ServerEasyBuyScheduleItem[] {
    const schedule: ServerEasyBuyScheduleItem[] = [];
    let allocated = 0;
    for (let w = 1; w <= totalWeeks; w++) {
      const due = new Date(startMs + w * 7 * 24 * 60 * 60 * 1000).toISOString();
      const amt =
        w === totalWeeks
          ? Math.max(0, totalRepayable - allocated)
          : Math.min(weeklyAmount, Math.max(0, totalRepayable - allocated));
      allocated += amt;
      schedule.push({
        week: w,
        amount: amt,
        amount_paid: 0,
        amount_remaining: amt,
        status: 'UNPAID',
        dueDate: due,
        paid: false,
      });
    }
    return schedule;
  }

  function sanitizeEasyBuyCode(val: any): string {
    return String(val || '').replace(/EB-LOAN-/gi, 'EB-ORDER-');
  }

  function parsePbEasyBuyOrderRow(r: any): ServerEasyBuyOrder {
    const nowMs = Date.now();
    const totalWeeks = Math.max(2, Number(r.totalWeeks ?? 4) || 4);
    const sellPrice = Number(r.sellPrice ?? 0) || 0;
    const downPaymentAmount = Number(r.downPaymentAmount ?? r.downAmount ?? r.downPayment ?? 0) || 0;
    const principalBalance =
      Number(r.principalBalance ?? Math.max(0, sellPrice - downPaymentAmount)) || 0;
    const interestFee = Number(r.interestFee ?? 0) || 0;
    const formulaWeekly =
      totalWeeks > 0 ? Math.round((Math.max(0, sellPrice - downPaymentAmount) + interestFee) / totalWeeks) : 0;
    const rawWeekly = Number(r.weeklyAmount ?? r.weeklyPayment ?? 0) || 0;
    const weeklyAmount =
      rawWeekly <= 0 || Math.abs(rawWeekly - formulaWeekly) <= 1 ? formulaWeekly : rawWeekly;
    const rawPenalty = Math.max(0, Number(r.penaltyAmount ?? 0) || 0);
    const maxInstallmentBalance = Math.max(0, sellPrice - downPaymentAmount) + interestFee;
    const rawRemaining = Math.max(
      0,
      Number(r.remainingBalance ?? r.remainingAmount ?? maxInstallmentBalance) || 0
    );

    let rawSchedule: any[] = [];
    try {
      const parsed =
        typeof r.scheduleJson === 'string' && r.scheduleJson.trim()
          ? JSON.parse(r.scheduleJson)
          : Array.isArray(r.schedule)
          ? r.schedule
          : [];
      if (Array.isArray(parsed) && parsed.length > 0) rawSchedule = parsed;
    } catch {
      rawSchedule = [];
    }

    const startMs = Date.parse(String(r.approvedDate || r.createdAt || '')) || nowMs;
    if (rawSchedule.length === 0) {
      rawSchedule = buildInitialSchedule(totalWeeks, weeklyAmount, maxInstallmentBalance, startMs);
    }

    let schedule: ServerEasyBuyScheduleItem[] = rawSchedule.map((item, idx) =>
      normalizeServerScheduleItem(
        item,
        idx + 1,
        weeklyAmount,
        new Date(startMs + (idx + 1) * 7 * 24 * 60 * 60 * 1000).toISOString(),
        nowMs
      )
    );

    const hasPartialTracking = rawSchedule.some(
      (s) => s?.amount_paid !== undefined && s?.amount_paid !== null && s?.amount_paid !== ''
    );
    const legacyPaidWeeks = Math.min(totalWeeks, Math.max(0, Number(r.paidWeeks ?? 0) || 0));
    if (!hasPartialTracking && legacyPaidWeeks > 0) {
      for (let i = 0; i < schedule.length; i++) {
        if (i < legacyPaidWeeks && !schedule[i].paid) {
          schedule[i] = {
            ...schedule[i],
            amount_paid: schedule[i].amount,
            amount_remaining: 0,
            paid: true,
            status: 'PAID',
          };
        }
      }
    }

    const schedulePaidCount = schedule.filter((s) => s.paid).length;
    const paidWeeks = Math.min(totalWeeks, schedulePaidCount);
    const scheduleRemainingSum = schedule.reduce((sum, s) => sum + Math.max(0, s.amount_remaining), 0);

    const remainingBalance = hasPartialTracking
      ? Math.min(maxInstallmentBalance, scheduleRemainingSum)
      : Math.min(maxInstallmentBalance, Math.max(0, rawRemaining - rawPenalty));

    const paidDatesMs = schedule
      .filter((s) => (s.paid || s.amount_paid > 0) && (s.lastPaidAt || s.paidAt))
      .map((s) => Date.parse(String(s.lastPaidAt || s.paidAt)))
      .filter((ms) => Number.isFinite(ms));
    const latestSchedulePaidIso =
      paidDatesMs.length > 0 ? new Date(Math.max(...paidDatesMs)).toISOString() : '';
    const lastPaymentDate = String(
      r.lastPaymentDate || latestSchedulePaidIso || r.approvedDate || r.createdAt || new Date().toISOString()
    );

    const rawStatus = String(r.status || 'active').trim().toLowerCase();
    let status: ServerEasyBuyOrder['status'] =
      rawStatus === 'completed'
        ? 'completed'
        : rawStatus === 'repossessed'
        ? 'repossessed'
        : rawStatus === 'overdue'
        ? 'overdue'
        : 'active';
    if (remainingBalance <= 0 || paidWeeks >= totalWeeks) {
      status = 'completed';
    }

    // Earliest unpaid (or partially paid) installment determines nextDueDate so older overdue weeks stay due
    const unpaidSorted = schedule
      .filter((s) => !s.paid && s.amount_remaining > 0)
      .sort((a, b) => (Date.parse(a.dueDate) || 0) - (Date.parse(b.dueDate) || 0));
    const earliestUnpaid = unpaidSorted[0];
    const fallbackDueIso = new Date(startMs + 7 * 24 * 60 * 60 * 1000).toISOString();
    const nextDueDate =
      status === 'completed'
        ? String(r.completedAt || r.nextDueDate || lastPaymentDate)
        : earliestUnpaid?.dueDate
        ? earliestUnpaid.dueDate
        : String(r.nextDueDate || fallbackDueIso);

    const dueMs = Date.parse(nextDueDate);
    const hasPastDueInstallment =
      status !== 'completed' &&
      status !== 'repossessed' &&
      Number.isFinite(dueMs) &&
      nowMs > dueMs;
    if (hasPastDueInstallment) {
      status = 'overdue';
    }
    const daysOverdue = hasPastDueInstallment
      ? Math.max(1, Math.floor((nowMs - dueMs) / (24 * 60 * 60 * 1000)))
      : 0;
    const userName = String(r.userName || r.customerName || 'Naznet Member');
    const userUID = String(r.userUID || r.customerUid || '');
    const phone = String(r.customerPhone || r.phone || '');

    let items: ServerEasyBuyReceiptItem[] | undefined;
    try {
      const parsedItems =
        typeof r.itemsJson === 'string' && r.itemsJson.trim()
          ? JSON.parse(r.itemsJson)
          : Array.isArray(r.items)
          ? r.items
          : null;
      if (Array.isArray(parsedItems) && parsedItems.length > 0) {
        items = parsedItems;
      }
    } catch {
      items = undefined;
    }
    let receiptData: ServerEasyBuyReceiptData | undefined;
    try {
      const parsedReceipt =
        typeof r.receiptJson === 'string' && r.receiptJson.trim()
          ? JSON.parse(r.receiptJson)
          : r.receiptData && typeof r.receiptData === 'object'
          ? r.receiptData
          : null;
      if (parsedReceipt && typeof parsedReceipt === 'object') {
        receiptData = {
          ...parsedReceipt,
          orderCode: parsedReceipt.orderCode ? sanitizeEasyBuyCode(parsedReceipt.orderCode) : parsedReceipt.orderCode,
        };
      }
    } catch {
      receiptData = undefined;
    }

    const cleanId = sanitizeEasyBuyCode(r.id || r.orderCode || '');
    const cleanOrderCode = sanitizeEasyBuyCode(r.orderCode || r.id || '');
    const cleanStaffCode = r.staff_code ? sanitizeEasyBuyCode(r.staff_code) : undefined;

    return {
      id: cleanId,
      orderCode: cleanOrderCode,
      applicationId: sanitizeEasyBuyCode(r.applicationId || ''),
      userId: String(r.userId || ''),
      userUID,
      userName,
      customerName: userName,
      customerUid: userUID,
      customerPhone: phone,
      phone,
      loanType: String(r.loanType || '').toLowerCase() === 'union' ? 'union' : 'personal',
      unionId: r.unionId ? String(r.unionId) : undefined,
      unionName: r.unionName ? String(r.unionName) : undefined,
      productId: String(r.productId || ''),
      productName: String(r.productName || 'EasyBuy Item'),
      productImage: String(r.productImage || ''),
      sellPrice,
      downPercent: Number(r.downPercent ?? 20) || 20,
      downAmount: downPaymentAmount,
      downPayment: downPaymentAmount,
      downPaymentAmount,
      principalBalance,
      interestPercent: Number(r.interestPercent ?? 0) || 0,
      interestFee,
      weeklyAmount,
      weeklyPayment: weeklyAmount,
      totalWeeks,
      paidWeeks,
      remainingAmount: remainingBalance,
      remainingBalance,
      penaltyAmount: 0,
      overdueWeeksApplied: 0,
      daysOverdue,
      nextDue: status === 'completed' ? 'Completed' : nextDueDate.split('T')[0],
      nextDueDate,
      lastPaymentDate,
      status,
      schedule,
      items,
      receiptNo: r.receiptNo ? String(r.receiptNo) : receiptData?.receiptNo,
      receiptData,
      startDate: String(r.startDate || (r.createdAt ? String(r.createdAt).split('T')[0] : new Date().toISOString().split('T')[0])),
      approvedDate: String(r.approvedDate || r.createdAt || new Date().toISOString()),
      completedAt: r.completedAt ? String(r.completedAt) : undefined,
      staff_code: cleanStaffCode,
      staff_name: r.staff_name ? String(r.staff_name) : undefined,
      staff_id: r.staff_id ? String(r.staff_id) : undefined,
      staff_role: r.staff_role ? String(r.staff_role) : undefined,
      staff_phone: r.staff_phone ? String(r.staff_phone) : undefined,
      face_photo_url: r.face_photo_url ? String(r.face_photo_url) : undefined,
      createdAt: String(r.createdAt || r.created || new Date().toISOString()),
    };
  }

  async function fetchEasyBuyApplicationsFromPb(
    suToken: string | null,
    userIdFilter?: string,
    userToken?: string
  ): Promise<ServerEasyBuyApplication[]> {
    if (suToken) await ensurePbEasyBuyCollectionsOnServer(suToken);
    const authTok = suToken || userToken || '';
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (authTok) headers.Authorization = `Bearer ${authTok}`;
      const filterParam = userIdFilter
        ? `&filter=${encodeURIComponent(`userId="${escapePbFilterLiteral(userIdFilter)}"`)}`
        : '';
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_applications/records?perPage=200${filterParam}`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const items = Array.isArray(data?.items)
          ? data.items.map(parsePbEasyBuyApplicationRow)
          : [];
        items.sort((a: ServerEasyBuyApplication, b: ServerEasyBuyApplication) =>
          String(b.createdAt).localeCompare(String(a.createdAt))
        );
        if (!userIdFilter) {
          memoryEasyBuyApplications.splice(0, memoryEasyBuyApplications.length, ...items);
        }
        return userIdFilter ? items.filter((a: ServerEasyBuyApplication) => a.userId === userIdFilter) : items;
      }
    } catch {
      // fallback to scoped memory mirror
    }
    return userIdFilter
      ? memoryEasyBuyApplications.filter((a) => a.userId === userIdFilter)
      : [...memoryEasyBuyApplications];
  }

  async function fetchEasyBuyOrdersFromPb(
    suToken: string | null,
    userIdFilter?: string,
    userToken?: string
  ): Promise<ServerEasyBuyOrder[]> {
    if (suToken) await ensurePbEasyBuyCollectionsOnServer(suToken);
    const authTok = suToken || userToken || '';
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (authTok) headers.Authorization = `Bearer ${authTok}`;
      const filterParam = userIdFilter
        ? `&filter=${encodeURIComponent(`userId="${escapePbFilterLiteral(userIdFilter)}"`)}`
        : '';
      const pbRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_orders/records?perPage=200${filterParam}`,
        { method: 'GET', headers }
      );
      if (pbRes.ok) {
        const data = (await pbRes.json()) as any;
        const items = Array.isArray(data?.items)
          ? data.items.map(parsePbEasyBuyOrderRow)
          : [];
        items.sort((a: ServerEasyBuyOrder, b: ServerEasyBuyOrder) =>
          String(b.createdAt).localeCompare(String(a.createdAt))
        );
        if (!userIdFilter) {
          memoryEasyBuyOrders.splice(0, memoryEasyBuyOrders.length, ...items);
        }
        return userIdFilter ? items.filter((o: ServerEasyBuyOrder) => o.userId === userIdFilter) : items;
      }
    } catch {
      // fallback to scoped memory mirror
    }
    return userIdFilter
      ? memoryEasyBuyOrders.filter((o) => o.userId === userIdFilter)
      : [...memoryEasyBuyOrders];
  }

  async function persistEasyBuyApplicationToPb(
    appRec: ServerEasyBuyApplication,
    isCreate: boolean,
    suToken: string | null
  ): Promise<ServerEasyBuyApplication> {
    const body = {
      appCode: appRec.appCode,
      userId: appRec.userId,
      userUID: appRec.userUID,
      userName: appRec.userName,
      customerPhone: appRec.customerPhone,
      nin: appRec.nin,
      homeAddress: appRec.homeAddress,
      occupation: appRec.occupation,
      guarantorName: appRec.guarantorName,
      guarantorPhone: appRec.guarantorPhone,
      guarantorRelationship: appRec.guarantorRelationship,
      productId: appRec.productId,
      productName: appRec.productName,
      productImage: appRec.productImage,
      sellPrice: appRec.sellPrice,
      downPercent: appRec.downPercent,
      downPaymentAmount: appRec.downPaymentAmount,
      downPaymentPaid: appRec.downPaymentPaid,
      downPaymentDate: appRec.downPaymentDate,
      downPaymentTxRef: appRec.downPaymentTxRef,
      mainBalanceAtSubmit: Number(appRec.mainBalanceAtSubmit ?? 0) || 0,
      principalBalance: appRec.principalBalance,
      interestPercent: appRec.interestPercent,
      interestFee: appRec.interestFee,
      totalRepayableBalance: appRec.totalRepayableBalance,
      weeklyAmount: appRec.weeklyAmount,
      weeksDuration: appRec.weeksDuration,
      loanType: appRec.loanType,
      unionId: appRec.unionId || '',
      unionName: appRec.unionName || '',
      applicantStars: appRec.applicantStars,
      customerTxCount: appRec.customerTxCount,
      status: appRec.status,
      rejectionReason: appRec.rejectionReason || '',
      refunded: appRec.refunded,
      refundTxRef: appRec.refundTxRef || '',
      reviewedBy: appRec.reviewedBy || '',
      reviewedAt: appRec.reviewedAt || '',
      itemsJson: appRec.items && appRec.items.length > 0 ? JSON.stringify(appRec.items) : '',
      receiptNo: appRec.receiptNo || '',
      receiptJson: appRec.receiptData ? JSON.stringify(appRec.receiptData) : '',
      staff_code: appRec.staff_code || '',
      staff_name: appRec.staff_name || '',
      staff_id: appRec.staff_id || '',
      staff_role: appRec.staff_role || '',
      staff_phone: appRec.staff_phone || '',
      face_photo_url: appRec.face_photo_url || '',
      createdAt: appRec.createdAt,
    };
    if (suToken) {
      await ensurePbEasyBuyCollectionsOnServer(suToken);
      try {
        const url = isCreate
          ? `${POCKETBASE_UPSTREAM}/api/collections/easybuy_applications/records`
          : `${POCKETBASE_UPSTREAM}/api/collections/easybuy_applications/records/${encodeURIComponent(appRec.id)}`;
        const pbRes = await fetch(url, {
          method: isCreate ? 'POST' : 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(body),
        });
        if (pbRes.ok) {
          const saved = parsePbEasyBuyApplicationRow(await pbRes.json());
          const idx = memoryEasyBuyApplications.findIndex((a) => a.id === saved.id || a.appCode === saved.appCode);
          if (idx >= 0) memoryEasyBuyApplications[idx] = saved;
          else memoryEasyBuyApplications.unshift(saved);
          return saved;
        }
      } catch {
        // fallback to memory mirror
      }
    }
    const idx = memoryEasyBuyApplications.findIndex((a) => a.id === appRec.id);
    if (idx >= 0) memoryEasyBuyApplications[idx] = appRec;
    else memoryEasyBuyApplications.unshift(appRec);
    return appRec;
  }

  async function persistEasyBuyOrderToPb(
    orderRec: ServerEasyBuyOrder,
    isCreate: boolean,
    suToken: string | null
  ): Promise<ServerEasyBuyOrder> {
    const body = {
      orderCode: orderRec.orderCode,
      applicationId: orderRec.applicationId,
      userId: orderRec.userId,
      userUID: orderRec.userUID,
      userName: orderRec.userName,
      customerPhone: orderRec.customerPhone,
      loanType: orderRec.loanType,
      unionId: orderRec.unionId || '',
      unionName: orderRec.unionName || '',
      productId: orderRec.productId,
      productName: orderRec.productName,
      productImage: orderRec.productImage,
      sellPrice: orderRec.sellPrice,
      downPercent: orderRec.downPercent,
      downPaymentAmount: orderRec.downPaymentAmount,
      principalBalance: orderRec.principalBalance,
      interestPercent: orderRec.interestPercent,
      interestFee: orderRec.interestFee,
      weeklyAmount: orderRec.weeklyAmount,
      totalWeeks: orderRec.totalWeeks,
      paidWeeks: orderRec.paidWeeks,
      remainingBalance: orderRec.remainingBalance,
      penaltyAmount: 0,
      overdueWeeksApplied: 0,
      nextDueDate: orderRec.nextDueDate,
      lastPaymentDate: orderRec.lastPaymentDate || orderRec.approvedDate || '',
      status: orderRec.status,
      scheduleJson: JSON.stringify(orderRec.schedule || []),
      itemsJson: orderRec.items && orderRec.items.length > 0 ? JSON.stringify(orderRec.items) : '',
      receiptNo: orderRec.receiptNo || '',
      receiptJson: orderRec.receiptData ? JSON.stringify(orderRec.receiptData) : '',
      startDate: orderRec.startDate,
      approvedDate: orderRec.approvedDate,
      completedAt: orderRec.completedAt || '',
      staff_code: orderRec.staff_code || '',
      staff_name: orderRec.staff_name || '',
      staff_id: orderRec.staff_id || '',
      staff_role: orderRec.staff_role || '',
      staff_phone: orderRec.staff_phone || '',
      face_photo_url: orderRec.face_photo_url || '',
      createdAt: orderRec.createdAt,
    };
    if (suToken) {
      await ensurePbEasyBuyCollectionsOnServer(suToken);
      try {
        const url = isCreate
          ? `${POCKETBASE_UPSTREAM}/api/collections/easybuy_orders/records`
          : `${POCKETBASE_UPSTREAM}/api/collections/easybuy_orders/records/${encodeURIComponent(orderRec.id)}`;
        const pbRes = await fetch(url, {
          method: isCreate ? 'POST' : 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(body),
        });
        if (pbRes.ok) {
          const saved = parsePbEasyBuyOrderRow(await pbRes.json());
          const idx = memoryEasyBuyOrders.findIndex((o) => o.id === saved.id || o.orderCode === saved.orderCode);
          if (idx >= 0) memoryEasyBuyOrders[idx] = saved;
          else memoryEasyBuyOrders.unshift(saved);
          return saved;
        }
      } catch {
        // fallback to memory mirror
      }
    }
    const idx = memoryEasyBuyOrders.findIndex((o) => o.id === orderRec.id);
    if (idx >= 0) memoryEasyBuyOrders[idx] = orderRec;
    else memoryEasyBuyOrders.unshift(orderRec);
    return orderRec;
  }

  /**
   * Automatically update overdue status and days overdue ONLY.
   * Overdue penalties are permanently disabled — remaining balance never increases.
   */
  async function syncOrderOverdueStatusIfNeeded(
    order: ServerEasyBuyOrder,
    suToken: string | null
  ): Promise<ServerEasyBuyOrder> {
    if (order.status === 'completed' || order.status === 'repossessed' || order.remainingBalance <= 0) {
      return order;
    }
    const dueMs = Date.parse(order.nextDueDate);
    const nowMs = Date.now();
    if (!Number.isFinite(dueMs) || nowMs <= dueMs) {
      return order;
    }
    const overdueDays = Math.max(1, Math.floor((nowMs - dueMs) / (24 * 60 * 60 * 1000)));

    if (order.status === 'overdue' && order.penaltyAmount === 0 && order.overdueWeeksApplied === 0) {
      return { ...order, daysOverdue: overdueDays };
    }

    const updated: ServerEasyBuyOrder = {
      ...order,
      status: 'overdue',
      daysOverdue: overdueDays,
      overdueWeeksApplied: 0,
      penaltyAmount: 0,
    };
    return await persistEasyBuyOrderToPb(updated, false, suToken);
  }

  async function notifySingleEasyBuyUserInPb(
    userId: string,
    title: string,
    message: string,
    suToken: string | null,
    metadata?: Record<string, any>
  ) {
    if (!userId) return;
    try {
      await pushServerInAppNotification(
        POCKETBASE_UPSTREAM,
        userId,
        title,
        message,
        'easybuy',
        suToken,
        metadata
      );
    } catch {
      // non-fatal
    }
  }

  async function recordEasyBuyInstallmentTxInPb(
    params: {
      userId: string;
      userPhone?: string;
      orderCode: string;
      productName: string;
      week: number;
      totalWeeks: number;
      amountDeducted: number;
      installmentAmount: number;
      installmentPaidTotal: number;
      installmentRemaining: number;
      isPartial: boolean;
      status: ServerEasyBuyInstallmentStatus;
      reference: string;
      source: string;
      wallet?: 'easybuy' | 'vtu';
      balanceBefore?: number;
      balanceAfter?: number;
      idempotencyKey?: string;
    },
    suToken: string | null
  ): Promise<void> {
    if (!suToken) return;
    try {
      const shortTitle = params.isPartial
        ? `EasyBuy - Week ${params.week} Partial`
        : `EasyBuy - Week ${params.week} Payment`;
      const details = params.isPartial
        ? `Partial payment for ${params.productName} (${params.orderCode}) • Paid ₦${params.installmentPaidTotal.toLocaleString('en-NG')}/₦${params.installmentAmount.toLocaleString('en-NG')} • Remaining ₦${params.installmentRemaining.toLocaleString('en-NG')}`
        : `Week ${params.week}/${params.totalWeeks} for ${params.productName} (${params.orderCode})`;
      const txWallet = params.wallet || 'easybuy';
      const idempKey = params.idempotencyKey || params.reference;
      await fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify({
          user_id: params.userId,
          user_phone: String(params.userPhone || ''),
          type: 'EASYBUY_PAYMENT',
          direction: 'DEBIT',
          wallet: txWallet,
          category: 'easybuy',
          title: shortTitle,
          service: 'EasyBuy',
          details,
          amount: params.amountDeducted,
          profit: 0,
          provider_cost: 0,
          status: 'completed',
          reference: params.reference,
          idempotency_key: idempKey,
          balance_before: params.balanceBefore ?? null,
          balance_after: params.balanceAfter ?? null,
          created_at: new Date().toISOString(),
          metadata: {
            wallet: txWallet,
            idempotency_key: idempKey,
            balance_before: params.balanceBefore ?? null,
            balance_after: params.balanceAfter ?? null,
            order_id: params.orderCode,
            product_name: params.productName,
            week_number: params.week,
            total_weeks: params.totalWeeks,
            installment_amount: params.installmentAmount,
            amount_paid: params.installmentPaidTotal,
            amount_remaining: params.installmentRemaining,
            installment_status: params.status,
            is_partial: params.isPartial,
            source: params.source,
          },
        }),
      });
    } catch {
      // non-fatal
    }
  }

  const autoDeductFailNotified = new Map<string, string>();
  const autoDeductUserLocks = new Map<string, Promise<any>>();
  const processedAutoDeductTriggerRefs = new Set<string>();

  interface AutoDeductDeductionDetail {
    orderId: string;
    orderCode: string;
    productName: string;
    week: number;
    totalWeeks: number;
    deducted: number;
    installmentAmount: number;
    installmentPaid: number;
    installmentRemaining: number;
    isPartial: boolean;
    status: ServerEasyBuyInstallmentStatus;
    reference: string;
    remainingOverdueAfter: number;
  }

  interface AutoDeductRunResult {
    skipped: boolean;
    duplicate?: boolean;
    checked: number;
    succeeded: number;
    partialCount: number;
    failed: number;
    totalDeducted: number;
    walletBalanceAfter: number;
    deductions: AutoDeductDeductionDetail[];
    updatedOrderIds: string[];
  }

  function recomputeOrderFromSchedule(
    order: ServerEasyBuyOrder,
    schedule: ServerEasyBuyScheduleItem[],
    nowIso: string,
    nowMs: number,
    didPay: boolean
  ): ServerEasyBuyOrder {
    const normalized = schedule.map((item, idx) =>
      normalizeServerScheduleItem(
        item,
        idx + 1,
        order.weeklyAmount,
        item.dueDate,
        nowMs
      )
    );
    const totalRemaining = normalized.reduce((sum, s) => sum + Math.max(0, s.amount_remaining), 0);
    const paidWeeks = Math.min(
      order.totalWeeks,
      normalized.filter((s) => s.paid).length
    );
    const isCompleted = totalRemaining <= 0 || paidWeeks >= order.totalWeeks;
    const unpaidSorted = normalized
      .filter((s) => !s.paid && s.amount_remaining > 0)
      .sort((a, b) => (Date.parse(a.dueDate) || 0) - (Date.parse(b.dueDate) || 0));
    const earliestUnpaid = unpaidSorted[0];
    const nextDueDate = isCompleted
      ? nowIso
      : earliestUnpaid?.dueDate || order.nextDueDate;
    const nextDueMs = Date.parse(nextDueDate);
    const isOverdue = !isCompleted && Number.isFinite(nextDueMs) && nowMs > nextDueMs;
    const daysOverdue = isOverdue
      ? Math.max(1, Math.floor((nowMs - nextDueMs) / (24 * 60 * 60 * 1000)))
      : 0;

    return {
      ...order,
      schedule: normalized,
      paidWeeks: isCompleted ? order.totalWeeks : paidWeeks,
      remainingBalance: isCompleted ? 0 : totalRemaining,
      remainingAmount: isCompleted ? 0 : totalRemaining,
      penaltyAmount: 0,
      overdueWeeksApplied: 0,
      status: isCompleted ? 'completed' : isOverdue ? 'overdue' : 'active',
      daysOverdue,
      nextDueDate,
      nextDue: isCompleted ? 'Completed' : nextDueDate.split('T')[0],
      lastPaymentDate: didPay ? nowIso : order.lastPaymentDate,
      completedAt: isCompleted ? nowIso : undefined,
    };
  }

  /**
   * AUTO-DEDUCT ENGINE (MULTI-OVERDUE + PARTIAL PAYMENT + OLDEST-FIRST):
   * - Serialized per user so concurrent deposit webhooks / triggers can never double-deduct.
   * - Trigger-idempotent when triggerRef is provided (e.g. webhook reference).
   * - Finds ALL due/overdue unpaid installments across ALL active/overdue orders, oldest due date first.
   * - Partially paid overdue installments stay oldest first and clear their remaining balance first.
   * - Deducts full amount if balance covers it, otherwise deducts ALL remaining balance as a PARTIAL PAYMENT.
   * - Stops when wallet balance hits 0 or no due/overdue installment remains. Never touches future installments or makes wallet negative.
   * - Zero overdue penalty is ever added.
   * - Creates a transaction record and in-app notification per installment deducted.
   */
  async function runEasyBuyAutoDeductForSingleUser(
    userId: string,
    userOrders: ServerEasyBuyOrder[],
    suToken: string | null,
    userToken?: string,
    source = 'auto_deduct',
    triggerRef?: string
  ): Promise<AutoDeductRunResult> {
    const cleanTriggerKey = triggerRef ? `${userId}:${String(triggerRef).trim()}` : '';
    if (cleanTriggerKey && processedAutoDeductTriggerRefs.has(cleanTriggerKey)) {
      const wal = await getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, userId, suToken, userToken);
      return {
        skipped: false,
        duplicate: true,
        checked: 0,
        succeeded: 0,
        partialCount: 0,
        failed: 0,
        totalDeducted: 0,
        walletBalanceAfter: wal.balance,
        deductions: [],
        updatedOrderIds: [],
      };
    }
    if (cleanTriggerKey) {
      processedAutoDeductTriggerRefs.add(cleanTriggerKey);
      if (processedAutoDeductTriggerRefs.size > 2000) {
        const first = processedAutoDeductTriggerRefs.values().next().value;
        if (first) processedAutoDeductTriggerRefs.delete(first);
      }
    }

    const nowMs = Date.now();
    const dayKey = new Date(nowMs).toISOString().split('T')[0];

    // Clone orders into map so sequential deductions against the same order build on each other
    const orderMap = new Map<string, ServerEasyBuyOrder>();
    for (const o of userOrders) {
      if (
        o.status === 'completed' ||
        o.status === 'repossessed' ||
        o.remainingBalance <= 0
      ) {
        continue;
      }
      orderMap.set(o.id, {
        ...o,
        schedule: (o.schedule || []).map((s, idx) =>
          normalizeServerScheduleItem(s, idx + 1, o.weeklyAmount, s.dueDate, nowMs)
        ),
      });
    }

    // Collect ALL due/overdue unpaid or partially-paid installments across ALL orders
    const dueQueue: Array<{
      orderId: string;
      week: number;
      dueMs: number;
      orderCreatedMs: number;
    }> = [];
    for (const order of orderMap.values()) {
      const orderCreatedMs = Date.parse(order.createdAt || order.approvedDate || '') || 0;
      for (const item of order.schedule) {
        if (item.paid || item.amount_remaining <= 0) continue;
        const dueMs = Date.parse(item.dueDate);
        // STRICT: only due or overdue (dueMs <= nowMs). NEVER touch future installments!
        if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;
        dueQueue.push({ orderId: order.id, week: item.week, dueMs, orderCreatedMs });
      }
    }

    // Sort OLDEST first (earliest dueDate, then oldest order, then lower week number)
    dueQueue.sort((a, b) => {
      if (a.dueMs !== b.dueMs) return a.dueMs - b.dueMs;
      if (a.orderCreatedMs !== b.orderCreatedMs) return a.orderCreatedMs - b.orderCreatedMs;
      return a.week - b.week;
    });

    const wal = await getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, userId, suToken, userToken);
    let availableBalance = Math.max(0, Math.round(wal.balance));

    if (dueQueue.length === 0) {
      return {
        skipped: false,
        checked: 0,
        succeeded: 0,
        partialCount: 0,
        failed: 0,
        totalDeducted: 0,
        walletBalanceAfter: availableBalance,
        deductions: [],
        updatedOrderIds: [],
      };
    }

    const computeRemainingOverdueTotal = (): number => {
      let total = 0;
      for (const ord of orderMap.values()) {
        for (const it of ord.schedule) {
          if (it.paid || it.amount_remaining <= 0) continue;
          const dm = Date.parse(it.dueDate);
          if (Number.isFinite(dm) && dm <= nowMs) {
            total += Math.max(0, it.amount_remaining);
          }
        }
      }
      return total;
    };

    let succeeded = 0;
    let partialCount = 0;
    let failed = 0;
    let totalDeducted = 0;
    const deductions: AutoDeductDeductionDetail[] = [];
    const updatedOrderIdSet = new Set<string>();

    if (availableBalance <= 0) {
      // Mark all orders with overdue items as OVERDUE (no penalty) and notify once per day
      for (const order of orderMap.values()) {
        const hasOverdue = order.schedule.some(
          (it) => !it.paid && it.amount_remaining > 0 && Date.parse(it.dueDate) <= nowMs
        );
        if (!hasOverdue) continue;
        const overdueOrder = await syncOrderOverdueStatusIfNeeded(order, suToken);
        const totalOverdueAmt = computeRemainingOverdueTotal();
        const dedupeKey = `${order.id}:${overdueOrder.daysOverdue}:${dayKey}`;
        if (autoDeductFailNotified.get(order.id) !== dedupeKey) {
          autoDeductFailNotified.set(order.id, dedupeKey);
          notifySingleEasyBuyUserInPb(
            userId,
            `Overdue EasyBuy Payment Due`,
            `Your EasyBuy Balance is ₦0. Total overdue amount due for ${order.productName}: ₦${totalOverdueAmt.toLocaleString('en-NG')}. Please fund your EasyBuy wallet to clear it (no penalty added).`,
            suToken
          ).catch(() => {});
        }
        failed += 1;
      }
      return {
        skipped: false,
        checked: dueQueue.length,
        succeeded: 0,
        partialCount: 0,
        failed,
        totalDeducted: 0,
        walletBalanceAfter: 0,
        deductions: [],
        updatedOrderIds: [],
      };
    }

    for (const entry of dueQueue) {
      if (availableBalance <= 0) {
        failed += 1;
        continue;
      }
      const order = orderMap.get(entry.orderId);
      if (!order) continue;
      const itemIdx = order.schedule.findIndex((s) => s.week === entry.week);
      if (itemIdx < 0) continue;
      const item = order.schedule[itemIdx];
      if (item.paid || item.amount_remaining <= 0) continue;

      const owed = Math.max(0, Math.round(item.amount_remaining));
      const deductAmt = Math.min(availableBalance, owed);
      if (deductAmt <= 0) continue;

      const txRef = `EB-AUTO-${order.orderCode}-W${item.week}-${Date.now()}-${Math.floor(
        Math.random() * 900 + 100
      )}`;
      const isPartial = deductAmt < owed;
      const desc = isPartial
        ? `Auto-Deduct (Partial) Week ${item.week}/${order.totalWeeks} for ${order.productName} (${order.orderCode})`
        : `Auto-Deduct Week ${item.week}/${order.totalWeeks} for ${order.productName} (${order.orderCode})`;

      const debitRes = await applyServerUserEasyBuyBalanceTransaction(
        POCKETBASE_UPSTREAM,
        {
          userId,
          delta: -deductAmt,
          type: 'installment_payment',
          reference: txRef,
          orderId: order.orderCode || order.id,
          description: desc,
        },
        suToken
      );

      if (!debitRes.ok) {
        failed += 1;
        break;
      }

      // Capture EasyBuy balance before/after for this installment debit
      const ebBalanceBefore = availableBalance;
      availableBalance = Math.max(0, Math.round(debitRes.newBalance));
      const ebBalanceAfter = availableBalance;
      totalDeducted += deductAmt;

      const nowIso = new Date().toISOString();
      const nextPaid = Math.min(item.amount, item.amount_paid + deductAmt);
      const nextRemaining = Math.max(0, item.amount - nextPaid);
      const isNowFullyPaid = nextRemaining <= 0;
      const nextStatus: ServerEasyBuyInstallmentStatus = isNowFullyPaid
        ? 'PAID'
        : 'PARTIALLY PAID';

      const updatedSchedule = order.schedule.map((s, idx) =>
        idx === itemIdx
          ? {
              ...s,
              amount_paid: nextPaid,
              amount_remaining: nextRemaining,
              paid: isNowFullyPaid,
              status: nextStatus,
              lastPaidAt: nowIso,
              paidAt: isNowFullyPaid ? nowIso : s.paidAt,
              txRef,
              txRefs: [...(s.txRefs || []), txRef],
            }
          : s
      );

      const recomputed = recomputeOrderFromSchedule(order, updatedSchedule, nowIso, nowMs, true);
      const savedOrder = await persistEasyBuyOrderToPb(recomputed, false, suToken);
      orderMap.set(order.id, {
        ...savedOrder,
        schedule: savedOrder.schedule.map((s, idx) =>
          normalizeServerScheduleItem(s, idx + 1, savedOrder.weeklyAmount, s.dueDate, nowMs)
        ),
      });
      updatedOrderIdSet.add(savedOrder.orderCode || savedOrder.id);

      const remainingOverdueAfter = computeRemainingOverdueTotal();

      // Create transaction record per installment deducted (explicitly tagged to EasyBuy wallet)
      await recordEasyBuyInstallmentTxInPb(
        {
          userId,
          userPhone: order.customerPhone,
          orderCode: order.orderCode || order.id,
          productName: order.productName,
          week: item.week,
          totalWeeks: order.totalWeeks,
          amountDeducted: deductAmt,
          installmentAmount: item.amount,
          installmentPaidTotal: nextPaid,
          installmentRemaining: nextRemaining,
          isPartial: !isNowFullyPaid,
          status: nextStatus,
          reference: txRef,
          source,
          wallet: 'easybuy',
          balanceBefore: ebBalanceBefore,
          balanceAfter: ebBalanceAfter,
          idempotencyKey: txRef,
        },
        suToken
      );

      // Notify customer per installment deducted showing amount deducted & remaining overdue balance
      if (savedOrder.status === 'completed') {
        notifySingleEasyBuyUserInPb(
          userId,
          `EasyBuy Completed — ${order.productName}`,
          `₦${deductAmt.toLocaleString('en-NG')} deducted for Week ${item.week}/${order.totalWeeks} (${order.orderCode}). Your EasyBuy order is fully paid! Remaining overdue balance: ₦${remainingOverdueAfter.toLocaleString('en-NG')}.`,
          suToken,
          { orderId: order.orderCode, week: item.week, deducted: deductAmt, remainingOverdueAfter }
        ).catch(() => {});
      } else if (isNowFullyPaid) {
        notifySingleEasyBuyUserInPb(
          userId,
          `EasyBuy Week ${item.week} Paid`,
          `₦${deductAmt.toLocaleString('en-NG')} deducted for Week ${item.week}/${order.totalWeeks} of ${order.productName} (${order.orderCode}). Remaining overdue balance: ₦${remainingOverdueAfter.toLocaleString('en-NG')}.`,
          suToken,
          { orderId: order.orderCode, week: item.week, deducted: deductAmt, remainingOverdueAfter }
        ).catch(() => {});
      } else {
        notifySingleEasyBuyUserInPb(
          userId,
          `EasyBuy Partial Payment — Week ${item.week}`,
          `₦${deductAmt.toLocaleString('en-NG')} deducted toward Week ${item.week}/${order.totalWeeks} of ${order.productName} (${order.orderCode}). Week ${item.week} remaining: ₦${nextRemaining.toLocaleString('en-NG')}. Total overdue remaining: ₦${remainingOverdueAfter.toLocaleString('en-NG')}.`,
          suToken,
          {
            orderId: order.orderCode,
            week: item.week,
            deducted: deductAmt,
            installmentRemaining: nextRemaining,
            remainingOverdueAfter,
          }
        ).catch(() => {});
      }

      deductions.push({
        orderId: order.id,
        orderCode: order.orderCode || order.id,
        productName: order.productName,
        week: item.week,
        totalWeeks: order.totalWeeks,
        deducted: deductAmt,
        installmentAmount: item.amount,
        installmentPaid: nextPaid,
        installmentRemaining: nextRemaining,
        isPartial: !isNowFullyPaid,
        status: nextStatus,
        reference: txRef,
        remainingOverdueAfter,
      });

      if (isNowFullyPaid) succeeded += 1;
      else partialCount += 1;
    }

    // Any remaining unpaid overdue orders when balance hit 0 stay marked OVERDUE (no penalty)
    if (availableBalance <= 0) {
      for (const order of orderMap.values()) {
        const hasOverdue = order.schedule.some(
          (it) => !it.paid && it.amount_remaining > 0 && Date.parse(it.dueDate) <= nowMs
        );
        if (hasOverdue && order.status !== 'overdue') {
          await syncOrderOverdueStatusIfNeeded(order, suToken);
        }
      }
    }

    return {
      skipped: false,
      checked: dueQueue.length,
      succeeded,
      partialCount,
      failed,
      totalDeducted,
      walletBalanceAfter: availableBalance,
      deductions,
      updatedOrderIds: Array.from(updatedOrderIdSet),
    };
  }

  async function processEasyBuyAutoDeduct(
    suToken: string | null,
    specificUserId?: string,
    userToken?: string,
    options?: { source?: string; triggerRef?: string }
  ): Promise<AutoDeductRunResult> {
    const settings = await fetchEasyBuySettingsFromPb(suToken);
    if (!settings.autoDeductEnabled) {
      return {
        skipped: true,
        checked: 0,
        succeeded: 0,
        partialCount: 0,
        failed: 0,
        totalDeducted: 0,
        walletBalanceAfter: 0,
        deductions: [],
        updatedOrderIds: [],
      };
    }

    const runForUser = async (uid: string, ordersForUser: ServerEasyBuyOrder[]) => {
      const prev = autoDeductUserLocks.get(uid) || Promise.resolve();
      const job = prev
        .catch(() => {})
        .then(() =>
          runEasyBuyAutoDeductForSingleUser(
            uid,
            ordersForUser,
            suToken,
            userToken,
            options?.source || 'auto_deduct',
            options?.triggerRef
          )
        );
      autoDeductUserLocks.set(uid, job);
      try {
        return await job;
      } finally {
        if (autoDeductUserLocks.get(uid) === job) {
          autoDeductUserLocks.delete(uid);
        }
      }
    };

    const allOrders = await fetchEasyBuyOrdersFromPb(suToken, specificUserId, userToken);
    if (specificUserId) {
      return await runForUser(specificUserId, allOrders.filter((o) => o.userId === specificUserId));
    }

    // Group orders by user and run serialized per user
    const byUser = new Map<string, ServerEasyBuyOrder[]>();
    for (const o of allOrders) {
      if (!o.userId) continue;
      if (!byUser.has(o.userId)) byUser.set(o.userId, []);
      byUser.get(o.userId)!.push(o);
    }

    const agg: AutoDeductRunResult = {
      skipped: false,
      checked: 0,
      succeeded: 0,
      partialCount: 0,
      failed: 0,
      totalDeducted: 0,
      walletBalanceAfter: 0,
      deductions: [],
      updatedOrderIds: [],
    };
    for (const [uid, list] of byUser.entries()) {
      const res = await runForUser(uid, list);
      agg.checked += res.checked;
      agg.succeeded += res.succeeded;
      agg.partialCount += res.partialCount;
      agg.failed += res.failed;
      agg.totalDeducted += res.totalDeducted;
      agg.deductions.push(...res.deductions);
      agg.updatedOrderIds.push(...res.updatedOrderIds);
    }
    return agg;
  }

  // Scheduled Auto-Deduct Check (runs automatically every 15 minutes + daily catch-up when Admin toggle is ON)
  setInterval(async () => {
    try {
      const suToken = await resolveServerPbSuperuserToken({ headers: {} } as Request, false);
      if (!suToken) return;
      await processEasyBuyAutoDeduct(suToken, undefined, undefined, { source: 'scheduled_check' });
    } catch {
      // non-fatal background tick
    }
  }, 15 * 60 * 1000);

  // 1. GET /api/easybuy/orders — Strictly user-scoped for users; Admin sees all only with all=1 + Admin auth
  app.get('/api/easybuy/orders', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const wantsAll = String(req.query.all || '') === '1';

      if (wantsAll) {
        const staffCaller = await resolveStaffCaller(req);
        const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
        const canSeeAll =
          isPbAdmin ||
          (Boolean(staffCaller) &&
            ['super_admin', 'branch_manager', 'finance_officer', 'inventory_manager'].includes(
              staffCaller!.role
            ));
        if (!canSeeAll) {
          res.status(staffCaller ? 403 : 401).json({
            success: false,
            message: 'Admin authentication required to view all EasyBuy applications and orders.',
          });
          return;
        }
        const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
        const settings = await fetchEasyBuySettingsFromPb(suToken);
        if (settings.autoDeductEnabled) {
          await processEasyBuyAutoDeduct(suToken).catch(() => {});
        }
        const [applications, rawOrders] = await Promise.all([
          fetchEasyBuyApplicationsFromPb(suToken),
          fetchEasyBuyOrdersFromPb(suToken),
        ]);
        const orders = await Promise.all(
          rawOrders.map((o) => syncOrderOverdueStatusIfNeeded(o, suToken))
        );
        res.json({ success: true, applications, orders });
        return;
      }

      // Normal user: MUST be authenticated — strictly filter by verified caller.id (ZERO privacy leak!)
      const caller = await resolveAuthenticatedPbUser(req);
      if (!caller) {
        res.status(401).json({
          success: false,
          message: 'Please sign in to view your EasyBuy orders.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const settings = await fetchEasyBuySettingsFromPb(suToken);
      if (settings.autoDeductEnabled) {
        await processEasyBuyAutoDeduct(suToken, caller.id, caller.token).catch(() => {});
      }
      const [applications, rawOrders, ebWal, balInfo] = await Promise.all([
        fetchEasyBuyApplicationsFromPb(suToken, caller.id, caller.token),
        fetchEasyBuyOrdersFromPb(suToken, caller.id, caller.token),
        getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, caller.id, suToken, caller.token),
        getServerUserMainBalance(caller.id, suToken, caller.token),
      ]);
      const orders = await Promise.all(
        rawOrders.map((o) => syncOrderOverdueStatusIfNeeded(o, suToken))
      );
      const saleCredit = await buildCanonicalUserSaleCredit(caller.id, suToken, caller.token, {
        balInfo,
        ebWal,
        settings,
        orders,
        apps: applications,
      });

      res.json({
        success: true,
        userId: caller.id,
        userUID: caller.uid,
        vtuBalance: Math.max(0, Math.round(Number(balInfo.balance || 0))),
        easybuyBalance: saleCredit.easyBuyBalance,
        stars: saleCredit.stars,
        starLevel: saleCredit.starLevel,
        balanceVersion: saleCredit.balanceVersion || Date.now(),
        monnifyAccount: ebWal.monnifyAccount,
        saleCredit,
        applications,
        orders,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load EasyBuy orders.' });
    }
  });

  // 2. POST /api/easybuy/applications — Enforces Star-Based Duration, NO deduction on Submit (First Deposit deducted ONLY on Admin Approve)
  app.post('/api/easybuy/applications', async (req: Request, res: Response) => {
    const caller = await resolveAuthenticatedPbUser(req);
    if (!caller) {
      res.status(401).json({ success: false, message: 'Please sign in to submit an EasyBuy application.' });
      return;
    }
    if (caller.isFrozen) {
      res.status(403).json({ success: false, message: 'Your account is currently frozen.' });
      return;
    }
    if (isEasyBuyUserBlacklisted(caller.id)) {
      res.status(403).json({
        success: false,
        message: 'Account Blacklisted from EasyBuy due to overdue balance. Contact EasyBuy Collection Officer.',
      });
      return;
    }

    const lockKey = `eb-apply:${caller.id}`;
    if (easyBuyOpLocks.has(lockKey)) {
      res.status(429).json({ success: false, message: 'Your previous EasyBuy submission is still processing. Please wait.' });
      return;
    }
    easyBuyOpLocks.add(lockKey);

    try {
      const body = req.body || {};
      const rawItems = Array.isArray(body.items) ? body.items : [];
      const sanitizedItems: ServerEasyBuyReceiptItem[] = [];
      for (const rawIt of rawItems.slice(0, 30)) {
        const iName = String(rawIt?.name || '').trim().slice(0, 120);
        const iPrice = Math.round(Number(rawIt?.price || 0));
        const iQty = Math.max(1, Math.min(50, Math.floor(Number(rawIt?.qty || 1))));
        if (!iName || !Number.isFinite(iPrice) || iPrice <= 0) continue;
        sanitizedItems.push({
          productId: String(rawIt?.productId || '').trim().slice(0, 80) || `ITEM-${sanitizedItems.length + 1}`,
          name: iName,
          qty: iQty,
          price: iPrice,
          total: iPrice * iQty,
        });
      }

      const isCartOrder = sanitizedItems.length > 0;
      const computedCartTotal = sanitizedItems.reduce((sum, it) => sum + it.total, 0);
      const productName = isCartOrder
        ? sanitizedItems.length === 1
          ? `${sanitizedItems[0].name}${sanitizedItems[0].qty > 1 ? ` (x${sanitizedItems[0].qty})` : ''}`
          : `${sanitizedItems[0].name} + ${sanitizedItems.length - 1} more (${sanitizedItems.reduce((s, i) => s + i.qty, 0)} items)`
        : String(body.productName || '').trim().slice(0, 140);
      const productId = isCartOrder
        ? `CART-${sanitizedItems.map((i) => i.productId).join(',').slice(0, 60)}`
        : String(body.productId || '').trim().slice(0, 80);
      const productImage = String(body.productImage || rawItems[0]?.image || '').trim().slice(0, 500);
      // Authoritative total: when Cart items are provided, ALWAYS recompute from items server-side
      const sellPrice = isCartOrder ? computedCartTotal : Math.round(Number(body.sellPrice || 0));
      const finalItems: ServerEasyBuyReceiptItem[] = isCartOrder
        ? sanitizedItems
        : [
            {
              productId: productId || 'ITEM-1',
              name: productName,
              qty: 1,
              price: sellPrice,
              total: sellPrice,
            },
          ];

      const weeksDuration = Number(body.weeksDuration || 0);
      const customerPhone = String(body.customerPhone || caller.phone || '').trim().slice(0, 30);
      const customerName = String(body.customerName || caller.name || '').trim().slice(0, 100);
      const nin = String(body.nin || '').trim().slice(0, 30);
      const homeAddress = String(body.homeAddress || '').trim().slice(0, 260);
      const occupation = String(body.occupation || 'Business Owner / Trader').trim().slice(0, 100);
      const guarantorName = String(body.guarantorName || '').trim().slice(0, 100);
      const guarantorPhone = String(body.guarantorPhone || '').trim().slice(0, 30);
      const guarantorRelationship = String(body.guarantorRelationship || 'Relative / Colleague').trim().slice(0, 80);
      const loanType: 'personal' | 'union' =
        String(body.loanType || '').toLowerCase() === 'union' ? 'union' : 'personal';
      const unionId = body.unionId ? String(body.unionId).trim() : undefined;
      const unionName = body.unionName ? String(body.unionName).trim().slice(0, 100) : undefined;
      const rawStaffCode = String(body.staff_code || body.staffCode || '').trim().toUpperCase().slice(0, 60);
      const rawFacePhotoUrl = String(body.face_photo_url || body.facePhotoUrl || '').trim();

      if (!rawStaffCode) {
        res.status(400).json({
          success: false,
          code: 'STAFF_CODE_REQUIRED',
          message: 'You must enter the Staff Code of the staff handling you.',
        });
        return;
      }

      const verifiedStaff = lookupEasyBuyStaffByCode(rawStaffCode);
      if (!verifiedStaff) {
        res.status(400).json({
          success: false,
          code: 'INVALID_STAFF_CODE',
          message: 'Invalid Staff Code. Please ask your handling staff for their Staff Code.',
        });
        return;
      }

      if (!rawFacePhotoUrl || !isSafeEasyBuyProductImageUrl(rawFacePhotoUrl)) {
        res.status(400).json({
          success: false,
          code: 'FACE_PHOTO_REQUIRED',
          message: 'You must take your face photo to continue',
        });
        return;
      }

      if (!productName || !Number.isFinite(sellPrice) || sellPrice <= 0) {
        res.status(400).json({ success: false, message: 'Valid product and price are required.' });
        return;
      }
      if (!nin || nin.length < 10 || !homeAddress || homeAddress.length < 6 || !guarantorName || !guarantorPhone) {
        res.status(400).json({ success: false, message: 'Please complete all required KYC and guarantor fields.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, false);
      const settings = await fetchEasyBuySettingsFromPb(suToken);

      // Enforce CUMULATIVE Goods Credit & STAR-BASED DURATION server-side (Personal EasyBuy & Group Buy share Goods Credit)
      const [balInfo, ebWal, existingOrders, existingApps] = await Promise.all([
        getServerUserMainBalance(caller.id, suToken, caller.token),
        getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, caller.id, suToken, caller.token),
        fetchEasyBuyOrdersFromPb(suToken, caller.id, caller.token),
        fetchEasyBuyApplicationsFromPb(suToken, caller.id, caller.token),
      ]);
      await loadStarLevelsFromPb(POCKETBASE_UPSTREAM, suToken, false);
      const starInfo = computeServerUserStars(balInfo.txCount, getCachedStarLevels());
      const starRule = settings.starLimits.find((s) => s.stars === starInfo.stars);
      const preCredit = await buildCanonicalUserSaleCredit(caller.id, suToken, caller.token, {
        balInfo,
        ebWal,
        settings,
        orders: existingOrders,
        apps: existingApps,
      });
      if (!preCredit.eligible || preCredit.stars < 2 || !starRule) {
        res.status(400).json({
          success: false,
          message: 'Not Eligible - Minimum 2 Stars Required. Complete more transactions to reach 2 Stars.',
        });
        return;
      }

      // Enforce ONE canonical Goods Credit minus any pending applications
      const userMaxLimit = preCredit.totalApprovedCredit;
      const usedLimit = Math.round(preCredit.remainingGoodsPayment + (preCredit.pendingReservedTotal || 0));
      const remainingLimit = Math.max(0, userMaxLimit - usedLimit);

      if (remainingLimit <= 0) {
        res.status(400).json({
          success: false,
          code: 'LIMIT_EXCEEDED',
          maxLimit: userMaxLimit,
          usedLimit,
          remainingLimit: 0,
          message: `Goods Credit Full - Your Goods Credit ₦${userMaxLimit.toLocaleString('en-NG')} is fully used. Pay towards your ₦${preCredit.remainingGoodsPayment.toLocaleString('en-NG')} Remaining Goods Payment via Monnify Bank Transfer first.`,
        });
        return;
      }
      if (sellPrice > remainingLimit) {
        res.status(400).json({
          success: false,
          code: 'LIMIT_EXCEEDED',
          maxLimit: userMaxLimit,
          usedLimit,
          remainingLimit,
          message: `You can still buy goods worth ₦${remainingLimit.toLocaleString('en-NG')}. Your Goods Credit ₦${userMaxLimit.toLocaleString('en-NG')} has ₦${usedLimit.toLocaleString('en-NG')} used.`,
        });
        return;
      }
      if (sellPrice < starRule.minAmount) {
        res.status(400).json({
          success: false,
          message: `Minimum EasyBuy goods order amount is ₦${starRule.minAmount.toLocaleString('en-NG')}.`,
        });
        return;
      }

      // PART 1: Validate selected duration is strictly allowed for the user's star level
      const allowedDurations = getServerAllowedDurationsByStar(starInfo.stars, settings);
      const durCfg = allowedDurations.find((d) => d.weeks === weeksDuration);
      if (!durCfg) {
        const allowedLabels = allowedDurations.map((d) => `${d.weeks} Weeks`).join(', ');
        res.status(400).json({
          success: false,
          message: `Your ${starInfo.stars}-Star rating only allows: ${allowedLabels || 'None'}. Please select an allowed duration.`,
        });
        return;
      }

      // Compute exact server-side Down Payment & Weekly Payment = (Goods Price - Down Payment) / Weeks
      const downPercent = settings.downPercent || 20;
      const downPaymentAmount = Math.round(sellPrice * (downPercent / 100));
      const principalBalance = Math.max(0, sellPrice - downPaymentAmount);
      const interestPercent = Number(durCfg.interestPercent || 0);
      const interestFee = Math.round(principalBalance * (interestPercent / 100));
      const totalRepayableBalance = principalBalance + interestFee;
      const weeklyAmount = Math.round(totalRepayableBalance / durCfg.weeks);

      // DO NOT touch Naznet Main Balance! Down payment comes ONLY from EasyBuy Balance (funded via Monnify Bank Transfer)
      const appCode = `EB-APP-${Date.now().toString().slice(-6)}`;
      const nowIso = new Date().toISOString();
      const newApp: ServerEasyBuyApplication = {
        id: appCode,
        appCode,
        userId: caller.id,
        userUID: caller.uid,
        userName: customerName || caller.name,
        customerName: customerName || caller.name,
        customerUid: caller.uid,
        customerPhone,
        phone: customerPhone,
        nin,
        homeAddress,
        occupation,
        guarantorName,
        guarantorPhone,
        guarantorRelationship,
        productId,
        productName,
        productImage,
        sellPrice,
        downPercent,
        downAmount: downPaymentAmount,
        downPayment: downPaymentAmount,
        downPaymentAmount,
        downPaymentPaid: false,
        downPaymentDate: '',
        downPaymentTxRef: '',
        mainBalanceAtSubmit: ebWal.balance,
        principalBalance,
        interestPercent,
        interestFee,
        totalRepayableBalance,
        weeklyAmount,
        weeklyPayment: weeklyAmount,
        weeksDuration: durCfg.weeks,
        loanType,
        unionId,
        unionName,
        applicantStars: starInfo.stars,
        customerTxCount: balInfo.txCount,
        status: 'pending_admin',
        refunded: false,
        items: finalItems,
        staff_code: verifiedStaff.personalCode,
        staff_name: verifiedStaff.name,
        staff_id: verifiedStaff.id,
        staff_role: verifiedStaff.roleTitle,
        staff_phone: verifiedStaff.phone,
        face_photo_url: rawFacePhotoUrl,
        createdAt: nowIso,
      };

      const savedApp = await persistEasyBuyApplicationToPb(newApp, true, suToken);

      onEasyBuyLoanSubmittedHook({
        application: savedApp,
        staff: verifiedStaff,
      });

      res.json({
        success: true,
        application: savedApp,
        easybuyBalance: ebWal.balance,
        message: `EasyBuy Application Sent! Pay ₦${downPaymentAmount.toLocaleString()} (${downPercent}% Down Payment) via Monnify Bank Transfer — deducted from your EasyBuy Balance ONLY after Admin Approves.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to submit EasyBuy application.' });
    } finally {
      easyBuyOpLocks.delete(lockKey);
    }
  });

  // 3. POST /api/easybuy/applications/:id/admin-review — Admin Approve (checks LIVE Main Balance & deducts First Deposit NOW) or Reject
  app.post('/api/easybuy/applications/:id/admin-review', async (req: Request, res: Response) => {
    const appId = String(req.params.id || '').trim();
    const lockKey = `eb-review:${appId}`;
    if (easyBuyOpLocks.has(lockKey)) {
      res.status(429).json({ success: false, message: 'This application is currently being processed.' });
      return;
    }
    easyBuyOpLocks.add(lockKey);

    try {
      const ebStaff = resolveEasyBuyStaffFromRequest(req);
      const staffCaller = ebStaff ? null : await resolveStaffCaller(req);
      const isPbAdmin = ebStaff || staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        Boolean(ebStaff && ['easybuy_ceo', 'easybuy_manager', 'easybuy_loans'].includes(ebStaff.role)) ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(ebStaff || staffCaller ? 403 : 401).json({
          success: false,
          message:
            'Access Denied: Only EasyBuy Approval Officer, General Manager, or CEO can review EasyBuy applications.',
        });
        return;
      }

      const decision = String(req.body?.decision || '').trim().toLowerCase();
      const reason = String(req.body?.reason || '').trim().slice(0, 300);
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ success: false, message: 'decision must be approve or reject.' });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
      const allApps = await fetchEasyBuyApplicationsFromPb(suToken);
      const target = allApps.find((a) => a.id === appId || a.appCode === appId);
      if (!target) {
        res.status(404).json({ success: false, message: 'Application not found.' });
        return;
      }
      if (target.status === 'approved' || target.status === 'rejected') {
        res.status(409).json({
          success: false,
          message: `Application already ${target.status}.`,
        });
        return;
      }

      // Enforce EasyBuy Staff Approval Ceilings (Manager <= ₦100,000, Approval Officer <= ₦250,000, CEO > ₦250,000)
      if (decision === 'approve' && ebStaff) {
        const orderTotal = Number(target.sellPrice || 0);
        if (ebStaff.role === 'easybuy_manager' && orderTotal > 100000) {
          res.status(403).json({
            success: false,
            message:
              'General Manager can approve EasyBuy orders up to ₦100,000 only. Orders above ₦100,000 require Approval Officer (up to ₦250,000) or EasyBuy CEO (> ₦250,000).',
          });
          return;
        }
        if (ebStaff.role === 'easybuy_loans' && orderTotal > 250000) {
          res.status(403).json({
            success: false,
            message:
              'Only EasyBuy CEO can approve Personal EasyBuy or Group Buy orders above ₦250,000. Please escalate to CEO Nazif Bello.',
          });
          return;
        }
      }

      const reviewer = ebStaff
        ? `${ebStaff.personalCode} (${ebStaff.name})`
        : staffCaller?.staffName || 'Super Admin';
      const nowIso = new Date().toISOString();

      if (decision === 'approve') {
        // Re-fetch LIVE EasyBuy Balance (Wallet 2 ONLY) + Goods Credit from PocketBase (NEVER Wallet 1 Naznet Balance!)
        const [balInfo, ebWal, approvalSettings, userOrdersForLimit] = await Promise.all([
          getServerUserMainBalance(target.userId, suToken),
          getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, target.userId, suToken),
          fetchEasyBuySettingsFromPb(suToken),
          fetchEasyBuyOrdersFromPb(suToken, target.userId),
        ]);
        const approveCredit = await buildCanonicalUserSaleCredit(target.userId, suToken, undefined, {
          balInfo,
          ebWal,
          settings: approvalSettings,
          orders: userOrdersForLimit,
        });
        const userMaxLim = approveCredit.totalApprovedCredit;
        const activeUsedForApprove = approveCredit.remainingGoodsPayment;
        const remainingForApprove = approveCredit.goodsCreditAvailable;
        if (userMaxLim > 0 && target.sellPrice > remainingForApprove) {
          res.status(400).json({
            success: false,
            code: 'LIMIT_EXCEEDED',
            message:
              remainingForApprove <= 0
                ? `Goods Credit Full - ${target.userName}'s Goods Credit ₦${userMaxLim.toLocaleString('en-NG')} is fully used (₦${Math.round(activeUsedForApprove).toLocaleString('en-NG')}). Payments towards Remaining Goods Payment will restore Goods Credit.`
                : `${target.userName} can still buy goods worth ₦${remainingForApprove.toLocaleString('en-NG')} (Goods Credit ₦${userMaxLim.toLocaleString('en-NG')}, Goods Taken ₦${Math.round(activeUsedForApprove).toLocaleString('en-NG')}).`,
          });
          return;
        }

        const requiredDeposit = Math.max(0, Math.round(Number(target.downPaymentAmount || target.downAmount || 0)));
        let downPaymentTxRef = target.downPaymentTxRef || '';
        let downPaymentDate = target.downPaymentDate || nowIso;
        let deductedAmount = 0;
        let newEasyBuyBalance = ebWal.balance;

        if (!target.downPaymentPaid && requiredDeposit > 0) {
          if (ebWal.balance < requiredDeposit) {
            // INSUFFICIENT EASYBUY BALANCE -> DO NOT touch Naznet Main Balance! KEEP status = 'pending_admin'
            res.status(400).json({
              success: false,
              code: 'INSUFFICIENT_FUND',
              required: requiredDeposit,
              currentBalance: ebWal.balance,
              userName: target.userName,
              userId: target.userId,
              appId: target.id,
              message: `INSUFFICIENT EASYBUY BALANCE - Cannot Approve. ${target.userName} has ₦${ebWal.balance.toLocaleString()} in EasyBuy Balance, needs ₦${requiredDeposit.toLocaleString()} for Down Payment. Ask customer to transfer via Monnify EasyBuy Reserved Account first.`,
            });
            return;
          }

          downPaymentTxRef = `EB-DOWN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
          downPaymentDate = nowIso;
          const debitRes = await applyServerUserEasyBuyBalanceTransaction(
            POCKETBASE_UPSTREAM,
            {
              userId: target.userId,
              delta: -requiredDeposit,
              type: 'down_payment',
              reference: downPaymentTxRef,
              appId: target.appCode || target.id,
              description: `EasyBuy ${target.downPercent}% Down Payment deducted from EasyBuy Balance for ${target.productName} [${target.appCode}]`,
            },
            suToken
          );
          if (!debitRes.ok) {
            res.status(500).json({
              success: false,
              message: debitRes.error || 'Could not deduct Down Payment from customer EasyBuy Balance.',
            });
            return;
          }
          deductedAmount = requiredDeposit;
          newEasyBuyBalance = debitRes.newBalance;
        }

        const startMs = Date.now();
        const nextDueDate = new Date(startMs + 7 * 24 * 60 * 60 * 1000).toISOString();
        const schedule = buildInitialSchedule(
          target.weeksDuration,
          target.weeklyAmount,
          target.totalRepayableBalance,
          startMs
        );
        const orderCode = `EB-ORD-${Date.now().toString().slice(-6)}`;
        const receiptNo = `EB-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
        const receiptItems: ServerEasyBuyReceiptItem[] =
          Array.isArray(target.items) && target.items.length > 0
            ? target.items
            : [
                {
                  productId: target.productId || 'ITEM-1',
                  name: target.productName,
                  qty: 1,
                  price: target.sellPrice,
                  total: target.sellPrice,
                },
              ];
        const receiptData: ServerEasyBuyReceiptData = {
          receiptNo,
          date: nowIso,
          userName: target.userName,
          userUID: target.userUID,
          unionName: target.unionName,
          loanType: target.loanType,
          items: receiptItems,
          totalAmount: target.sellPrice,
          downPercent: target.downPercent,
          firstDepositPaid: target.downPaymentAmount,
          remainingBalance: target.totalRepayableBalance,
          interestFee: target.interestFee,
          durationWeeks: target.weeksDuration,
          weeklyPayment: target.weeklyAmount,
          nextDueLabel: formatServerEasyBuyDueDateTime(nextDueDate),
          nextDueDate,
          orderCode,
          appCode: target.appCode || target.id,
          approvedBy: reviewer,
        };

        const updatedApp: ServerEasyBuyApplication = {
          ...target,
          status: 'approved',
          downPaymentPaid: true,
          downPaymentDate,
          downPaymentTxRef,
          reviewedBy: reviewer,
          reviewedAt: nowIso,
          approvedAt: nowIso,
          items: receiptItems,
          receiptNo,
          receiptData,
        };
        const savedApp = await persistEasyBuyApplicationToPb(updatedApp, false, suToken);

        const newOrder: ServerEasyBuyOrder = {
          id: orderCode,
          orderCode,
          applicationId: savedApp.id,
          userId: target.userId,
          userUID: target.userUID,
          userName: target.userName,
          customerName: target.customerName,
          customerUid: target.userUID,
          customerPhone: target.customerPhone,
          phone: target.customerPhone,
          loanType: target.loanType,
          unionId: target.unionId,
          unionName: target.unionName,
          productId: target.productId,
          productName: target.productName,
          productImage: target.productImage,
          sellPrice: target.sellPrice,
          downPercent: target.downPercent,
          downAmount: target.downPaymentAmount,
          downPayment: target.downPaymentAmount,
          downPaymentAmount: target.downPaymentAmount,
          principalBalance: target.principalBalance,
          interestPercent: target.interestPercent,
          interestFee: target.interestFee,
          weeklyAmount: target.weeklyAmount,
          weeklyPayment: target.weeklyAmount,
          totalWeeks: target.weeksDuration,
          paidWeeks: 0,
          remainingAmount: target.totalRepayableBalance,
          remainingBalance: target.totalRepayableBalance,
          penaltyAmount: 0,
          overdueWeeksApplied: 0,
          daysOverdue: 0,
          nextDue: nextDueDate.split('T')[0],
          nextDueDate,
          lastPaymentDate: nowIso,
          status: 'active',
          schedule,
          items: receiptItems,
          receiptNo,
          receiptData,
          startDate: nowIso.split('T')[0],
          approvedDate: nowIso,
          staff_code: target.staff_code ? sanitizeEasyBuyCode(target.staff_code) : undefined,
          staff_name: target.staff_name,
          staff_id: target.staff_id,
          staff_role: target.staff_role,
          staff_phone: target.staff_phone,
          face_photo_url: target.face_photo_url,
          createdAt: nowIso,
        };
        const savedOrder = await persistEasyBuyOrderToPb(newOrder, true, suToken);

        onEasyBuyLoanApprovedHook({
          order: savedOrder,
          application: savedApp,
          reviewerName: ebStaff?.name || reviewer,
          reviewerRole: ebStaff?.role,
          reviewerStaffId: ebStaff?.staffId,
          reviewerStaffCode: ebStaff?.staffCode,
          reviewerPersonalCode: ebStaff?.personalCode,
        });

        notifySingleEasyBuyUserInPb(
          target.userId,
          `EasyBuy Approved! — ${target.productName}`,
          `Your EasyBuy order is Approved! Receipt ${receiptNo}. ₦${requiredDeposit.toLocaleString()} Down Payment deducted from your EasyBuy Balance. ${target.productName} is ACTIVE. Next due: ${savedOrder.nextDue}.`,
          suToken
        ).catch(() => {});

        res.json({
          success: true,
          application: savedApp,
          order: savedOrder,
          receiptData,
          deductedAmount,
          newEasyBuyBalance,
          message:
            deductedAmount > 0
              ? `SUCCESSFUL - ₦${deductedAmount.toLocaleString()} Down Payment deducted from ${target.userName}'s EasyBuy Balance. Order is ACTIVE (Receipt ${receiptNo}).`
              : `SUCCESSFUL - EasyBuy Order is now ACTIVE for ${target.userName} (Receipt ${receiptNo}).`,
        });
        return;
      }

      // REJECT -> Refund ONLY back to EasyBuy Balance (Wallet 2) if Down Payment was already deducted from EasyBuy Balance
      const rejectReason = reason || 'Verification incomplete / Requirements not met';
      let refundedAmount = 0;
      let refundTxRef = '';
      let newEasyBuyBalance: number | undefined;

      if (target.downPaymentPaid && target.downPaymentAmount > 0 && !target.refunded && target.userId) {
        refundTxRef = `REFUND-EB-${target.appCode || target.id}`;
        const refundRes = await applyServerUserEasyBuyBalanceTransaction(
          POCKETBASE_UPSTREAM,
          {
            userId: target.userId,
            delta: target.downPaymentAmount,
            type: 'easybuy_refund',
            reference: refundTxRef,
            appId: target.appCode || target.id,
            description: `Automatic refund of EasyBuy Down Payment for ${target.productName} (${rejectReason})`,
          },
          suToken
        );
        if (!refundRes.ok) {
          res.status(500).json({
            success: false,
            message: refundRes.error || 'Could not refund customer EasyBuy Balance.',
          });
          return;
        }
        refundedAmount = target.downPaymentAmount;
        newEasyBuyBalance = refundRes.newBalance;
      }

      const rejectedApp: ServerEasyBuyApplication = {
        ...target,
        status: 'rejected',
        rejectionReason: rejectReason,
        refunded: refundedAmount > 0 || target.refunded,
        refundTxRef: refundTxRef || target.refundTxRef,
        reviewedBy: reviewer,
        reviewedAt: nowIso,
      };
      const savedRejected = await persistEasyBuyApplicationToPb(rejectedApp, false, suToken);

      notifySingleEasyBuyUserInPb(
        target.userId,
        refundedAmount > 0 ? `EasyBuy Rejected & Refunded` : `EasyBuy Application Rejected`,
        refundedAmount > 0
          ? `Your EasyBuy application for ${target.productName} was rejected (${rejectReason}). ₦${refundedAmount.toLocaleString()} has been refunded to your EasyBuy Balance.`
          : `Your EasyBuy application for ${target.productName} was rejected (${rejectReason}). No money was deducted.`,
        suToken
      ).catch(() => {});

      res.json({
        success: true,
        application: savedRejected,
        refundedAmount,
        newEasyBuyBalance,
        message:
          refundedAmount > 0
            ? `Application rejected — ₦${refundedAmount.toLocaleString()} refunded automatically to ${target.userName}'s EasyBuy Balance.`
            : `Application rejected. No deduction was made.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to review application.' });
    } finally {
      easyBuyOpLocks.delete(lockKey);
    }
  });

  // 3b. POST /api/easybuy/applications/:id/notify-fund — Admin notifies user to Fund Wallet for First Deposit
  app.post('/api/easybuy/applications/:id/notify-fund', async (req: Request, res: Response) => {
    try {
      const ebStaff = resolveEasyBuyStaffFromRequest(req);
      const staffCaller = ebStaff ? null : await resolveStaffCaller(req);
      const isPbAdmin = ebStaff || staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        Boolean(
          ebStaff &&
            ['easybuy_ceo', 'easybuy_manager', 'easybuy_loans', 'easybuy_finance'].includes(
              ebStaff.role
            )
        ) ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(ebStaff || staffCaller ? 403 : 401).json({
          success: false,
          message: 'Admin authentication required.',
        });
        return;
      }

      const appId = String(req.params.id || '').trim();
      const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
      const allApps = await fetchEasyBuyApplicationsFromPb(suToken);
      const target = allApps.find((a) => a.id === appId || a.appCode === appId);
      if (!target) {
        res.status(404).json({ success: false, message: 'Application not found.' });
        return;
      }

      const reqDeposit = Math.max(0, Math.round(Number(target.downPaymentAmount || target.downAmount || 0)));
      await notifySingleEasyBuyUserInPb(
        target.userId,
        `Pay EasyBuy Down Payment via Monnify`,
        `Please pay ₦${reqDeposit.toLocaleString()} to your Monnify EasyBuy Reserved Account for your Down Payment (${target.productName}) so Admin can approve your EasyBuy order.`,
        suToken
      );

      res.json({
        success: true,
        message: `Notification sent to ${target.userName}: "Please pay ₦${reqDeposit.toLocaleString()} via Monnify Bank Transfer for your Down Payment".`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to send notification.' });
    }
  });

  // 3c. POST /api/easybuy/auto-deduct/run — Admin manual trigger to run Auto-Deduct check immediately
  app.post('/api/easybuy/auto-deduct/run', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(staffCaller ? 403 : 401).json({
          success: false,
          message: 'Admin authentication required to run Auto-Deduct.',
        });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
      const result = await processEasyBuyAutoDeduct(suToken);
      if (result.skipped) {
        res.json({
          success: true,
          ...result,
          message: 'Auto-Deduct is currently OFF in EasyBuy Settings. Turn it ON to enable automatic weekly deductions from EasyBuy Balance.',
        });
        return;
      }
      res.json({
        success: true,
        ...result,
        message: `Auto-Deduct Check Complete: ${result.checked} due installment(s) checked • ${result.succeeded} paid • ${result.partialCount} partial • ₦${result.totalDeducted.toLocaleString('en-NG')} deducted • ${result.failed} unpaid.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Auto-Deduct run failed.' });
    }
  });

  // 4. POST /api/easybuy/orders/:id/pay — User pays Weekly Installment OR Full Remaining Goods Payment from EasyBuy Balance (Monnify ONLY)
  app.post('/api/easybuy/orders/:id/pay', async (req: Request, res: Response) => {
    const caller = await resolveAuthenticatedPbUser(req);
    if (!caller) {
      res.status(401).json({ success: false, message: 'Please sign in to make an EasyBuy Payment.' });
      return;
    }
    if (caller.isFrozen) {
      res.status(403).json({ success: false, message: 'Your account is currently frozen.' });
      return;
    }

    const orderId = String(req.params.id || '').trim();
    const mode = String(req.body?.mode || 'weekly').trim().toLowerCase() === 'full' ? 'full' : 'weekly';
    const lockKey = `eb-pay:${orderId}`;
    if (easyBuyOpLocks.has(lockKey)) {
      res.status(429).json({ success: false, message: 'Payment is already being processed for this order.' });
      return;
    }
    easyBuyOpLocks.add(lockKey);

    try {
      const suToken = await resolveServerPbSuperuserToken(req, false);
      const settings = await fetchEasyBuySettingsFromPb(suToken);
      const userOrders = await fetchEasyBuyOrdersFromPb(suToken, caller.id, caller.token);
      let target = userOrders.find((o) => o.id === orderId || o.orderCode === orderId);
      if (!target) {
        res.status(404).json({ success: false, message: 'EasyBuy order not found for your account.' });
        return;
      }
      if (target.userId !== caller.id) {
        res.status(403).json({ success: false, message: 'Access Denied: You can only pay your own EasyBuy orders.' });
        return;
      }
      if (target.status === 'completed' || target.remainingBalance <= 0) {
        res.status(400).json({ success: false, message: 'This EasyBuy order is already fully paid and completed.' });
        return;
      }

      // Sync overdue status only (no penalty is ever added)
      target = await syncOrderOverdueStatusIfNeeded(target, suToken);

      const nowMs = Date.now();
      const normalizedSchedule = (target.schedule || []).map((s, idx) =>
        normalizeServerScheduleItem(s, idx + 1, target.weeklyAmount, s.dueDate, nowMs)
      );
      const nextUnpaid = normalizedSchedule
        .filter((s) => !s.paid && s.amount_remaining > 0)
        .sort((a, b) => (Date.parse(a.dueDate) || 0) - (Date.parse(b.dueDate) || 0))[0];
      const nextWeekNumber = nextUnpaid ? nextUnpaid.week : Math.min(target.totalWeeks, target.paidWeeks + 1);
      const payAmount =
        mode === 'full'
          ? target.remainingBalance
          : nextUnpaid
          ? Math.min(target.remainingBalance, nextUnpaid.amount_remaining)
          : Math.min(target.remainingBalance, target.weeklyAmount);

      const ebWal = await getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, caller.id, suToken, caller.token);
      if (ebWal.balance < payAmount) {
        res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_BALANCE',
          paymentMethod: 'monnify_bank_transfer',
          required: payAmount,
          currentBalance: ebWal.balance,
          monnifyAccount: ebWal.monnifyAccount,
          message: `Insufficient EasyBuy Balance — You need ₦${payAmount.toLocaleString()} for this EasyBuy Payment. Your EasyBuy Balance is ₦${ebWal.balance.toLocaleString()}. Please pay via Bank Transfer (Monnify) to your EasyBuy Reserved Account.`,
        });
        return;
      }

      const txRef = `EB-PAY-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
      const txDetails =
        mode === 'full'
          ? `Full Remaining Goods Payment for ${target.productName} (${target.orderCode})`
          : `Week ${nextWeekNumber} of ${target.totalWeeks} EasyBuy Payment for ${target.productName} (${target.orderCode})`;

      const debitRes = await applyServerUserEasyBuyBalanceTransaction(
        POCKETBASE_UPSTREAM,
        {
          userId: caller.id,
          delta: -payAmount,
          type: 'installment_payment',
          reference: txRef,
          orderId: target.orderCode || target.id,
          description: txDetails,
        },
        suToken
      );

      if (!debitRes.ok) {
        res.status(500).json({
          success: false,
          message: debitRes.error || 'Failed to deduct payment from your EasyBuy Balance.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const updatedSchedule = normalizedSchedule.map((item) => {
        if (item.paid) return item;
        if (mode === 'full') {
          return {
            ...item,
            amount_paid: item.amount,
            amount_remaining: 0,
            paid: true,
            status: 'PAID' as ServerEasyBuyInstallmentStatus,
            paidAt: nowIso,
            lastPaidAt: nowIso,
            txRef,
            txRefs: [...(item.txRefs || []), txRef],
          };
        }
        if (nextUnpaid && item.week === nextUnpaid.week) {
          const nextPaid = Math.min(item.amount, item.amount_paid + payAmount);
          const nextRem = Math.max(0, item.amount - nextPaid);
          const nowPaid = nextRem <= 0;
          return {
            ...item,
            amount_paid: nextPaid,
            amount_remaining: nextRem,
            paid: nowPaid,
            status: (nowPaid ? 'PAID' : 'PARTIALLY PAID') as ServerEasyBuyInstallmentStatus,
            paidAt: nowPaid ? nowIso : item.paidAt,
            lastPaidAt: nowIso,
            txRef,
            txRefs: [...(item.txRefs || []), txRef],
          };
        }
        return item;
      });

      const updatedOrder = recomputeOrderFromSchedule(target, updatedSchedule, nowIso, nowMs, true);
      const isCompleted = updatedOrder.status === 'completed';

      const savedOrder = await persistEasyBuyOrderToPb(updatedOrder, false, suToken);
      const saleCredit = await buildCanonicalUserSaleCredit(caller.id, suToken, caller.token);

      if (isCompleted) {
        notifySingleEasyBuyUserInPb(
          caller.id,
          `EasyBuy Completed — ${target.productName}`,
          `Congratulations! You have completed all installment payments for ${target.productName}. Your Goods Credit has been restored.`,
          suToken
        ).catch(() => {});
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        order: savedOrder,
        paidAmount: payAmount,
        newEasyBuyBalance: debitRes.newBalance,
        balanceVersion: saleCredit.balanceVersion || Date.now(),
        completed: isCompleted,
        saleCredit,
        message: isCompleted
          ? `EasyBuy Completed! ₦${payAmount.toLocaleString()} paid from EasyBuy Balance — ${target.productName} is now fully paid.`
          : `₦${payAmount.toLocaleString()} paid from EasyBuy Balance (Week ${nextWeekNumber}/${target.totalWeeks}). Remaining Goods Payment: ₦${savedOrder.remainingBalance.toLocaleString()}.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to process EasyBuy Payment.' });
    } finally {
      easyBuyOpLocks.delete(lockKey);
    }
  });

  // 5. POST /api/easybuy/orders/:id/admin-action — Admin record payment or toggle overdue in PocketBase
  app.post('/api/easybuy/orders/:id/admin-action', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const isPbAdmin = staffCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        (Boolean(staffCaller) &&
          ['super_admin', 'branch_manager', 'finance_officer'].includes(staffCaller!.role));
      if (!allowed) {
        res.status(staffCaller ? 403 : 401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const orderId = String(req.params.id || '').trim();
      const action = String(req.body?.action || '').trim().toLowerCase();
      const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
      const settings = await fetchEasyBuySettingsFromPb(suToken);
      const allOrders = await fetchEasyBuyOrdersFromPb(suToken);
      const target = allOrders.find((o) => o.id === orderId || o.orderCode === orderId);
      if (!target) {
        res.status(404).json({ success: false, message: 'EasyBuy order not found.' });
        return;
      }

      if (action === 'toggle_overdue') {
        const makeOverdue = target.status !== 'overdue';
        const updated: ServerEasyBuyOrder = {
          ...target,
          status: makeOverdue ? 'overdue' : 'active',
          penaltyAmount: 0,
          overdueWeeksApplied: 0,
        };
        const saved = await persistEasyBuyOrderToPb(updated, false, suToken);
        res.json({
          success: true,
          order: saved,
          message: makeOverdue
            ? `Order marked OVERDUE (no penalty applied).`
            : `Order marked ACTIVE.`,
        });
        return;
      }

      if (action === 'record_payment') {
        if (target.status === 'completed' || target.remainingBalance <= 0) {
          res.status(400).json({ success: false, message: 'Order is already completed.' });
          return;
        }
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const normSched = (target.schedule || []).map((s, idx) =>
          normalizeServerScheduleItem(s, idx + 1, target.weeklyAmount, s.dueDate, nowMs)
        );
        const nextUnpaid = normSched
          .filter((s) => !s.paid && s.amount_remaining > 0)
          .sort((a, b) => (Date.parse(a.dueDate) || 0) - (Date.parse(b.dueDate) || 0))[0];
        const payAmt = nextUnpaid
          ? Math.min(target.remainingBalance, nextUnpaid.amount_remaining)
          : Math.min(target.remainingBalance, target.weeklyAmount);
        const updatedSchedule = normSched.map((s) => {
          if (nextUnpaid && s.week === nextUnpaid.week) {
            const nextPaid = Math.min(s.amount, s.amount_paid + payAmt);
            const nextRem = Math.max(0, s.amount - nextPaid);
            const done = nextRem <= 0;
            return {
              ...s,
              amount_paid: nextPaid,
              amount_remaining: nextRem,
              paid: done,
              status: (done ? 'PAID' : 'PARTIALLY PAID') as ServerEasyBuyInstallmentStatus,
              paidAt: done ? nowIso : s.paidAt,
              lastPaidAt: nowIso,
            };
          }
          return s;
        });

        const updated = recomputeOrderFromSchedule(target, updatedSchedule, nowIso, nowMs, true);
        const saved = await persistEasyBuyOrderToPb(updated, false, suToken);
        const saleCredit = await buildCanonicalUserSaleCredit(target.userId, suToken);
        res.json({
          success: true,
          order: saved,
          saleCredit,
          message: `Recorded ₦${payAmt.toLocaleString()} payment (Week ${saved.paidWeeks}/${saved.totalWeeks}).`,
        });
        return;
      }

      res.status(400).json({ success: false, message: 'Unsupported action.' });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Admin order action failed.' });
    }
  });

  // One-Time Balance Repair / Double Refund Migration (Super Admin & Admin Manager only)
  app.post('/api/admin/repair-double-refunds', async (req: Request, res: Response) => {
    const caller = await resolveStaffCaller(req);
    if (!caller) {
      res.status(401).json({ message: 'Admin authentication required.' });
      return;
    }
    if (!['super_admin', 'branch_manager', 'admin_manager'].includes(caller.role)) {
      res.status(403).json({
        message: 'Access Denied: Only Super Admin or Admin Manager can run balance repair.',
      });
      return;
    }

    const suToken = await resolveServerPbSuperuserToken(req, true);
    if (!suToken) {
      res.status(503).json({
        message:
          'PocketBase admin session is unavailable on the server. Please verify PocketBase admin credentials.',
      });
      return;
    }

    try {
      await ensurePbRefundSchemaFields(suToken);

      const authHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };

      const [users, allTxs, allOrders] = await Promise.all([
        fetchAllPbCollectionRecords('users', suToken),
        fetchAllPbCollectionRecords('transactions', suToken, 'created'),
        fetchAllPbCollectionRecords('orders', suToken),
      ]);

      let cleanedDuplicateTxs = 0;
      let fixedSellerCancelTxs = 0;
      let markedCancelledOrders = 0;
      const deletedTxIds = new Set<string>();

      // Step 1: Clean erroneous seller negative cancel rows, cancelled/negative buyer refund rows, and duplicate buyer positive refunds
      const txsByUser = new Map<string, any[]>();
      for (const tx of allTxs) {
        const uid = String(tx.user || tx.user_id || '').trim();
        if (!uid) continue;
        if (!txsByUser.has(uid)) txsByUser.set(uid, []);
        txsByUser.get(uid)!.push(tx);
      }

      for (const [, userTxs] of txsByUser.entries()) {
        const seenPositiveRefundTokens = new Set<string>();

        for (const tx of userTxs) {
          const txId = String(tx.id || '');
          if (!txId) continue;

          // 1a. Seller cancel info rows must NEVER carry a non-zero monetary amount
          if (isServerSellerCancelRow(tx)) {
            const amt = Number(tx.amount || 0);
            const svc = String(tx.service || '');
            if (amt !== 0 || !svc.toLowerCase().includes('no funds received')) {
              const patchBody = {
                amount: 0,
                status: 'Cancelled',
                service: 'Order Cancelled - Escrow Released - No funds received',
                details: 'Order Cancelled - Escrow Released - No funds received',
              };
              const patchRes = await fetch(
                `${POCKETBASE_UPSTREAM}/api/collections/transactions/records/${encodeURIComponent(txId)}`,
                { method: 'PATCH', headers: authHeaders, body: JSON.stringify(patchBody) }
              );
              if (patchRes.ok) {
                fixedSellerCancelTxs += 1;
                Object.assign(tx, patchBody);
              }
            }
            continue;
          }

          const txType = String(tx.type || '').trim().toLowerCase();
          const service = String(tx.service || '').trim().toLowerCase();
          const refUpper = String(tx.reference || '').trim().toUpperCase();
          const statusLower = String(tx.status || '').trim().toLowerCase();
          const amt = Number(tx.amount || 0);

          const isAnyBuyerRefundLike =
            txType === 'escrow_refund' ||
            txType === 'refund' ||
            txType.includes('escrow refund') ||
            service.startsWith('escrow refund') ||
            refUpper.startsWith('REFUND-');

          if (!isAnyBuyerRefundLike) continue;

          // 1b. Delete erroneous negative or Cancelled buyer refund rows (e.g. "-₦647,050 Cancelled")
          if (
            !Number.isFinite(amt) ||
            amt <= 0 ||
            statusLower === 'cancelled' ||
            statusLower === 'canceled'
          ) {
            const delRes = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/transactions/records/${encodeURIComponent(txId)}`,
              { method: 'DELETE', headers: authHeaders }
            );
            if (delRes.ok || delRes.status === 404) {
              deletedTxIds.add(txId);
              cleanedDuplicateTxs += 1;
            }
            continue;
          }

          // 1c. Deduplicate positive buyer refund rows for the same order (keep earliest)
          const tokens = extractServerOrderRefTokens(tx);
          const isDup = tokens.length > 0 && tokens.some((tk) => seenPositiveRefundTokens.has(tk));
          if (isDup) {
            const delRes = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/transactions/records/${encodeURIComponent(txId)}`,
              { method: 'DELETE', headers: authHeaders }
            );
            if (delRes.ok || delRes.status === 404) {
              deletedTxIds.add(txId);
              cleanedDuplicateTxs += 1;
            }
            continue;
          }

          tokens.forEach((tk) => seenPositiveRefundTokens.add(tk));

          // Backfill idempotency_key on the single canonical positive refund record
          if (!String(tx.idempotency_key || '').trim() && tokens.length > 0) {
            const canonicalKey = `REFUND-${tokens[0]}`;
            await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/transactions/records/${encodeURIComponent(txId)}`,
              {
                method: 'PATCH',
                headers: authHeaders,
                body: JSON.stringify({ idempotency_key: canonicalKey }),
              }
            ).catch(() => {});
            tx.idempotency_key = canonicalKey;
          }
        }
      }

      // Step 2: Ensure all cancelled orders are marked refundProcessed = true so they can never be refunded again
      for (const order of allOrders) {
        const stLower = String(order.status || '').trim().toLowerCase();
        const isCancelled = stLower.includes('cancel') || stLower.includes('refund');
        if (!isCancelled) continue;
        const alreadyLocked =
          Boolean(order.refundProcessed) &&
          Boolean(order.refund_processed) &&
          String(order.escrow_status || '').trim().toLowerCase() === 'refunded';
        if (alreadyLocked) continue;

        const patchRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/orders/records/${encodeURIComponent(String(order.id))}`,
          {
            method: 'PATCH',
            headers: authHeaders,
            body: JSON.stringify({
              refundProcessed: true,
              refund_processed: true,
              escrow_status: 'refunded',
            }),
          }
        );
        if (patchRes.ok) {
          markedCancelledOrders += 1;
        }
      }

      // Step 3: Recalculate EVERY user's wallet balance from cleaned transactions and fix drifted balances
      const correctedUsers: Array<{
        userId: string;
        name: string;
        phone: string;
        previousBalance: number;
        correctedBalance: number;
        delta: number;
      }> = [];

      for (const u of users) {
        const uid = String(u.id || '').trim();
        if (!uid) continue;
        const rawUserTxs = (txsByUser.get(uid) || []).filter(
          (tx) => !deletedTxIds.has(String(tx.id || ''))
        );
        if (rawUserTxs.length === 0) continue;

        const oldBalance = Number(u.wallet_balance || 0);
        const exactBalance = computeServerWalletBalanceFromTransactions(rawUserTxs, oldBalance);

        if (Math.abs(oldBalance - exactBalance) >= 1) {
          const delta = Math.round(exactBalance - oldBalance);
          const adjRef = `ADJ-AUDIT-${Date.now()}-${uid.slice(0, 6).toUpperCase()}`;
          // Always record a visible ADJUSTMENT transaction before changing any wallet balance — never edit silently
          const adjTxRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/transactions/records`,
            {
              method: 'POST',
              headers: authHeaders,
              body: JSON.stringify({
                user_id: uid,
                user_phone: String(u.phone || ''),
                type: 'ADJUSTMENT',
                direction: delta >= 0 ? 'CREDIT' : 'DEBIT',
                wallet: 'vtu',
                category: 'adjustment',
                title: 'Balance Adjustment',
                service: 'Balance Correction',
                details: `balance correction after audit (${delta >= 0 ? '+' : ''}₦${delta.toLocaleString('en-NG')})`,
                amount: Math.abs(delta),
                profit: 0,
                provider_cost: 0,
                status: 'completed',
                reference: adjRef,
                idempotency_key: adjRef,
                balance_before: oldBalance,
                balance_after: exactBalance,
                created_at: new Date().toISOString(),
                metadata: {
                  wallet: 'vtu',
                  idempotency_key: adjRef,
                  balance_before: oldBalance,
                  balance_after: exactBalance,
                  reason: 'balance correction after audit',
                  adjusted_by: caller.staffName,
                },
              }),
            }
          );
          if (!adjTxRes.ok) continue;

          const patchRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/users/records/${encodeURIComponent(uid)}`,
            {
              method: 'PATCH',
              headers: authHeaders,
              body: JSON.stringify({ wallet_balance: exactBalance }),
            }
          );
          if (patchRes.ok) {
            correctedUsers.push({
              userId: uid,
              name: String(u.full_name || u.name || u.username || u.email || 'User'),
              phone: String(u.phone || ''),
              previousBalance: oldBalance,
              correctedBalance: exactBalance,
              delta,
            });
          }
        }
      }

      const summaryUsers = correctedUsers
        .slice(0, 8)
        .map(
          (c) =>
            `${c.name}: ₦${Math.round(c.previousBalance).toLocaleString()} -> ₦${Math.round(c.correctedBalance).toLocaleString()}`
        )
        .join(' | ');

      await appendServerStaffLog(
        {
          staff: caller.staffId,
          staffName: caller.staffName,
          staffCode: caller.staffCode,
          role: caller.role,
          action: 'Balance Corrected - Double Refund Fix',
          details: `Corrected ${correctedUsers.length} user wallet(s), cleaned ${cleanedDuplicateTxs} duplicate/bad refund tx(s), zeroed ${fixedSellerCancelTxs} seller cancel tx(s), locked ${markedCancelledOrders} cancelled order(s).${summaryUsers ? ` Users: ${summaryUsers}` : ''}`,
        },
        suToken
      );

      res.json({
        success: true,
        cleanedDuplicateTxs,
        fixedSellerCancelTxs,
        markedCancelledOrders,
        correctedUsers,
        message:
          correctedUsers.length > 0
            ? `Balance Corrected - Double Refund Fix: Updated ${correctedUsers.length} wallet(s), cleaned ${cleanedDuplicateTxs} duplicate refund row(s), and locked ${markedCancelledOrders} cancelled order(s).`
            : `Double Refund Audit Complete: Cleaned ${cleanedDuplicateTxs} duplicate refund row(s), zeroed ${fixedSellerCancelTxs} seller cancel row(s), locked ${markedCancelledOrders} cancelled order(s). All user wallet balances are already accurate.`,
      });
    } catch (err: any) {
      res.status(500).json({
        message: err?.message || 'Failed to complete Double Refund balance repair.',
      });
    }
  });

  // Same-origin PocketBase proxy fallback (eliminates iframe CORS issues if browser direct fetch fails)
  // =========================================================================
  // EASYBUY STAFF MANAGEMENT & 12-ROLE DEDICATED PORTAL ROUTES
  // =========================================================================
  registerEasyBuyStaffRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncoming) => {
      const t = await resolveServerPbSuperuserToken(req, allowIncoming);
      if (t) return t;
      return resolvePbSuperuserForEasyBuy(req);
    },
    fetchEasyBuyProductsFromPb,
    createEasyBuyProductInPb,
    updateEasyBuyProductInPb,
    deleteEasyBuyProductInPb,
    fetchEasyBuySettingsFromPb,
    fetchEasyBuyApplicationsFromPb,
    fetchEasyBuyOrdersFromPb,
    fetchAllEasyBuyUnionsFromPb,
    persistEasyBuyApplicationToPb,
    persistEasyBuyOrderToPb,
    persistEasyBuyUnionToPb,
    persistEasyBuySettings: async (nextSettings, actorName, suToken) => {
      const normalized = normalizeServerEasyBuySettings({
        ...nextSettings,
        updatedBy: actorName,
        updatedAt: new Date().toISOString(),
      });
      if (suToken) {
        await ensurePbEasyBuyCollectionsOnServer(suToken);
        const pbHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        };
        const pbPayload = {
          settingKey: 'default',
          settingsJson: JSON.stringify(normalized),
          updatedBy: actorName,
        };
        if (normalized.id) {
          await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records/${encodeURIComponent(
              normalized.id
            )}`,
            { method: 'PATCH', headers: pbHeaders, body: JSON.stringify(pbPayload) }
          ).catch(() => null);
        } else {
          await fetch(`${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records`, {
            method: 'POST',
            headers: pbHeaders,
            body: JSON.stringify(pbPayload),
          }).catch(() => null);
        }
      }
      return normalized;
    },
    recordUserMainBalanceMutation: async (params, suToken) => {
      // EasyBuy refunds MUST go strictly to EasyBuy Balance (Wallet 2), NEVER Naznet Wallet 1
      const ebMut = await applyServerUserEasyBuyBalanceTransaction(
        POCKETBASE_UPSTREAM,
        {
          userId: params.userId,
          delta: params.type === 'refund' ? Math.abs(params.amount) : -Math.abs(params.amount),
          type: params.type === 'refund' ? 'easybuy_refund' : 'installment_payment',
          reference: params.reference,
          orderId: params.orderId,
          description: params.details,
        },
        suToken
      );
      return { ok: ebMut.ok, newBalance: ebMut.newBalance, error: ebMut.error };
    },
    getServerUserMainBalance: async (userId, suToken) => {
      const [mainInfo, ebWal] = await Promise.all([
        getServerUserMainBalance(userId, suToken),
        getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, userId, suToken),
      ]);
      // Expose EasyBuy Balance (NOT Naznet Main Balance) for EasyBuy officers
      return { balance: ebWal.balance, txCount: mainInfo.txCount, user: mainInfo.userRow };
    },
    computeServerUserStars,
    resolveMainSuperAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          ['super_admin', 'admin_manager', 'admin', 'manager'].includes(staffCaller.role))
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          staffCode: staffCaller.staffCode,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      return null;
    },
  });

  registerAdminIntegrationsRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    supabaseMigrationUpstream: SUPABASE_MIGRATION_UPSTREAM,
    appBaseUrl: CONFIG_APP_BASE_URL,
    resolveServerPbSuperuserToken: async (req, allowFallback = true) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowFallback);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveSuperAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          staffCaller.role === 'super_admin' ||
          staffCaller.role === 'admin')
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      const ebCaller = resolveEasyBuyStaffFromRequest(req);
      if (ebCaller && ebCaller.role === 'easybuy_ceo' && !ebCaller.isDemoImpersonation) {
        return {
          staffId: ebCaller.staffId,
          staffName: ebCaller.name,
          role: ebCaller.role,
          isPbSuperAdmin: false,
        };
      }
      return null;
    },
  });

  async function buildCanonicalUserSaleCredit(
    userId: string,
    suToken: string | null,
    userToken?: string,
    preloaded?: {
      balInfo?: {
        balance: number;
        txCount: number;
        stars?: 1 | 2 | 3 | 4 | 5;
        starLevel?: string;
        userRow?: any;
      };
      ebWal?: { balance: number };
      settings?: ServerEasyBuySettings;
      orders?: ServerEasyBuyOrder[];
      apps?: ServerEasyBuyApplication[];
    }
  ): Promise<ServerUserSaleCredit> {
    const [balInfo, ebWal, settings, orders, apps] = await Promise.all([
      preloaded?.balInfo
        ? Promise.resolve(preloaded.balInfo)
        : getServerUserMainBalance(userId, suToken, userToken),
      preloaded?.ebWal
        ? Promise.resolve(preloaded.ebWal)
        : getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, userId, suToken, userToken),
      preloaded?.settings
        ? Promise.resolve(preloaded.settings)
        : fetchEasyBuySettingsFromPb(suToken),
      preloaded?.orders
        ? Promise.resolve(preloaded.orders)
        : fetchEasyBuyOrdersFromPb(suToken, userId, userToken),
      preloaded?.apps
        ? Promise.resolve(preloaded.apps)
        : fetchEasyBuyApplicationsFromPb(suToken, userId, userToken),
    ]);

    // Single Source of Truth for stars: live Admin star levels + qualifying successful transactions only
    await loadStarLevelsFromPb(POCKETBASE_UPSTREAM, suToken, false);
    const starInfo =
      balInfo.stars && balInfo.starLevel
        ? { stars: balInfo.stars, level: balInfo.starLevel }
        : computeServerUserStars(balInfo.txCount, getCachedStarLevels());
    const starRule = settings.starLimits.find((s) => s.stars === starInfo.stars);
    const customApproved = Number(
      balInfo.userRow?.easybuy_approved_credit || balInfo.userRow?.sale_credit_limit || 0
    );
    const totalApprovedCredit =
      Number.isFinite(customApproved) && customApproved > 0
        ? Math.round(customApproved)
        : starRule?.eligible
        ? Math.max(0, Math.round(Number(starRule.maxAmount) || 0))
        : 0;

    // Single Source of Truth formulas over Active + Overdue + Completed orders:
    // Remaining Goods Payment = goodsTakenTotal - totalPaid
    // Goods Credit = totalApprovedCredit - goodsTakenTotal + totalPaid
    const validOrders = orders.filter(
      (o) => String(o.status || '').toLowerCase() !== 'repossessed'
    );

    let goodsTakenTotal = 0;
    let remainingGoodsPayment = 0;
    let totalPaid = 0;
    let activeOrdersCount = 0;
    let totalPaidWeeks = 0;
    let totalWeeks = 0;

    for (const o of validOrders) {
      const orderTotal = Math.max(
        0,
        Math.round(
          Number(o.sellPrice || 0) + Number(o.interestFee || 0)
        )
      );
      const isCompleted =
        String(o.status || '').toLowerCase() === 'completed' ||
        Number(o.remainingBalance ?? o.remainingAmount ?? 0) <= 0 ||
        Number(o.paidWeeks || 0) >= Number(o.totalWeeks || 1);
      const rem = isCompleted
        ? 0
        : Math.max(0, Math.round(Number(o.remainingBalance ?? o.remainingAmount ?? 0)));
      const paid = Math.max(0, orderTotal - rem);

      goodsTakenTotal += orderTotal;
      remainingGoodsPayment += rem;
      totalPaid += paid;

      if (!isCompleted && rem > 0) {
        activeOrdersCount += 1;
        totalPaidWeeks += Math.max(0, Number(o.paidWeeks || 0));
        totalWeeks += Math.max(0, Number(o.totalWeeks || 0));
      }
    }

    const canonicalRemaining = Math.max(0, goodsTakenTotal - totalPaid);
    const goodsCreditAvailable = Math.max(0, totalApprovedCredit - goodsTakenTotal + totalPaid);

    const pendingApps = apps.filter((a) => {
      const st = String(a.status || '').toLowerCase();
      return st === 'pending_admin' || st === 'pending';
    });
    const pendingReservedTotal = pendingApps.reduce(
      (sum, a) => sum + Math.max(0, Math.round(Number(a.sellPrice || 0))),
      0
    );

    return {
      totalApprovedCredit,
      goodsTakenTotal,
      totalPaid,
      easyBuyBalance: Math.max(0, Math.round(Number(ebWal.balance || 0))),
      remainingGoodsPayment: canonicalRemaining,
      goodsCreditAvailable,
      pendingReservedTotal,
      stars: starInfo.stars,
      starLevel: starInfo.level,
      balanceVersion: Date.now(),
      eligible: Boolean(totalApprovedCredit > 0 && (starRule?.eligible || customApproved > 0)),
      activeOrdersCount,
      pendingAppsCount: pendingApps.length,
      totalPaidWeeks,
      totalWeeks,
      orders,
    };
  }

  registerMonnifyEasyBuyRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveAuthenticatedPbUser: (req) => resolveAuthenticatedPbUser(req),
    getGoodsSummaryForUser: async (userId, suToken, userToken) => {
      return await buildCanonicalUserSaleCredit(userId, suToken, userToken);
    },
    onMonnifyDepositCheckAutoDeduct: async ({ userId, amount, reference, sourceBank }, suToken) => {
      notifySingleEasyBuyUserInPb(
        userId,
        `EasyBuy Balance Credited (Monnify)`,
        `₦${Math.round(amount).toLocaleString('en-NG')} Monnify Bank Transfer${
          sourceBank ? ` (${sourceBank})` : ''
        } was added to your EasyBuy Balance.`,
        suToken
      ).catch(() => {});

      const autoRes = await processEasyBuyAutoDeduct(suToken, userId, undefined, {
        source: 'monnify_webhook',
        triggerRef: reference,
      }).catch(() => ({
        skipped: true,
        duplicate: false,
        checked: 0,
        succeeded: 0,
        partialCount: 0,
        failed: 0,
        totalDeducted: 0,
        walletBalanceAfter: 0,
        deductions: [],
        updatedOrderIds: [],
      }));

      return {
        autoDeductApplied: autoRes.totalDeducted,
        updatedOrderIds: autoRes.updatedOrderIds,
      };
    },
  });

  registerVirtualAccountsRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveSuperAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          ['super_admin', 'admin_manager', 'admin', 'manager'].includes(staffCaller.role))
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      const ebCaller = resolveEasyBuyStaffFromRequest(req);
      if (ebCaller && ebCaller.role === 'easybuy_ceo' && !ebCaller.isDemoImpersonation) {
        return {
          staffId: ebCaller.staffId,
          staffName: ebCaller.name,
          role: ebCaller.role,
          isPbSuperAdmin: false,
        };
      }
      return null;
    },
    getServerUserMainBalance: (userId, suToken, userToken) =>
      getServerUserMainBalance(userId, suToken, userToken),
  });

  registerWithdrawalRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          ['super_admin', 'admin_manager', 'admin', 'manager', 'finance'].includes(
            staffCaller.role
          ))
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      const ebCaller = resolveEasyBuyStaffFromRequest(req);
      if (ebCaller && ebCaller.role === 'easybuy_ceo' && !ebCaller.isDemoImpersonation) {
        return {
          staffId: ebCaller.staffId,
          staffName: ebCaller.name,
          role: ebCaller.role,
          isPbSuperAdmin: false,
        };
      }
      return null;
    },
    getServerUserMainBalance: (userId, suToken, userToken) =>
      getServerUserMainBalance(userId, suToken, userToken),
    getRemainingGoodsPaymentForUser: async (userId, suToken, userToken) => {
      const summary = await buildCanonicalUserSaleCredit(userId, suToken, userToken);
      return Math.max(0, Math.round(Number(summary?.remainingGoodsPayment || 0)));
    },
  });

  registerWalletTransferSwapRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveAuthenticatedPbUser: (req) => resolveAuthenticatedPbUser(req),
    resolveAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          ['super_admin', 'admin_manager', 'admin', 'manager', 'finance'].includes(
            staffCaller.role
          ))
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      const ebCaller = resolveEasyBuyStaffFromRequest(req);
      if (ebCaller && ebCaller.role === 'easybuy_ceo' && !ebCaller.isDemoImpersonation) {
        return {
          staffId: ebCaller.staffId,
          staffName: ebCaller.name,
          role: ebCaller.role,
          isPbSuperAdmin: false,
        };
      }
      return null;
    },
    getServerUserMainBalance: (userId, suToken, userToken) =>
      getServerUserMainBalance(userId, suToken, userToken),
    onEasyBuyWalletCredited: async ({ userId, reference, source }, suToken) => {
      const autoRes = await processEasyBuyAutoDeduct(suToken, userId, undefined, {
        source,
        triggerRef: reference,
      });
      const wal = await getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, userId, suToken);
      return {
        autoDeductApplied: autoRes.totalDeducted,
        easyBuyBalanceAfter: wal.balance,
        deductions: autoRes.deductions,
      };
    },
  });

  // Manual Admin EasyBuy Wallet Credit (immediately triggers multi-overdue auto-deduct)
  const processedAdminEasyBuyCredits = new Set<string>();
  app.post('/api/admin/easybuy/wallet/credit', async (req: Request, res: Response) => {
    try {
      const staffCaller = await resolveStaffCaller(req);
      const ebCaller = staffCaller ? null : resolveEasyBuyStaffFromRequest(req);
      const isPbAdmin = staffCaller || ebCaller ? false : await verifyCallerIsPocketBaseAdmin(req);
      const allowed =
        isPbAdmin ||
        ebCaller?.role === 'easybuy_ceo' ||
        (Boolean(staffCaller) &&
          ['super_admin', 'admin_manager', 'finance_officer', 'branch_manager'].includes(
            staffCaller!.role
          ));
      if (!allowed) {
        res.status(staffCaller || ebCaller ? 403 : 401).json({
          success: false,
          message: 'Admin authentication required to credit EasyBuy Wallet.',
        });
        return;
      }

      const userId = String(req.body?.userId || '').trim();
      const amount = Math.round(Number(req.body?.amount || 0));
      const note = String(req.body?.note || 'Manual Admin EasyBuy Wallet Credit').trim().slice(0, 200);
      const providedRef = String(req.body?.reference || '').trim();
      const reference = providedRef || `EB-ADMIN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;

      if (!userId || !Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) {
        res.status(400).json({
          success: false,
          message: 'Valid userId and positive credit amount are required.',
        });
        return;
      }

      const suToken = await resolveServerPbSuperuserToken(req, isPbAdmin);
      if (!suToken) {
        res.status(503).json({ success: false, message: 'Server database credentials unavailable.' });
        return;
      }

      if (providedRef && processedAdminEasyBuyCredits.has(providedRef)) {
        const wal = await getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, userId, suToken);
        res.json({
          success: true,
          duplicate: true,
          reference,
          easybuyBalance: wal.balance,
          autoDeductApplied: 0,
          deductions: [],
          message: 'This credit reference was already processed.',
        });
        return;
      }

      const actorName = staffCaller?.staffName || ebCaller?.name || 'Admin';
      const creditRes = await applyServerUserEasyBuyBalanceTransaction(
        POCKETBASE_UPSTREAM,
        {
          userId,
          delta: amount,
          type: 'admin_credit',
          reference,
          description: `${note} (by ${actorName})`,
        },
        suToken
      );
      if (!creditRes.ok) {
        res.status(500).json({
          success: false,
          message: creditRes.error || 'Failed to credit EasyBuy wallet.',
        });
        return;
      }
      if (providedRef) processedAdminEasyBuyCredits.add(providedRef);

      // Record credit transaction in PocketBase
      fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify({
          user_id: userId,
          type: 'EASYBUY_ADMIN_CREDIT',
          direction: 'CREDIT',
          category: 'easybuy',
          title: 'EasyBuy Wallet Credit',
          service: 'EasyBuy',
          details: `${note} (by ${actorName}) • Ref: ${reference}`,
          amount,
          profit: 0,
          provider_cost: 0,
          status: 'completed',
          reference,
          created_at: new Date().toISOString(),
        }),
      }).catch(() => {});

      notifySingleEasyBuyUserInPb(
        userId,
        `EasyBuy Balance Credited`,
        `₦${amount.toLocaleString('en-NG')} was added to your EasyBuy Balance (${reference}).`,
        suToken
      ).catch(() => {});

      // Immediately trigger multi-overdue auto-deduct!
      const autoRes = await processEasyBuyAutoDeduct(suToken, userId, undefined, {
        source: 'admin_credit',
        triggerRef: reference,
      });
      const walAfter = await getServerUserEasyBuyBalance(POCKETBASE_UPSTREAM, userId, suToken);

      res.json({
        success: true,
        reference,
        creditedAmount: amount,
        easybuyBalanceBefore: creditRes.newBalance - amount,
        easybuyBalanceAfterCredit: creditRes.newBalance,
        easybuyBalance: walAfter.balance,
        autoDeductApplied: autoRes.totalDeducted,
        deductions: autoRes.deductions,
        message:
          autoRes.totalDeducted > 0
            ? `Credited ₦${amount.toLocaleString('en-NG')}. ₦${autoRes.totalDeducted.toLocaleString('en-NG')} auto-deducted toward overdue installment(s). Remaining wallet balance: ₦${walAfter.balance.toLocaleString('en-NG')}.`
            : `Credited ₦${amount.toLocaleString('en-NG')} to EasyBuy Balance.`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Admin EasyBuy wallet credit failed.',
      });
    }
  });

  registerStarLevelsRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          ['super_admin', 'admin_manager', 'admin', 'manager'].includes(staffCaller.role))
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      const isPbAdmin = await verifyCallerIsPocketBaseAdmin(req);
      if (isPbAdmin) {
        return {
          staffId: 'pb_admin',
          staffName: 'Super Admin',
          role: 'super_admin',
          isPbSuperAdmin: true,
        };
      }
      return null;
    },
    onStarLevelsUpdated: async (levels, suToken, expectedVersion) => {
      if (!suToken) return { totalUsers: 0, updatedCount: 0, upgradedCount: 0 };
      await ensureUsersStarFieldsInPb(suToken);

      // Verify this recalculation still matches the latest version in PocketBase
      const liveCheckBefore = await loadStarLevelsFromPb(POCKETBASE_UPSTREAM, suToken, true);
      if (liveCheckBefore.version > expectedVersion) {
        return {
          totalUsers: 0,
          updatedCount: 0,
          upgradedCount: 0,
          aborted: true,
          reason: `Aborted stale recalculation (v${expectedVersion} < live v${liveCheckBefore.version})`,
        };
      }

      const [users, allTransactions, allReferrals] = await Promise.all([
        fetchAllPbCollectionRecords('users', suToken),
        fetchAllPbCollectionRecords('transactions', suToken),
        fetchAllPbCollectionRecords('referrals', suToken),
      ]);
      const txCountByUser = new Map<string, number>();
      for (const tx of allTransactions) {
        const uid = String(tx?.user_id || '').trim();
        if (!uid) continue;
        if (!isQualifyingSuccessfulStarTransaction(tx)) continue;
        txCountByUser.set(uid, (txCountByUser.get(uid) || 0) + 1);
      }
      const refCountByUser = new Map<string, number>();
      for (const ref of allReferrals) {
        const rid = String(ref?.referrer_id || '').trim();
        if (!rid) continue;
        refCountByUser.set(rid, (refCountByUser.get(rid) || 0) + 1);
      }
      let updatedCount = 0;
      let upgradedCount = 0;
      for (const u of users) {
        const uid = String(u?.id || '').trim();
        if (!uid) continue;
        const prevStars = Math.max(0, Math.floor(Number(u.stars ?? 0)));
        const lastCelebrated = Math.max(0, Math.floor(Number(u.star_level_celebrated ?? 0)));
        const txCount = txCountByUser.get(uid) || 0;
        const refCount = refCountByUser.get(uid) || 0;
        const computed = computeServerUserStars(txCount, levels);
        const changed = await persistUserStarsToPb(
          u,
          computed.stars,
          computed.level,
          txCount,
          refCount,
          suToken
        );
        if (changed) updatedCount++;
        if (prevStars >= 1 && computed.stars > prevStars && computed.stars > lastCelebrated) {
          upgradedCount++;
          fetch(`${POCKETBASE_UPSTREAM}/api/collections/notifications/records`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${suToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              user_id: uid,
              title: `Congratulations! You reached ${computed.level} - Star ${computed.stars}`,
              message: `Congratulations! You are now ${computed.level} - Star ${computed.stars} with ${txCount} successful transactions.`,
              type: 'star_upgrade',
              read: false,
            }),
          }).catch(() => {});
        }
      }
      return { totalUsers: users.length, updatedCount, upgradedCount };
    },
  });

  registerEasyBuyActivityRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveAuthenticatedPbUser: (req) => resolveAuthenticatedPbUser(req),
  });

  registerInlomaxRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveSuperAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          ['super_admin', 'admin_manager', 'admin', 'manager'].includes(staffCaller.role))
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      const ebCaller = resolveEasyBuyStaffFromRequest(req);
      if (ebCaller && ebCaller.role === 'easybuy_ceo' && !ebCaller.isDemoImpersonation) {
        return {
          staffId: ebCaller.staffId,
          staffName: ebCaller.name,
          role: ebCaller.role,
          isPbSuperAdmin: false,
        };
      }
      return null;
    },
    resolveAuthenticatedPbUser: (req) => resolveAuthenticatedPbUser(req),
    getServerUserMainBalance: (userId, suToken, userToken) =>
      getServerUserMainBalance(userId, suToken, userToken),
  });

  const maskawaBridge = registerMaskawaRoutes(app, {
    pocketbaseUpstream: POCKETBASE_UPSTREAM,
    resolveServerPbSuperuserToken: async (req, allowIncomingHeader = false) => {
      try {
        const token = await resolveServerPbSuperuserToken(req, allowIncomingHeader);
        return token || null;
      } catch {
        return null;
      }
    },
    resolveSuperAdminCaller: async (req) => {
      const staffCaller = await resolveStaffCaller(req);
      if (
        staffCaller &&
        (staffCaller.isPbSuperAdmin ||
          ['super_admin', 'admin_manager', 'admin', 'manager'].includes(staffCaller.role))
      ) {
        return {
          staffId: staffCaller.staffId,
          staffName: staffCaller.staffName,
          role: staffCaller.role,
          isPbSuperAdmin: Boolean(staffCaller.isPbSuperAdmin),
        };
      }
      const ebCaller = resolveEasyBuyStaffFromRequest(req);
      if (ebCaller && ebCaller.role === 'easybuy_ceo' && !ebCaller.isDemoImpersonation) {
        return {
          staffId: ebCaller.staffId,
          staffName: ebCaller.name,
          role: ebCaller.role,
          isPbSuperAdmin: false,
        };
      }
      return null;
    },
    resolveAuthenticatedPbUser: (req) => resolveAuthenticatedPbUser(req),
    getServerUserMainBalance: (userId, suToken, userToken) =>
      getServerUserMainBalance(userId, suToken, userToken),
  });
  setDataFailoverBridge(maskawaBridge);

  app.all('/api/pb/*', async (req: Request, res: Response) => {
    try {
      const subPath = req.originalUrl.replace(/^\/api\/pb/, '');
      if (!subPath.startsWith('/api/') || subPath.includes('..') || subPath.includes('@')) {
        res.status(400).json({ message: 'Invalid PocketBase API path.' });
        return;
      }

      const targetUrl = `${POCKETBASE_UPSTREAM}${subPath}`;
      const forwardHeaders: Record<string, string> = {
        Accept: 'application/json',
      };
      if (typeof req.headers.authorization === 'string' && req.headers.authorization.trim()) {
        forwardHeaders.Authorization = req.headers.authorization.trim();
      }
      if (typeof req.headers['content-type'] === 'string' && req.headers['content-type'].trim()) {
        forwardHeaders['Content-Type'] = req.headers['content-type'].trim();
      }
      if (typeof req.headers['accept-language'] === 'string') {
        forwardHeaders['Accept-Language'] = req.headers['accept-language'];
      }

      const method = req.method.toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD';
      const upstreamRes = await fetch(targetUrl, {
        method,
        headers: forwardHeaders,
        body: hasBody && req.body !== undefined ? JSON.stringify(req.body) : undefined,
      });

      const contentType = upstreamRes.headers.get('content-type') || 'application/json';
      const text = await upstreamRes.text();
      if (upstreamRes.status === 200 && text.trim() === '' && method === 'GET') {
        res.status(502).json({
          message: 'PocketBase upstream returned an empty response body (check PocketBase Cloud instance status).',
        });
        return;
      }
      res.status(upstreamRes.status).type(contentType).send(text);
    } catch (err: any) {
      res.status(502).json({
        message: `PocketBase upstream unreachable: ${err?.message || 'Connection failed'}`,
      });
    }
  });

  async function clearLegacyEasyBuyPenaltiesOnBoot(suToken: string) {
    const report: Record<string, any> = {
      ranAt: new Date().toISOString(),
      targetOrderCode: 'EB-ORD-343891',
      targetOrderBefore: null,
      targetOrderAfter: null,
      totalOrdersScanned: 0,
      ordersCleanedCount: 0,
      ordersCleaned: [],
      settingsUpdated: false,
      penaltyTransactionsScanned: 0,
      penaltyTransactionsReversed: [],
      monnifyLedgerPenaltiesFound: [],
      errors: [],
    };
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };

    try {
      // 1. Force lateFee = 0 in persisted easybuy_settings default record
      const settingsRes = await fetch(
        `${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records?perPage=50`,
        { method: 'GET', headers }
      );
      if (settingsRes.ok) {
        const sData = (await settingsRes.json()) as any;
        const sItems: any[] = Array.isArray(sData?.items) ? sData.items : [];
        const defaultRow = sItems.find((x) => String(x.settingKey || '') === 'default');
        if (defaultRow?.id) {
          try {
            const parsed = JSON.parse(String(defaultRow.settingsJson || '{}'));
            if (Number(parsed?.lateFee || 0) !== 0) {
              parsed.lateFee = 0;
              parsed.updatedAt = new Date().toISOString();
              parsed.updatedBy = 'System (Penalties Removed)';
              const patchS = await fetch(
                `${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records/${encodeURIComponent(defaultRow.id)}`,
                {
                  method: 'PATCH',
                  headers,
                  body: JSON.stringify({ settingsJson: JSON.stringify(parsed) }),
                }
              );
              if (patchS.ok) {
                report.settingsUpdated = true;
                memoryEasyBuySettings = normalizeServerEasyBuySettings({ ...parsed, id: defaultRow.id });
              }
            }
          } catch (e: any) {
            report.errors.push(`settings_parse: ${e?.message || e}`);
          }
        }

        // Check monnify ledger for any legacy penalty entries
        const monnifyRow = sItems.find((x) => String(x.settingKey || '') === 'naznet_monnify_easybuy_v1');
        if (monnifyRow?.id && monnifyRow.settingsJson) {
          try {
            const mParsed = JSON.parse(String(monnifyRow.settingsJson));
            const ledger: any[] = Array.isArray(mParsed?.ledger) ? mParsed.ledger : [];
            const penaltyEntries = ledger.filter((entry) => {
              const blob = `${entry?.type || ''} ${entry?.description || ''} ${entry?.reference || ''}`.toLowerCase();
              return /penalt|late[\s_-]*fee/.test(blob) && entry?.status !== 'reversed';
            });
            if (penaltyEntries.length > 0) {
              report.monnifyLedgerPenaltiesFound = penaltyEntries.map((e) => ({
                id: e.id,
                type: e.type,
                amount: e.amount,
                description: e.description,
                reference: e.reference,
                status: e.status,
              }));
              for (const entry of penaltyEntries) {
                entry.status = 'reversed';
                entry.description = `${String(entry.description || 'Penalty')} [REVERSED — overdue penalties removed]`;
              }
              await fetch(
                `${POCKETBASE_UPSTREAM}/api/collections/easybuy_settings/records/${encodeURIComponent(monnifyRow.id)}`,
                {
                  method: 'PATCH',
                  headers,
                  body: JSON.stringify({ settingsJson: JSON.stringify(mParsed) }),
                }
              );
            }
          } catch (e: any) {
            report.errors.push(`monnify_ledger: ${e?.message || e}`);
          }
        }
      }

      // 2. Scan and clean ALL easybuy_orders
      let page = 1;
      const allRawOrders: any[] = [];
      while (page <= 20) {
        const ordRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/easybuy_orders/records?perPage=200&page=${page}`,
          { method: 'GET', headers }
        );
        if (!ordRes.ok) {
          report.errors.push(`orders_fetch_page_${page}: HTTP ${ordRes.status}`);
          break;
        }
        const oData = (await ordRes.json()) as any;
        const items: any[] = Array.isArray(oData?.items) ? oData.items : [];
        allRawOrders.push(...items);
        if (items.length < 200 || page >= Number(oData?.totalPages || 1)) break;
        page += 1;
      }
      report.totalOrdersScanned = allRawOrders.length;

      for (const r of allRawOrders) {
        const orderCode = String(r.orderCode || r.id || '');
        const isTarget = orderCode === 'EB-ORD-343891' || String(r.id || '') === 'EB-ORD-343891';
        const sellPrice = Math.max(0, Math.round(Number(r.sellPrice ?? 0) || 0));
        const downPaymentAmount = Math.max(
          0,
          Math.round(Number(r.downPaymentAmount ?? r.downAmount ?? r.downPayment ?? 0) || 0)
        );
        const interestFee = Math.max(0, Math.round(Number(r.interestFee ?? 0) || 0));
        const agreedTotal = sellPrice + interestFee;
        const maxInstallmentBalance = Math.max(0, sellPrice - downPaymentAmount) + interestFee;
        const oldPenalty = Math.max(0, Math.round(Number(r.penaltyAmount ?? 0) || 0));
        const oldOverdueWeeks = Math.max(0, Math.round(Number(r.overdueWeeksApplied ?? 0) || 0));
        const oldRemaining = Math.max(
          0,
          Math.round(Number(r.remainingBalance ?? r.remainingAmount ?? maxInstallmentBalance) || 0)
        );
        const status = String(r.status || 'active').toLowerCase();

        let schedulePaidSum = 0;
        let schedulePaidCount = 0;
        let scheduleLen = 0;
        try {
          const sched =
            typeof r.scheduleJson === 'string' && r.scheduleJson.trim()
              ? JSON.parse(r.scheduleJson)
              : Array.isArray(r.schedule)
              ? r.schedule
              : [];
          if (Array.isArray(sched)) {
            scheduleLen = sched.length;
            for (const item of sched) {
              if (item?.paid) {
                schedulePaidCount += 1;
                schedulePaidSum += Math.max(0, Math.round(Number(item.amount || 0)));
              }
            }
          }
        } catch {
          // ignore malformed schedule
        }

        const beforeSnap = {
          id: r.id,
          orderCode,
          status,
          productName: r.productName,
          sellPrice,
          downPaymentAmount,
          interestFee,
          agreedTotal,
          maxInstallmentBalance,
          paidWeeks: Number(r.paidWeeks ?? 0) || 0,
          totalWeeks: Number(r.totalWeeks ?? 0) || 0,
          scheduleLen,
          schedulePaidCount,
          schedulePaidSum,
          penaltyAmount: oldPenalty,
          overdueWeeksApplied: oldOverdueWeeks,
          remainingBalance: oldRemaining,
        };
        if (isTarget) report.targetOrderBefore = beforeSnap;

        const isCompleted = status === 'completed';
        const computedNoPenalty = isCompleted
          ? 0
          : Math.min(maxInstallmentBalance, Math.max(0, oldRemaining - oldPenalty));
        const needsClean =
          oldPenalty > 0 || oldOverdueWeeks > 0 || oldRemaining !== computedNoPenalty;

        if (needsClean) {
          const patchRes = await fetch(
            `${POCKETBASE_UPSTREAM}/api/collections/easybuy_orders/records/${encodeURIComponent(r.id)}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({
                penaltyAmount: 0,
                overdueWeeksApplied: 0,
                remainingBalance: computedNoPenalty,
              }),
            }
          );
          if (patchRes.ok) {
            const afterRow = (await patchRes.json()) as any;
            const afterSnap = {
              id: afterRow.id,
              orderCode: String(afterRow.orderCode || orderCode),
              status: String(afterRow.status || status),
              agreedTotal,
              penaltyAmount: Number(afterRow.penaltyAmount ?? 0) || 0,
              overdueWeeksApplied: Number(afterRow.overdueWeeksApplied ?? 0) || 0,
              remainingBalance: Number(afterRow.remainingBalance ?? computedNoPenalty) || 0,
            };
            report.ordersCleanedCount += 1;
            report.ordersCleaned.push({ before: beforeSnap, after: afterSnap });
            if (isTarget) report.targetOrderAfter = afterSnap;
          } else {
            report.errors.push(`order_patch_${orderCode}: HTTP ${patchRes.status}`);
          }
        } else if (isTarget) {
          report.targetOrderAfter = {
            ...beforeSnap,
            note: 'already_clean_no_penalty',
          };
        }
      }

      // 3. Scan PocketBase transactions for any legacy EasyBuy penalty / late-fee transactions
      let txPage = 1;
      while (txPage <= 20) {
        const txRes = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/transactions/records?perPage=200&page=${txPage}`,
          { method: 'GET', headers }
        );
        if (!txRes.ok) break;
        const txData = (await txRes.json()) as any;
        const txItems: any[] = Array.isArray(txData?.items) ? txData.items : [];
        report.penaltyTransactionsScanned += txItems.length;
        for (const tx of txItems) {
          const blob = `${tx.type || ''} ${tx.service || ''} ${tx.title || ''} ${tx.details || ''} ${tx.description || ''}`.toLowerCase();
          const isPenaltyTx = /penalt|late[\s_-]*fee/.test(blob);
          if (!isPenaltyTx) continue;
          const alreadyReversed = ['rolled_back', 'reversed', 'failed'].includes(
            String(tx.status || '').toLowerCase()
          );
          if (!alreadyReversed) {
            const note = `${String(tx.details || tx.description || 'EasyBuy overdue penalty')} [REVERSED — overdue penalties removed]`;
            const patchTx = await fetch(
              `${POCKETBASE_UPSTREAM}/api/collections/transactions/records/${encodeURIComponent(tx.id)}`,
              {
                method: 'PATCH',
                headers,
                body: JSON.stringify({
                  status: 'rolled_back',
                  details: note,
                }),
              }
            );
            report.penaltyTransactionsReversed.push({
              id: tx.id,
              reference: tx.reference,
              amount: tx.amount,
              previousStatus: tx.status,
              newStatus: patchTx.ok ? 'rolled_back' : 'patch_failed',
            });
          } else {
            report.penaltyTransactionsReversed.push({
              id: tx.id,
              reference: tx.reference,
              amount: tx.amount,
              previousStatus: tx.status,
              newStatus: tx.status,
            });
          }
        }
        if (txItems.length < 200 || txPage >= Number(txData?.totalPages || 1)) break;
        txPage += 1;
      }

      // Refresh memory cache for orders after cleanup
      memoryEasyBuyOrders.length = 0;
      await fetchEasyBuyOrdersFromPb(suToken).catch(() => {});
    } catch (e: any) {
      report.errors.push(`fatal: ${e?.message || e}`);
    }

    try {
      fs.writeFileSync('/tmp/eb-penalty-cleanup-report.json', JSON.stringify(report, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
    console.log(
      `[EasyBuy Penalty Cleanup] scanned=${report.totalOrdersScanned} cleaned=${report.ordersCleanedCount} txReversed=${report.penaltyTransactionsReversed.length} settingsUpdated=${report.settingsUpdated}`
    );
  }

  let transactionsClassificationSchemaEnsured = false;

  async function ensureTransactionsClassificationFieldsInPb(suToken: string | null): Promise<void> {
    if (transactionsClassificationSchemaEnsured || !suToken) return;
    try {
      const colRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${suToken}`, Accept: 'application/json' },
      });
      if (!colRes.ok) return;
      const colData = (await colRes.json()) as any;
      const existingFields: any[] = Array.isArray(colData?.fields)
        ? colData.fields
        : Array.isArray(colData?.schema)
        ? colData.schema
        : [];
      const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
      const needed: Array<{ name: string; type: string }> = [
        { name: 'direction', type: 'text' },
        { name: 'category', type: 'text' },
        { name: 'title', type: 'text' },
        { name: 'service', type: 'text' },
        { name: 'wallet', type: 'text' },
        { name: 'balance_before', type: 'number' },
        { name: 'balance_after', type: 'number' },
        { name: 'idempotency_key', type: 'text' },
      ].filter((f) => !existingNames.has(f.name));

      if (needed.length === 0) {
        transactionsClassificationSchemaEnsured = true;
        return;
      }

      const payloadKey = Array.isArray(colData?.fields) ? 'fields' : 'schema';
      const patchRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/transactions`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${suToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          [payloadKey]: [...existingFields, ...needed],
        }),
      });
      if (patchRes.ok) {
        transactionsClassificationSchemaEnsured = true;
      }
    } catch {
      // non-fatal
    }
  }

  async function runFullBalanceReconciliationAudit(suToken: string | null): Promise<any> {
    const report: any = {
      generatedAt: new Date().toISOString(),
      mode: 'READ_ONLY_AUDIT',
      totalUsers: 0,
      totalTransactions: 0,
      differences: [] as any[],
      allUsersSummary: [] as any[],
      abasFullTrace: null as any,
      errors: [] as string[],
    };
    if (!suToken) {
      report.errors.push('missing_superuser_token');
      return report;
    }
    const headers = { Authorization: `Bearer ${suToken}`, Accept: 'application/json' };
    try {
      const users: any[] = [];
      for (let page = 1; page <= 20; page++) {
        const res = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/users/records?perPage=200&page=${page}`,
          { headers, cache: 'no-store' }
        );
        if (!res.ok) break;
        const data = (await res.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        users.push(...items);
        if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
      }
      const allTxs: any[] = [];
      for (let page = 1; page <= 30; page++) {
        const res = await fetch(
          `${POCKETBASE_UPSTREAM}/api/collections/transactions/records?perPage=200&page=${page}&sort=created`,
          { headers, cache: 'no-store' }
        );
        if (!res.ok) break;
        const data = (await res.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        allTxs.push(...items);
        if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
      }
      const ebSnap = await getMonnifyEasyBuyLedgerSnapshotForAudit(POCKETBASE_UPSTREAM, suToken);

      // Optional staff/commission records check
      let staffComms: any[] = [];
      try {
        const cRes = await fetch(`${POCKETBASE_UPSTREAM}/api/collections/staff_commissions/records?perPage=200`, { headers });
        if (cRes.ok) {
          const cd = (await cRes.json()) as any;
          staffComms = Array.isArray(cd?.items) ? cd.items : [];
        }
      } catch {
        // collection may not exist
      }

      report.totalUsers = users.length;
      report.totalTransactions = allTxs.length;

      const txsByUser = new Map<string, any[]>();
      for (const tx of allTxs) {
        const uid = String(tx.user_id || '').trim();
        if (!uid) continue;
        const arr = txsByUser.get(uid) || [];
        arr.push(tx);
        txsByUser.set(uid, arr);
      }

      const ebByUser = new Map<string, any[]>();
      for (const e of ebSnap.ledger) {
        const uid = String(e.userId || '').trim();
        if (!uid) continue;
        const arr = ebByUser.get(uid) || [];
        arr.push(e);
        ebByUser.set(uid, arr);
      }

      for (const u of users) {
        const uid = String(u.id || '').trim();
        const name = String(u.full_name || u.name || u.username || u.email || 'User');
        const email = String(u.email || '');
        const userTxs = (txsByUser.get(uid) || []).slice().sort((a, b) => {
          const ta = Date.parse(String(a.created_at || a.created || '')) || 0;
          const tb = Date.parse(String(b.created_at || b.created || '')) || 0;
          return ta - tb;
        });

        // 1. VTU WALLET (using wallet-scoped ledger invariant to reclassification)
        const storedVtu = Number(u.wallet_balance ?? 0) || 0;
        const ledgerVtu = computeServerWalletBalanceFromTransactions(userTxs, null);
        const ebRows = userTxs.filter(
          (t) =>
            String(t.type || '').toUpperCase() === 'EASYBUY_PAYMENT' &&
            !['failed', 'rolled_back', 'rejected', 'void', 'cancelled', 'canceled'].includes(
              String(t.status || '').toLowerCase()
            )
        );
        const ebTxSum = ebRows.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
        const legacyVtuEbRows = ebRows.filter((t) => {
          const w = String(t?.wallet || t?.metadata?.wallet || '').trim().toLowerCase();
          const src = String(t?.metadata?.source || '').trim().toLowerCase();
          return (
            w !== 'easybuy' &&
            ![
              'scheduled_check',
              'monnify_webhook',
              'swap_in',
              'admin_credit',
              'easybuy_wallet',
              'easybuy_auto_deduct',
              'manual_easybuy',
            ].includes(src)
          );
        });
        const legacyVtuEbSum = legacyVtuEbRows.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);

        // 2. EASYBUY WALLET (from Monnify EasyBuy ledger)
        const storedEb = Number(u.easybuy_balance ?? 0) || 0;
        const userEbLedger = ebByUser.get(uid) || [];
        let ledgerEbCredits = 0;
        let ledgerEbDebits = 0;
        for (const entry of userEbLedger) {
          const amt = Math.abs(Number(entry.amount || 0));
          if (String(entry.direction || '').toLowerCase() === 'credit') ledgerEbCredits += amt;
          else ledgerEbDebits += amt;
        }
        const ledgerEb = Math.max(0, ledgerEbCredits - ledgerEbDebits);

        // 3. BONUS / REFERRAL WALLET (exclude pending/unearned signup placeholders)
        const storedBonus = Number(u.referral_balance ?? u.referral_earnings ?? 0) || 0;
        let bonusEarned = 0;
        let bonusTransferred = 0;
        for (const t of userTxs) {
          const ty = String(t.type || '').toLowerCase();
          const svc = String(t.service || '').toLowerCase();
          const st = String(t.status || '').toLowerCase();
          if (['failed', 'rolled_back', 'rejected', 'void', 'pending', 'cancelled', 'canceled'].includes(st)) continue;
          if (ty === 'referral_bonus') {
            if (svc.includes('transfer')) bonusTransferred += Math.abs(Number(t.amount || 0));
            else bonusEarned += Math.abs(Number(t.amount || 0));
          }
        }
        const ledgerBonus = Math.max(0, bonusEarned - bonusTransferred);

        // 4. COMMISSION (if user has staff commissions)
        const userComms = staffComms.filter((c) => String(c.user_id || c.staff_id || '') === uid);
        const ledgerComm = userComms.reduce((s, c) => s + (Number(c.amount || 0) || 0), 0);

        const vtuDiff = Math.round(storedVtu - ledgerVtu);
        const ebDiff = userEbLedger.length > 0 ? Math.round(storedEb - ledgerEb) : 0;
        const bonusDiff = Math.round(storedBonus - ledgerBonus);

        const summary = {
          userId: uid,
          name,
          email,
          txCount: userTxs.length,
          vtu: { stored: storedVtu, ledger: ledgerVtu, diff: vtuDiff, easyBuyTxSum: ebTxSum, legacyVtuEbSum },
          easybuy: { stored: storedEb, ledger: ledgerEb, diff: ebDiff, ledgerEntryCount: userEbLedger.length },
          bonus: { stored: storedBonus, ledger: ledgerBonus, diff: bonusDiff },
          commission: { ledger: ledgerComm, count: userComms.length },
          missingAuditFieldsCount: userTxs.filter(
            (t) =>
              t.direction === undefined ||
              t.direction === null ||
              t.direction === '' ||
              t.wallet === undefined ||
              t.wallet === null ||
              t.wallet === ''
          ).length,
        };
        report.allUsersSummary.push(summary);

        if (Math.abs(vtuDiff) >= 1) {
          report.differences.push({
            userId: uid,
            name,
            email,
            wallet: 'VTU',
            stored: storedVtu,
            ledger: ledgerVtu,
            diff: vtuDiff,
            note:
              legacyVtuEbSum > 0
                ? `Includes ₦${legacyVtuEbSum.toLocaleString('en-NG')} in legacy VTU-paid EasyBuy transactions previously reclassified from 'sale' -> 'EASYBUY_PAYMENT'`
                : undefined,
          });
        }
        if (Math.abs(ebDiff) >= 1) {
          report.differences.push({
            userId: uid,
            name,
            email,
            wallet: 'EasyBuy',
            stored: storedEb,
            ledger: ledgerEb,
            diff: ebDiff,
            note: 'EasyBuy stored balance differs from Monnify EasyBuy ledger entries',
          });
        }
        if (Math.abs(bonusDiff) >= 1) {
          report.differences.push({ userId: uid, name, email, wallet: 'Bonus', stored: storedBonus, ledger: ledgerBonus, diff: bonusDiff });
        }

        if (uid === 'xro4xe3zt3kvlnl' || /abas/i.test(name)) {
          report.abasFullTrace = {
            userId: uid,
            name,
            email,
            storedVtu,
            ledgerVtu,
            legacyVtuEbSum,
            storedEb,
            ledgerEb,
            transactions: userTxs.map((t) => ({
              id: t.id,
              created: t.created_at || t.created,
              reference: t.reference,
              type: t.type,
              direction: t.direction || null,
              wallet: t.wallet || t.metadata?.wallet || null,
              service: t.service,
              title: t.title || null,
              amount: Number(t.amount || 0),
              status: t.status,
              balance_before: t.balance_before ?? t.metadata?.previous_balance ?? t.metadata?.wallet_balance_before ?? null,
              balance_after: t.balance_after ?? t.metadata?.new_balance ?? t.metadata?.wallet_balance_after ?? null,
            })),
          };
        }
      }
    } catch (e: any) {
      report.errors.push(`audit_error: ${e?.message || e}`);
    }

    lastReconciliationReport = report;
    return report;
  }

  let lastReconciliationReport: any = null;
  let dailyReconciliationTimerStarted = false;

  // Read-only Admin Reconciliation endpoint (supports ?cached=1 for instant load)
  app.get('/api/admin/reconciliation', async (req: Request, res: Response) => {
    try {
      const isAdmin = await verifyCallerIsPocketBaseAdmin(req);
      const staffCaller = isAdmin ? null : await resolveStaffCaller(req);
      if (!isAdmin && (!staffCaller || !['super_admin', 'finance_officer', 'accountant'].includes(staffCaller.role))) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }
      const useCached = String(req.query.cached || '') === '1';
      if (useCached && lastReconciliationReport) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ success: true, cached: true, ...lastReconciliationReport });
        return;
      }
      const suToken = await resolveServerPbSuperuserToken(req, isAdmin);
      const report = await runFullBalanceReconciliationAudit(suToken);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, cached: false, ...report });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Reconciliation audit failed.' });
    }
  });

  runServerBootChecks = () => {
    // Auto-ensure PocketBase collections/fields and keep EasyBuy penalties disabled on boot
    resolveServerPbSuperuserToken({ headers: {} } as Request, false)
      .then(async (su) => {
        if (!su) return null;
        await ensurePbEasyBuyProductsCollectionOnServer(su).catch(() => {});
        await ensureUsersStarFieldsInPb(su).catch(() => {});
        await ensureTransactionsClassificationFieldsInPb(su).catch(() => {});
        await clearLegacyEasyBuyPenaltiesOnBoot(su).catch(() => {});
        await runFullBalanceReconciliationAudit(su).catch(() => {});
        return null;
      })
      .catch(() => {});

    // Daily read-only reconciliation check (never auto-edits any balance)
    if (!dailyReconciliationTimerStarted) {
      dailyReconciliationTimerStarted = true;
      setInterval(() => {
        resolveServerPbSuperuserToken({ headers: {} } as Request, false)
          .then(async (su) => {
            if (!su) return;
            await runFullBalanceReconciliationAudit(su).catch(() => {});
          })
          .catch(() => {});
      }, 24 * 60 * 60 * 1000);
    }
  };

  return app;
}

export const app = createApp();
export default app;

async function startServer() {
  // Ensure PWA manifest & service worker headers are always compliant on Web + PWABuilder
  app.use((req: Request, res: Response, next) => {
    if (req.path === '/manifest.json' || req.path === '/manifest.webmanifest') {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    } else if (req.path === '/sw.js') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Service-Worker-Allowed', '/');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    next();
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Naznet Market server running on http://0.0.0.0:${PORT}`);
    runServerBootChecks?.();
  });
}

if (!IS_VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
