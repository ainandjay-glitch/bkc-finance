import { supabase, claimMembership, subscribeRealtime, unsubscribeRealtime } from './supabaseClient.js';
import {
  state,
  loadAllData,
  subscribeState,
  notifyState,
  getBudgetSummary,
  canReadTab,
  isAdmin,
  ensureValidActiveTab,
  getPermissionSummaryLabel,
} from './state.js';
import { AVAILABLE_YEARS } from './config.js';
import { escapeHtml, showToast } from './utils.js';
import { exportFullExcel } from './exportExcel.js';
import { renderAuthView } from './views/auth.js';
import { renderDashboardView, destroyDashboardCharts } from './views/dashboard.js';
import { renderIncomeView } from './views/income.js';
import { renderExpensesView } from './views/expenses.js';
import { renderSettingsView } from './views/settings.js';

const appRoot = document.getElementById('app');
let realtimeDebounce = null;
let unauthorizedEmail = null;

function scheduleRealtimeRefresh() {
  if (realtimeDebounce) clearTimeout(realtimeDebounce);
  realtimeDebounce = setTimeout(async () => {
    if (!state.authorized) return;
    try {
      await loadAllData();
    } catch (err) {
      console.error('Realtime refresh error:', err);
    }
  }, 260);
}

async function handleSession(displayName = null) {
  const { data: { session } } = await supabase.auth.getSession();

  if (!session?.user) {
    unsubscribeRealtime();
    state.user = null;
    state.member = null;
    state.authorized = false;
    state.loading = false;
    unauthorizedEmail = null;
    renderApp();
    return;
  }

  state.user = session.user;
  const { member, error } = await claimMembership(displayName);

  if (error || !member) {
    unsubscribeRealtime();
    state.member = null;
    state.authorized = false;
    state.loading = false;
    unauthorizedEmail = session.user.email || 'Unknown user';
    renderApp();
    return;
  }

  state.member = member;
  state.authorized = true;
  unauthorizedEmail = null;
  ensureValidActiveTab();

  try {
    await loadAllData();
  } catch (err) {
    showToast(`데이터 로딩 오류: ${err.message}`, 'error');
    state.loading = false;
    renderApp();
  }

  subscribeRealtime(
    () => scheduleRealtimeRefresh(),
    (status) => {
      state.syncStatus = status;
      updateSyncBadge();
    }
  );
}

function updateSyncBadge() {
  const dot = document.getElementById('sync-dot');
  const txt = document.getElementById('sync-text');
  if (!dot || !txt) return;
  if (state.syncStatus === 'SUBSCRIBED') {
    dot.className = 'sync-dot live';
    txt.textContent = '실시간 동기화';
  } else if (state.syncStatus === 'CHANNEL_ERROR' || state.syncStatus === 'TIMED_OUT') {
    dot.className = 'sync-dot error';
    txt.textContent = '재연결 중...';
  } else {
    dot.className = 'sync-dot connecting';
    txt.textContent = '연결 중...';
  }
}

function renderApp() {
  if (!state.authorized) {
    destroyDashboardCharts();
    renderAuthView(appRoot, {
      unauthorizedEmail,
      onAuthSuccess: (name) => handleSession(name),
    });
    return;
  }

  ensureValidActiveTab();

  const budgetAlertsCount = (canReadTab('dashboard') || canReadTab('settings'))
    ? getBudgetSummary().alerts.length
    : 0;

  const allTabs = [
    { id: 'dashboard', label: 'Main', ko: '대시보드', icon: '📊' },
    { id: 'income', label: 'Income', ko: '수입·헌금', icon: '💚' },
    { id: 'expenses', label: 'Expenses', ko: '지출', icon: '🧾' },
    { id: 'settings', label: 'Budgets & Lists', ko: '예산·설정', icon: '⚙️', badge: budgetAlertsCount },
  ];

  // Show ONLY tabs the member has permission to view
  const visibleTabs = allTabs.filter(t => canReadTab(t.id));
  const permSummary = getPermissionSummaryLabel(state.member);

  appRoot.innerHTML = `
    <div class="app-shell">
      <!-- Top Header -->
      <header class="app-header">
        <div class="header-inner">
          <div class="brand-group" id="brand-home" role="button" tabindex="0">
            <div class="brand-logo">
              <svg viewBox="0 0 40 40" width="28" height="28" fill="none">
                <rect width="40" height="40" rx="9" fill="#18181B"/>
                <rect x="9" y="12.5" width="22" height="15" rx="2.5" stroke="white" stroke-width="2.2"/>
                <circle cx="20" cy="20" r="3.4" fill="#10B981"/>
              </svg>
            </div>
            <div>
              <div class="brand-title">BKC Finance <span class="brand-year">(${state.selectedYear})</span></div>
            </div>
          </div>

          <!-- Desktop Tab Navigation (Filtered by Member Permissions) -->
          ${visibleTabs.length > 0 ? `
            <nav class="desktop-nav" aria-label="주 메뉴">
              ${visibleTabs.map(t => `
                <button type="button" class="nav-tab ${state.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">
                  <span>${t.icon}</span>
                  <span>${t.ko}</span>
                  ${t.badge > 0 ? `<span class="nav-alert-dot" title="예산 경고 ${t.badge}건">${t.badge}</span>` : ''}
                </button>
              `).join('')}
            </nav>
          ` : ''}

          <!-- Header Actions -->
          <div class="header-actions">
            ${!isAdmin() ? `
              <span class="perm-pill hide-sm" title="내 접근 권한: ${escapeHtml(permSummary)}">🔒 ${escapeHtml(permSummary)}</span>
            ` : ''}

            <div class="sync-pill" title="Supabase Cloud Realtime Sync">
              <span id="sync-dot" class="sync-dot ${state.syncStatus === 'SUBSCRIBED' ? 'live' : 'connecting'}"></span>
              <span id="sync-text" class="sync-label">${state.syncStatus === 'SUBSCRIBED' ? '실시간 동기화' : '연결 중...'}</span>
            </div>

            <select id="year-selector" class="year-select" aria-label="회계 연도">
              ${AVAILABLE_YEARS.map(y => `<option value="${y}" ${y === state.selectedYear ? 'selected' : ''}>${y}</option>`).join('')}
            </select>

            ${visibleTabs.length > 0 ? `
              <button id="btn-export-excel" class="btn btn-excel btn-sm" title="권한 범위 내 Excel (.xlsx) 다운로드">
                <span>📥</span><span class="hide-xs">Excel</span>
              </button>
            ` : ''}

            <button id="btn-signout" class="btn btn-ghost btn-sm" title="${escapeHtml(state.user?.email || '')} 로그아웃">
              <span class="hide-sm">로그아웃</span><span class="show-sm">⎋</span>
            </button>
          </div>
        </div>
      </header>

      <!-- Main Content Container -->
      <main id="main-content" class="main-content"></main>

      <!-- iPhone 16 / Mobile Bottom Tab Bar -->
      ${visibleTabs.length > 1 ? `
        <nav class="mobile-bottom-nav" style="grid-template-columns:repeat(${visibleTabs.length}, 1fr);" aria-label="모바일 메뉴">
          ${visibleTabs.map(t => `
            <button type="button" class="mobile-nav-btn ${state.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">
              <span class="mobile-nav-icon">
                ${t.icon}
                ${t.badge > 0 ? `<span class="mobile-alert-dot">${t.badge}</span>` : ''}
              </span>
              <span class="mobile-nav-label">${t.ko}</span>
            </button>
          `).join('')}
        </nav>
      ` : ''}
    </div>
  `;

  document.getElementById('brand-home')?.addEventListener('click', () => {
    if (visibleTabs.length > 0) {
      state.activeTab = visibleTabs[0].id;
      state.selectedBatchId = null;
      notifyState();
    }
  });

  appRoot.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.tab;
      if (!canReadTab(targetTab)) return;
      state.activeTab = targetTab;
      if (state.activeTab !== 'income') state.selectedBatchId = null;
      notifyState();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });

  document.getElementById('year-selector')?.addEventListener('change', async (e) => {
    state.selectedYear = Number(e.target.value);
    state.selectedBatchId = null;
    state.expandedExpenseMonths = {};
    try {
      await loadAllData();
      showToast(`${state.selectedYear}년 데이터를 불러왔습니다.`, 'info');
    } catch (err) {
      showToast(`연도 변경 실패: ${err.message}`, 'error');
    }
  });

  document.getElementById('btn-export-excel')?.addEventListener('click', exportFullExcel);

  document.getElementById('btn-signout')?.addEventListener('click', async () => {
    if (!confirm('로그아웃 하시겠습니까?')) return;
    await supabase.auth.signOut();
    showToast('로그아웃되었습니다.', 'info');
  });

  const mainEl = document.getElementById('main-content');
  if (!mainEl) return;

  if (state.activeTab === 'none' || visibleTabs.length === 0) {
    destroyDashboardCharts();
    mainEl.innerHTML = `
      <div class="card empty-state">
        <div class="empty-icon">🔒</div>
        <h3>현재 허용된 탭 권한이 없습니다</h3>
        <p><strong>${escapeHtml(state.user?.email || '')}</strong> 계정에 부여된 탭 권한이 아직 없습니다.<br/>관리자(Admin)에게 대시보드, 수입 또는 지출 탭 접근 권한을 요청해 주세요.</p>
      </div>
    `;
    return;
  }

  if (state.activeTab === 'dashboard' && canReadTab('dashboard')) {
    renderDashboardView(mainEl);
  } else if (state.activeTab === 'income' && canReadTab('income')) {
    destroyDashboardCharts();
    renderIncomeView(mainEl);
  } else if (state.activeTab === 'expenses' && canReadTab('expenses')) {
    destroyDashboardCharts();
    renderExpensesView(mainEl);
  } else if (state.activeTab === 'settings' && canReadTab('settings')) {
    destroyDashboardCharts();
    renderSettingsView(mainEl);
  }
}

subscribeState(renderApp);

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    handleSession();
  } else if (event === 'SIGNED_IN' && !state.authorized) {
    handleSession();
  }
});

handleSession();
