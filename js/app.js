import { supabase, claimMembership, subscribeRealtime, unsubscribeRealtime } from './supabaseClient.js';
import {
  state,
  MAX_UNDO_STEPS,
  loadAllData,
  subscribeState,
  notifyState,
  getBudgetSummary,
  canReadTab,
  canWriteAnything,
  isAdmin,
  ensureValidActiveTab,
  getMemberDisplayName,
  getPermissionSummaryLabel,
  hydrateUndoStack,
  getAvailableUndoList,
  undoLastActions,
} from './state.js';
import { AVAILABLE_YEARS } from './config.js';
import { escapeHtml, formatDateTime, openModal, showToast } from './utils.js';
import { exportFullExcel } from './exportExcel.js';
import { renderAuthView } from './views/auth.js';
import { renderDashboardView, destroyDashboardCharts } from './views/dashboard.js';
import { renderIncomeView } from './views/income.js';
import { renderExpensesView } from './views/expenses.js';
import { renderSettingsView } from './views/settings.js';

const appRoot = document.getElementById('app');
let realtimeDebounce = null;
let unauthorizedEmail = null;
let authNoticeMessage = null;
let undoInProgress = false;

// ---------- Idle Auto-Logout Monitor (Desktop + iPhone 16 PWA safe) ----------
const IDLE_WARNING_MS = 60 * 1000; // Warn 60 seconds before auto-logout
let idleIntervalId = null;
let lastActivityWriteMs = 0;
let idleWarningModalOpen = false;
let autoLogoutInFlight = false;

function idleStorageKey() {
  return `bkc_finance_last_activity_${state.user?.id || 'anon'}`;
}

function getAutoLogoutMinutes() {
  const mins = Number(state.workspaceSettings?.auto_logout_minutes ?? 30);
  return Number.isFinite(mins) && mins >= 0 ? mins : 30;
}

function getLastActivityTime() {
  try {
    const raw = Number(localStorage.getItem(idleStorageKey()));
    if (Number.isFinite(raw) && raw > 0) return raw;
  } catch {
    // ignore
  }
  return Date.now();
}

function recordUserActivity(force = false) {
  if (!state.authorized || !state.user?.id) return;
  if (idleWarningModalOpen && !force) return; // Don't silently dismiss countdown modal via background mousemove/scroll
  const now = Date.now();
  if (!force && now - lastActivityWriteMs < 4000) return;
  lastActivityWriteMs = now;
  try {
    localStorage.setItem(idleStorageKey(), String(now));
  } catch {
    // ignore
  }
}

function clearStoredActivity() {
  try {
    localStorage.removeItem(idleStorageKey());
  } catch {
    // ignore
  }
}

function closeIdleWarningModal() {
  if (!idleWarningModalOpen) return;
  idleWarningModalOpen = false;
  const backdrop = document.getElementById('idle-warning-backdrop');
  if (backdrop) backdrop.remove();
}

function showOrUpdateIdleWarningModal(remainingSec) {
  const secs = Math.max(1, Math.ceil(remainingSec));
  if (idleWarningModalOpen) {
    const cd = document.getElementById('idle-countdown-sec');
    if (cd) cd.textContent = String(secs);
    return;
  }
  idleWarningModalOpen = true;
  const root = document.getElementById('modal-root');
  if (!root) return;
  const wrapper = document.createElement('div');
  wrapper.id = 'idle-warning-backdrop';
  wrapper.className = 'modal-backdrop';
  wrapper.style.zIndex = '150';
  wrapper.innerHTML = `
    <div class="modal-card" style="max-width:410px;" role="alertdialog" aria-modal="true">
      <div class="modal-header">
        <h3>🔒 자동 로그아웃 안내</h3>
      </div>
      <p style="margin:0 0 16px;font-size:0.9rem;color:var(--text-secondary);line-height:1.6;">
        일정 시간 동안 활동이 없어 보안을 위해
        <strong style="color:var(--rose);"><span id="idle-countdown-sec">${secs}</span>초 후</strong>
        자동으로 로그아웃됩니다.
      </p>
      <div class="modal-footer" style="margin-top:0;">
        <button type="button" id="btn-idle-logout-now" class="btn btn-ghost">지금 로그아웃</button>
        <button type="button" id="btn-idle-stay" class="btn btn-primary">로그인 유지하기</button>
      </div>
    </div>
  `;
  root.appendChild(wrapper);

  document.getElementById('btn-idle-stay')?.addEventListener('click', () => {
    closeIdleWarningModal();
    recordUserActivity(true);
    showToast('로그인 시간이 연장되었습니다.', 'info');
  });

  document.getElementById('btn-idle-logout-now')?.addEventListener('click', async () => {
    closeIdleWarningModal();
    clearStoredActivity();
    await supabase.auth.signOut();
    showToast('로그아웃되었습니다.', 'info');
  });
}

async function performAutoLogout(minutes) {
  if (autoLogoutInFlight) return;
  autoLogoutInFlight = true;
  closeIdleWarningModal();
  stopIdleMonitor();
  clearStoredActivity();
  authNoticeMessage = `🔒 ${minutes}분 동안 활동이 없어 보안을 위해 자동 로그아웃되었습니다. 다시 로그인해 주세요.`;
  try {
    await supabase.auth.signOut();
  } catch (err) {
    console.error('Auto logout error:', err);
  } finally {
    autoLogoutInFlight = false;
  }
}

function checkIdleStatus() {
  if (!state.authorized || !state.user?.id || autoLogoutInFlight) return;
  const minutes = getAutoLogoutMinutes();
  if (minutes <= 0) {
    closeIdleWarningModal();
    return;
  }
  const timeoutMs = minutes * 60 * 1000;
  const elapsed = Date.now() - getLastActivityTime();
  const remainingMs = timeoutMs - elapsed;

  if (remainingMs <= 0) {
    performAutoLogout(minutes);
  } else if (remainingMs <= IDLE_WARNING_MS) {
    showOrUpdateIdleWarningModal(remainingMs / 1000);
  } else {
    closeIdleWarningModal();
  }
}

function startIdleMonitor() {
  stopIdleMonitor();
  // Ensure an initial timestamp exists if none was saved yet
  if (!localStorage.getItem(idleStorageKey())) {
    recordUserActivity(true);
  }
  // Check immediately in case user reopened iPhone 16 PWA after long sleep
  checkIdleStatus();
  idleIntervalId = setInterval(checkIdleStatus, 1000);
}

function stopIdleMonitor() {
  if (idleIntervalId) {
    clearInterval(idleIntervalId);
    idleIntervalId = null;
  }
  closeIdleWarningModal();
}

['pointerdown', 'keydown', 'touchstart', 'click'].forEach(evt => {
  window.addEventListener(evt, () => recordUserActivity(false), { passive: true });
});
window.addEventListener('scroll', () => recordUserActivity(false), { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkIdleStatus();
});
window.addEventListener('focus', () => checkIdleStatus());
window.addEventListener('pageshow', () => checkIdleStatus());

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

async function handleSession(displayName = null, { freshLogin = false } = {}) {
  const { data: { session } } = await supabase.auth.getSession();

  if (!session?.user) {
    unsubscribeRealtime();
    stopIdleMonitor();
    state.user = null;
    state.member = null;
    state.authorized = false;
    state.loading = false;
    state.undoStack = [];
    unauthorizedEmail = null;
    renderApp();
    return;
  }

  state.user = session.user;
  authNoticeMessage = null;
  hydrateUndoStack();

  const metaName = displayName || session.user.user_metadata?.display_name || null;
  const { member, error } = await claimMembership(metaName);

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

  if (freshLogin) {
    recordUserActivity(true);
  }
  startIdleMonitor();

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

async function triggerUndoSteps(steps = 1) {
  if (undoInProgress) return;
  const list = getAvailableUndoList();
  if (list.length === 0) {
    showToast('취소할 최근 작업이 없습니다.', 'info');
    return;
  }
  undoInProgress = true;
  try {
    const undone = await undoLastActions(steps);
    if (undone.length === 1) {
      showToast(`↩ 실행 취소됨: ${undone[0]}`, 'info', 4000);
    } else if (undone.length > 1) {
      showToast(`↩ 최근 ${undone.length}개 작업이 순서대로 취소되었습니다.`, 'info', 4200);
    }
  } catch (err) {
    showToast(`실행 취소 실패: ${err.message}`, 'error');
  } finally {
    undoInProgress = false;
  }
}

function openUndoHistoryModal() {
  const list = getAvailableUndoList();
  const close = openModal(`
    <div class="modal-header">
      <h3>↩ 실행 취소 내역 (최대 ${MAX_UNDO_STEPS}단계)</h3>
      <button class="btn-close" data-modal-close>✕</button>
    </div>
    ${list.length === 0 ? `
      <div class="empty-state-compact">아직 취소할 수 있는 최근 작업이 없습니다.</div>
    ` : `
      <p class="section-desc" style="margin-top:0;">최신 작업부터 최대 ${MAX_UNDO_STEPS}번째 전 작업까지 되돌릴 수 있습니다.</p>
      <div class="undo-history-list">
        ${list.map((u, idx) => `
          <div class="undo-history-row">
            <div class="undo-step-num">${idx + 1}</div>
            <div class="undo-step-body">
              <div class="undo-step-summary">${escapeHtml(u.summary)}</div>
              <div class="undo-step-time">${formatDateTime(u.created_at)}</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-undo-to="${idx + 1}">
              ${idx === 0 ? '↩ 취소' : `↩ 여기까지 (${idx + 1}건)`}
            </button>
          </div>
        `).join('')}
      </div>
    `}
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-modal-close>닫기</button>
    </div>
  `, { maxWidth: '580px' });

  document.querySelectorAll('[data-undo-to]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const steps = Number(btn.dataset.undoTo);
      if (steps > 1 && !confirm(`최근 ${steps}개 작업을 순서대로 모두 취소할까요?`)) return;
      close();
      await triggerUndoSteps(steps);
    });
  });
}

function renderApp() {
  if (!state.authorized) {
    destroyDashboardCharts();
    renderAuthView(appRoot, {
      unauthorizedEmail,
      noticeMessage: authNoticeMessage,
      onAuthSuccess: (name) => handleSession(name, { freshLogin: true }),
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

  const visibleTabs = allTabs.filter(t => canReadTab(t.id));
  const permSummary = getPermissionSummaryLabel(state.member);
  const memberName = getMemberDisplayName(state.member, state.user);
  const undoList = getAvailableUndoList();
  const canUndo = canWriteAnything();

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
              <div class="brand-title">BKC Finance <span class="brand-year hide-xs">(${state.selectedYear})</span></div>
            </div>
          </div>

          <!-- Desktop Tab Navigation -->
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
            <span class="user-pill hide-sm" title="${escapeHtml(state.user?.email || '')} · ${escapeHtml(permSummary)}">
              👤 <strong>${escapeHtml(memberName)}</strong>${isAdmin() ? '' : ` · <span class="user-pill-perm">${escapeHtml(permSummary)}</span>`}
            </span>

            ${canUndo ? `
              <div class="undo-split-group">
                <button type="button" id="btn-header-undo" class="btn btn-secondary btn-sm undo-main-btn"
                        ${undoList.length === 0 ? 'disabled' : ''}
                        title="${undoList.length > 0 ? `실행 취소 (Cmd/Ctrl+Z): ${escapeHtml(undoList[0].summary)}` : '취소할 최근 작업 없음 (최대 10단계)'}">
                  ↩<span class="hide-xs"> 취소</span>${undoList.length > 0 ? ` <span class="undo-count">${undoList.length}</span>` : ''}
                </button>
                <button type="button" id="btn-header-undo-menu" class="btn btn-secondary btn-sm undo-drop-btn"
                        ${undoList.length === 0 ? 'disabled' : ''} title="최근 실행 내역 (최대 ${MAX_UNDO_STEPS}단계)">▾</button>
              </div>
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

            <button id="btn-signout" class="btn btn-ghost btn-sm" title="${escapeHtml(memberName)} (${escapeHtml(state.user?.email || '')}) 로그아웃">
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

  document.getElementById('btn-header-undo')?.addEventListener('click', () => triggerUndoSteps(1));
  document.getElementById('btn-header-undo-menu')?.addEventListener('click', openUndoHistoryModal);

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
    authNoticeMessage = null;
    clearStoredActivity();
    stopIdleMonitor();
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
        <p><strong>${escapeHtml(memberName)} (${escapeHtml(state.user?.email || '')})</strong> 계정에 부여된 탭 권한이 아직 없습니다.<br/>관리자(Admin)에게 대시보드, 수입 또는 지출 탭 접근 권한을 요청해 주세요.</p>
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

// Global Cmd+Z / Ctrl+Z shortcut (when not focused inside form inputs)
document.addEventListener('keydown', (e) => {
  if (!state.authorized || !canWriteAnything()) return;
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) {
      return;
    }
    if (getAvailableUndoList().length > 0) {
      e.preventDefault();
      triggerUndoSteps(1);
    }
  }
});

subscribeState(renderApp);

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    handleSession();
  } else if (event === 'SIGNED_IN' && !state.authorized) {
    handleSession();
  }
});

handleSession();
