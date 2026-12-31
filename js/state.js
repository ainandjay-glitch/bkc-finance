import { supabase } from './supabaseClient.js';
import { DEFAULT_YEAR } from './config.js';
import { MONTHS } from './utils.js';

export const PERMISSION_PRESETS = {
  dashboard_only: {
    label: '대시보드만 읽기 (기본값)',
    role: 'member',
    perm_dashboard: 'read',
    perm_income: 'none',
    perm_expenses: 'none',
    perm_settings: 'none',
  },
  all_read: {
    label: '전체 읽기 전용',
    role: 'member',
    perm_dashboard: 'read',
    perm_income: 'read',
    perm_expenses: 'read',
    perm_settings: 'read',
  },
  all_write: {
    label: '전체 읽기·쓰기',
    role: 'member',
    perm_dashboard: 'read',
    perm_income: 'write',
    perm_expenses: 'write',
    perm_settings: 'write',
  },
  expenses_write: {
    label: '지출 탭만 (읽기·쓰기)',
    role: 'member',
    perm_dashboard: 'none',
    perm_income: 'none',
    perm_expenses: 'write',
    perm_settings: 'none',
  },
  expenses_read: {
    label: '지출 탭만 (읽기 전용)',
    role: 'member',
    perm_dashboard: 'none',
    perm_income: 'none',
    perm_expenses: 'read',
    perm_settings: 'none',
  },
  income_write: {
    label: '수입·헌금 탭만 (읽기·쓰기)',
    role: 'member',
    perm_dashboard: 'none',
    perm_income: 'write',
    perm_expenses: 'none',
    perm_settings: 'none',
  },
  admin: {
    label: '관리자 (전체 + 팀 권한 관리)',
    role: 'admin',
    perm_dashboard: 'read',
    perm_income: 'write',
    perm_expenses: 'write',
    perm_settings: 'write',
  },
};

export const state = {
  user: null,
  member: null,
  authorized: false,
  loading: true,
  syncStatus: 'CONNECTING',
  lastSyncedAt: null,

  // Workspace Settings
  workspaceSettings: {
    allow_open_signup: true,
  },

  // UI Navigation
  activeTab: 'dashboard', // 'dashboard' | 'income' | 'expenses' | 'settings'
  selectedYear: DEFAULT_YEAR,
  dashboardQuarter: 'all',
  incomeQuarter: 'all',
  incomeSearch: '',
  incomeBatchSort: 'date_asc', // 'date_asc' | 'date_desc'
  selectedBatchId: null,
  incomeItemSort: 'type_grouped', // 'type_grouped' | 'entered' | 'amount_desc'
  expenseQuarter: 'all',
  expenseCategoryFilter: 'all',
  expenseSearch: '',
  expenseSort: 'date_asc', // 'date_asc' | 'date_desc'
  expandedExpenseMonths: {},

  // Aggregated dashboard summary from RPC (used for dashboard-only / partial-access members)
  dashboardSummary: null,

  // Data from Supabase
  offeringTypes: [],
  donors: [],
  incomeBatches: [],
  incomeItems: [],
  expenseCategories: [],
  budgets: [],
  expenses: [],
  expenseLinks: [],
  teamMembers: [],
};

const listeners = new Set();

export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyState() {
  listeners.forEach(fn => {
    try { fn(); } catch (e) { console.error(e); }
  });
}

// ---------- Permission Helpers ----------

export function isAdmin(member = state.member) {
  return member?.role === 'admin';
}

export function canReadTab(tab, member = state.member) {
  if (!member) return false;
  if (member.role === 'admin') return true;
  if (tab === 'dashboard') return member.perm_dashboard === 'read';
  if (tab === 'income') return member.perm_income === 'read' || member.perm_income === 'write';
  if (tab === 'expenses') return member.perm_expenses === 'read' || member.perm_expenses === 'write';
  if (tab === 'settings') return member.perm_settings === 'read' || member.perm_settings === 'write';
  return false;
}

export function canWriteTab(tab, member = state.member) {
  if (!member) return false;
  if (member.role === 'admin') return true;
  if (tab === 'income') return member.perm_income === 'write';
  if (tab === 'expenses') return member.perm_expenses === 'write';
  if (tab === 'settings') return member.perm_settings === 'write';
  return false;
}

export function getAllowedTabs(member = state.member) {
  return ['dashboard', 'income', 'expenses', 'settings'].filter(t => canReadTab(t, member));
}

export function ensureValidActiveTab() {
  const allowed = getAllowedTabs();
  if (allowed.length === 0) {
    state.activeTab = 'none';
  } else if (!allowed.includes(state.activeTab)) {
    state.activeTab = allowed[0];
    state.selectedBatchId = null;
  }
}

export function detectPresetKey(member) {
  if (!member) return 'custom';
  if (member.role === 'admin') return 'admin';
  for (const [key, p] of Object.entries(PERMISSION_PRESETS)) {
    if (key === 'admin') continue;
    if (
      member.perm_dashboard === p.perm_dashboard &&
      member.perm_income === p.perm_income &&
      member.perm_expenses === p.perm_expenses &&
      member.perm_settings === p.perm_settings
    ) {
      return key;
    }
  }
  return 'custom';
}

export function getPermissionSummaryLabel(member = state.member) {
  if (!member) return '권한 없음';
  const presetKey = detectPresetKey(member);
  if (presetKey !== 'custom') {
    return PERMISSION_PRESETS[presetKey].label.replace(' (기본값)', '');
  }
  const parts = [];
  if (member.perm_dashboard === 'read') parts.push('대시보드:읽기');
  if (member.perm_income === 'write') parts.push('수입:쓰기');
  else if (member.perm_income === 'read') parts.push('수입:읽기');
  if (member.perm_expenses === 'write') parts.push('지출:쓰기');
  else if (member.perm_expenses === 'read') parts.push('지출:읽기');
  if (member.perm_settings === 'write') parts.push('설정:쓰기');
  else if (member.perm_settings === 'read') parts.push('설정:읽기');
  return parts.length ? parts.join(' · ') : '접근 불가';
}

// ---------- Data Loader (Permission-Gated) ----------

export async function loadAllData() {
  const year = state.selectedYear;

  // 1. Always refresh membership & workspace settings first (live permission updates!)
  const [teamRes, wsRes] = await Promise.all([
    supabase.from('finance_members').select('*').order('role').order('created_at'),
    supabase.from('workspace_settings').select('*').eq('id', 1).maybeSingle(),
  ]);

  if (teamRes.error) throw teamRes.error;
  state.teamMembers = teamRes.data || [];

  // Locate current user's live member record
  const userId = state.user?.id;
  const userEmail = (state.user?.email || '').toLowerCase();
  const freshSelf = state.teamMembers.find(
    m => (userId && m.user_id === userId) || (userEmail && (m.email || '').toLowerCase() === userEmail)
  );

  if (!freshSelf) {
    // Member was removed by Admin in real-time
    state.member = null;
    state.authorized = false;
    state.loading = false;
    notifyState();
    return;
  }

  state.member = freshSelf;
  if (wsRes.data) {
    state.workspaceSettings = wsRes.data;
  }
  ensureValidActiveTab();

  const canDash = canReadTab('dashboard');
  const canInc = canReadTab('income');
  const canExp = canReadTab('expenses');
  const canSet = canReadTab('settings');

  // 2. Fetch ONLY tables permitted by RLS for this member
  const [
    dashSummaryRes,
    offeringTypesRes,
    donorsRes,
    incomeBatchesRes,
    expenseCatsRes,
    budgetsRes,
    expensesRes,
  ] = await Promise.all([
    canDash
      ? supabase.rpc('get_dashboard_summary', { p_year: year })
      : Promise.resolve({ data: null, error: null }),
    (canInc || canSet)
      ? supabase.from('offering_types').select('*').order('sort_order').order('name')
      : Promise.resolve({ data: [], error: null }),
    (canInc || canSet)
      ? supabase.from('donors').select('*').order('name')
      : Promise.resolve({ data: [], error: null }),
    canInc
      ? supabase.from('income_batches').select('*').eq('fiscal_year', year).order('entry_date', { ascending: false }).order('id', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    (canDash || canExp || canSet)
      ? supabase.from('expense_categories').select('*').order('code').order('name')
      : Promise.resolve({ data: [], error: null }),
    (canDash || canExp || canSet)
      ? supabase.from('budgets').select('*').eq('fiscal_year', year)
      : Promise.resolve({ data: [], error: null }),
    canExp
      ? supabase.from('expenses').select('*').eq('fiscal_year', year).order('expense_date', { ascending: false }).order('id', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const errors = [
    dashSummaryRes.error, offeringTypesRes.error, donorsRes.error,
    incomeBatchesRes.error, expenseCatsRes.error,
    budgetsRes.error, expensesRes.error,
  ].filter(Boolean);

  if (errors.length) {
    console.error('loadAllData errors:', errors);
    throw errors[0];
  }

  state.dashboardSummary = dashSummaryRes.data || null;
  state.offeringTypes = offeringTypesRes.data || [];
  state.donors = donorsRes.data || [];
  state.incomeBatches = incomeBatchesRes.data || [];
  state.expenseCategories = expenseCatsRes.data || [];
  state.budgets = budgetsRes.data || [];
  state.expenses = expensesRes.data || [];

  const batchIds = canInc ? state.incomeBatches.map(b => b.id) : [];
  const expenseIds = canExp ? state.expenses.map(e => e.id) : [];

  const [incomeItemsRes, expenseLinksRes] = await Promise.all([
    batchIds.length
      ? supabase.from('income_items').select('*').in('batch_id', batchIds).order('sort_order').order('id')
      : Promise.resolve({ data: [], error: null }),
    expenseIds.length
      ? supabase.from('expense_category_links').select('*').in('expense_id', expenseIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (incomeItemsRes.error) throw incomeItemsRes.error;
  if (expenseLinksRes.error) throw expenseLinksRes.error;

  state.incomeItems = incomeItemsRes.data || [];
  state.expenseLinks = expenseLinksRes.data || [];

  if (state.selectedBatchId && !state.incomeBatches.some(b => b.id === state.selectedBatchId)) {
    state.selectedBatchId = null;
  }

  state.lastSyncedAt = new Date();
  state.loading = false;
  notifyState();
}

// ---------- Derived Analytics Selectors ----------

export function getExpenseCategoriesForExpense(expenseId) {
  const catMap = new Map(state.expenseCategories.map(c => [c.id, c]));
  return state.expenseLinks
    .filter(l => l.expense_id === expenseId)
    .map(l => catMap.get(l.category_id))
    .filter(Boolean);
}

export function getItemsForBatch(batchId) {
  return state.incomeItems.filter(i => i.batch_id === batchId);
}

export function getBatchEffectiveTotal(batch) {
  const items = getItemsForBatch(batch.id);
  if (items.length > 0) {
    return items.reduce((sum, i) => sum + Number(i.amount || 0), 0);
  }
  return Number(batch.total_amount ?? batch.manual_amount ?? 0);
}

export function getOfferingPaymentMethod(ot) {
  if (!ot) return 'deposit';
  if (ot.payment_method === 'card' || ot.payment_method === 'cash' || ot.payment_method === 'deposit') {
    return ot.payment_method;
  }
  const n = (ot.name || '').toLowerCase();
  if (n.includes('카드') || n.includes('card')) return 'card';
  if (n.includes('현금') || n.includes('cash')) return 'cash';
  return 'deposit';
}

export function getBatchMethodBreakdown(batch) {
  const items = getItemsForBatch(batch.id);
  const typeMap = new Map(state.offeringTypes.map(t => [t.id, t]));
  let deposit = 0;
  let cash = 0;
  let card = 0;

  if (items.length > 0) {
    for (const item of items) {
      const amt = Number(item.amount || 0);
      const ot = typeMap.get(item.offering_type_id);
      const method = getOfferingPaymentMethod(ot);
      if (method === 'card') card += amt;
      else if (method === 'cash') cash += amt;
      else deposit += amt;
    }
  } else {
    const amt = Number(batch.total_amount ?? batch.manual_amount ?? 0);
    const titleLow = (batch.title || '').toLowerCase();
    if (titleLow.includes('카드') || titleLow.includes('card')) card += amt;
    else if (titleLow.includes('현금') || titleLow.includes('cash')) cash += amt;
    else deposit += amt;
  }

  deposit = round2(deposit);
  cash = round2(cash);
  card = round2(card);
  return { deposit, cash, card, total: round2(deposit + cash + card) };
}

export function getMonthlyFinanceFlow() {
  // Prefer RPC summary if dashboard is accessible and either raw income or raw expenses is not loaded
  if (state.dashboardSummary && (!canReadTab('income') || !canReadTab('expenses'))) {
    const byMonth = new Map((state.dashboardSummary.monthly || []).map(r => [Number(r.month), r]));
    let runningNet = 0;
    return MONTHS.map(m => {
      const row = byMonth.get(m.num) || { income: 0, income_deposit: 0, income_cash: 0, income_card: 0, expenses: 0 };
      const incomeDeposit = round2(row.income_deposit ?? row.income ?? 0);
      const incomeCash = round2(row.income_cash ?? 0);
      const incomeCard = round2(row.income_card ?? 0);
      const income = round2(row.income ?? (incomeDeposit + incomeCash + incomeCard));
      const expenses = round2(row.expenses || 0);
      const net = round2(income - expenses);
      runningNet = round2(runningNet + net);
      return { ...m, income, incomeDeposit, incomeCash, incomeCard, expenses, net, cumulativeNet: runningNet };
    });
  }

  const monthlyDeposit = Array(12).fill(0);
  const monthlyCash = Array(12).fill(0);
  const monthlyCard = Array(12).fill(0);
  const monthlyExpenses = Array(12).fill(0);

  for (const b of state.incomeBatches) {
    const m = (b.entry_month || Number((b.entry_date || '').split('-')[1])) - 1;
    if (m >= 0 && m < 12) {
      const { deposit, cash, card } = getBatchMethodBreakdown(b);
      monthlyDeposit[m] += deposit;
      monthlyCash[m] += cash;
      monthlyCard[m] += card;
    }
  }

  for (const e of state.expenses) {
    const m = (e.expense_month || Number((e.expense_date || '').split('-')[1])) - 1;
    if (m >= 0 && m < 12) {
      monthlyExpenses[m] += Number(e.amount || 0);
    }
  }

  let runningNet = 0;
  return MONTHS.map((m, idx) => {
    const incomeDeposit = round2(monthlyDeposit[idx]);
    const incomeCash = round2(monthlyCash[idx]);
    const incomeCard = round2(monthlyCard[idx]);
    const income = round2(incomeDeposit + incomeCash + incomeCard);
    const expenses = round2(monthlyExpenses[idx]);
    const net = round2(income - expenses);
    runningNet = round2(runningNet + net);
    return { ...m, income, incomeDeposit, incomeCash, incomeCard, expenses, net, cumulativeNet: runningNet };
  });
}

export function getTotals() {
  const flow = getMonthlyFinanceFlow();
  const totalIncomeDeposit = round2(flow.reduce((s, m) => s + m.incomeDeposit, 0));
  const totalIncomeCash = round2(flow.reduce((s, m) => s + m.incomeCash, 0));
  const totalIncomeCard = round2(flow.reduce((s, m) => s + m.incomeCard, 0));
  const totalIncome = round2(totalIncomeDeposit + totalIncomeCash + totalIncomeCard);
  const totalExpenses = round2(flow.reduce((s, m) => s + m.expenses, 0));
  const netSaving = round2(totalIncome - totalExpenses);
  const incomeBatchCount = canReadTab('income')
    ? state.incomeBatches.length
    : Number(state.dashboardSummary?.income_batch_count || 0);
  const expenseCount = canReadTab('expenses')
    ? state.expenses.length
    : Number(state.dashboardSummary?.expense_count || 0);
  return {
    totalIncome,
    totalIncomeDeposit,
    totalIncomeCash,
    totalIncomeCard,
    totalExpenses,
    netSaving,
    incomeBatchCount,
    expenseCount,
  };
}

export function getCategorySpendingMap() {
  // If user can't read raw expenses but has dashboard summary RPC, use aggregated category_spend
  if (!canReadTab('expenses') && state.dashboardSummary?.category_spend) {
    const spendMap = new Map();
    for (const [k, v] of Object.entries(state.dashboardSummary.category_spend)) {
      spendMap.set(Number(k), round2(v));
    }
    const sumAllocated = Array.from(spendMap.values()).reduce((s, v) => s + v, 0);
    const totalExp = Number(state.dashboardSummary.total_expenses || 0);
    const uncategorized = Math.max(0, round2(totalExp - sumAllocated));
    return { spendMap, uncategorized };
  }

  const spendMap = new Map();
  const linksByExpense = new Map();

  for (const l of state.expenseLinks) {
    if (!linksByExpense.has(l.expense_id)) linksByExpense.set(l.expense_id, []);
    linksByExpense.get(l.expense_id).push(l);
  }

  let uncategorized = 0;
  for (const exp of state.expenses) {
    const amt = Number(exp.amount || 0);
    const links = linksByExpense.get(exp.id) || [];
    if (links.length === 0) {
      uncategorized += amt;
      continue;
    }
    const equalShare = amt / links.length;
    for (const link of links) {
      const share = link.allocated_amount != null ? Number(link.allocated_amount) : equalShare;
      spendMap.set(link.category_id, round2((spendMap.get(link.category_id) || 0) + share));
    }
  }

  return { spendMap, uncategorized: round2(uncategorized) };
}

export function getBudgetSummary() {
  const { spendMap } = getCategorySpendingMap();
  const budgetByCat = new Map(state.budgets.map(b => [b.category_id, b]));

  const rows = state.expenseCategories
    .filter(c => c.is_active || budgetByCat.has(c.id) || spendMap.has(c.id))
    .map(cat => {
      const b = budgetByCat.get(cat.id);
      const annualBudget = Number(b?.annual_budget || 0);
      const thresholdPct = Number(b?.warning_threshold_pct || 90);
      const spent = round2(spendMap.get(cat.id) || 0);
      const remaining = round2(annualBudget - spent);
      const remainingPct = annualBudget > 0 ? round2((remaining / annualBudget) * 100) : null;
      const usedPct = annualBudget > 0 ? round2((spent / annualBudget) * 100) : (spent > 0 ? 100 : 0);

      let status = 'unbudgeted';
      if (annualBudget > 0) {
        if (spent > annualBudget) {
          status = 'over';
        } else if (usedPct >= thresholdPct || remainingPct <= (100 - thresholdPct)) {
          status = 'warning';
        } else {
          status = 'ok';
        }
      }

      return {
        category: cat,
        budgetId: b?.id || null,
        annualBudget,
        thresholdPct,
        spent,
        remaining,
        usedPct,
        remainingPct,
        status,
      };
    });

  const totalBudget = round2(rows.reduce((s, r) => s + r.annualBudget, 0));
  const totalBudgetedSpent = round2(rows.filter(r => r.annualBudget > 0).reduce((s, r) => s + r.spent, 0));
  const totalExpensesAll = canReadTab('expenses')
    ? round2(state.expenses.reduce((s, e) => s + Number(e.amount || 0), 0))
    : round2(state.dashboardSummary?.total_expenses || 0);
  const overallRemaining = round2(totalBudget - totalExpensesAll);
  const overallUsedPct = totalBudget > 0 ? round2((totalExpensesAll / totalBudget) * 100) : 0;
  const overallStatus = totalBudget <= 0
    ? 'unbudgeted'
    : totalExpensesAll > totalBudget
      ? 'over'
      : overallUsedPct >= 90
        ? 'warning'
        : 'ok';

  const alerts = rows.filter(r => r.status === 'warning' || r.status === 'over');

  return {
    rows,
    alerts,
    totalBudget,
    totalBudgetedSpent,
    totalExpensesAll,
    overallRemaining,
    overallUsedPct,
    overallStatus,
  };
}

export function getIncomeBreakdown() {
  if (!canReadTab('income') && state.dashboardSummary?.income_breakdown) {
    return state.dashboardSummary.income_breakdown;
  }

  const typeMap = new Map(state.offeringTypes.map(t => [t.id, t]));
  const totals = new Map();

  for (const batch of state.incomeBatches) {
    const items = getItemsForBatch(batch.id);
    if (items.length > 0) {
      for (const item of items) {
        const ot = typeMap.get(item.offering_type_id);
        const label = ot ? ot.name : '기타 헌금';
        const color = ot ? ot.color : '#10b981';
        const cur = totals.get(label) || { label, color, amount: 0 };
        cur.amount = round2(cur.amount + Number(item.amount || 0));
        totals.set(label, cur);
      }
    } else {
      const label = '일괄 수입';
      const color = '#10b981';
      const amt = Number(batch.total_amount ?? batch.manual_amount ?? 0);
      if (amt > 0) {
        const cur = totals.get(label) || { label, color, amount: 0 };
        cur.amount = round2(cur.amount + amt);
        totals.set(label, cur);
      }
    }
  }

  return Array.from(totals.values()).sort((a, b) => b.amount - a.amount);
}

export function getExpenseBreakdown() {
  if (!canReadTab('expenses') && state.dashboardSummary?.expense_breakdown) {
    return state.dashboardSummary.expense_breakdown;
  }

  const { spendMap, uncategorized } = getCategorySpendingMap();
  const catMap = new Map(state.expenseCategories.map(c => [c.id, c]));
  const list = [];

  for (const [catId, amount] of spendMap.entries()) {
    if (amount <= 0) continue;
    const c = catMap.get(catId);
    list.push({
      label: c ? `${c.code}_${c.name}` : 'Unknown',
      color: c ? c.color : '#ef4444',
      amount: round2(amount),
    });
  }
  if (uncategorized > 0) {
    list.push({ label: '미분류', color: '#94a3b8', amount: uncategorized });
  }
  return list.sort((a, b) => b.amount - a.amount);
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

// ---------- CRUD Mutations ----------

export async function createIncomeBatch({ title, entry_date, tag_id, manual_amount, notes }) {
  const { data, error } = await supabase
    .from('income_batches')
    .insert({
      title: title.trim(),
      entry_date,
      tag_id: tag_id || null,
      manual_amount: manual_amount !== '' && manual_amount != null ? Number(manual_amount) : null,
      notes: notes || null,
      created_by: state.user?.id || null,
    })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function updateIncomeBatch(id, patch) {
  const { error } = await supabase
    .from('income_batches')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function deleteIncomeBatch(id) {
  const { error } = await supabase.from('income_batches').delete().eq('id', id);
  if (error) throw error;
  if (state.selectedBatchId === id) state.selectedBatchId = null;
  await loadAllData();
}

export async function addIncomeItem({ batch_id, offering_type_id, donor_id, amount, memo }) {
  const { data, error } = await supabase
    .from('income_items')
    .insert({
      batch_id,
      offering_type_id: offering_type_id || null,
      donor_id: donor_id || null,
      amount: Number(amount),
      memo: memo || null,
    })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function updateIncomeItem(id, patch) {
  const { error } = await supabase
    .from('income_items')
    .update(patch)
    .eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function deleteIncomeItem(id) {
  const { error } = await supabase.from('income_items').delete().eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function createExpense({ source, amount, expense_date, category_ids, notes }) {
  const { data, error } = await supabase
    .from('expenses')
    .insert({
      source: source.trim(),
      amount: Number(amount),
      expense_date,
      notes: notes || null,
      created_by: state.user?.id || null,
    })
    .select()
    .single();
  if (error) throw error;

  if (category_ids && category_ids.length > 0) {
    const links = category_ids.map(cid => ({
      expense_id: data.id,
      category_id: Number(cid),
    }));
    const { error: linkErr } = await supabase.from('expense_category_links').insert(links);
    if (linkErr) throw linkErr;
  }

  await loadAllData();
  return data;
}

export async function updateExpense(id, { source, amount, expense_date, category_ids, notes }) {
  const { error } = await supabase
    .from('expenses')
    .update({
      source: source.trim(),
      amount: Number(amount),
      expense_date,
      notes: notes || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) throw error;

  const { error: delErr } = await supabase
    .from('expense_category_links')
    .delete()
    .eq('expense_id', id);
  if (delErr) throw delErr;

  if (category_ids && category_ids.length > 0) {
    const links = category_ids.map(cid => ({
      expense_id: id,
      category_id: Number(cid),
    }));
    const { error: insErr } = await supabase.from('expense_category_links').insert(links);
    if (insErr) throw insErr;
  }

  await loadAllData();
}

export async function deleteExpense(id) {
  const { error } = await supabase.from('expenses').delete().eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function upsertBudget({ fiscal_year, category_id, annual_budget, warning_threshold_pct = 90 }) {
  const { error } = await supabase
    .from('budgets')
    .upsert(
      {
        fiscal_year: Number(fiscal_year),
        category_id: Number(category_id),
        annual_budget: Number(annual_budget),
        warning_threshold_pct: Number(warning_threshold_pct),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'fiscal_year,category_id' }
    );
  if (error) throw error;
  await loadAllData();
}

export async function upsertBudgetsBatch(rows) {
  if (!rows || rows.length === 0) return;
  const now = new Date().toISOString();
  const payload = rows.map(r => ({
    fiscal_year: Number(r.fiscal_year),
    category_id: Number(r.category_id),
    annual_budget: Number(r.annual_budget),
    warning_threshold_pct: Number(r.warning_threshold_pct ?? 90),
    updated_at: now,
  }));
  const { error } = await supabase
    .from('budgets')
    .upsert(payload, { onConflict: 'fiscal_year,category_id' });
  if (error) throw error;
  await loadAllData();
}

export async function createExpenseCategory({ code, name, color }) {
  const { data, error } = await supabase
    .from('expense_categories')
    .insert({
      code: code.trim(),
      name: name.trim(),
      color: color || '#6366f1',
    })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function deleteExpenseCategory(id) {
  const { error } = await supabase.from('expense_categories').delete().eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function createOfferingType({ name, color, payment_method }) {
  const trimmed = name.trim();
  const low = trimmed.toLowerCase();
  const inferred = payment_method
    || ((low.includes('카드') || low.includes('card'))
      ? 'card'
      : (low.includes('현금') || low.includes('cash'))
        ? 'cash'
        : 'deposit');
  const { data, error } = await supabase
    .from('offering_types')
    .insert({ name: trimmed, color: color || '#e11d48', payment_method: inferred })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function deleteOfferingType(id) {
  const { error } = await supabase.from('offering_types').delete().eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function createDonor({ name, note = '' }) {
  const { data, error } = await supabase
    .from('donors')
    .insert({ name: name.trim(), note: note.trim() || null })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function bulkCreateDonors(names) {
  const cleaned = [...new Set(names.map(n => n.trim()).filter(Boolean))];
  if (!cleaned.length) return 0;
  const rows = cleaned.map(name => ({ name }));
  const { error } = await supabase
    .from('donors')
    .upsert(rows, { onConflict: 'name', ignoreDuplicates: true });
  if (error) throw error;
  await loadAllData();
  return cleaned.length;
}

export async function deleteDonor(id) {
  const { error } = await supabase.from('donors').delete().eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function createIncomeTag({ code, name, color }) {
  const { data, error } = await supabase
    .from('income_tags')
    .insert({ code: code.trim(), name: name.trim(), color: color || '#10b981' })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function inviteTeamMember({
  email,
  display_name,
  role = 'member',
  perm_dashboard = 'read',
  perm_income = 'none',
  perm_expenses = 'none',
  perm_settings = 'none',
}) {
  const isAdm = role === 'admin';
  const { data, error } = await supabase
    .from('finance_members')
    .insert({
      email: email.trim().toLowerCase(),
      display_name: display_name?.trim() || null,
      role,
      perm_dashboard: isAdm ? 'read' : perm_dashboard,
      perm_income: isAdm ? 'write' : perm_income,
      perm_expenses: isAdm ? 'write' : perm_expenses,
      perm_settings: isAdm ? 'write' : perm_settings,
    })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function updateTeamMemberPermissions(id, {
  role,
  perm_dashboard,
  perm_income,
  perm_expenses,
  perm_settings,
}) {
  const isAdm = role === 'admin';
  const { error } = await supabase
    .from('finance_members')
    .update({
      role,
      perm_dashboard: isAdm ? 'read' : perm_dashboard,
      perm_income: isAdm ? 'write' : perm_income,
      perm_expenses: isAdm ? 'write' : perm_expenses,
      perm_settings: isAdm ? 'write' : perm_settings,
    })
    .eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function removeTeamMember(id) {
  const { error } = await supabase.from('finance_members').delete().eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function updateWorkspaceSettings(patch) {
  const { error } = await supabase
    .from('workspace_settings')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', 1);
  if (error) throw error;
  await loadAllData();
}
