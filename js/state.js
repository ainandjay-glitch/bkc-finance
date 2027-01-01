import { supabase } from './supabaseClient.js';
import { DEFAULT_YEAR } from './config.js';
import { MONTHS, formatGBPShort, tagLabel } from './utils.js';

export const MAX_UNDO_STEPS = 10;

export const AUTO_LOGOUT_OPTIONS = [
  { value: 5, label: '5분 미활동 시' },
  { value: 10, label: '10분 미활동 시' },
  { value: 15, label: '15분 미활동 시' },
  { value: 30, label: '30분 미활동 시 (기본값 · 권장)' },
  { value: 60, label: '1시간 미활동 시' },
  { value: 120, label: '2시간 미활동 시' },
  { value: 0, label: '사용 안 함 (끄기)' },
];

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
    auto_logout_minutes: 30,
  },

  // UI Navigation
  activeTab: 'dashboard',
  selectedYear: DEFAULT_YEAR,
  dashboardQuarter: 'all',
  budgetTrackSort: 'name', // 'name' (code+name asc) | 'usage' (usedPct desc)
  incomeQuarter: 'all',
  incomeSearch: '',
  incomeBatchSort: 'date_asc',
  selectedBatchId: null,
  incomeItemSort: 'type_grouped',
  expenseQuarter: 'all',
  expenseCategoryFilter: 'all',
  expenseSearch: '',
  expenseSort: 'date_asc',
  expandedExpenseMonths: {},
  logFilter: 'members', // 'members' (non-admin writers) | 'all'

  // Up to 10-step Undo Stack (local session + synced with activity_logs)
  undoStack: [],

  // Aggregated dashboard summary from RPC
  dashboardSummary: null,

  // Data from Supabase
  offeringTypes: [],
  offeringTypeCountsByYear: {},
  donors: [],
  donorCountsByYear: {},
  incomeBatches: [],
  incomeItems: [],
  expenseCategories: [],
  expenseCategoryCountsByYear: {},
  budgets: [],
  expenses: [],
  expenseLinks: [],
  teamMembers: [],
  activityLogs: [],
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

// ---------- Member Display Name & Permission Helpers ----------

export function getMemberDisplayName(member = state.member, user = state.user) {
  const fromMember = (member?.display_name || '').trim();
  if (fromMember) return fromMember;
  const fromMeta = (user?.user_metadata?.display_name || '').trim();
  if (fromMeta) return fromMeta;
  const email = member?.email || user?.email || '';
  return email ? email.split('@')[0] : '사용자';
}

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

export function canWriteAnything(member = state.member) {
  return isAdmin(member) || canWriteTab('income', member) || canWriteTab('expenses', member) || canWriteTab('settings', member);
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

// ---------- Undo Stack Persistence & Audit Log Helpers ----------

function undoStorageKey() {
  return `bkc_finance_undo_${state.user?.id || 'anon'}`;
}

export function hydrateUndoStack() {
  try {
    const raw = sessionStorage.getItem(undoStorageKey());
    if (!raw) {
      state.undoStack = [];
      return;
    }
    const parsed = JSON.parse(raw);
    state.undoStack = Array.isArray(parsed) ? parsed.slice(0, MAX_UNDO_STEPS) : [];
  } catch {
    state.undoStack = [];
  }
}

function persistUndoStack() {
  try {
    sessionStorage.setItem(undoStorageKey(), JSON.stringify(state.undoStack.slice(0, MAX_UNDO_STEPS)));
  } catch {
    // ignore quota errors
  }
}

function pushUndoEntry(entry) {
  state.undoStack = [entry, ...state.undoStack].slice(0, MAX_UNDO_STEPS);
  persistUndoStack();
}

export function getAvailableUndoList() {
  // Prefer local session stack; also fallback to user's own recent undoable DB logs if session stack is empty
  if (state.undoStack.length > 0) {
    return state.undoStack.slice(0, MAX_UNDO_STEPS);
  }
  const uid = state.user?.id;
  if (!uid) return [];
  return state.activityLogs
    .filter(l => l.actor_user_id === uid && !l.is_undone && l.action !== 'undo' && isLogUndoable(l))
    .slice(0, MAX_UNDO_STEPS)
    .map(l => ({
      logId: l.id,
      action: l.action,
      entity_type: l.entity_type,
      entity_id: l.entity_id,
      summary: l.summary,
      before_data: l.before_data,
      after_data: l.after_data,
      created_at: l.created_at,
    }));
}

export function isLogUndoable(log) {
  if (!log || log.is_undone || log.action === 'undo') return false;
  const supported = new Set([
    'income_batch',
    'income_item',
    'expense',
    'budget',
    'expense_category',
    'offering_type',
    'donor',
  ]);
  return supported.has(log.entity_type);
}

async function recordAuditAndUndo({ action, entity_type, entity_id = null, summary, before_data = null, after_data = null, undoable = true }) {
  const actorName = getMemberDisplayName();
  const actorEmail = state.member?.email || state.user?.email || '';
  const actorRole = state.member?.role === 'admin' ? 'admin' : 'member';
  const actorUid = state.user?.id || null;

  let logId = null;
  if (actorUid) {
    try {
      const { data, error } = await supabase
        .from('activity_logs')
        .insert({
          actor_user_id: actorUid,
          actor_email: actorEmail,
          actor_name: actorName,
          actor_role: actorRole,
          action,
          entity_type,
          entity_id: entity_id != null ? String(entity_id) : null,
          summary,
          before_data,
          after_data,
        })
        .select('id, created_at')
        .single();
      if (!error && data) {
        logId = data.id;
      }
    } catch (err) {
      console.error('Failed to write activity log:', err);
    }
  }

  if (undoable) {
    pushUndoEntry({
      logId,
      action,
      entity_type,
      entity_id: entity_id != null ? String(entity_id) : null,
      summary,
      before_data,
      after_data,
      created_at: new Date().toISOString(),
    });
  }
}

async function executeReverseOperation(entry) {
  const { action, entity_type, before_data, after_data } = entry;

  if (entity_type === 'income_batch') {
    if (action === 'create' && after_data?.id) {
      const { error } = await supabase.from('income_batches').delete().eq('id', after_data.id);
      if (error) throw error;
    } else if (action === 'update' && before_data?.id) {
      const { error } = await supabase
        .from('income_batches')
        .update({
          title: before_data.title,
          entry_date: before_data.entry_date,
          manual_amount: before_data.manual_amount,
          notes: before_data.notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', before_data.id);
      if (error) throw error;
    } else if (action === 'delete' && before_data?.batch) {
      const b = before_data.batch;
      const { data: restored, error } = await supabase
        .from('income_batches')
        .insert({
          title: b.title,
          entry_date: b.entry_date,
          manual_amount: b.manual_amount,
          notes: b.notes,
          created_by: b.created_by || state.user?.id || null,
        })
        .select()
        .single();
      if (error) throw error;
      if (before_data.items?.length) {
        const restoredItems = before_data.items.map(it => ({
          batch_id: restored.id,
          offering_type_id: it.offering_type_id,
          donor_id: it.donor_id,
          amount: it.amount,
          memo: it.memo,
          sort_order: it.sort_order || 0,
        }));
        const { error: itemErr } = await supabase.from('income_items').insert(restoredItems);
        if (itemErr) throw itemErr;
      }
    }
    return;
  }

  if (entity_type === 'income_item') {
    if (action === 'create' && after_data?.id) {
      const { error } = await supabase.from('income_items').delete().eq('id', after_data.id);
      if (error) throw error;
    } else if (action === 'update' && before_data?.id) {
      const { error } = await supabase
        .from('income_items')
        .update({
          offering_type_id: before_data.offering_type_id,
          donor_id: before_data.donor_id,
          amount: before_data.amount,
          memo: before_data.memo,
        })
        .eq('id', before_data.id);
      if (error) throw error;
    } else if (action === 'delete' && before_data) {
      const { error } = await supabase.from('income_items').insert({
        batch_id: before_data.batch_id,
        offering_type_id: before_data.offering_type_id,
        donor_id: before_data.donor_id,
        amount: before_data.amount,
        memo: before_data.memo,
        sort_order: before_data.sort_order || 0,
      });
      if (error) throw error;
    }
    return;
  }

  if (entity_type === 'expense') {
    if (action === 'create' && after_data?.id) {
      const { error } = await supabase.from('expenses').delete().eq('id', after_data.id);
      if (error) throw error;
    } else if (action === 'update' && before_data?.expense?.id) {
      const e = before_data.expense;
      const { error } = await supabase
        .from('expenses')
        .update({
          source: e.source,
          amount: e.amount,
          expense_date: e.expense_date,
          notes: e.notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', e.id);
      if (error) throw error;
      const { error: delErr } = await supabase.from('expense_category_links').delete().eq('expense_id', e.id);
      if (delErr) throw delErr;
      if (before_data.category_ids?.length) {
        const { error: insErr } = await supabase
          .from('expense_category_links')
          .insert(before_data.category_ids.map(cid => ({ expense_id: e.id, category_id: cid })));
        if (insErr) throw insErr;
      }
    } else if (action === 'delete' && before_data?.expense) {
      const e = before_data.expense;
      const { data: restored, error } = await supabase
        .from('expenses')
        .insert({
          source: e.source,
          amount: e.amount,
          expense_date: e.expense_date,
          notes: e.notes,
          created_by: e.created_by || state.user?.id || null,
        })
        .select()
        .single();
      if (error) throw error;
      if (before_data.category_ids?.length) {
        const { error: insErr } = await supabase
          .from('expense_category_links')
          .insert(before_data.category_ids.map(cid => ({ expense_id: restored.id, category_id: cid })));
        if (insErr) throw insErr;
      }
    }
    return;
  }

  if (entity_type === 'budget') {
    if (Array.isArray(before_data?.rows) && before_data.rows.length > 0) {
      const now = new Date().toISOString();
      const payload = before_data.rows.map(r => ({
        fiscal_year: Number(r.fiscal_year),
        category_id: Number(r.category_id),
        annual_budget: Number(r.annual_budget || 0),
        warning_threshold_pct: Number(r.warning_threshold_pct || 90),
        updated_at: now,
      }));
      const { error } = await supabase
        .from('budgets')
        .upsert(payload, { onConflict: 'fiscal_year,category_id' });
      if (error) throw error;
    }
    return;
  }

  if (entity_type === 'expense_category') {
    if (action === 'create' && after_data?.id) {
      const { error } = await supabase.from('expense_categories').delete().eq('id', after_data.id);
      if (error) throw error;
    } else if (action === 'create' && Array.isArray(after_data?.bulk_ids) && after_data.bulk_ids.length) {
      const { error } = await supabase.from('expense_categories').delete().in('id', after_data.bulk_ids);
      if (error) throw error;
    } else if (action === 'delete' && before_data) {
      const { error } = await supabase.from('expense_categories').insert({
        fiscal_year: Number(before_data.fiscal_year || state.selectedYear),
        code: before_data.code,
        name: before_data.name,
        color: before_data.color || '#6366f1',
        sort_order: before_data.sort_order || 0,
      });
      if (error) throw error;
    }
    return;
  }

  if (entity_type === 'offering_type') {
    if (action === 'create' && after_data?.id) {
      const { error } = await supabase.from('offering_types').delete().eq('id', after_data.id);
      if (error) throw error;
    } else if (action === 'create' && Array.isArray(after_data?.bulk_names) && after_data.bulk_names.length) {
      let q = supabase.from('offering_types').delete().in('name', after_data.bulk_names);
      if (after_data.fiscal_year) q = q.eq('fiscal_year', Number(after_data.fiscal_year));
      const { error } = await q;
      if (error) throw error;
    } else if (action === 'delete' && before_data) {
      const { error } = await supabase.from('offering_types').insert({
        fiscal_year: Number(before_data.fiscal_year || state.selectedYear),
        name: before_data.name,
        color: before_data.color || '#e11d48',
        payment_method: before_data.payment_method || 'deposit',
        sort_order: before_data.sort_order || 0,
      });
      if (error) throw error;
    }
    return;
  }

  if (entity_type === 'donor') {
    if (action === 'create' && after_data?.id) {
      const { error } = await supabase.from('donors').delete().eq('id', after_data.id);
      if (error) throw error;
    } else if (action === 'create' && Array.isArray(after_data?.bulk_names)) {
      let q = supabase.from('donors').delete().in('name', after_data.bulk_names);
      if (after_data.fiscal_year) {
        q = q.eq('fiscal_year', Number(after_data.fiscal_year));
      }
      const { error } = await q;
      if (error) throw error;
    } else if (action === 'delete' && before_data) {
      const { error } = await supabase.from('donors').insert({
        fiscal_year: Number(before_data.fiscal_year || state.selectedYear),
        name: before_data.name,
        note: before_data.note || null,
      });
      if (error) throw error;
    }
  }
}

export async function undoLastActions(steps = 1) {
  const list = getAvailableUndoList();
  if (list.length === 0) return [];
  const count = Math.min(Math.max(1, Number(steps)), Math.min(list.length, MAX_UNDO_STEPS));
  const undoneSummaries = [];

  for (let i = 0; i < count; i++) {
    const target = list[i];
    await executeReverseOperation(target);

    // Mark DB log as undone + record undo audit entry
    const actorName = getMemberDisplayName();
    if (target.logId) {
      await supabase
        .from('activity_logs')
        .update({
          is_undone: true,
          undone_at: new Date().toISOString(),
          undone_by_name: actorName,
        })
        .eq('id', target.logId);
    }

    await recordAuditAndUndo({
      action: 'undo',
      entity_type: target.entity_type,
      entity_id: target.entity_id,
      summary: `실행 취소: ${target.summary}`,
      undoable: false,
    });

    // Remove from local stack
    state.undoStack = state.undoStack.filter(u =>
      target.logId ? u.logId !== target.logId : u !== target
    );
    persistUndoStack();
    undoneSummaries.push(target.summary);
  }

  await loadAllData();
  return undoneSummaries;
}

export async function undoActivityLogById(logId) {
  const log = state.activityLogs.find(l => l.id === Number(logId));
  if (!log || !isLogUndoable(log)) {
    throw new Error('이 작업은 되돌릴 수 없거나 이미 취소되었습니다.');
  }

  const entry = {
    logId: log.id,
    action: log.action,
    entity_type: log.entity_type,
    entity_id: log.entity_id,
    summary: log.summary,
    before_data: log.before_data,
    after_data: log.after_data,
  };

  await executeReverseOperation(entry);

  const actorName = getMemberDisplayName();
  await supabase
    .from('activity_logs')
    .update({
      is_undone: true,
      undone_at: new Date().toISOString(),
      undone_by_name: actorName,
    })
    .eq('id', log.id);

  await recordAuditAndUndo({
    action: 'undo',
    entity_type: log.entity_type,
    entity_id: log.entity_id,
    summary: `실행 취소 (${log.actor_name}): ${log.summary}`,
    undoable: false,
  });

  state.undoStack = state.undoStack.filter(u => u.logId !== log.id);
  persistUndoStack();

  await loadAllData();
  return log.summary;
}

// ---------- Data Loader (Permission-Gated) ----------

export async function loadAllData() {
  const year = state.selectedYear;

  const [teamRes, wsRes] = await Promise.all([
    supabase.from('finance_members').select('*').order('role').order('created_at'),
    supabase.from('workspace_settings').select('*').eq('id', 1).maybeSingle(),
  ]);

  if (teamRes.error) throw teamRes.error;
  state.teamMembers = teamRes.data || [];

  const userId = state.user?.id;
  const userEmail = (state.user?.email || '').toLowerCase();
  const freshSelf = state.teamMembers.find(
    m => (userId && m.user_id === userId) || (userEmail && (m.email || '').toLowerCase() === userEmail)
  );

  if (!freshSelf) {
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
  const canLogs = isAdmin() || canSet || canWriteAnything();

  const [
    dashSummaryRes,
    offeringTypesRes,
    offeringTypeYearsRes,
    donorsRes,
    donorYearsRes,
    incomeBatchesRes,
    expenseCatsRes,
    expenseCatYearsRes,
    budgetsRes,
    expensesRes,
    logsRes,
  ] = await Promise.all([
    canDash
      ? supabase.rpc('get_dashboard_summary', { p_year: year })
      : Promise.resolve({ data: null, error: null }),
    (canInc || canSet)
      ? supabase.from('offering_types').select('*').eq('fiscal_year', year).order('sort_order').order('name')
      : Promise.resolve({ data: [], error: null }),
    (canInc || canSet)
      ? supabase.from('offering_types').select('fiscal_year')
      : Promise.resolve({ data: [], error: null }),
    (canInc || canSet)
      ? supabase.from('donors').select('*').eq('fiscal_year', year).order('name')
      : Promise.resolve({ data: [], error: null }),
    (canInc || canSet)
      ? supabase.from('donors').select('fiscal_year')
      : Promise.resolve({ data: [], error: null }),
    canInc
      ? supabase.from('income_batches').select('*').eq('fiscal_year', year).order('entry_date', { ascending: false }).order('id', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    (canDash || canExp || canSet)
      ? supabase.from('expense_categories').select('*').eq('fiscal_year', year).order('code').order('name')
      : Promise.resolve({ data: [], error: null }),
    (canDash || canExp || canSet)
      ? supabase.from('expense_categories').select('fiscal_year')
      : Promise.resolve({ data: [], error: null }),
    (canDash || canExp || canSet)
      ? supabase.from('budgets').select('*').eq('fiscal_year', year)
      : Promise.resolve({ data: [], error: null }),
    canExp
      ? supabase.from('expenses').select('*').eq('fiscal_year', year).order('expense_date', { ascending: false }).order('id', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    canLogs
      ? supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const errors = [
    dashSummaryRes.error, offeringTypesRes.error, offeringTypeYearsRes.error,
    donorsRes.error, donorYearsRes.error, incomeBatchesRes.error,
    expenseCatsRes.error, expenseCatYearsRes.error,
    budgetsRes.error, expensesRes.error, logsRes.error,
  ].filter(Boolean);

  if (errors.length) {
    console.error('loadAllData errors:', errors);
    throw errors[0];
  }

  const tallyYears = (rows) => {
    const map = {};
    for (const row of (rows || [])) {
      const y = Number(row.fiscal_year);
      if (y) map[y] = (map[y] || 0) + 1;
    }
    return map;
  };

  state.dashboardSummary = dashSummaryRes.data || null;
  state.offeringTypes = offeringTypesRes.data || [];
  state.offeringTypeCountsByYear = tallyYears(offeringTypeYearsRes.data);
  state.donors = donorsRes.data || [];
  state.donorCountsByYear = tallyYears(donorYearsRes.data);
  state.incomeBatches = incomeBatchesRes.data || [];
  state.expenseCategories = expenseCatsRes.data || [];
  state.expenseCategoryCountsByYear = tallyYears(expenseCatYearsRes.data);
  state.budgets = budgetsRes.data || [];
  state.expenses = expensesRes.data || [];
  state.activityLogs = logsRes.data || [];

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

// ---------- CRUD Mutations (with Audit Logging & 10-Step Undo Snapshots) ----------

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

  await recordAuditAndUndo({
    action: 'create',
    entity_type: 'income_batch',
    entity_id: data.id,
    summary: `수입 시트 생성: "${data.title}" (${data.entry_date}${data.manual_amount ? `, ${formatGBPShort(data.manual_amount)}` : ''})`,
    after_data: data,
  });

  await loadAllData();
  return data;
}

export async function updateIncomeBatch(id, patch) {
  const prev = state.incomeBatches.find(b => b.id === id);
  const { error } = await supabase
    .from('income_batches')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'update',
    entity_type: 'income_batch',
    entity_id: id,
    summary: `수입 시트 수정: "${prev?.title || id}" → "${patch.title || prev?.title}" (${patch.entry_date || prev?.entry_date})`,
    before_data: prev || null,
    after_data: { ...(prev || {}), ...patch },
  });

  await loadAllData();
}

export async function deleteIncomeBatch(id) {
  const prev = state.incomeBatches.find(b => b.id === id);
  const prevItems = getItemsForBatch(id);
  const { error } = await supabase.from('income_batches').delete().eq('id', id);
  if (error) throw error;
  if (state.selectedBatchId === id) state.selectedBatchId = null;

  await recordAuditAndUndo({
    action: 'delete',
    entity_type: 'income_batch',
    entity_id: id,
    summary: `수입 시트 삭제: "${prev?.title || id}" (${prev?.entry_date || ''}, ${formatGBPShort(prev?.total_amount || 0)}, ${prevItems.length}건)`,
    before_data: { batch: prev, items: prevItems },
  });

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

  const batch = state.incomeBatches.find(b => b.id === batch_id);
  const ot = state.offeringTypes.find(t => t.id === offering_type_id);
  const dn = state.donors.find(d => d.id === donor_id);

  await recordAuditAndUndo({
    action: 'create',
    entity_type: 'income_item',
    entity_id: data.id,
    summary: `헌금 추가 (${batch?.title || ''}): ${ot?.name || '헌금'} · ${dn?.name || '-'} · ${formatGBPShort(amount)}`,
    after_data: data,
  });

  await loadAllData();
  return data;
}

export async function updateIncomeItem(id, patch) {
  const prev = state.incomeItems.find(i => i.id === id);
  const { error } = await supabase
    .from('income_items')
    .update(patch)
    .eq('id', id);
  if (error) throw error;

  const batch = state.incomeBatches.find(b => b.id === prev?.batch_id);
  const ot = state.offeringTypes.find(t => t.id === (patch.offering_type_id ?? prev?.offering_type_id));
  const dn = state.donors.find(d => d.id === (patch.donor_id ?? prev?.donor_id));

  await recordAuditAndUndo({
    action: 'update',
    entity_type: 'income_item',
    entity_id: id,
    summary: `헌금 수정 (${batch?.title || ''}): ${ot?.name || ''} · ${dn?.name || ''} (${formatGBPShort(prev?.amount || 0)} → ${formatGBPShort(patch.amount ?? prev?.amount ?? 0)})`,
    before_data: prev || null,
    after_data: { ...(prev || {}), ...patch },
  });

  await loadAllData();
}

export async function deleteIncomeItem(id) {
  const prev = state.incomeItems.find(i => i.id === id);
  const { error } = await supabase.from('income_items').delete().eq('id', id);
  if (error) throw error;

  const batch = state.incomeBatches.find(b => b.id === prev?.batch_id);
  const ot = state.offeringTypes.find(t => t.id === prev?.offering_type_id);
  const dn = state.donors.find(d => d.id === prev?.donor_id);

  await recordAuditAndUndo({
    action: 'delete',
    entity_type: 'income_item',
    entity_id: id,
    summary: `헌금 삭제 (${batch?.title || ''}): ${ot?.name || ''} · ${dn?.name || ''} · ${formatGBPShort(prev?.amount || 0)}`,
    before_data: prev || null,
  });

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

  const catLabels = (category_ids || [])
    .map(cid => state.expenseCategories.find(c => c.id === Number(cid)))
    .filter(Boolean)
    .map(c => tagLabel(c))
    .join(', ');

  await recordAuditAndUndo({
    action: 'create',
    entity_type: 'expense',
    entity_id: data.id,
    summary: `지출 추가: "${data.source}" · ${formatGBPShort(amount)} (${expense_date}${catLabels ? ` · ${catLabels}` : ''})`,
    after_data: { ...data, category_ids: category_ids || [] },
  });

  await loadAllData();
  return data;
}

export async function updateExpense(id, { source, amount, expense_date, category_ids, notes }) {
  const prev = state.expenses.find(e => e.id === id);
  const prevCatIds = state.expenseLinks.filter(l => l.expense_id === id).map(l => l.category_id);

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

  await recordAuditAndUndo({
    action: 'update',
    entity_type: 'expense',
    entity_id: id,
    summary: `지출 수정: "${prev?.source || source}" (${formatGBPShort(prev?.amount || 0)} → ${formatGBPShort(amount)}, ${expense_date})`,
    before_data: { expense: prev, category_ids: prevCatIds },
    after_data: { source, amount, expense_date, category_ids: category_ids || [], notes },
  });

  await loadAllData();
}

export async function deleteExpense(id) {
  const prev = state.expenses.find(e => e.id === id);
  const prevCatIds = state.expenseLinks.filter(l => l.expense_id === id).map(l => l.category_id);
  const { error } = await supabase.from('expenses').delete().eq('id', id);
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'delete',
    entity_type: 'expense',
    entity_id: id,
    summary: `지출 삭제: "${prev?.source || id}" · ${formatGBPShort(prev?.amount || 0)} (${prev?.expense_date || ''})`,
    before_data: { expense: prev, category_ids: prevCatIds },
  });

  await loadAllData();
}

export async function upsertBudgetsBatch(rows) {
  if (!rows || rows.length === 0) return;

  const prevByCat = new Map(state.budgets.map(b => [b.category_id, b]));
  const catMap = new Map(state.expenseCategories.map(c => [c.id, c]));
  const changedDescriptions = [];
  const beforeSnapshot = [];

  for (const r of rows) {
    const cid = Number(r.category_id);
    const prev = prevByCat.get(cid);
    const prevAmt = Number(prev?.annual_budget || 0);
    const prevThresh = Number(prev?.warning_threshold_pct || 90);
    const nextAmt = Number(r.annual_budget || 0);
    const nextThresh = Number(r.warning_threshold_pct ?? 90);

    beforeSnapshot.push({
      fiscal_year: Number(r.fiscal_year),
      category_id: cid,
      annual_budget: prevAmt,
      warning_threshold_pct: prevThresh,
    });

    if (prevAmt !== nextAmt || prevThresh !== nextThresh) {
      const cat = catMap.get(cid);
      changedDescriptions.push(`${cat ? tagLabel(cat) : cid}: ${formatGBPShort(prevAmt)} → ${formatGBPShort(nextAmt)}`);
    }
  }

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

  if (changedDescriptions.length > 0) {
    await recordAuditAndUndo({
      action: 'update',
      entity_type: 'budget',
      entity_id: String(rows[0].fiscal_year),
      summary: `${rows[0].fiscal_year}년 예산 수정 (${changedDescriptions.slice(0, 3).join(', ')}${changedDescriptions.length > 3 ? ` 외 ${changedDescriptions.length - 3}건` : ''})`,
      before_data: { rows: beforeSnapshot },
      after_data: { rows: payload },
    });
  }

  await loadAllData();
}

export async function createExpenseCategory({ code, name, color, fiscal_year = state.selectedYear }) {
  const yr = Number(fiscal_year || state.selectedYear);
  const { data, error } = await supabase
    .from('expense_categories')
    .insert({
      fiscal_year: yr,
      code: code.trim(),
      name: name.trim(),
      color: color || '#6366f1',
    })
    .select()
    .single();
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'create',
    entity_type: 'expense_category',
    entity_id: data.id,
    summary: `${yr}년 지출 코드 추가: ${data.code}_${data.name}`,
    after_data: data,
  });

  await loadAllData();
  return data;
}

export async function copyExpenseCategoriesFromYear(sourceYear, targetYear = state.selectedYear) {
  const src = Number(sourceYear);
  const dst = Number(targetYear);
  if (!src || !dst || src === dst) return { copiedCount: 0, totalSource: 0 };

  const { data: srcCats, error: srcErr } = await supabase
    .from('expense_categories')
    .select('code, name, color, sort_order, is_active')
    .eq('fiscal_year', src)
    .eq('is_active', true)
    .order('code')
    .order('name');
  if (srcErr) throw srcErr;

  const sourceList = srcCats || [];
  if (sourceList.length === 0) return { copiedCount: 0, totalSource: 0 };

  const { data: dstCats, error: dstErr } = await supabase
    .from('expense_categories')
    .select('code, name')
    .eq('fiscal_year', dst);
  if (dstErr) throw dstErr;

  const existingKeys = new Set((dstCats || []).map(c => `${c.code}__${c.name}`));
  const toInsert = sourceList
    .filter(c => !existingKeys.has(`${c.code}__${c.name}`))
    .map(c => ({
      fiscal_year: dst,
      code: c.code,
      name: c.name,
      color: c.color || '#6366f1',
      sort_order: Number(c.sort_order || 0),
      is_active: true,
    }));

  if (toInsert.length > 0) {
    const { data: inserted, error: insErr } = await supabase
      .from('expense_categories')
      .upsert(toInsert, { onConflict: 'fiscal_year,code,name', ignoreDuplicates: true })
      .select('id');
    if (insErr) throw insErr;

    await recordAuditAndUndo({
      action: 'create',
      entity_type: 'expense_category',
      summary: `${src}년 → ${dst}년 지출 코드 항목 복사 (${toInsert.length}개 추가)`,
      after_data: { fiscal_year: dst, bulk_ids: (inserted || []).map(r => r.id) },
    });
  }

  await loadAllData();
  return { copiedCount: toInsert.length, totalSource: sourceList.length };
}

export async function deleteExpenseCategory(id) {
  const prev = state.expenseCategories.find(c => c.id === id);
  const { error } = await supabase.from('expense_categories').delete().eq('id', id);
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'delete',
    entity_type: 'expense_category',
    entity_id: id,
    summary: `${prev?.fiscal_year || state.selectedYear}년 지출 코드 삭제: ${prev ? tagLabel(prev) : id}`,
    before_data: prev || null,
  });

  await loadAllData();
}

export async function createOfferingType({ name, color, payment_method, fiscal_year = state.selectedYear }) {
  const yr = Number(fiscal_year || state.selectedYear);
  const trimmed = name.trim();
  const low = trimmed.toLowerCase();
  const inferred = payment_method
    || ((low.includes('카드') || low.includes('card'))
      ? 'card'
      : (low.includes('현금') || low.includes('cash'))
        ? 'cash'
        : 'deposit');
  const maxOrder = state.offeringTypes.reduce((m, o) => Math.max(m, Number(o.sort_order || 0)), 0);
  const { data, error } = await supabase
    .from('offering_types')
    .insert({
      fiscal_year: yr,
      name: trimmed,
      color: color || '#e11d48',
      payment_method: inferred,
      sort_order: maxOrder + 1,
    })
    .select()
    .single();
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'create',
    entity_type: 'offering_type',
    entity_id: data.id,
    summary: `${yr}년 헌금 종류 추가: ${data.name}`,
    after_data: data,
  });

  await loadAllData();
  return data;
}

export async function copyOfferingTypesFromYear(sourceYear, targetYear = state.selectedYear) {
  const src = Number(sourceYear);
  const dst = Number(targetYear);
  if (!src || !dst || src === dst) return { copiedCount: 0, totalSource: 0 };

  const { data: srcTypes, error: srcErr } = await supabase
    .from('offering_types')
    .select('name, color, sort_order, payment_method, is_active')
    .eq('fiscal_year', src)
    .eq('is_active', true)
    .order('sort_order')
    .order('name');
  if (srcErr) throw srcErr;

  const sourceList = srcTypes || [];
  if (sourceList.length === 0) return { copiedCount: 0, totalSource: 0 };

  const { data: dstTypes, error: dstErr } = await supabase
    .from('offering_types')
    .select('name')
    .eq('fiscal_year', dst);
  if (dstErr) throw dstErr;

  const existingNames = new Set((dstTypes || []).map(o => o.name));
  const toInsert = sourceList
    .filter(o => !existingNames.has(o.name))
    .map(o => ({
      fiscal_year: dst,
      name: o.name,
      color: o.color || '#e11d48',
      sort_order: Number(o.sort_order || 0),
      payment_method: o.payment_method || 'deposit',
      is_active: true,
    }));

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase
      .from('offering_types')
      .upsert(toInsert, { onConflict: 'fiscal_year,name', ignoreDuplicates: true });
    if (insErr) throw insErr;

    await recordAuditAndUndo({
      action: 'create',
      entity_type: 'offering_type',
      summary: `${src}년 → ${dst}년 헌금 종류 복사 (${toInsert.length}종 추가)`,
      after_data: { fiscal_year: dst, bulk_names: toInsert.map(r => r.name) },
    });
  }

  await loadAllData();
  return { copiedCount: toInsert.length, totalSource: sourceList.length };
}

export async function deleteOfferingType(id) {
  const prev = state.offeringTypes.find(o => o.id === id);
  const { error } = await supabase.from('offering_types').delete().eq('id', id);
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'delete',
    entity_type: 'offering_type',
    entity_id: id,
    summary: `${prev?.fiscal_year || state.selectedYear}년 헌금 종류 삭제: ${prev?.name || id}`,
    before_data: prev || null,
  });

  await loadAllData();
}

export async function createDonor({ name, note = '', fiscal_year = state.selectedYear }) {
  const yr = Number(fiscal_year || state.selectedYear);
  const { data, error } = await supabase
    .from('donors')
    .insert({ fiscal_year: yr, name: name.trim(), note: note.trim() || null })
    .select()
    .single();
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'create',
    entity_type: 'donor',
    entity_id: data.id,
    summary: `${yr}년 헌금자 추가: ${data.name}`,
    after_data: data,
  });

  await loadAllData();
  return data;
}

export async function bulkCreateDonors(names, fiscal_year = state.selectedYear) {
  const yr = Number(fiscal_year || state.selectedYear);
  const existingSet = new Set(state.donors.map(d => d.name));
  const cleaned = [...new Set(names.map(n => n.trim()).filter(Boolean))];
  const newlyAdded = cleaned.filter(n => !existingSet.has(n));
  if (!cleaned.length) return 0;

  const rows = cleaned.map(name => ({ fiscal_year: yr, name }));
  const { error } = await supabase
    .from('donors')
    .upsert(rows, { onConflict: 'fiscal_year,name', ignoreDuplicates: true });
  if (error) throw error;

  if (newlyAdded.length > 0) {
    await recordAuditAndUndo({
      action: 'create',
      entity_type: 'donor',
      summary: `${yr}년 헌금자 일괄 추가 (${newlyAdded.length}명): ${newlyAdded.slice(0, 4).join(', ')}${newlyAdded.length > 4 ? ' 외' : ''}`,
      after_data: { fiscal_year: yr, bulk_names: newlyAdded },
    });
  }

  await loadAllData();
  return newlyAdded.length;
}

export async function copyDonorsFromYear(sourceYear, targetYear = state.selectedYear) {
  const src = Number(sourceYear);
  const dst = Number(targetYear);
  if (!src || !dst || src === dst) return { copiedCount: 0, totalSource: 0 };

  const { data: srcDonors, error: srcErr } = await supabase
    .from('donors')
    .select('name, note, is_active')
    .eq('fiscal_year', src)
    .eq('is_active', true)
    .order('name');
  if (srcErr) throw srcErr;

  const sourceList = srcDonors || [];
  if (sourceList.length === 0) return { copiedCount: 0, totalSource: 0 };

  const { data: dstDonors, error: dstErr } = await supabase
    .from('donors')
    .select('name')
    .eq('fiscal_year', dst);
  if (dstErr) throw dstErr;

  const existingSet = new Set((dstDonors || []).map(d => d.name));
  const toInsert = sourceList
    .filter(d => !existingSet.has(d.name))
    .map(d => ({
      fiscal_year: dst,
      name: d.name,
      note: d.note || null,
      is_active: true,
    }));

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase
      .from('donors')
      .upsert(toInsert, { onConflict: 'fiscal_year,name', ignoreDuplicates: true });
    if (insErr) throw insErr;

    await recordAuditAndUndo({
      action: 'create',
      entity_type: 'donor',
      summary: `${src}년 → ${dst}년 헌금자 명단 복사 (${toInsert.length}명 추가)`,
      after_data: { fiscal_year: dst, bulk_names: toInsert.map(r => r.name) },
    });
  }

  await loadAllData();
  return { copiedCount: toInsert.length, totalSource: sourceList.length };
}

export async function deleteDonor(id) {
  const prev = state.donors.find(d => d.id === id);
  const { error } = await supabase.from('donors').delete().eq('id', id);
  if (error) throw error;

  await recordAuditAndUndo({
    action: 'delete',
    entity_type: 'donor',
    entity_id: id,
    summary: `${prev?.fiscal_year || state.selectedYear}년 헌금자 삭제: ${prev?.name || id}`,
    before_data: prev || null,
  });

  await loadAllData();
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
  display_name,
  role,
  perm_dashboard,
  perm_income,
  perm_expenses,
  perm_settings,
}) {
  const isAdm = role === 'admin';
  const patch = {
    role,
    perm_dashboard: isAdm ? 'read' : perm_dashboard,
    perm_income: isAdm ? 'write' : perm_income,
    perm_expenses: isAdm ? 'write' : perm_expenses,
    perm_settings: isAdm ? 'write' : perm_settings,
  };
  if (display_name !== undefined) {
    patch.display_name = display_name.trim() || null;
  }
  const { error } = await supabase
    .from('finance_members')
    .update(patch)
    .eq('id', id);
  if (error) throw error;
  await loadAllData();
}

export async function updateMemberDisplayName(id, displayName) {
  const { error } = await supabase
    .from('finance_members')
    .update({ display_name: displayName.trim() || null })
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

export function validateBackupJson(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('올바른 JSON 백업 파일 형식이 아닙니다.');
  }
  const hasKnownArrays =
    Array.isArray(raw.offeringTypes) ||
    Array.isArray(raw.donors) ||
    Array.isArray(raw.expenseCategories) ||
    Array.isArray(raw.budgets) ||
    Array.isArray(raw.incomeBatches) ||
    Array.isArray(raw.expenses);

  if (!hasKnownArrays) {
    throw new Error('BKC Finance 백업 데이터가 포함되어 있지 않습니다.');
  }

  const fiscalYear = Number(raw.fiscalYear) || state.selectedYear;
  return {
    exportedAt: raw.exportedAt || null,
    fiscalYear,
    offeringTypes: Array.isArray(raw.offeringTypes) ? raw.offeringTypes : [],
    donors: Array.isArray(raw.donors) ? raw.donors : [],
    expenseCategories: Array.isArray(raw.expenseCategories) ? raw.expenseCategories : [],
    budgets: Array.isArray(raw.budgets) ? raw.budgets : [],
    incomeBatches: Array.isArray(raw.incomeBatches) ? raw.incomeBatches : [],
    incomeItems: Array.isArray(raw.incomeItems) ? raw.incomeItems : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    expenseLinks: Array.isArray(raw.expenseLinks) ? raw.expenseLinks : [],
  };
}

/**
 * Restores a validated BKC Finance JSON backup into Supabase Cloud.
 * mode: 'merge' (adds missing items, skips exact duplicates) | 'replace_year' (replaces data for backup.fiscalYear)
 */
export async function restoreFromJsonBackup(rawBackup, { mode = 'merge' } = {}) {
  const backup = validateBackupJson(rawBackup);
  const year = backup.fiscalYear;
  const stats = {
    offeringTypes: 0,
    donors: 0,
    expenseCategories: 0,
    budgets: 0,
    incomeBatches: 0,
    incomeItems: 0,
    expenses: 0,
    skippedDuplicates: 0,
  };

  // 1. Upsert offering_types for target fiscal year & build oldId -> newId map
  if (backup.offeringTypes.length > 0) {
    const otRows = backup.offeringTypes
      .filter(o => o && o.name)
      .map(o => ({
        fiscal_year: Number(o.fiscal_year || year),
        name: String(o.name).trim(),
        color: o.color || '#e11d48',
        sort_order: Number(o.sort_order || 0),
        payment_method: ['deposit', 'cash', 'card'].includes(o.payment_method)
          ? o.payment_method
          : getOfferingPaymentMethod(o),
        is_active: o.is_active !== false,
      }));
    if (otRows.length) {
      const { error } = await supabase
        .from('offering_types')
        .upsert(otRows, { onConflict: 'fiscal_year,name' });
      if (error) throw error;
      stats.offeringTypes = otRows.length;
    }
  }
  const { data: liveOTs, error: otFetchErr } = await supabase
    .from('offering_types')
    .select('*')
    .eq('fiscal_year', year);
  if (otFetchErr) throw otFetchErr;
  const liveOTByName = new Map((liveOTs || []).map(o => [o.name, o.id]));
  const otIdMap = new Map();
  for (const oldOT of backup.offeringTypes) {
    if (oldOT?.id != null && liveOTByName.has(oldOT.name)) {
      otIdMap.set(Number(oldOT.id), liveOTByName.get(oldOT.name));
    }
  }

  // 2. Upsert donors for target fiscal year & build oldId -> newId map
  if (backup.donors.length > 0) {
    const donorRows = backup.donors
      .filter(d => d && d.name)
      .map(d => ({
        fiscal_year: Number(d.fiscal_year || year),
        name: String(d.name).trim(),
        note: d.note || null,
        is_active: d.is_active !== false,
      }));
    if (donorRows.length) {
      const { error } = await supabase
        .from('donors')
        .upsert(donorRows, { onConflict: 'fiscal_year,name' });
      if (error) throw error;
      stats.donors = donorRows.length;
    }
  }
  const { data: liveDonors, error: dnFetchErr } = await supabase
    .from('donors')
    .select('*')
    .eq('fiscal_year', year);
  if (dnFetchErr) throw dnFetchErr;
  const liveDonorByName = new Map((liveDonors || []).map(d => [d.name, d.id]));
  const donorIdMap = new Map();
  for (const oldD of backup.donors) {
    if (oldD?.id != null && liveDonorByName.has(oldD.name)) {
      donorIdMap.set(Number(oldD.id), liveDonorByName.get(oldD.name));
    }
  }

  // 3. Upsert expense_categories for target fiscal year & build oldId -> newId map
  if (backup.expenseCategories.length > 0) {
    const catRows = backup.expenseCategories
      .filter(c => c && c.code && c.name)
      .map(c => ({
        fiscal_year: Number(c.fiscal_year || year),
        code: String(c.code).trim(),
        name: String(c.name).trim(),
        color: c.color || '#6366f1',
        sort_order: Number(c.sort_order || 0),
        is_active: c.is_active !== false,
      }));
    if (catRows.length) {
      const { error } = await supabase
        .from('expense_categories')
        .upsert(catRows, { onConflict: 'fiscal_year,code,name' });
      if (error) throw error;
      stats.expenseCategories = catRows.length;
    }
  }
  const { data: liveCats, error: catFetchErr } = await supabase
    .from('expense_categories')
    .select('*')
    .eq('fiscal_year', year);
  if (catFetchErr) throw catFetchErr;
  const liveCatByKey = new Map((liveCats || []).map(c => [`${c.code}__${c.name}`, c.id]));
  const catIdMap = new Map();
  for (const oldC of backup.expenseCategories) {
    const key = `${oldC?.code}__${oldC?.name}`;
    if (oldC?.id != null && liveCatByKey.has(key)) {
      catIdMap.set(Number(oldC.id), liveCatByKey.get(key));
    }
  }

  // 4. If replace_year mode, clear existing year records first (cascades child items & links)
  if (mode === 'replace_year') {
    const [delInc, delExp, delBud] = await Promise.all([
      supabase.from('income_batches').delete().eq('fiscal_year', year),
      supabase.from('expenses').delete().eq('fiscal_year', year),
      supabase.from('budgets').delete().eq('fiscal_year', year),
    ]);
    if (delInc.error) throw delInc.error;
    if (delExp.error) throw delExp.error;
    if (delBud.error) throw delBud.error;
  }

  // 5. Restore budgets (remapped to live category IDs)
  if (backup.budgets.length > 0) {
    const now = new Date().toISOString();
    const budgetRows = backup.budgets
      .map(b => {
        const mappedCatId = catIdMap.get(Number(b.category_id));
        if (!mappedCatId) return null;
        return {
          fiscal_year: Number(b.fiscal_year || year),
          category_id: mappedCatId,
          annual_budget: Number(b.annual_budget || 0),
          warning_threshold_pct: Number(b.warning_threshold_pct || 90),
          notes: b.notes || null,
          updated_at: now,
        };
      })
      .filter(Boolean);

    if (budgetRows.length) {
      const { error } = await supabase
        .from('budgets')
        .upsert(budgetRows, { onConflict: 'fiscal_year,category_id' });
      if (error) throw error;
      stats.budgets = budgetRows.length;
    }
  }

  // 6. Restore income_batches & income_items
  let existingBatchKeys = new Set();
  if (mode === 'merge') {
    const { data: exBatches } = await supabase
      .from('income_batches')
      .select('title, entry_date')
      .eq('fiscal_year', year);
    existingBatchKeys = new Set((exBatches || []).map(b => `${b.entry_date}__${b.title}`));
  }

  const itemsByOldBatch = new Map();
  for (const it of backup.incomeItems) {
    const bid = Number(it.batch_id);
    if (!itemsByOldBatch.has(bid)) itemsByOldBatch.set(bid, []);
    itemsByOldBatch.get(bid).push(it);
  }

  for (const oldBatch of backup.incomeBatches) {
    if (!oldBatch?.title || !oldBatch?.entry_date) continue;
    const dupKey = `${oldBatch.entry_date}__${oldBatch.title}`;
    if (mode === 'merge' && existingBatchKeys.has(dupKey)) {
      stats.skippedDuplicates++;
      continue;
    }

    const { data: insertedBatch, error: bErr } = await supabase
      .from('income_batches')
      .insert({
        title: String(oldBatch.title).trim(),
        entry_date: oldBatch.entry_date,
        manual_amount: oldBatch.manual_amount != null ? Number(oldBatch.manual_amount) : null,
        notes: oldBatch.notes || null,
        created_by: state.user?.id || null,
      })
      .select('id')
      .single();
    if (bErr) throw bErr;
    stats.incomeBatches++;

    const childItems = itemsByOldBatch.get(Number(oldBatch.id)) || [];
    if (childItems.length > 0) {
      const mappedItems = childItems.map((it, idx) => ({
        batch_id: insertedBatch.id,
        offering_type_id: otIdMap.get(Number(it.offering_type_id)) || null,
        donor_id: donorIdMap.get(Number(it.donor_id)) || null,
        amount: Number(it.amount || 0),
        memo: it.memo || null,
        sort_order: Number(it.sort_order ?? idx),
      }));
      const { error: iErr } = await supabase.from('income_items').insert(mappedItems);
      if (iErr) throw iErr;
      stats.incomeItems += mappedItems.length;
    }
  }

  // 7. Restore expenses & expense_category_links
  let existingExpenseKeys = new Set();
  if (mode === 'merge') {
    const { data: exExpenses } = await supabase
      .from('expenses')
      .select('source, expense_date, amount')
      .eq('fiscal_year', year);
    existingExpenseKeys = new Set(
      (exExpenses || []).map(e => `${e.expense_date}__${e.source}__${Number(e.amount).toFixed(2)}`)
    );
  }

  const linksByOldExpense = new Map();
  for (const lk of backup.expenseLinks) {
    const eid = Number(lk.expense_id);
    if (!linksByOldExpense.has(eid)) linksByOldExpense.set(eid, []);
    linksByOldExpense.get(eid).push(lk);
  }

  for (const oldExp of backup.expenses) {
    if (!oldExp?.source || !oldExp?.expense_date) continue;
    const dupKey = `${oldExp.expense_date}__${oldExp.source}__${Number(oldExp.amount || 0).toFixed(2)}`;
    if (mode === 'merge' && existingExpenseKeys.has(dupKey)) {
      stats.skippedDuplicates++;
      continue;
    }

    const { data: insertedExp, error: eErr } = await supabase
      .from('expenses')
      .insert({
        source: String(oldExp.source).trim(),
        amount: Number(oldExp.amount || 0),
        expense_date: oldExp.expense_date,
        notes: oldExp.notes || null,
        created_by: state.user?.id || null,
      })
      .select('id')
      .single();
    if (eErr) throw eErr;
    stats.expenses++;

    const childLinks = linksByOldExpense.get(Number(oldExp.id)) || [];
    const mappedLinks = childLinks
      .map(lk => {
        const mappedCatId = catIdMap.get(Number(lk.category_id));
        if (!mappedCatId) return null;
        return {
          expense_id: insertedExp.id,
          category_id: mappedCatId,
          allocated_amount: lk.allocated_amount != null ? Number(lk.allocated_amount) : null,
        };
      })
      .filter(Boolean);

    if (mappedLinks.length > 0) {
      const { error: lkErr } = await supabase.from('expense_category_links').insert(mappedLinks);
      if (lkErr) throw lkErr;
    }
  }

  // 8. Record audit log & reload selected fiscal year
  const modeLabel = mode === 'replace_year' ? '연도 덮어쓰기' : '병합';
  await recordAuditAndUndo({
    action: 'update',
    entity_type: 'backup_restore',
    entity_id: String(year),
    summary: `JSON 백업 복원 (${year}년 · ${modeLabel}): 수입 ${stats.incomeBatches}건(세부 ${stats.incomeItems}건), 지출 ${stats.expenses}건, 예산 ${stats.budgets}건`,
    undoable: false,
  });

  state.selectedYear = year;
  state.selectedBatchId = null;
  await loadAllData();
  return { year, stats };
}
