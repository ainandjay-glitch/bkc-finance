import { supabase, claimMembership, subscribeRealtime, unsubscribeRealtime } from './supabaseClient.js';
import { state, loadAllData, subscribeState, notifyState, getBudgetSummary } from './state.js';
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

  const budgetAlertsCount = getBudgetSummary().alerts.length;
  const tabs = [
    { id: 'dashboard', label: 'Main', ko: '대시보드', icon: '📊' },
    { id: 'income', label: 'Income', ko: '수입·헌금', icon: '💚' },
    { id: 'expenses', label: 'Expenses', ko: '지출', icon: '🧾' },
    { id: 'settings', label: 'Budgets & Lists', ko: '예산·설정', icon: '⚙️', badge: budgetAlertsCount },
  ];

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

          <!-- Desktop Tab Navigation -->
          <nav class="desktop-nav" aria-label="주 메뉴">
            ${tabs.map(t => `
              <button type="button" class="nav-tab ${state.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">
                <span>${t.icon}</span>
                <span>${t.ko}</span>
                ${t.badge > 0 ? `<span class="nav-alert-dot" title="예산 경고 ${t.badge}건">${t.badge}</span>` : ''}
              </button>
            `).join('')}
          </nav>

          <!-- Header Actions -->
          <div class="header-actions">
            <div class="sync-pill" title="Supabase Cloud Realtime Sync">
              <span id="sync-dot" class="sync-dot ${state.syncStatus === 'SUBSCRIBED' ? 'live' : 'connecting'}"></span>
              <span id="sync-text" class="sync-label">${state.syncStatus === 'SUBSCRIBED' ? '실시간 동기화' : '연결 중...'}</span>
            </div>

            <select id="year-selector" class="year-select" aria-label="회계 연도">
              ${AVAILABLE_YEARS.map(y => `<option value="${y}" ${y === state.selectedYear ? 'selected' : ''}>${y}</option>`).join('')}
            </select>

            <button id="btn-export-excel" class="btn btn-excel btn-sm" title="전체 수입·지출·예산 Excel (.xlsx) 다운로드">
              <span>📥</span><span class="hide-xs">Excel</span>
            </button>

            <button id="btn-signout" class="btn btn-ghost btn-sm" title="${escapeHtml(state.user?.email || '')} 로그아웃">
              <span class="hide-sm">로그아웃</span><span class="show-sm">⎋</span>
            </button>
          </div>
        </div>
      </header>

      <!-- Main Content Container -->
      <main id="main-content" class="main-content"></main>

      <!-- iPhone 16 / Mobile Bottom Tab Bar -->
      <nav class="mobile-bottom-nav" aria-label="모바일 메뉴">
        ${tabs.map(t => `
          <button type="button" class="mobile-nav-btn ${state.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">
            <span class="mobile-nav-icon">
              ${t.icon}
              ${t.badge > 0 ? `<span class="mobile-alert-dot">${t.badge}</span>` : ''}
            </span>
            <span class="mobile-nav-label">${t.ko}</span>
          </button>
        `).join('')}
      </nav>
    </div>
  `;

  // Bind global navigation & actions
  document.getElementById('brand-home')?.addEventListener('click', () => {
    state.activeTab = 'dashboard';
    state.selectedBatchId = null;
    notifyState();
  });

  appRoot.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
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

  // Render active tab view
  const mainEl = document.getElementById('main-content');
  if (!mainEl) return;

  if (state.activeTab === 'dashboard') {
    renderDashboardView(mainEl);
  } else if (state.activeTab === 'income') {
    destroyDashboardCharts();
    renderIncomeView(mainEl);
  } else if (state.activeTab === 'expenses') {
    destroyDashboardCharts();
    renderExpensesView(mainEl);
  } else if (state.activeTab === 'settings') {
    destroyDashboardCharts();
    renderSettingsView(mainEl);
  }
}

// Subscribe state changes -> re-render
subscribeState(renderApp);

// Listen to Supabase Auth state changes across tabs & email confirmation redirects
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    handleSession();
  } else if (event === 'SIGNED_IN' && !state.authorized) {
    handleSession();
  }
});

// Boot application
handleSession();
