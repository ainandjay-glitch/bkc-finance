import {
  state,
  canWriteTab,
  notifyState,
  getItemsForBatch,
  getBatchEffectiveTotal,
  getBatchMethodBreakdown,
  createIncomeBatch,
  updateIncomeBatch,
  deleteIncomeBatch,
  addIncomeItem,
  updateIncomeItem,
  deleteIncomeItem,
  createDonor,
  copyDonorsFromYear,
  createOfferingType,
  copyOfferingTypesFromYear,
} from '../state.js';
import {
  MONTHS,
  TAG_COLORS,
  escapeHtml,
  formatDateDisplay,
  formatGBP,
  getISOWeekNumber,
  getQuarter,
  openModal,
  renderPill,
  showToast,
  tagLabel,
  todayISO,
} from '../utils.js';

export function renderIncomeView(container) {
  const canWrite = canWriteTab('income');
  const typeMap = new Map(state.offeringTypes.map(t => [t.id, t]));
  const donorMap = new Map(state.donors.map(d => [d.id, d]));

  const filteredBatches = state.incomeBatches
    .filter(b => {
      const mNum = b.entry_month || Number((b.entry_date || '').split('-')[1]) || 1;
      if (state.incomeQuarter !== 'all' && getQuarter(mNum) !== Number(state.incomeQuarter)) {
        return false;
      }
      if (state.incomeSearch.trim()) {
        const q = state.incomeSearch.trim().toLowerCase();
        const items = getItemsForBatch(b.id);
        const matchBatch = (b.title || '').toLowerCase().includes(q)
          || (b.notes || '').toLowerCase().includes(q);
        const matchItem = items.some(it => {
          const dn = (donorMap.get(it.donor_id)?.name || '').toLowerCase();
          const ot = (typeMap.get(it.offering_type_id)?.name || '').toLowerCase();
          return dn.includes(q) || ot.includes(q);
        });
        if (!matchBatch && !matchItem) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const da = a.entry_date || '';
      const db = b.entry_date || '';
      const cmp = da.localeCompare(db);
      if (state.incomeBatchSort === 'date_desc') {
        return cmp !== 0 ? -cmp : b.id - a.id;
      }
      return cmp !== 0 ? cmp : a.id - b.id;
    });

  const selectedBatch = state.selectedBatchId
    ? state.incomeBatches.find(b => b.id === state.selectedBatchId)
    : null;

  const totalFilteredIncome = filteredBatches.reduce((s, b) => s + getBatchEffectiveTotal(b), 0);

  if (selectedBatch) {
    renderBatchDetailSheet(container, selectedBatch, { typeMap, donorMap, canWrite });
    return;
  }

  container.innerHTML = `
    <div class="page-stack">
      <div class="section-toolbar">
        <div class="toolbar-left">
          <div class="filter-pills">
            ${['all', 1, 2, 3, 4].map(q => `
              <button type="button" class="pill-tab ${String(state.incomeQuarter) === String(q) ? 'active' : ''}" data-inc-q="${q}">
                ${q === 'all' ? 'All' : `Q${q}`}
              </button>
            `).join('')}
          </div>
          <input type="search" id="income-search" class="search-input" placeholder="헌금명 또는 헌금자 검색..." value="${escapeHtml(state.incomeSearch)}" />
          <div class="filter-pills" role="group" aria-label="날짜 정렬">
            <button type="button" class="pill-tab ${state.incomeBatchSort === 'date_asc' ? 'active' : ''}" data-batch-sort="date_asc">날짜순 ↑</button>
            <button type="button" class="pill-tab ${state.incomeBatchSort === 'date_desc' ? 'active' : ''}" data-batch-sort="date_desc">최신순 ↓</button>
          </div>
        </div>
        <div class="toolbar-right">
          ${!canWrite ? '<span class="badge badge-neutral">👁️ 읽기 전용</span>' : ''}
          <div class="toolbar-total">합계 <strong>${formatGBP(totalFilteredIncome)}</strong></div>
          ${canWrite ? '<button id="btn-new-income-batch" class="btn btn-primary">+ 새 수입 / 주일헌금</button>' : ''}
        </div>
      </div>

      ${filteredBatches.length === 0 ? `
        <div class="card empty-state">
          <div class="empty-icon">💚</div>
          <h3>${state.selectedYear}년 수입 내역이 아직 없습니다</h3>
          <p>예: <code>WK40_주일헌금</code> 처럼 주간 헌금 또는 수입 항목을 만들고, 안에서 헌금 종류와 헌금자별 금액을 빠르게 입력할 수 있습니다.</p>
          ${canWrite ? '<button id="btn-new-income-empty" class="btn btn-primary">+ 첫 수입 / 주일헌금 등록하기</button>' : ''}
        </div>
      ` : `
        <div class="card table-card">
          <div class="table-wrap">
            <table class="data-table income-list-table">
              <thead>
                <tr>
                  <th>Title (항목명)</th>
                  <th>
                    <button type="button" class="th-sort-btn" id="btn-toggle-date-sort" title="날짜 정렬 전환">
                      Date ${state.incomeBatchSort === 'date_asc' ? '↑' : '↓'}
                    </button>
                  </th>
                  <th>Month</th>
                  <th class="text-right">건수</th>
                  <th class="text-right">Amount (SUM)</th>
                  <th class="text-right">관리</th>
                </tr>
              </thead>
              <tbody>
                ${filteredBatches.map(b => {
                  const items = getItemsForBatch(b.id);
                  const total = getBatchEffectiveTotal(b);
                  const mObj = MONTHS[(b.entry_month || 1) - 1];
                  return `
                    <tr class="clickable-row" data-open-batch="${b.id}">
                      <td class="col-title">
                        <div class="row-title-cell">
                          <span class="doc-icon">📄</span>
                          <strong>${escapeHtml(b.title)}</strong>
                        </div>
                      </td>
                      <td class="col-date">${formatDateDisplay(b.entry_date)}</td>
                      <td class="col-month">
                        <span class="month-inline">
                          <span class="month-dot-sm" style="border-color:${mObj?.color || '#64748b'};"></span>
                          ${mObj ? mObj.name : ''}
                        </span>
                      </td>
                      <td class="text-right text-muted col-count">${items.length > 0 ? `${items.length}건` : '일괄'}</td>
                      <td class="text-right col-amount"><strong class="text-emerald">${formatGBP(total)}</strong></td>
                      <td class="text-right col-actions" onclick="event.stopPropagation()">
                        <button class="btn-icon-sm" title="열기" data-open-batch="${b.id}">열기</button>
                        ${canWrite ? `<button class="btn-icon-sm text-rose" title="삭제" data-del-batch="${b.id}">삭제</button>` : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    </div>
  `;

  container.querySelectorAll('[data-inc-q]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.incomeQuarter = btn.dataset.incQ === 'all' ? 'all' : Number(btn.dataset.incQ);
      notifyState();
    });
  });

  container.querySelectorAll('[data-batch-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.incomeBatchSort = btn.dataset.batchSort;
      notifyState();
    });
  });

  document.getElementById('btn-toggle-date-sort')?.addEventListener('click', () => {
    state.incomeBatchSort = state.incomeBatchSort === 'date_asc' ? 'date_desc' : 'date_asc';
    notifyState();
  });

  const searchInput = document.getElementById('income-search');
  searchInput?.addEventListener('input', (e) => {
    state.incomeSearch = e.target.value;
    notifyState();
    // Restore focus after re-render
    const next = document.getElementById('income-search');
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  document.getElementById('btn-new-income-batch')?.addEventListener('click', () => openNewBatchModal());
  document.getElementById('btn-new-income-empty')?.addEventListener('click', () => openNewBatchModal());

  container.querySelectorAll('[data-open-batch]').forEach(el => {
    el.addEventListener('click', () => {
      state.selectedBatchId = Number(el.dataset.openBatch);
      notifyState();
    });
  });

  container.querySelectorAll('[data-del-batch]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delBatch);
      const batch = state.incomeBatches.find(b => b.id === id);
      if (!confirm(`"${batch?.title}" 수입 내역과 포함된 세부 헌금 항목을 모두 삭제할까요?`)) return;
      try {
        await deleteIncomeBatch(id);
        showToast('수입 내역이 삭제되었습니다.', 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });
}

// Notion Image 2 Style Itemized Offering Sheet!
function renderBatchDetailSheet(container, batch, { typeMap, donorMap, canWrite }) {
  const items = getItemsForBatch(batch.id);
  const mObj = MONTHS[(batch.entry_month || 1) - 1];
  const { deposit: batchDeposit, cash: batchCash, card: batchCard, total } = getBatchMethodBreakdown(batch);

  const activeOfferingTypes = state.offeringTypes.filter(o => o.is_active);
  const activeDonors = state.donors.filter(d => d.is_active);
  const sortMode = state.incomeItemSort || 'type_grouped';

  const getTypeSortOrder = (otId) => {
    const ot = typeMap.get(otId);
    return ot ? (Number(ot.sort_order) || 999) : 9999;
  };
  const getTypeName = (otId) => typeMap.get(otId)?.name || '기타 헌금';

  const renderItemRow = (it, displayIdx) => {
    const ot = typeMap.get(it.offering_type_id);
    const dn = donorMap.get(it.donor_id);
    return `
      <tr class="offering-item-row">
        <td class="text-muted col-idx">${displayIdx}</td>
        <td class="col-otype">${ot ? renderPill(ot.name, ot.color) : '<span class="text-muted">-</span>'}</td>
        <td class="col-donor"><span class="donor-chip">${escapeHtml(dn ? dn.name : '-')}</span></td>
        <td class="text-right col-amount"><strong>${formatGBP(it.amount)}</strong></td>
        <td class="text-muted col-memo">${escapeHtml(it.memo || '')}</td>
        ${canWrite ? `
          <td class="text-right nowrap col-actions">
            <button class="btn-icon-sm" data-edit-item="${it.id}">수정</button>
            <button class="btn-icon-sm text-rose" data-del-item="${it.id}">삭제</button>
          </td>
        ` : ''}
      </tr>
    `;
  };

  let tbodyHtml = '';
  if (items.length === 0) {
    tbodyHtml = `
      <tr>
        <td colspan="${canWrite ? 6 : 5}" class="empty-table-cell">
          ${canWrite ? '위 입력줄에서 헌금 종류 · 헌금 드린 사람 · 금액을 입력해 첫 항목을 추가해 보세요!' : '등록된 세부 헌금 내역이 없습니다.'}
        </td>
      </tr>
    `;
  } else if (sortMode === 'type_grouped') {
    // Group and sort items by offering type sort_order, then donor/id
    const groupedMap = new Map();
    const sorted = [...items].sort((a, b) => {
      const ordDiff = getTypeSortOrder(a.offering_type_id) - getTypeSortOrder(b.offering_type_id);
      if (ordDiff !== 0) return ordDiff;
      const nameDiff = getTypeName(a.offering_type_id).localeCompare(getTypeName(b.offering_type_id), 'ko');
      if (nameDiff !== 0) return nameDiff;
      return a.id - b.id;
    });

    for (const it of sorted) {
      const key = it.offering_type_id || 0;
      if (!groupedMap.has(key)) groupedMap.set(key, []);
      groupedMap.get(key).push(it);
    }

    let runningIndex = 1;
    const parts = [];
    for (const [otId, groupItems] of groupedMap.entries()) {
      const ot = typeMap.get(otId);
      const groupSum = groupItems.reduce((s, x) => s + Number(x.amount || 0), 0);
      parts.push(`
        <tr class="group-header-row">
          <td colspan="3">
            <div class="group-header-left">
              ${ot ? renderPill(ot.name, ot.color) : '<span class="tag-pill">미분류</span>'}
              <span class="group-count">${groupItems.length}건</span>
            </div>
          </td>
          <td class="text-right"><strong class="group-subtotal">${formatGBP(groupSum)}</strong></td>
          <td colspan="${canWrite ? 2 : 1}"></td>
        </tr>
      `);
      for (const it of groupItems) {
        parts.push(renderItemRow(it, runningIndex++));
      }
    }
    tbodyHtml = parts.join('');
  } else {
    const sorted = sortMode === 'amount_desc'
      ? [...items].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0) || a.id - b.id)
      : [...items];
    tbodyHtml = sorted.map((it, idx) => renderItemRow(it, idx + 1)).join('');
  }

  container.innerHTML = `
    <div class="page-stack">
      <div class="detail-topbar">
        <button id="btn-back-batches" class="btn btn-ghost btn-sm">← 수입 목록으로</button>
        <div class="detail-topbar-actions">
          ${canWrite ? `
            <button id="btn-edit-batch-meta" class="btn btn-secondary btn-sm">정보 수정</button>
            <button id="btn-quick-add-type" class="btn btn-secondary btn-sm">+ ${state.selectedYear}년 헌금 종류 추가</button>
            <button id="btn-quick-add-donor" class="btn btn-secondary btn-sm">+ ${state.selectedYear}년 헌금자 추가</button>
            ${activeOfferingTypes.length <= 1 && (state.offeringTypeCountsByYear?.[state.selectedYear - 1] || 0) > 0
              ? `<button id="btn-income-copy-prev-ots" class="btn btn-restore btn-sm">📋 ${state.selectedYear - 1}년 헌금종류 복사</button>`
              : ''}
            ${activeDonors.length <= 1 && (state.donorCountsByYear?.[state.selectedYear - 1] || 0) > 0
              ? `<button id="btn-income-copy-prev-donors" class="btn btn-restore btn-sm">📋 ${state.selectedYear - 1}년 명단 복사</button>`
              : ''}
          ` : '<span class="badge badge-neutral">👁️ 읽기 전용</span>'}
        </div>
      </div>

      <!-- Notion Page Header Metadata -->
      <div class="card notion-sheet-head">
        <h1 class="notion-title">${escapeHtml(batch.title)}</h1>
        <div class="notion-props">
          <div class="prop-row">
            <span class="prop-label">Amount</span>
            <span class="prop-val">
              <strong class="text-emerald" style="font-size:1.05rem;">${formatGBP(total)}</strong>
              <span class="badge badge-ok" style="margin-left:6px;">입금 ${formatGBP(batchDeposit)}</span>
              <span class="badge badge-teal" style="margin-left:4px;">현금 ${formatGBP(batchCash)}</span>
              <span class="badge badge-indigo" style="margin-left:4px;">카드 ${formatGBP(batchCard)}</span>
              <span class="text-muted" style="margin-left:6px;">(${items.length}건 자동 합계)</span>
            </span>
          </div>
          <div class="prop-row">
            <span class="prop-label">Date</span>
            <span class="prop-val">${formatDateDisplay(batch.entry_date)}</span>
          </div>
          <div class="prop-row">
            <span class="prop-label">Month</span>
            <span class="prop-val">
              <span class="month-inline">
                <span class="month-dot-sm" style="border-color:${mObj?.color || '#64748b'};"></span>
                ${mObj ? `${mObj.name} (${mObj.ko})` : ''}
              </span>
            </span>
          </div>
          ${batch.notes ? `
            <div class="prop-row">
              <span class="prop-label">Notes</span>
              <span class="prop-val">${escapeHtml(batch.notes)}</span>
            </div>
          ` : ''}
        </div>
      </div>

      <!-- Itemized Offering Table (Image 2) -->
      <div class="card table-card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">📋</span>
            <h2>헌금 세부 내역</h2>
          </div>
          <div class="sheet-header-right">
            <div class="filter-pills" role="group" aria-label="정렬 기준">
              <button type="button" class="pill-tab ${sortMode === 'type_grouped' ? 'active' : ''}" data-item-sort="type_grouped">종류별 모아보기</button>
              <button type="button" class="pill-tab ${sortMode === 'entered' ? 'active' : ''}" data-item-sort="entered">입력순</button>
              <button type="button" class="pill-tab ${sortMode === 'amount_desc' ? 'active' : ''}" data-item-sort="amount_desc">금액순</button>
            </div>
            <div class="sum-chip">SUM <strong>${formatGBP(total)}</strong></div>
          </div>
        </div>

        <!-- Inline Quick-Add Form (Fast Entry on Desktop & iPhone 16) -->
        ${canWrite ? `
          <form id="quick-add-item-form" class="inline-entry-bar">
            <div class="inline-field">
              <label>헌금 종류</label>
              <select id="new-item-type" required>
                ${activeOfferingTypes.map(ot => `<option value="${ot.id}">${escapeHtml(ot.name)}</option>`).join('')}
              </select>
            </div>
            <div class="inline-field">
              <label>${state.selectedYear}년 헌금 드린 사람</label>
              <select id="new-item-donor" required>
                <option value="">선택하세요...</option>
                ${activeDonors.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('')}
              </select>
            </div>
            <div class="inline-field inline-field-amt">
              <label>금액 (£)</label>
              <input id="new-item-amount" type="number" step="0.01" min="0" required placeholder="0.00" inputmode="decimal" />
            </div>
            <div class="inline-field inline-field-memo">
              <label>메모 (선택)</label>
              <input id="new-item-memo" type="text" placeholder="선택 입력" />
            </div>
            <button type="submit" id="btn-add-item-submit" class="btn btn-primary inline-submit-btn">+ 추가</button>
          </form>
        ` : ''}

        <div class="table-wrap">
          <table class="data-table offering-table">
            <thead>
              <tr>
                <th style="width:42px;">#</th>
                <th>헌금</th>
                <th>헌금 드린 사람</th>
                <th class="text-right">금액</th>
                <th>메모</th>
                ${canWrite ? '<th class="text-right" style="width:118px;">관리</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${tbodyHtml}
            </tbody>
            <tfoot>
              <tr class="table-sum-row">
                <td colspan="3" class="text-right"><strong>SUM</strong></td>
                <td class="text-right"><strong class="sum-total-val">${formatGBP(total)}</strong></td>
                <td colspan="${canWrite ? 2 : 1}"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-back-batches')?.addEventListener('click', () => {
    state.selectedBatchId = null;
    notifyState();
  });

  document.getElementById('btn-edit-batch-meta')?.addEventListener('click', () => openNewBatchModal(batch));
  document.getElementById('btn-quick-add-donor')?.addEventListener('click', () => openQuickAddDonorModal());
  document.getElementById('btn-quick-add-type')?.addEventListener('click', () => openQuickAddOfferingTypeModal());
  document.getElementById('btn-income-copy-prev-ots')?.addEventListener('click', async () => {
    const prevYr = state.selectedYear - 1;
    if (!confirm(`${prevYr}년 헌금 종류를 ${state.selectedYear}년으로 복사할까요?`)) return;
    try {
      const { copiedCount } = await copyOfferingTypesFromYear(prevYr, state.selectedYear);
      showToast(`${prevYr}년 헌금 종류 ${copiedCount}종을 ${state.selectedYear}년으로 복사했습니다.`, 'success');
    } catch (err) {
      showToast(`복사 실패: ${err.message}`, 'error');
    }
  });
  document.getElementById('btn-income-copy-prev-donors')?.addEventListener('click', async () => {
    const prevYr = state.selectedYear - 1;
    if (!confirm(`${prevYr}년 헌금자 명단을 ${state.selectedYear}년으로 복사할까요?`)) return;
    try {
      const { copiedCount } = await copyDonorsFromYear(prevYr, state.selectedYear);
      showToast(`${prevYr}년 명단에서 ${copiedCount}명을 ${state.selectedYear}년으로 복사했습니다.`, 'success');
    } catch (err) {
      showToast(`명단 복사 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-item-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.incomeItemSort = btn.dataset.itemSort;
      notifyState();
    });
  });

  // Inline Quick Add Item
  const form = document.getElementById('quick-add-item-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const typeId = Number(document.getElementById('new-item-type').value);
    const donorId = Number(document.getElementById('new-item-donor').value);
    const amount = Number(document.getElementById('new-item-amount').value);
    const memo = document.getElementById('new-item-memo').value.trim();

    if (!donorId) {
      showToast('헌금 드린 사람을 선택해 주세요.', 'error');
      return;
    }
    const submitBtn = document.getElementById('btn-add-item-submit');
    submitBtn.disabled = true;
    try {
      await addIncomeItem({
        batch_id: batch.id,
        offering_type_id: typeId,
        donor_id: donorId,
        amount,
        memo,
      });
      showToast(`£${amount.toFixed(2)} 항목이 추가되었습니다.`, 'success');
      // Keep offering type selected & focus donor for rapid consecutive entry!
      const nextType = document.getElementById('new-item-type');
      const nextDonor = document.getElementById('new-item-donor');
      if (nextType) nextType.value = String(typeId);
      if (nextDonor) nextDonor.focus();
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
      submitBtn.disabled = false;
    }
  });

  // Delete item
  container.querySelectorAll('[data-del-item]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delItem);
      if (!confirm('이 헌금 항목을 삭제할까요?')) return;
      try {
        await deleteIncomeItem(id);
        showToast('항목이 삭제되었습니다.', 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });

  // Edit item modal
  container.querySelectorAll('[data-edit-item]').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = items.find(i => i.id === Number(btn.dataset.editItem));
      if (item) openEditItemModal(item);
    });
  });
}

function openNewBatchModal(existing = null) {
  const defaultDate = existing?.entry_date || (state.selectedYear === new Date().getFullYear() ? todayISO() : `${state.selectedYear}-01-01`);
  const wk = getISOWeekNumber(defaultDate);
  const defaultTitle = existing?.title || `WK${String(wk).padStart(2, '0')}_주일헌금`;

  const close = openModal(`
    <div class="modal-header">
      <h3>${existing ? '수입 정보 수정' : '새 수입 / 주일헌금 등록'}</h3>
      <button class="btn-close" data-modal-close>✕</button>
    </div>
    <form id="batch-modal-form" class="form-stack">
      <div class="field">
        <label for="bm-title">항목명 (Title)</label>
        <input id="bm-title" type="text" required value="${escapeHtml(defaultTitle)}" placeholder="예: WK40_주일헌금" />
      </div>
      <div class="field">
        <label for="bm-date">날짜 (Date)</label>
        <input id="bm-date" type="date" required value="${escapeHtml(defaultDate)}" />
      </div>
      <div class="field">
        <label for="bm-manual">일괄 금액 (£ · 선택사항)</label>
        <input id="bm-manual" type="number" step="0.01" min="0" value="${existing?.manual_amount ?? ''}" placeholder="세부 헌금 내역을 입력할 경우 비워두세요 (자동 SUM 계산)" inputmode="decimal" />
      </div>
      <div class="field">
        <label for="bm-notes">메모 (선택)</label>
        <textarea id="bm-notes" rows="2" placeholder="특이사항 메모">${escapeHtml(existing?.notes || '')}</textarea>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-modal-close>취소</button>
        <button type="submit" class="btn btn-primary">${existing ? '저장' : '만들고 헌금 내역 입력 →'}</button>
      </div>
    </form>
  `);

  // Auto-update WK title when date changes (only for new batch if user hasn't customized)
  const dateInput = document.getElementById('bm-date');
  const titleInput = document.getElementById('bm-title');
  if (!existing && dateInput && titleInput) {
    let touched = false;
    titleInput.addEventListener('input', () => { touched = true; });
    dateInput.addEventListener('change', () => {
      if (!touched && dateInput.value) {
        const w = getISOWeekNumber(dateInput.value);
        titleInput.value = `WK${String(w).padStart(2, '0')}_주일헌금`;
      }
    });
  }

  document.getElementById('batch-modal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      title: document.getElementById('bm-title').value.trim(),
      entry_date: document.getElementById('bm-date').value,
      tag_id: null,
      manual_amount: document.getElementById('bm-manual').value,
      notes: document.getElementById('bm-notes').value.trim(),
    };
    try {
      const yr = Number(payload.entry_date.split('-')[0]);
      if (yr && yr !== state.selectedYear) {
        state.selectedYear = yr;
      }
      if (existing) {
        await updateIncomeBatch(existing.id, {
          title: payload.title,
          entry_date: payload.entry_date,
          manual_amount: payload.manual_amount !== '' ? Number(payload.manual_amount) : null,
          notes: payload.notes || null,
        });
        showToast('수입 정보가 수정되었습니다.', 'success');
      } else {
        const created = await createIncomeBatch(payload);
        state.selectedBatchId = created.id;
        notifyState();
        showToast('수입 항목이 생성되었습니다. 세부 헌금 내역을 입력해 주세요.', 'success');
      }
      close();
    } catch (err) {
      showToast(`저장 실패: ${err.message}`, 'error');
    }
  });
}

function openEditItemModal(item) {
  const close = openModal(`
    <div class="modal-header">
      <h3>헌금 세부 항목 수정</h3>
      <button class="btn-close" data-modal-close>✕</button>
    </div>
    <form id="edit-item-form" class="form-stack">
      <div class="field">
        <label>헌금 종류</label>
        <select id="ei-type" required>
          ${state.offeringTypes.map(ot => `<option value="${ot.id}" ${ot.id === item.offering_type_id ? 'selected' : ''}>${escapeHtml(ot.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>헌금 드린 사람</label>
        <select id="ei-donor" required>
          ${state.donors.map(d => `<option value="${d.id}" ${d.id === item.donor_id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>금액 (£)</label>
        <input id="ei-amount" type="number" step="0.01" min="0" required value="${Number(item.amount)}" inputmode="decimal" />
      </div>
      <div class="field">
        <label>메모</label>
        <input id="ei-memo" type="text" value="${escapeHtml(item.memo || '')}" />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-modal-close>취소</button>
        <button type="submit" class="btn btn-primary">저장</button>
      </div>
    </form>
  `);

  document.getElementById('edit-item-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await updateIncomeItem(item.id, {
        offering_type_id: Number(document.getElementById('ei-type').value),
        donor_id: Number(document.getElementById('ei-donor').value),
        amount: Number(document.getElementById('ei-amount').value),
        memo: document.getElementById('ei-memo').value.trim() || null,
      });
      showToast('수정되었습니다.', 'success');
      close();
    } catch (err) {
      showToast(`수정 실패: ${err.message}`, 'error');
    }
  });
}

function openQuickAddDonorModal() {
  const yr = state.selectedYear;
  const close = openModal(`
    <div class="modal-header">
      <h3>${yr}년 새 헌금자 추가</h3>
      <button class="btn-close" data-modal-close>✕</button>
    </div>
    <form id="quick-donor-form" class="form-stack">
      <div class="field">
        <label for="qd-name">이름 (부부 합산 표기 가능)</label>
        <input id="qd-name" type="text" required placeholder="예: 홍길동 또는 홍길동+김영희" autofocus />
      </div>
      <div class="field">
        <label for="qd-note">메모 (선택)</label>
        <input id="qd-note" type="text" placeholder="선택 입력" />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-modal-close>취소</button>
        <button type="submit" class="btn btn-primary">${yr}년 목록에 추가</button>
      </div>
    </form>
  `, { maxWidth: '420px' });

  document.getElementById('quick-donor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('qd-name').value.trim();
    const note = document.getElementById('qd-note').value.trim();
    try {
      await createDonor({ name, note, fiscal_year: yr });
      showToast(`"${name}" 님이 ${yr}년 헌금자 선택 목록에 추가되었습니다.`, 'success');
      close();
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });
}

function openQuickAddOfferingTypeModal() {
  const yr = state.selectedYear;
  const close = openModal(`
    <div class="modal-header">
      <h3>${yr}년 새 헌금 종류 추가</h3>
      <button class="btn-close" data-modal-close>✕</button>
    </div>
    <form id="quick-otype-form" class="form-stack">
      <div class="field">
        <label for="qot-name">헌금 종류명</label>
        <input id="qot-name" type="text" required placeholder="예: 건축헌금(입금), 부활절헌금(현금)" autofocus />
      </div>
      <div class="field">
        <label for="qot-method">입금 / 현금 / 카드 구분</label>
        <select id="qot-method">
          <option value="deposit">입금 (Income 입금에 집계)</option>
          <option value="cash">현금 (Income 현금에 집계)</option>
          <option value="card">카드 (Income 카드에 집계)</option>
        </select>
      </div>
      <div class="field">
        <label>태그 색상</label>
        <div class="color-swatches">
          ${TAG_COLORS.map((c, i) => `
            <label class="swatch">
              <input type="radio" name="qot-color" value="${c}" ${i === 0 ? 'checked' : ''} />
              <span style="background:${c}"></span>
            </label>
          `).join('')}
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-modal-close>취소</button>
        <button type="submit" class="btn btn-primary">추가</button>
      </div>
    </form>
  `, { maxWidth: '420px' });

  document.getElementById('quick-otype-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('qot-name').value.trim();
    const payment_method = document.getElementById('qot-method')?.value || 'deposit';
    const color = document.querySelector('input[name="qot-color"]:checked')?.value || '#e11d48';
    try {
      await createOfferingType({ name, color, payment_method, fiscal_year: yr });
      showToast(`"${name}" 항목이 ${yr}년 헌금 종류에 추가되었습니다.`, 'success');
      close();
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });
}
