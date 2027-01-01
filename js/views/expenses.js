import {
  state,
  canWriteTab,
  notifyState,
  getExpenseCategoriesForExpense,
  getBudgetSummary,
  createExpense,
  updateExpense,
  deleteExpense,
  createExpenseCategory,
  round2,
} from '../state.js';
import {
  MONTHS,
  TAG_COLORS,
  escapeHtml,
  formatDateDisplay,
  formatGBP,
  formatGBPShort,
  getQuarter,
  openModal,
  renderPill,
  showToast,
  tagLabel,
  todayISO,
} from '../utils.js';

export function renderExpensesView(container) {
  const canWrite = canWriteTab('expenses');
  const filtered = state.expenses.filter(exp => {
    const mNum = exp.expense_month || Number((exp.expense_date || '').split('-')[1]) || 1;
    if (state.expenseQuarter !== 'all' && getQuarter(mNum) !== Number(state.expenseQuarter)) {
      return false;
    }
    if (state.expenseCategoryFilter !== 'all') {
      const cats = getExpenseCategoriesForExpense(exp.id);
      if (!cats.some(c => c.id === Number(state.expenseCategoryFilter))) return false;
    }
    if (state.expenseSearch.trim()) {
      const q = state.expenseSearch.trim().toLowerCase();
      const cats = getExpenseCategoriesForExpense(exp.id);
      const matchSrc = (exp.source || '').toLowerCase().includes(q)
        || (exp.notes || '').toLowerCase().includes(q);
      const matchCat = cats.some(c => tagLabel(c).toLowerCase().includes(q));
      if (!matchSrc && !matchCat) return false;
    }
    return true;
  });

  const totalFiltered = filtered.reduce((s, e) => s + Number(e.amount || 0), 0);

  const sortMode = state.expenseSort || 'date_asc';

  // Group expenses by month and sort rows within each month by date
  const grouped = new Map();
  for (const exp of filtered) {
    const mNum = exp.expense_month || Number((exp.expense_date || '').split('-')[1]) || 1;
    if (!grouped.has(mNum)) grouped.set(mNum, []);
    grouped.get(mNum).push(exp);
  }
  for (const rows of grouped.values()) {
    rows.sort((a, b) => {
      const cmp = (a.expense_date || '').localeCompare(b.expense_date || '');
      if (sortMode === 'date_desc') {
        return cmp !== 0 ? -cmp : b.id - a.id;
      }
      return cmp !== 0 ? cmp : a.id - b.id;
    });
  }
  const monthNums = Array.from(grouped.keys()).sort((a, b) => (sortMode === 'date_desc' ? b - a : a - b));

  // Default expand the first visible month if user hasn't toggled any yet
  if (monthNums.length > 0 && Object.keys(state.expandedExpenseMonths).length === 0) {
    state.expandedExpenseMonths[monthNums[0]] = true;
  }

  container.innerHTML = `
    <div class="page-stack">
      <div class="section-toolbar">
        <div class="toolbar-left">
          <div class="filter-pills">
            ${['all', 1, 2, 3, 4].map(q => `
              <button type="button" class="pill-tab ${String(state.expenseQuarter) === String(q) ? 'active' : ''}" data-exp-q="${q}">
                ${q === 'all' ? 'All' : `Q${q}`}
              </button>
            `).join('')}
          </div>
          <select id="exp-cat-filter" class="filter-select" aria-label="항목 필터">
            <option value="all">모든 코드 항목</option>
            ${state.expenseCategories.map(c => `
              <option value="${c.id}" ${String(state.expenseCategoryFilter) === String(c.id) ? 'selected' : ''}>
                ${escapeHtml(tagLabel(c))}
              </option>
            `).join('')}
          </select>
          <input type="search" id="expense-search" class="search-input" placeholder="지출 내용 또는 코드 검색..." value="${escapeHtml(state.expenseSearch)}" />
          <div class="filter-pills" role="group" aria-label="날짜 정렬">
            <button type="button" class="pill-tab ${sortMode === 'date_asc' ? 'active' : ''}" data-exp-sort="date_asc">날짜순 ↑</button>
            <button type="button" class="pill-tab ${sortMode === 'date_desc' ? 'active' : ''}" data-exp-sort="date_desc">최신순 ↓</button>
          </div>
        </div>
        <div class="toolbar-right">
          ${!canWrite ? '<span class="badge badge-neutral">👁️ 읽기 전용</span>' : ''}
          <div class="toolbar-total">합계 <strong class="text-rose">${formatGBP(totalFiltered)}</strong></div>
          ${canWrite ? '<button id="btn-new-expense" class="btn btn-primary">+ 지출 입력</button>' : ''}
        </div>
      </div>

      ${monthNums.length === 0 ? `
        <div class="card empty-state">
          <div class="empty-icon">🧾</div>
          <h3>${state.selectedYear}년 지출 내역이 없습니다</h3>
          <p>지출 항목, 금액, 코드별 태그(다중 선택 가능), 지출 일자를 입력하면 예산 사용률과 월별 지출이 실시간으로 자동 집계됩니다.</p>
          ${canWrite ? '<button id="btn-new-expense-empty" class="btn btn-primary">+ 첫 지출 등록하기</button>' : ''}
        </div>
      ` : `
        <div class="accordion-stack">
          ${monthNums.map(mNum => {
            const mObj = MONTHS[mNum - 1];
            const rows = grouped.get(mNum);
            const mTotal = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
            const isOpen = state.expandedExpenseMonths[mNum] !== false;

            return `
              <div class="card accordion-card">
                <button type="button" class="accordion-head" data-toggle-month="${mNum}">
                  <div class="accordion-head-left">
                    <span class="chevron ${isOpen ? 'open' : ''}">▶</span>
                    <span class="month-dot" style="border-color:${mObj?.color || '#64748b'};"></span>
                    <span class="accordion-month-name">${mObj ? mObj.name : `${mNum}월`}</span>
                    <span class="accordion-count">${rows.length}건</span>
                  </div>
                  <div class="accordion-head-right">
                    <strong class="text-rose">${formatGBP(mTotal)}</strong>
                  </div>
                </button>

                ${isOpen ? `
                  <div class="table-wrap">
                    <table class="data-table expense-table">
                      <thead>
                        <tr>
                          <th>Source (지출 내역)</th>
                          <th class="text-right">Amount</th>
                          <th>Tags (코드 항목)</th>
                          <th>
                            <button type="button" class="th-sort-btn" data-toggle-exp-date-sort title="날짜 정렬 전환">
                              Date (지출 일자) ${sortMode === 'date_asc' ? '↑' : '↓'}
                            </button>
                          </th>
                          ${canWrite ? '<th class="text-right" style="width:96px;">관리</th>' : ''}
                        </tr>
                      </thead>
                      <tbody>
                        ${rows.map(exp => {
                          const cats = getExpenseCategoriesForExpense(exp.id);
                          return `
                            <tr class="expense-item-row">
                              <td class="col-source">
                                <div class="row-title-cell">
                                  <span class="doc-icon">📄</span>
                                  <div>
                                    <div class="row-primary">${escapeHtml(exp.source)}</div>
                                    ${exp.notes ? `<div class="row-note">${escapeHtml(exp.notes)}</div>` : ''}
                                  </div>
                                </div>
                              </td>
                              <td class="text-right col-amount"><strong>${formatGBP(exp.amount)}</strong></td>
                              <td class="col-tags">
                                <div class="pill-wrap">
                                  ${cats.length
                                    ? cats.map(c => renderPill(tagLabel(c), c.color)).join('')
                                    : '<span class="text-muted">미분류</span>'}
                                </div>
                              </td>
                              <td class="nowrap col-date">${formatDateDisplay(exp.expense_date)}</td>
                              ${canWrite ? `
                                <td class="text-right nowrap col-actions">
                                  <button class="btn-icon-sm" data-edit-exp="${exp.id}">수정</button>
                                  <button class="btn-icon-sm text-rose" data-del-exp="${exp.id}">삭제</button>
                                </td>
                              ` : ''}
                            </tr>
                          `;
                        }).join('')}
                      </tbody>
                    </table>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;

  container.querySelectorAll('[data-exp-q]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.expenseQuarter = btn.dataset.expQ === 'all' ? 'all' : Number(btn.dataset.expQ);
      notifyState();
    });
  });

  container.querySelectorAll('[data-exp-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.expenseSort = btn.dataset.expSort;
      notifyState();
    });
  });

  container.querySelectorAll('[data-toggle-exp-date-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.expenseSort = state.expenseSort === 'date_asc' ? 'date_desc' : 'date_asc';
      notifyState();
    });
  });

  document.getElementById('exp-cat-filter')?.addEventListener('change', (e) => {
    state.expenseCategoryFilter = e.target.value;
    notifyState();
  });

  document.getElementById('expense-search')?.addEventListener('input', (e) => {
    state.expenseSearch = e.target.value;
    notifyState();
    const next = document.getElementById('expense-search');
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-toggle-month]').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = Number(btn.dataset.toggleMonth);
      const current = state.expandedExpenseMonths[m] !== false;
      state.expandedExpenseMonths[m] = !current;
      notifyState();
    });
  });

  document.getElementById('btn-new-expense')?.addEventListener('click', () => openExpenseModal());
  document.getElementById('btn-new-expense-empty')?.addEventListener('click', () => openExpenseModal());

  container.querySelectorAll('[data-edit-exp]').forEach(btn => {
    btn.addEventListener('click', () => {
      const exp = state.expenses.find(e => e.id === Number(btn.dataset.editExp));
      if (exp) openExpenseModal(exp);
    });
  });

  container.querySelectorAll('[data-del-exp]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delExp);
      const exp = state.expenses.find(e => e.id === id);
      if (!confirm(`"${exp?.source}" (${formatGBP(exp?.amount)}) 지출 내역을 삭제할까요?`)) return;
      try {
        await deleteExpense(id);
        showToast('지출 내역이 삭제되었습니다.', 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });
}

export function openExpenseModal(existing = null) {
  const existingCats = existing ? getExpenseCategoriesForExpense(existing.id).map(c => c.id) : [];
  const selectedIds = new Set(existingCats);
  const defaultDate = existing?.expense_date || (state.selectedYear === new Date().getFullYear() ? todayISO() : `${state.selectedYear}-01-01`);

  let showInlineNewCat = false;

  const renderModalContent = () => {
    const categories = state.expenseCategories.filter(c => c.is_active || selectedIds.has(c.id));
    return `
      <div class="modal-header">
        <h3>${existing ? '지출 내역 수정' : '새 지출 입력'}</h3>
        <button class="btn-close" data-modal-close>✕</button>
      </div>
      <form id="expense-modal-form" class="form-stack">
        <div class="field">
          <label for="em-source">지출 내역 (Source)</label>
          <input id="em-source" type="text" required value="${escapeHtml(existing?.source || '')}" placeholder="예: Sun lunch groceries_Tesco, council tax, Fuel" />
        </div>

        <div class="form-row-2">
          <div class="field">
            <label for="em-amount">금액 (£)</label>
            <input id="em-amount" type="number" step="0.01" min="0" required value="${existing ? Number(existing.amount) : ''}" placeholder="0.00" inputmode="decimal" />
          </div>
          <div class="field">
            <label for="em-date">지출 일자 (Date)</label>
            <input id="em-date" type="date" required value="${escapeHtml(defaultDate)}" />
          </div>
        </div>

        <div class="field">
          <div class="field-label-row">
            <label>코드별 지출 항목 (다중 선택 가능 · ${selectedIds.size}개 선택됨)</label>
            <button type="button" id="btn-toggle-inline-cat" class="link-btn">+ 새 코드/항목 추가</button>
          </div>

          <div id="inline-new-cat-box" class="inline-subcard ${showInlineNewCat ? '' : 'hidden'}">
            <div class="inline-subcard-row">
              <input id="new-cat-code" type="text" placeholder="코드 (예: 222)" style="width:110px;" />
              <input id="new-cat-name" type="text" placeholder="항목명 (예: Youth Camp)" style="flex:1;" />
              <button type="button" id="btn-save-inline-cat" class="btn btn-primary btn-sm">추가</button>
            </div>
            <div class="color-swatches compact-swatches" style="margin-top:8px;">
              ${TAG_COLORS.slice(0, 10).map((c, i) => `
                <label class="swatch swatch-sm">
                  <input type="radio" name="inline-cat-color" value="${c}" ${i === 4 ? 'checked' : ''} />
                  <span style="background:${c}"></span>
                </label>
              `).join('')}
            </div>
          </div>

          <div class="multiselect-grid" id="em-cat-grid">
            ${categories.map(c => {
              const checked = selectedIds.has(c.id);
              return `
                <button type="button" class="multi-chip ${checked ? 'selected' : ''}" data-cat-id="${c.id}" style="--chip-color:${c.color};">
                  <span class="multi-check">${checked ? '✓' : '+'}</span>
                  <span>${escapeHtml(tagLabel(c))}</span>
                </button>
              `;
            }).join('')}
          </div>
          <div class="field-hint">여러 항목을 동시에 선택하면 예산 집계 시 선택된 항목 수로 균등 배분됩니다.</div>
        </div>

        <!-- Live Budget Impact Preview -->
        <div id="budget-impact-preview" class="impact-box hidden"></div>

        <div class="field">
          <label for="em-notes">메모 (선택)</label>
          <input id="em-notes" type="text" value="${escapeHtml(existing?.notes || '')}" placeholder="영수증 번호, 참고사항 등" />
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-ghost" data-modal-close>취소</button>
          <button type="submit" id="em-submit" class="btn btn-primary">${existing ? '수정 저장' : '지출 저장'}</button>
        </div>
      </form>
    `;
  };

  const close = openModal(renderModalContent(), { maxWidth: '600px' });

  const updateImpactPreview = () => {
    const previewEl = document.getElementById('budget-impact-preview');
    const amtInput = document.getElementById('em-amount');
    if (!previewEl || !amtInput) return;

    const newAmt = Number(amtInput.value) || 0;
    const selList = Array.from(selectedIds);
    if (selList.length === 0 || newAmt <= 0) {
      previewEl.classList.add('hidden');
      return;
    }

    const budgetSummary = getBudgetSummary();
    const rowByCat = new Map(budgetSummary.rows.map(r => [r.category.id, r]));
    const sharePerCat = newAmt / selList.length;

    // Subtract previous contribution if editing
    const prevCats = existing ? existingCats : [];
    const prevShare = (existing && prevCats.length) ? Number(existing.amount) / prevCats.length : 0;

    const lines = selList.map(cid => {
      const r = rowByCat.get(cid);
      if (!r || r.annualBudget <= 0) return null;
      const adjustedSpent = round2(r.spent - (prevCats.includes(cid) ? prevShare : 0) + sharePerCat);
      const pct = round2((adjustedSpent / r.annualBudget) * 100);
      const rem = round2(r.annualBudget - adjustedSpent);
      const remPct = round2((rem / r.annualBudget) * 100);
      const isOver = adjustedSpent > r.annualBudget;
      const isWarn = !isOver && (pct >= r.thresholdPct || remPct <= 10);

      return `
        <div class="impact-row ${isOver ? 'impact-danger' : isWarn ? 'impact-warn' : 'impact-ok'}">
          <span><strong>${escapeHtml(tagLabel(r.category))}</strong> 반영 후: ${formatGBPShort(adjustedSpent)} / ${formatGBPShort(r.annualBudget)} (${pct.toFixed(1)}%)</span>
          <span>${isOver
            ? `🚨 예산 초과 (${formatGBPShort(Math.abs(rem))})`
            : isWarn
              ? `⚠️ 잔여 ${remPct.toFixed(1)}% (10% 이하 경고!)`
              : `잔여 ${formatGBPShort(rem)}`}</span>
        </div>
      `;
    }).filter(Boolean);

    if (lines.length === 0) {
      previewEl.classList.add('hidden');
    } else {
      previewEl.innerHTML = `<div class="impact-title">실시간 예산 반영 미리보기</div>${lines.join('')}`;
      previewEl.classList.remove('hidden');
    }
  };

  const wireModalHandlers = () => {
    const grid = document.getElementById('em-cat-grid');
    grid?.querySelectorAll('[data-cat-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = Number(btn.dataset.catId);
        if (selectedIds.has(cid)) selectedIds.delete(cid);
        else selectedIds.add(cid);

        btn.classList.toggle('selected', selectedIds.has(cid));
        const chk = btn.querySelector('.multi-check');
        if (chk) chk.textContent = selectedIds.has(cid) ? '✓' : '+';
        const label = document.querySelector('.field-label-row label');
        if (label) label.textContent = `코드별 지출 항목 (다중 선택 가능 · ${selectedIds.size}개 선택됨)`;
        updateImpactPreview();
      });
    });

    document.getElementById('em-amount')?.addEventListener('input', updateImpactPreview);

    document.getElementById('btn-toggle-inline-cat')?.addEventListener('click', () => {
      showInlineNewCat = !showInlineNewCat;
      document.getElementById('inline-new-cat-box')?.classList.toggle('hidden', !showInlineNewCat);
      if (showInlineNewCat) document.getElementById('new-cat-code')?.focus();
    });

    document.getElementById('btn-save-inline-cat')?.addEventListener('click', async () => {
      const code = document.getElementById('new-cat-code')?.value.trim();
      const name = document.getElementById('new-cat-name')?.value.trim();
      const color = document.querySelector('input[name="inline-cat-color"]:checked')?.value || '#6366f1';
      if (!code || !name) {
        showToast('코드와 항목명을 모두 입력해 주세요.', 'error');
        return;
      }
      // Preserve form inputs before re-rendering modal grid
      const curSource = document.getElementById('em-source')?.value || '';
      const curAmt = document.getElementById('em-amount')?.value || '';
      const curDate = document.getElementById('em-date')?.value || defaultDate;
      const curNotes = document.getElementById('em-notes')?.value || '';

      try {
        const created = await createExpenseCategory({ code, name, color, fiscal_year: state.selectedYear });
        selectedIds.add(created.id);
        showInlineNewCat = false;
        showToast(`"${code}_${name}" 항목이 ${state.selectedYear}년 지출 코드에 추가되어 바로 선택되었습니다.`, 'success');

        // Re-render modal card keeping current inputs
        const card = document.querySelector('#active-modal-backdrop .modal-card');
        if (card) {
          card.innerHTML = renderModalContent();
          document.getElementById('em-source').value = curSource;
          document.getElementById('em-amount').value = curAmt;
          document.getElementById('em-date').value = curDate;
          document.getElementById('em-notes').value = curNotes;
          card.querySelectorAll('[data-modal-close]').forEach(b => b.addEventListener('click', close));
          wireModalHandlers();
          updateImpactPreview();
        }
      } catch (err) {
        showToast(`항목 추가 실패: ${err.message}`, 'error');
      }
    });

    document.getElementById('expense-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const source = document.getElementById('em-source').value.trim();
      const amount = Number(document.getElementById('em-amount').value);
      const expense_date = document.getElementById('em-date').value;
      const notes = document.getElementById('em-notes').value.trim();
      const category_ids = Array.from(selectedIds);

      if (category_ids.length === 0) {
        showToast('최소 1개 이상의 코드 항목을 선택해 주세요.', 'error');
        return;
      }

      const submitBtn = document.getElementById('em-submit');
      submitBtn.disabled = true;
      try {
        const yr = Number(expense_date.split('-')[0]);
        const mn = Number(expense_date.split('-')[1]);
        if (yr && yr !== state.selectedYear) state.selectedYear = yr;
        if (mn) state.expandedExpenseMonths[mn] = true;

        if (existing) {
          await updateExpense(existing.id, { source, amount, expense_date, category_ids, notes });
          showToast('지출 내역이 수정되었습니다.', 'success');
        } else {
          await createExpense({ source, amount, expense_date, category_ids, notes });
          // Check if any selected category crossed <=10% warning threshold!
          const updatedSummary = getBudgetSummary();
          const hitWarnings = updatedSummary.alerts.filter(a => category_ids.includes(a.category.id));
          if (hitWarnings.length > 0) {
            const names = hitWarnings.map(w => tagLabel(w.category)).join(', ');
            showToast(`⚠️ 예산 경고: ${names} 항목이 예산 잔여 10% 이하(또는 초과)입니다!`, 'warning', 5200);
          } else {
            showToast('지출 내역이 저장되었습니다.', 'success');
          }
        }
        close();
      } catch (err) {
        showToast(`저장 실패: ${err.message}`, 'error');
        submitBtn.disabled = false;
      }
    });
  };

  wireModalHandlers();
  updateImpactPreview();
}
