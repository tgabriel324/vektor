import { getSessionToken } from './productionApi.ts';

function headers(): HeadersInit {
  const token = getSessionToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseJson<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

export interface CustomerProfileClient {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  tags: string[];
  productsBought: string[];
  funnelIds: string[];
  ordersCount: number;
  ltvGross: number;
  ltvNet: number;
  optedOut: boolean;
  lastSeenAt: string;
}

export interface OrderTransactionClient {
  id: string;
  externalId?: string;
  provider: string;
  status: 'pending' | 'paid' | 'refunded' | 'chargeback' | 'failed';
  orderKind: 'main' | 'bump' | 'upsell' | 'downsell' | 'renewal';
  customerName?: string;
  customerEmail?: string;
  grossAmount: number;
  gatewayFee: number;
  taxAmount: number;
  commissionAmount: number;
  netAmount: number;
  createdAt: string;
}

export interface ProfitSummaryClient {
  competenceMonth: string;
  revenueSource: 'orders_ledger' | 'funnel_nodes_reported';
  paidOrdersCount: number;
  refundedOrdersCount: number;
  grossRevenue: number;
  refundsTotal: number;
  gatewayFees: number;
  taxes: number;
  commissions: number;
  adSpend: number;
  operationalCosts: number;
  netProfit: number;
  marginPct: number;
}

export interface FinanceCostClient {
  id: string;
  category: 'fixed' | 'tax' | 'commission' | 'gateway' | 'software' | 'payroll' | 'other';
  label: string;
  amount: number;
  competenceMonth: string;
  recurring: boolean;
}

export interface DailySnapshotClient {
  id: string;
  dateKey: string;
  spend: number;
  clicks: number;
  leads: number;
  orders: number;
  grossRevenue: number;
  netRevenue: number;
  fixedCosts: number;
  netProfit: number;
  cpa: number;
  roas: number;
  conversionRate: number;
}

export interface AdHierarchyClient {
  campaigns: Array<{ id: string; platform: string; name: string; status: string; dailyBudget: number; spend: number }>;
  adSets: Array<{ id: string; campaignId: string; name: string; audience?: string; status: string; spend: number }>;
  creatives: Array<{
    id: string;
    adSetId: string;
    name: string;
    format: string;
    hook?: string;
    status: string;
    impressions: number;
    clicks: number;
    spend: number;
    leads: number;
    purchases: number;
    revenue: number;
    roas: number;
    cpa: number;
    ctr: number;
  }>;
}

export interface AuditLogClient {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
}

export interface BrandChannelClient {
  brandId: string;
  whatsappPhoneId?: string;
  whatsappTokenConfigured: boolean;
  evolutionUrl?: string;
  evolutionInstance?: string;
  evolutionKeyConfigured: boolean;
  metaAdAccountId?: string;
  metaTokenConfigured: boolean;
  googleAdsCustomerId?: string;
  hotmartTokenConfigured: boolean;
  kiwifyTokenConfigured: boolean;
  stripeSecretConfigured: boolean;
  n8nWebhookUrl?: string;
  updatedAt: string;
}

export const fetchCustomersApi = (q = '') =>
  fetch(`/api/v1/enterprise/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`, { headers: headers() }).then((r) =>
    parseJson<{ customers: CustomerProfileClient[] }>(r),
  );

export const syncCustomersApi = () =>
  fetch('/api/v1/enterprise/customers/sync', { method: 'POST', headers: headers() }).then((r) =>
    parseJson<{ syncedLeads: number; customersCount: number; customers: CustomerProfileClient[] }>(r),
  );

export const fetchOrdersApi = () =>
  fetch('/api/v1/enterprise/orders', { headers: headers() }).then((r) =>
    parseJson<{ orders: OrderTransactionClient[] }>(r),
  );

export const createOrderApi = (payload: {
  provider: string;
  status: OrderTransactionClient['status'];
  orderKind?: OrderTransactionClient['orderKind'];
  customerName?: string;
  customerEmail?: string;
  grossAmount: number;
  gatewayFee?: number;
  taxAmount?: number;
  commissionAmount?: number;
}) =>
  fetch('/api/v1/enterprise/orders', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  }).then((r) => parseJson<{ order: OrderTransactionClient }>(r));

export const updateOrderStatusApi = (id: string, status: OrderTransactionClient['status']) =>
  fetch(`/api/v1/enterprise/orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ status }),
  }).then((r) => parseJson<{ order: OrderTransactionClient }>(r));

export const fetchProfitApi = (month?: string) =>
  fetch(`/api/v1/enterprise/profit${month ? `?month=${encodeURIComponent(month)}` : ''}`, {
    headers: headers(),
  }).then((r) => parseJson<{ profit: ProfitSummaryClient; costs: FinanceCostClient[] }>(r));

export const createCostApi = (payload: {
  category: FinanceCostClient['category'];
  label: string;
  amount: number;
  competenceMonth: string;
  recurring?: boolean;
}) =>
  fetch('/api/v1/enterprise/costs', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  }).then((r) => parseJson<{ cost: FinanceCostClient }>(r));

export const deleteCostApi = (id: string) =>
  fetch(`/api/v1/enterprise/costs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: headers(),
  }).then((r) => parseJson<{ deleted: boolean }>(r));

export const fetchSnapshotsApi = () =>
  fetch('/api/v1/enterprise/snapshots', { headers: headers() }).then((r) =>
    parseJson<{ snapshots: DailySnapshotClient[] }>(r),
  );

export const captureSnapshotApi = () =>
  fetch('/api/v1/enterprise/snapshots', { method: 'POST', headers: headers() }).then((r) =>
    parseJson<{ snapshot: DailySnapshotClient }>(r),
  );

export const fetchAdHierarchyApi = () =>
  fetch('/api/v1/enterprise/ads', { headers: headers() }).then((r) =>
    parseJson<AdHierarchyClient>(r),
  );

export const createCampaignApi = (payload: {
  platform: 'meta' | 'google' | 'tiktok' | 'youtube' | 'other';
  name: string;
  dailyBudget?: number;
  spend?: number;
}) =>
  fetch('/api/v1/enterprise/ads/campaigns', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  }).then((r) => parseJson<{ campaign: { id: string } }>(r));

export const createAdSetApi = (payload: { campaignId: string; name: string; audience?: string; spend?: number }) =>
  fetch('/api/v1/enterprise/ads/adsets', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  }).then((r) => parseJson<{ adSet: { id: string } }>(r));

export const createCreativeApi = (payload: {
  adSetId: string;
  name: string;
  format: 'video' | 'image' | 'carousel' | 'text';
  hook?: string;
  spend?: number;
  clicks?: number;
  impressions?: number;
  purchases?: number;
  revenue?: number;
}) =>
  fetch('/api/v1/enterprise/ads/creatives', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  }).then((r) => parseJson<{ creative: { id: string } }>(r));

export const fetchAuditLogsApi = () =>
  fetch('/api/v1/enterprise/audit', { headers: headers() }).then((r) =>
    parseJson<{ logs: AuditLogClient[] }>(r),
  );

export const fetchBrandChannelsApi = () =>
  fetch('/api/v1/enterprise/brand-channels', { headers: headers() }).then((r) =>
    parseJson<{ channels: BrandChannelClient[] }>(r),
  );

export const saveBrandChannelApi = (payload: {
  brandId: string;
  whatsappPhoneId?: string;
  whatsappToken?: string;
  metaAdAccountId?: string;
  metaToken?: string;
  n8nWebhookUrl?: string;
  hotmartToken?: string;
  kiwifyToken?: string;
  stripeSecret?: string;
}) =>
  fetch('/api/v1/enterprise/brand-channels', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(payload),
  }).then((r) => parseJson<{ config: BrandChannelClient }>(r));
