import { supabase } from './supabaseClient.js';
import { DEFAULT_YEAR } from './config.js';
import { MONTHS } from './utils.js';

export const state = {
  user: null,
  member: null,
  authorized: false,
  loading: true,
  syncStatus: 'CONNECTING', // SUBSCRIBED | CONNECTING | CHANNEL_ERROR | CLOSED
  lastSyncedAt: null,

  // UI Navigation
  activeTab: 'dashboard', // 'dashboard' | 'income' | 'expenses' | 'settings'
  selectedYear: DEFAULT_YEAR,
  dashboardQuarter: 'all', // 'all' | 1 | 2 | 3 | 4
  incomeQuarter: 'all',
  incomeSearch: '',
  selectedBatchId: null, // currently open offering sheet batch ID
  expenseQuarter: 'all',
  expenseCategoryFilter: 'all',
  expenseSearch: '',
  expandedExpenseMonths: {}, // { [monthNum]: true/false }

  // Data from Supabase
  offeringTypes: [],
  donors: [],
  incomeTags: [],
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

export async function loadAllData() {
  const year = state.selectedYear;
  const [
    offeringTypesRes,
    donorsRes,
    incomeTagsRes,
    incomeBatchesRes,
    expenseCatsRes,
    budgetsRes,
    expensesRes,
    teamRes,
  ] = await Promise.all([
    supabase.from('offering_types').select('*').order('sort_order').order('name'),
    supabase.from('donors').select('*').order('name'),
    supabase.from('income_tags').select('*').order('sort_order').order('code'),
    supabase.from('income_batches').select('*').eq('fiscal_year', year).order('entry_date', { ascending: false }).order('id', { ascending: false }),
    supabase.from('expense_categories').select('*').order('code').order('name'),
    supabase.from('budgets').select('*').eq('fiscal_year', year),
    supabase.from('expenses').select('*').eq('fiscal_year', year).order('expense_date', { ascending: false }).order('id', { ascending: false }),
    supabase.from('finance_members').select('*').order('role').order('created_at'),
  ]);

  const errors = [
    offeringTypesRes.error, donorsRes.error, incomeTagsRes.error,
    incomeBatchesRes.error, expenseCatsRes.error, budgetsRes.error,
    expensesRes.error, teamRes.error,
  ].filter(Boolean);

  if (errors.length) {
    console.error('loadAllData errors:', errors);
    throw errors[0];
  }

  state.offeringTypes = offeringTypesRes.data || [];
  state.donors = donorsRes.data || [];
  state.incomeTags = incomeTagsRes.data || [];
  state.incomeBatches = incomeBatchesRes.data || [];
  state.expenseCategories = expenseCatsRes.data || [];
  state.budgets = budgetsRes.data || [];
  state.expenses = expensesRes.data || [];
  state.teamMembers = teamRes.data || [];

  // Fetch child records scoped to loaded parent IDs for the fiscal year
  const batchIds = state.incomeBatches.map(b => b.id);
  const expenseIds = state.expenses.map(e => e.id);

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

  // Ensure selectedBatchId still exists if set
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

export function getMonthlyFinanceFlow() {
  const monthlyIncome = Array(12).fill(0);
  const monthlyExpenses = Array(12).fill(0);

  for (const b of state.incomeBatches) {
    const m = (b.entry_month || Number((b.entry_date || '').split('-')[1])) - 1;
    if (m >= 0 && m < 12) {
      monthlyIncome[m] += getBatchEffectiveTotal(b);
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
    const income = round2(monthlyIncome[idx]);
    const expenses = round2(monthlyExpenses[idx]);
    const net = round2(income - expenses);
    runningNet = round2(runningNet + net);
    return {
      ...m,
      income,
      expenses,
      net,
      cumulativeNet: runningNet,
    };
  });
}

export function getTotals() {
  const flow = getMonthlyFinanceFlow();
  const totalIncome = round2(flow.reduce((s, m) => s + m.income, 0));
  const totalExpenses = round2(flow.reduce((s, m) => s + m.expenses, 0));
  const netSaving = round2(totalIncome - totalExpenses);
  return { totalIncome, totalExpenses, netSaving };
}

/**
 * Computes actual spending per expense category.
 * If an expense has multiple selected categories, its amount is split equally
 * across the selected categories (unless allocated_amount is explicitly set),
 * ensuring category totals sum cleanly to total expenses.
 */
export function getCategorySpendingMap() {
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

/**
 * Returns budget progress rows for every category that has a budget OR spending.
 * Warning triggers when remaining <= 10% of annual_budget (i.e. usedPct >= 90%).
 */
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
          status = 'warning'; // Remaining <= 10% (diff <= 10% of budget)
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
  const totalExpensesAll = round2(state.expenses.reduce((s, e) => s + Number(e.amount || 0), 0));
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
  const typeMap = new Map(state.offeringTypes.map(t => [t.id, t]));
  const tagMap = new Map(state.incomeTags.map(t => [t.id, t]));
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
      const tag = tagMap.get(batch.tag_id);
      const label = tag ? `${tag.code}_${tag.name}` : '기타 수입';
      const color = tag ? tag.color : '#10b981';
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

export async function createOfferingType({ name, color }) {
  const { data, error } = await supabase
    .from('offering_types')
    .insert({ name: name.trim(), color: color || '#e11d48' })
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

export async function inviteTeamMember({ email, display_name, role = 'member' }) {
  const { data, error } = await supabase
    .from('finance_members')
    .insert({
      email: email.trim().toLowerCase(),
      display_name: display_name?.trim() || null,
      role,
    })
    .select()
    .single();
  if (error) throw error;
  await loadAllData();
  return data;
}

export async function removeTeamMember(id) {
  const { error } = await supabase.from('finance_members').delete().eq('id', id);
  if (error) throw error;
  await loadAllData();
}
