import {
  state,
  canReadTab,
  canWriteTab,
  getMonthlyFinanceFlow,
  getTotals,
  getBudgetSummary,
  getIncomeBreakdown,
  getExpenseBreakdown,
  notifyState,
} from '../state.js';
import {
  escapeHtml,
  formatGBP,
  formatGBPShort,
  renderPill,
  tagLabel,
} from '../utils.js';

let chartInstances = {
  netLine: null,
  incomeDonut: null,
  expenseDonut: null,
};

export function destroyDashboardCharts() {
  Object.keys(chartInstances).forEach(k => {
    if (chartInstances[k]) {
      chartInstances[k].destroy();
      chartInstances[k] = null;
    }
  });
}

export function renderDashboardView(container) {
  destroyDashboardCharts();

  const year = state.selectedYear;
  const flow = getMonthlyFinanceFlow();
  const {
    totalIncome,
    totalIncomeDeposit,
    totalIncomeCash,
    totalIncomeCard,
    totalExpenses,
    netSaving,
    incomeBatchCount,
    expenseCount,
  } = getTotals();
  const budget = getBudgetSummary();
  const incomeBreak = getIncomeBreakdown();
  const expenseBreak = getExpenseBreakdown();
  const canOpenSettings = canWriteTab('settings');
  const canJumpExpenses = canReadTab('expenses');

  const filteredMonths = state.dashboardQuarter === 'all'
    ? flow
    : flow.filter(m => m.quarter === Number(state.dashboardQuarter));

  const budgetSort = state.budgetTrackSort || 'name';
  const budgetedRows = budget.rows
    .filter(r => r.annualBudget > 0 || r.spent > 0)
    .sort((a, b) => {
      if (budgetSort === 'usage') {
        const rank = s => (s === 'over' ? 0 : s === 'warning' ? 1 : s === 'ok' ? 2 : 3);
        if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
        if (b.usedPct !== a.usedPct) return b.usedPct - a.usedPct;
      }
      return tagLabel(a.category).localeCompare(tagLabel(b.category), 'ko', { numeric: true, sensitivity: 'base' });
    });

  container.innerHTML = `
    <div class="page-stack">
      ${budget.alerts.length > 0 ? `
        <div class="budget-warning-banner">
          <div class="banner-icon">⚠️</div>
          <div class="banner-body">
            <div class="banner-title">예산 주의 알림 (${budget.alerts.length}개 항목이 예산 잔여 10% 이하 또는 초과)</div>
            <div class="banner-items">
              ${budget.alerts.map(a => `
                <span class="banner-chip ${a.status === 'over' ? 'chip-danger' : 'chip-warn'}">
                  ${escapeHtml(tagLabel(a.category))}:
                  ${a.status === 'over'
                    ? `${a.usedPct.toFixed(1)}% 사용 (예산 초과 ${formatGBPShort(Math.abs(a.remaining))})`
                    : `${a.usedPct.toFixed(1)}% 사용 (잔여 ${formatGBPShort(a.remaining)} · ${Math.max(0, a.remainingPct).toFixed(1)}%)`}
                </span>
              `).join('')}
            </div>
          </div>
          ${canOpenSettings ? '<button class="btn btn-sm btn-ghost" data-goto-tab="settings">예산 조정</button>' : ''}
        </div>
      ` : ''}

      <!-- Clean KPI Summary Row (3x2 balanced grid): Income(입금/현금/카드) + Expenses / Net / Budget -->
      <section class="kpi-grid kpi-grid-6">
        <div class="kpi-card">
          <div class="kpi-label">Income (입금)</div>
          <div class="kpi-value text-emerald">${formatGBP(totalIncomeDeposit)}</div>
          <div class="kpi-sub">총 수입 ${formatGBPShort(totalIncome)} 중 ${totalIncome > 0 ? `${((totalIncomeDeposit / totalIncome) * 100).toFixed(0)}%` : '0%'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Income (현금)</div>
          <div class="kpi-value text-teal">${formatGBP(totalIncomeCash)}</div>
          <div class="kpi-sub">총 수입 ${formatGBPShort(totalIncome)} 중 ${totalIncome > 0 ? `${((totalIncomeCash / totalIncome) * 100).toFixed(0)}%` : '0%'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Income (카드)</div>
          <div class="kpi-value text-indigo">${formatGBP(totalIncomeCard)}</div>
          <div class="kpi-sub">총 수입 ${formatGBPShort(totalIncome)} 중 ${totalIncome > 0 ? `${((totalIncomeCard / totalIncome) * 100).toFixed(0)}%` : '0%'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Expenses (${year})</div>
          <div class="kpi-value text-rose">${formatGBP(totalExpenses)}</div>
          <div class="kpi-sub">${expenseCount}건 지출 기록</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Net Saving</div>
          <div class="kpi-value ${netSaving >= 0 ? 'text-slate' : 'text-rose'}">${formatGBP(netSaving, { showSign: true })}</div>
          <div class="kpi-sub">총 수입(${incomeBatchCount}건) − 지출</div>
        </div>
        <div class="kpi-card ${budget.overallStatus === 'over' ? 'kpi-danger' : budget.overallStatus === 'warning' ? 'kpi-warn' : ''}">
          <div class="kpi-label">Annual Budget Usage</div>
          ${budget.totalBudget > 0 ? `
            <div class="kpi-value">
              ${budget.overallUsedPct.toFixed(1)}%
              ${budget.overallStatus === 'over'
                ? '<span class="badge badge-danger">초과</span>'
                : budget.overallStatus === 'warning'
                  ? '<span class="badge badge-warn">⚠️ ≤10%</span>'
                  : ''}
            </div>
            <div class="mini-progress" style="margin:8px 0 6px;">
              <div class="mini-progress-bar ${budget.overallStatus === 'over' ? 'bar-danger' : budget.overallStatus === 'warning' ? 'bar-warn' : 'bar-ok'}"
                   style="width:${Math.min(100, budget.overallUsedPct)}%"></div>
            </div>
            <div class="kpi-sub">${formatGBPShort(budget.totalExpensesAll)} / ${formatGBPShort(budget.totalBudget)} (잔여 ${formatGBPShort(budget.overallRemaining)})</div>
          ` : `
            <div class="kpi-value text-muted" style="font-size:1.1rem;">예산 미설정</div>
            <div class="kpi-sub">${canOpenSettings ? '<button class="link-btn" data-goto-tab="settings">올해 항목별 예산 입력하기 →</button>' : '관리자가 예산을 설정하면 표시됩니다'}</div>
          `}
        </div>
      </section>

      <!-- Notion-style Visual Overview Row: Cumulative Net Saving + Income/Expense Donuts -->
      <section class="charts-grid">
        <div class="card chart-card chart-card-wide">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">📈</span>
              <h2>${year} Net Saving</h2>
              <span class="card-hint">누적 순저축 추이</span>
            </div>
          </div>
          <div class="chart-canvas-wrap chart-line-wrap">
            <canvas id="chart-net-saving"></canvas>
          </div>
        </div>

        <div class="card chart-card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">🟢</span>
              <h2>Income Breakdown</h2>
            </div>
          </div>
          <div class="donut-wrap">
            <canvas id="chart-income-donut"></canvas>
            <div class="donut-center">
              <div class="donut-total">${formatGBP(totalIncome, { compact: true })}</div>
              <div class="donut-caption">Total Amount</div>
            </div>
          </div>
          <div class="donut-legend">
            ${incomeBreak.slice(0, 4).map(item => `
              <div class="legend-row">
                <span class="legend-dot" style="background:${item.color}"></span>
                <span class="legend-name">${escapeHtml(item.label)}</span>
                <span class="legend-val">${formatGBPShort(item.amount)}</span>
              </div>
            `).join('') || '<div class="empty-mini">아직 수입 내역이 없습니다</div>'}
          </div>
        </div>

        <div class="card chart-card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">🔴</span>
              <h2>Expenses Breakdown</h2>
            </div>
          </div>
          <div class="donut-wrap">
            <canvas id="chart-expense-donut"></canvas>
            <div class="donut-center">
              <div class="donut-total">${formatGBP(totalExpenses, { compact: true })}</div>
              <div class="donut-caption">Total Amount</div>
            </div>
          </div>
          <div class="donut-legend">
            ${expenseBreak.slice(0, 4).map(item => `
              <div class="legend-row">
                <span class="legend-dot" style="background:${item.color}"></span>
                <span class="legend-name">${escapeHtml(item.label)}</span>
                <span class="legend-val">${formatGBPShort(item.amount)}</span>
              </div>
            `).join('') || '<div class="empty-mini">아직 지출 내역이 없습니다</div>'}
          </div>
        </div>
      </section>

      <!-- Budget Usage by Category -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">🎯</span>
            <h2>${year} Budget Tracking</h2>
            <span class="card-hint">예산 대비 사용 현황 · 잔여 10% 이하 자동 경고</span>
          </div>
          <div class="sheet-header-right">
            <div class="filter-pills" role="group" aria-label="예산 정렬">
              <button type="button" class="pill-tab ${budgetSort === 'name' ? 'active' : ''}" data-budget-sort="name">이름순 ↑</button>
              <button type="button" class="pill-tab ${budgetSort === 'usage' ? 'active' : ''}" data-budget-sort="usage">사용률순</button>
            </div>
            ${canOpenSettings ? '<button class="btn btn-sm btn-secondary" data-goto-tab="settings">예산 입력 / 수정</button>' : ''}
          </div>
        </div>

        ${budgetedRows.length === 0 ? `
          <div class="empty-state-compact">
            올해 각 항목별 예산을 설정하면 지출 입력 시마다 실시간으로 사용률과 10% 이하 경고가 표시됩니다.
            ${canOpenSettings ? '<button class="btn btn-primary btn-sm" style="margin-left:10px;" data-goto-tab="settings">예산 설정하기</button>' : ''}
          </div>
        ` : `
          <div class="budget-grid">
            ${budgetedRows.map(r => {
              const barClass = r.status === 'over'
                ? 'bar-danger'
                : r.status === 'warning'
                  ? 'bar-warn'
                  : r.status === 'ok'
                    ? 'bar-ok'
                    : 'bar-muted';
              const badgeHtml = r.status === 'over'
                ? `<span class="badge badge-danger">🚨 예산 초과</span>`
                : r.status === 'warning'
                  ? `<span class="badge badge-warn">⚠️ 잔여 ${Math.max(0, r.remainingPct).toFixed(1)}%</span>`
                  : r.status === 'ok'
                    ? `<span class="badge badge-ok">여유 ${(r.remainingPct ?? 0).toFixed(0)}%</span>`
                    : `<span class="badge badge-neutral">예산 미설정</span>`;

              return `
                <div class="budget-item ${r.status === 'over' ? 'budget-item-danger' : r.status === 'warning' ? 'budget-item-warn' : ''}">
                  <div class="budget-item-top">
                    <div>${renderPill(tagLabel(r.category), r.category.color)}</div>
                    <div class="budget-item-badges">${badgeHtml}</div>
                  </div>
                  <div class="budget-bar-track">
                    <div class="budget-bar-fill ${barClass}" style="width:${r.annualBudget > 0 ? Math.min(100, r.usedPct) : 100}%"></div>
                  </div>
                  <div class="budget-item-meta">
                    <span>사용 <strong>${formatGBPShort(r.spent)}</strong> ${r.annualBudget > 0 ? `/ 예산 ${formatGBPShort(r.annualBudget)}` : ''}</span>
                    <span>${r.annualBudget > 0
                      ? (r.remaining >= 0
                          ? `잔여 <strong>${formatGBPShort(r.remaining)}</strong> (${r.usedPct.toFixed(1)}%)`
                          : `<strong class="text-rose">초과 ${formatGBPShort(Math.abs(r.remaining))}</strong> (${r.usedPct.toFixed(1)}%)`)
                      : '예산 미입력'}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </section>

      <!-- Monthly Finance Flow (Notion-style 12 Month Cards) -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">🗓️</span>
            <h2>Monthly Finance Flow</h2>
          </div>
          <div class="filter-pills">
            ${['all', 1, 2, 3, 4].map(q => `
              <button type="button" class="pill-tab ${String(state.dashboardQuarter) === String(q) ? 'active' : ''}" data-dash-q="${q}">
                ${q === 'all' ? 'All Months' : `Q${q}`}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="months-grid">
          ${filteredMonths.map(m => `
            <div class="month-card ${canJumpExpenses ? '' : 'month-card-static'}" ${canJumpExpenses ? `data-month-jump="${m.num}"` : ''}>
              <div class="month-card-head">
                <span class="month-dot" style="border-color:${m.color};"></span>
                <span class="month-name">${m.name}</span>
                <span class="month-ko">${m.ko}</span>
              </div>
              <div class="month-stat">
                <span class="month-stat-label">Income(입금):</span>
                <span class="month-stat-val text-emerald">${formatGBPShort(m.incomeDeposit)}</span>
              </div>
              <div class="month-stat">
                <span class="month-stat-label">Income(현금):</span>
                <span class="month-stat-val text-teal">${formatGBPShort(m.incomeCash)}</span>
              </div>
              <div class="month-stat">
                <span class="month-stat-label">Income(카드):</span>
                <span class="month-stat-val text-indigo">${formatGBPShort(m.incomeCard)}</span>
              </div>
              <div class="month-stat">
                <span class="month-stat-label">Expenses:</span>
                <span class="month-stat-val text-rose">${formatGBPShort(m.expenses)}</span>
              </div>
              <div class="month-stat month-stat-net">
                <span class="month-stat-label">Net:</span>
                <span class="month-stat-val ${m.net < 0 ? 'text-rose' : m.net > 0 ? 'text-emerald' : ''}">${formatGBPShort(m.net)}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    </div>
  `;

  // Bind navigation & quarter tabs
  container.querySelectorAll('[data-budget-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.budgetTrackSort = btn.dataset.budgetSort;
      notifyState();
    });
  });

  container.querySelectorAll('[data-dash-q]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.dashboardQuarter = btn.dataset.dashQ === 'all' ? 'all' : Number(btn.dataset.dashQ);
      notifyState();
    });
  });

  container.querySelectorAll('[data-goto-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.gotoTab;
      notifyState();
    });
  });

  container.querySelectorAll('[data-month-jump]').forEach(card => {
    card.addEventListener('click', () => {
      const mNum = Number(card.dataset.monthJump);
      state.expenseQuarter = Math.ceil(mNum / 3);
      state.expandedExpenseMonths[mNum] = true;
      state.activeTab = 'expenses';
      notifyState();
    });
  });

  // Render Chart.js visualizations
  renderCharts(flow, incomeBreak, expenseBreak);
}

function renderCharts(flow, incomeBreak, expenseBreak) {
  if (typeof window.Chart === 'undefined') return;
  const Chart = window.Chart;

  // 1. Cumulative Net Saving Line Chart (matching Notion Image 1)
  const lineCtx = document.getElementById('chart-net-saving');
  if (lineCtx) {
    const labels = flow.map(m => m.name);
    const dataVals = flow.map(m => m.cumulativeNet);
    const pointColors = flow.map(m => m.color);

    chartInstances.netLine = new Chart(lineCtx, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Cumulative Net Saving (£)',
          data: dataVals,
          borderColor: '#3b82f6',
          backgroundColor: 'rgba(59, 130, 246, 0.08)',
          borderWidth: 2.5,
          tension: 0.35,
          fill: true,
          pointBackgroundColor: '#ffffff',
          pointBorderColor: pointColors,
          pointBorderWidth: 2.5,
          pointRadius: 4.5,
          pointHoverRadius: 6.5,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#18181b',
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => {
                const idx = ctx.dataIndex;
                const m = flow[idx];
                return [
                  ` 누적 Net Saving: ${formatGBP(m.cumulativeNet)}`,
                  ` 당월 Net: ${formatGBP(m.net, { showSign: true })}`,
                  ` Income(입금): ${formatGBP(m.incomeDeposit)}`,
                  ` Income(현금): ${formatGBP(m.incomeCash)}`,
                  ` Income(카드): ${formatGBP(m.incomeCard)}`,
                  ` Expenses: ${formatGBP(m.expenses)}`,
                ];
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#64748b', font: { size: 11 } },
          },
          y: {
            grid: { color: '#f1f5f9' },
            ticks: {
              color: '#64748b',
              font: { size: 11 },
              callback: (v) => formatGBP(v, { compact: true }),
            },
          },
        },
      },
    });
  }

  // 2. Income Breakdown Donut
  const incCtx = document.getElementById('chart-income-donut');
  if (incCtx) {
    const hasData = incomeBreak.length > 0;
    chartInstances.incomeDonut = new Chart(incCtx, {
      type: 'doughnut',
      data: {
        labels: hasData ? incomeBreak.map(i => i.label) : ['No Data'],
        datasets: [{
          data: hasData ? incomeBreak.map(i => i.amount) : [1],
          backgroundColor: hasData ? incomeBreak.map(i => i.color) : ['#e2e8f0'],
          borderWidth: 2,
          borderColor: '#ffffff',
          hoverOffset: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '76%',
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: hasData,
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${formatGBP(ctx.raw)}`,
            },
          },
        },
      },
    });
  }

  // 3. Expenses Breakdown Donut
  const expCtx = document.getElementById('chart-expense-donut');
  if (expCtx) {
    const hasData = expenseBreak.length > 0;
    chartInstances.expenseDonut = new Chart(expCtx, {
      type: 'doughnut',
      data: {
        labels: hasData ? expenseBreak.map(i => i.label) : ['No Data'],
        datasets: [{
          data: hasData ? expenseBreak.map(i => i.amount) : [1],
          backgroundColor: hasData ? expenseBreak.map(i => i.color) : ['#e2e8f0'],
          borderWidth: 2,
          borderColor: '#ffffff',
          hoverOffset: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '76%',
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: hasData,
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${formatGBP(ctx.raw)}`,
            },
          },
        },
      },
    });
  }
}
