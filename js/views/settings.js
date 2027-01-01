import {
  state,
  MAX_UNDO_STEPS,
  AUTO_LOGOUT_OPTIONS,
  PERMISSION_PRESETS,
  isAdmin,
  canWriteTab,
  detectPresetKey,
  getMemberDisplayName,
  getPermissionSummaryLabel,
  getBudgetSummary,
  isLogUndoable,
  undoActivityLogById,
  notifyState,
  upsertBudgetsBatch,
  createExpenseCategory,
  copyExpenseCategoriesFromYear,
  deleteExpenseCategory,
  createOfferingType,
  copyOfferingTypesFromYear,
  deleteOfferingType,
  createDonor,
  bulkCreateDonors,
  copyDonorsFromYear,
  deleteDonor,
  inviteTeamMember,
  updateTeamMemberPermissions,
  updateMemberDisplayName,
  removeTeamMember,
  updateWorkspaceSettings,
  validateBackupJson,
  restoreFromJsonBackup,
} from '../state.js';
import { exportFullExcel } from '../exportExcel.js';
import {
  TAG_COLORS,
  escapeHtml,
  formatDateTime,
  formatGBPShort,
  openModal,
  renderPill,
  showToast,
  tagLabel,
} from '../utils.js';

export function renderSettingsView(container) {
  const year = state.selectedYear;
  const budgetSummary = getBudgetSummary();
  const admin = isAdmin();
  const canWriteSettings = canWriteTab('settings');
  const openSignup = state.workspaceSettings?.allow_open_signup !== false;
  const autoLogoutMinutes = Number(state.workspaceSettings?.auto_logout_minutes ?? 30);
  const autoLogoutLabel = AUTO_LOGOUT_OPTIONS.find(o => o.value === autoLogoutMinutes)?.label || `${autoLogoutMinutes}분 미활동 시`;

  container.innerHTML = `
    <div class="page-stack">
      ${!canWriteSettings ? `
        <div class="alert-box alert-warning">
          👁️ 현재 <strong>예산·설정 읽기 전용</strong> 권한입니다. 내용을 조회할 수 있으며, 수정은 쓰기 권한이 있는 담당자 또는 관리자가 진행할 수 있습니다.
        </div>
      ` : ''}

      <!-- 1. Admin Team & Per-Tab Permission Manager (Prominent for Admins!) -->
      ${admin ? `
        <section class="card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">🔐</span>
              <h2>멤버 및 탭별 접근 권한 관리</h2>
              <span class="card-hint">변경 즉시 해당 멤버 기기에 실시간 반영</span>
            </div>
          </div>

          <!-- Open Signup Default Policy & Auto-Logout Security Bar -->
          <div class="policy-bar">
            <div class="policy-text">
              <div class="policy-title">신규 멤버 가입 기본 권한: <strong>대시보드만 읽기</strong></div>
              <div class="policy-sub">
                ${openSignup
                  ? '허용됨 — 새 멤버가 회원가입하면 자동으로 [대시보드 읽기 전용]으로 등록되며, 아래에서 탭별 권한을 변경할 수 있습니다.'
                  : '초대 전용 — 아래에서 관리자가 미리 이메일을 초대한 멤버만 로그인/접근할 수 있습니다.'}
              </div>
            </div>
            <label class="switch-label">
              <input type="checkbox" id="toggle-open-signup" ${openSignup ? 'checked' : ''} />
              <span>신규 가입 자동 승인</span>
            </label>
          </div>

          <div class="policy-bar">
            <div class="policy-text">
              <div class="policy-title">⏱️ 자동 로그아웃 (보안 세션 제한)</div>
              <div class="policy-sub">
                ${autoLogoutMinutes > 0
                  ? `모든 기기(Mac Mini · MacBook · iPhone 16)에서 ${autoLogoutMinutes}분 동안 활동이 없으면 1분 전 안내 후 자동 로그아웃됩니다.`
                  : '현재 자동 로그아웃이 꺼져 있습니다. 보안을 위해 15~30분 설정을 권장합니다.'}
              </div>
            </div>
            <select id="select-auto-logout" class="filter-select" style="min-width:190px;">
              ${AUTO_LOGOUT_OPTIONS.map(opt => `
                <option value="${opt.value}" ${opt.value === autoLogoutMinutes ? 'selected' : ''}>${escapeHtml(opt.label)}</option>
              `).join('')}
            </select>
          </div>

          <!-- Invite New Member Form with Preset & Per-Tab Permissions -->
          <form id="invite-member-form" class="invite-box">
            <div class="invite-box-title">새 멤버 사전 초대 (기본: 대시보드만 읽기)</div>
            <div class="invite-top-row">
              <input id="invite-email" type="email" required placeholder="초대할 이메일 주소" style="flex:1.4;" />
              <input id="invite-name" type="text" placeholder="이름 (표시명)" style="flex:0.8;" />
              <select id="invite-preset" style="flex:1.1;">
                ${Object.entries(PERMISSION_PRESETS).map(([k, p]) => `
                  <option value="${k}" ${k === 'dashboard_only' ? 'selected' : ''}>${escapeHtml(p.label)}</option>
                `).join('')}
                <option value="custom">사용자 지정 (아래 탭별 선택)</option>
              </select>
              <button type="submit" class="btn btn-primary btn-sm">초대 추가</button>
            </div>
            <div class="perm-grid-4" id="invite-perm-grid">
              <div class="perm-cell">
                <label>📊 대시보드</label>
                <select id="inv-perm-dashboard">
                  <option value="none">접근 불가</option>
                  <option value="read" selected>읽기</option>
                </select>
              </div>
              <div class="perm-cell">
                <label>💚 수입·헌금</label>
                <select id="inv-perm-income">
                  <option value="none" selected>접근 불가</option>
                  <option value="read">읽기 전용</option>
                  <option value="write">읽기·쓰기</option>
                </select>
              </div>
              <div class="perm-cell">
                <label>🧾 지출</label>
                <select id="inv-perm-expenses">
                  <option value="none" selected>접근 불가</option>
                  <option value="read">읽기 전용</option>
                  <option value="write">읽기·쓰기</option>
                </select>
              </div>
              <div class="perm-cell">
                <label>⚙️ 예산·설정</label>
                <select id="inv-perm-settings">
                  <option value="none" selected>접근 불가</option>
                  <option value="read">읽기 전용</option>
                  <option value="write">읽기·쓰기</option>
                </select>
              </div>
            </div>
          </form>

          <!-- Registered Members & Live Permission Matrix -->
          <div class="member-cards-list">
            ${state.teamMembers.map(m => {
              const isSelf = (m.email || '').toLowerCase() === (state.user?.email || '').toLowerCase();
              const presetKey = detectPresetKey(m);
              const isAdmRow = m.role === 'admin';
              const summaryText = getPermissionSummaryLabel(m);
              const memberName = getMemberDisplayName(m);
              return `
                <div class="member-perm-card" data-member-card="${m.id}">
                  <div class="member-card-top">
                    <div style="flex:1;min-width:220px;">
                      <div class="member-name">
                        <span class="member-display-title">${escapeHtml(memberName)}</span>
                        ${isSelf ? '<span class="badge badge-ok">나</span>' : ''}
                        <span class="badge ${isAdmRow ? 'badge-ok' : 'badge-neutral'}">${isAdmRow ? 'Admin' : 'Member'}</span>
                        ${m.user_id ? '<span class="badge badge-ok">연결됨</span>' : '<span class="badge badge-warn">가입 대기</span>'}
                        <span class="badge badge-perm">${escapeHtml(summaryText)}</span>
                      </div>
                      <div class="member-email">${escapeHtml(m.email)}</div>
                      <div class="member-name-edit-row">
                        <label>표시 이름</label>
                        <input type="text" class="member-name-input" data-mname="${m.id}" value="${escapeHtml(memberName)}" placeholder="멤버 이름 입력" />
                        ${isSelf ? `<button type="button" class="btn btn-secondary btn-sm" data-save-self-name="${m.id}">이름 저장</button>` : ''}
                      </div>
                    </div>
                    <div class="member-card-actions">
                      ${!isSelf ? `
                        <button type="button" class="btn btn-primary btn-sm" data-save-member="${m.id}">저장</button>
                        <button type="button" class="btn-icon-sm text-rose" data-del-member="${m.id}">제거</button>
                      ` : '<span class="text-muted" style="font-size:0.78rem;">본인 관리자 계정</span>'}
                    </div>
                  </div>

                  ${!isSelf ? `
                    <div class="member-perm-controls">
                      <div class="perm-preset-row">
                        <label>빠른 프리셋</label>
                        <select class="member-preset-select" data-preset-for="${m.id}">
                          ${Object.entries(PERMISSION_PRESETS).map(([k, p]) => `
                            <option value="${k}" ${presetKey === k ? 'selected' : ''}>${escapeHtml(p.label)}</option>
                          `).join('')}
                          <option value="custom" ${presetKey === 'custom' ? 'selected' : ''}>사용자 지정 (직접 선택)</option>
                        </select>
                      </div>

                      <div class="perm-grid-4">
                        <div class="perm-cell">
                          <label>📊 대시보드</label>
                          <select data-mperm="${m.id}" data-field="perm_dashboard" ${isAdmRow ? 'disabled' : ''}>
                            <option value="none" ${m.perm_dashboard === 'none' ? 'selected' : ''}>접근 불가</option>
                            <option value="read" ${m.perm_dashboard === 'read' ? 'selected' : ''}>읽기</option>
                          </select>
                        </div>
                        <div class="perm-cell">
                          <label>💚 수입·헌금</label>
                          <select data-mperm="${m.id}" data-field="perm_income" ${isAdmRow ? 'disabled' : ''}>
                            <option value="none" ${m.perm_income === 'none' ? 'selected' : ''}>접근 불가</option>
                            <option value="read" ${m.perm_income === 'read' ? 'selected' : ''}>읽기 전용</option>
                            <option value="write" ${m.perm_income === 'write' ? 'selected' : ''}>읽기·쓰기</option>
                          </select>
                        </div>
                        <div class="perm-cell">
                          <label>🧾 지출</label>
                          <select data-mperm="${m.id}" data-field="perm_expenses" ${isAdmRow ? 'disabled' : ''}>
                            <option value="none" ${m.perm_expenses === 'none' ? 'selected' : ''}>접근 불가</option>
                            <option value="read" ${m.perm_expenses === 'read' ? 'selected' : ''}>읽기 전용</option>
                            <option value="write" ${m.perm_expenses === 'write' ? 'selected' : ''}>읽기·쓰기</option>
                          </select>
                        </div>
                        <div class="perm-cell">
                          <label>⚙️ 예산·설정</label>
                          <select data-mperm="${m.id}" data-field="perm_settings" ${isAdmRow ? 'disabled' : ''}>
                            <option value="none" ${m.perm_settings === 'none' ? 'selected' : ''}>접근 불가</option>
                            <option value="read" ${m.perm_settings === 'read' ? 'selected' : ''}>읽기 전용</option>
                            <option value="write" ${m.perm_settings === 'write' ? 'selected' : ''}>읽기·쓰기</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </section>
      ` : ''}

      <!-- 2. Annual Budgets Editor -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">🎯</span>
            <h2>${year}년 항목별 예산 (Annual Budget)</h2>
            <span class="card-hint">예산 잔여 10% 이하(90% 이상 사용) 시 자동 경고 표시</span>
          </div>
          ${canWriteSettings ? '<button id="btn-save-all-budgets" class="btn btn-primary btn-sm">예산 전체 저장</button>' : ''}
        </div>

        <div class="table-wrap">
          <table class="data-table budget-table">
            <thead>
              <tr>
                <th>지출 코드 항목</th>
                <th style="width:160px;">연간 예산 (£)</th>
                <th style="width:120px;">경고 기준 (%)</th>
                <th class="text-right">현재 사용액</th>
                <th class="text-right">잔여액</th>
                <th class="text-right">상태</th>
              </tr>
            </thead>
            <tbody>
              ${budgetSummary.rows.map(r => `
                <tr data-budget-row="${r.category.id}" data-spent="${r.spent}">
                  <td class="col-bcat">${renderPill(tagLabel(r.category), r.category.color)}</td>
                  <td class="col-bamt" data-mobile-label="연간 예산 (£)">
                    <input type="number" class="table-input budget-amount-input" data-cat-id="${r.category.id}"
                           step="1" min="0" value="${r.annualBudget || ''}" placeholder="0" inputmode="decimal"
                           ${canWriteSettings ? '' : 'disabled'} />
                  </td>
                  <td class="col-bthresh" data-mobile-label="경고 기준 (%)">
                    <input type="number" class="table-input budget-thresh-input" data-cat-id="${r.category.id}"
                           step="1" min="50" max="100" value="${r.thresholdPct || 90}"
                           ${canWriteSettings ? '' : 'disabled'} />
                  </td>
                  <td class="text-right col-bspent" data-mobile-label="사용"><strong>${formatGBPShort(r.spent)}</strong></td>
                  <td class="text-right budget-rem-cell col-brem ${r.annualBudget > 0 && r.remaining < 0 ? 'text-rose' : ''}" data-mobile-label="잔여">
                    ${r.annualBudget > 0 ? formatGBPShort(r.remaining) : '-'}
                  </td>
                  <td class="text-right budget-status-cell col-bstatus">
                    ${r.status === 'over'
                      ? '<span class="badge badge-danger">🚨 초과</span>'
                      : r.status === 'warning'
                        ? `<span class="badge badge-warn">⚠️ ≤10% (${r.usedPct.toFixed(0)}%)</span>`
                        : r.status === 'ok'
                          ? `<span class="badge badge-ok">${r.usedPct.toFixed(1)}% 사용</span>`
                          : '<span class="status-unbudgeted">예산 미입력</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr class="table-sum-row budget-sum-row">
                <td class="col-sum-label"><strong>전체 예산 합계</strong></td>
                <td class="col-sum-budget" data-mobile-label="총 예산"><strong id="budget-total-val">${formatGBPShort(budgetSummary.totalBudget)}</strong></td>
                <td class="col-sum-empty"></td>
                <td class="text-right col-sum-spent" data-mobile-label="총 사용"><strong id="budget-spent-total-val">${formatGBPShort(budgetSummary.totalExpensesAll)}</strong></td>
                <td class="text-right col-sum-rem" data-mobile-label="총 잔여"><strong id="budget-rem-total-val" class="${budgetSummary.totalBudget > 0 && budgetSummary.overallRemaining < 0 ? 'text-rose' : ''}">${budgetSummary.totalBudget > 0 ? formatGBPShort(budgetSummary.overallRemaining) : '-'}</strong></td>
                <td class="text-right col-sum-pct" data-mobile-label="사용률"><strong id="budget-pct-total-val">${budgetSummary.totalBudget > 0 ? `${budgetSummary.overallUsedPct.toFixed(1)}%` : '-'}</strong></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <!-- 3. Expense Categories & Offering Types (Per Fiscal Year!) -->
      <div class="settings-two-col">
        <section class="card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">🏷️</span>
              <h2>${year}년 지출 코드 · 항목 (${state.expenseCategories.length}개)</h2>
            </div>
            ${(() => {
              if (!canWriteSettings) return '';
              const otherYears = Object.entries(state.expenseCategoryCountsByYear || {})
                .map(([y, cnt]) => ({ y: Number(y), cnt: Number(cnt) }))
                .filter(item => item.y !== year && item.cnt > 0)
                .sort((a, b) => b.y - a.y);
              if (otherYears.length === 0) return '';
              const defaultSrc = otherYears.find(o => o.y === year - 1)?.y || otherYears[0].y;
              return `
                <div class="copy-donors-bar">
                  <select id="select-copy-cat-year" class="filter-select" style="height:32px;min-width:130px;">
                    ${otherYears.map(o => `<option value="${o.y}" ${o.y === defaultSrc ? 'selected' : ''}>${o.y}년 (${o.cnt}개)</option>`).join('')}
                  </select>
                  <button type="button" id="btn-copy-cats-year" class="btn btn-secondary btn-sm">📋 복사</button>
                </div>
              `;
            })()}
          </div>
          <p class="section-desc">연도별 독립 관리 · ${year}년 지출 입력 다중 선택(Select) 및 예산에 반영됩니다.</p>
          ${canWriteSettings ? `
            <form id="add-exp-cat-form" class="inline-form-stack">
              <div class="form-row-inline">
                <input id="set-cat-code" type="text" required placeholder="코드 (예: 222)" style="width:105px;" />
                <input id="set-cat-name" type="text" required placeholder="항목명 (예: Youth Camp)" style="flex:1;" />
                <button type="submit" class="btn btn-primary btn-sm">추가</button>
              </div>
              <div class="color-swatches compact-swatches">
                ${TAG_COLORS.slice(0, 10).map((c, i) => `
                  <label class="swatch swatch-sm">
                    <input type="radio" name="set-cat-color" value="${c}" ${i === 3 ? 'checked' : ''} />
                    <span style="background:${c}"></span>
                  </label>
                `).join('')}
              </div>
            </form>
          ` : ''}

          <div class="chip-list">
            ${state.expenseCategories.length === 0
              ? `<div class="empty-state-compact" style="width:100%;">아직 ${year}년 지출 코드가 비어 있습니다. 우측 상단 <strong>복사</strong>로 이전 연도 코드를 가져올 수 있습니다.</div>`
              : state.expenseCategories.map(c => `
                <div class="manage-chip">
                  ${renderPill(tagLabel(c), c.color)}
                  ${canWriteSettings ? `<button class="chip-del" data-del-exp-cat="${c.id}" title="${year}년에서 삭제">✕</button>` : ''}
                </div>
              `).join('')}
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">💚</span>
              <h2>${year}년 헌금 종류 (${state.offeringTypes.length}종)</h2>
            </div>
            ${(() => {
              if (!canWriteSettings) return '';
              const otherYears = Object.entries(state.offeringTypeCountsByYear || {})
                .map(([y, cnt]) => ({ y: Number(y), cnt: Number(cnt) }))
                .filter(item => item.y !== year && item.cnt > 0)
                .sort((a, b) => b.y - a.y);
              if (otherYears.length === 0) return '';
              const defaultSrc = otherYears.find(o => o.y === year - 1)?.y || otherYears[0].y;
              return `
                <div class="copy-donors-bar">
                  <select id="select-copy-ot-year" class="filter-select" style="height:32px;min-width:130px;">
                    ${otherYears.map(o => `<option value="${o.y}" ${o.y === defaultSrc ? 'selected' : ''}>${o.y}년 (${o.cnt}종)</option>`).join('')}
                  </select>
                  <button type="button" id="btn-copy-ots-year" class="btn btn-secondary btn-sm">📋 복사</button>
                </div>
              `;
            })()}
          </div>
          <p class="section-desc">연도별 독립 관리 · ${year}년 수입 탭 헌금 Select 드롭다운에 반영됩니다.</p>
          ${canWriteSettings ? `
            <form id="add-offering-type-form" class="inline-form-stack">
              <div class="form-row-inline">
                <input id="set-ot-name" type="text" required placeholder="헌금 종류 (예: 건축헌금(입금))" style="flex:1;" />
                <select id="set-ot-method" style="width:92px;">
                  <option value="deposit">입금</option>
                  <option value="cash">현금</option>
                  <option value="card">카드</option>
                </select>
                <button type="submit" class="btn btn-primary btn-sm">추가</button>
              </div>
              <div class="color-swatches compact-swatches">
                ${TAG_COLORS.slice(0, 10).map((c, i) => `
                  <label class="swatch swatch-sm">
                    <input type="radio" name="set-ot-color" value="${c}" ${i === 0 ? 'checked' : ''} />
                    <span style="background:${c}"></span>
                  </label>
                `).join('')}
              </div>
            </form>
          ` : ''}

          <div class="chip-list">
            ${state.offeringTypes.length === 0
              ? `<div class="empty-state-compact" style="width:100%;">아직 ${year}년 헌금 종류가 비어 있습니다. 우측 상단 <strong>복사</strong>로 이전 연도 항목을 가져올 수 있습니다.</div>`
              : state.offeringTypes.map(ot => `
                <div class="manage-chip">
                  ${renderPill(ot.name, ot.color)}
                  ${canWriteSettings ? `<button class="chip-del" data-del-ot="${ot.id}" title="${year}년에서 삭제">✕</button>` : ''}
                </div>
              `).join('')}
          </div>
        </section>
      </div>

      <!-- 4. Donors List Manager (Per Fiscal Year!) -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">👥</span>
            <h2>${year}년 헌금 드린 사람 명단 (${state.donors.length}명)</h2>
            <span class="card-hint">매년 독립 관리 · 떠난 분은 삭제하고 새로 오신 분을 추가하세요</span>
          </div>
          ${(() => {
            if (!canWriteSettings) return '';
            const otherYears = Object.entries(state.donorCountsByYear || {})
              .map(([y, cnt]) => ({ y: Number(y), cnt: Number(cnt) }))
              .filter(item => item.y !== year && item.cnt > 0)
              .sort((a, b) => b.y - a.y);
            if (otherYears.length === 0) return '';
            const defaultSrc = otherYears.find(o => o.y === year - 1)?.y || otherYears[0].y;
            return `
              <div class="copy-donors-bar">
                <select id="select-copy-donor-year" class="filter-select" style="height:34px;min-width:145px;">
                  ${otherYears.map(o => `
                    <option value="${o.y}" ${o.y === defaultSrc ? 'selected' : ''}>${o.y}년 명단 (${o.cnt}명)</option>
                  `).join('')}
                </select>
                <button type="button" id="btn-copy-donors-year" class="btn btn-secondary btn-sm">📋 ${year}년으로 복사</button>
              </div>
            `;
          })()}
        </div>

        ${canWriteSettings ? `
          <div class="settings-two-col">
            <form id="add-single-donor-form" class="form-stack">
              <label style="font-size:0.84rem;font-weight:600;">${year}년 개별 추가</label>
              <div class="form-row-inline">
                <input id="set-donor-name" type="text" required placeholder="이름 입력 (예: 홍길동 또는 홍길동+김영희)" style="flex:1;" />
                <button type="submit" class="btn btn-primary btn-sm">추가</button>
              </div>
            </form>

            <form id="bulk-donor-form" class="form-stack">
              <label style="font-size:0.84rem;font-weight:600;">${year}년 여러 명 일괄 추가 (줄바꿈 또는 쉼표 구분)</label>
              <div class="form-row-inline">
                <textarea id="set-donor-bulk" rows="2" placeholder="홍길동, 김철수, 이영희..." style="flex:1;"></textarea>
                <button type="submit" class="btn btn-secondary btn-sm">일괄 등록</button>
              </div>
            </form>
          </div>
        ` : ''}

        <div class="chip-list" style="margin-top:14px;">
          ${state.donors.length === 0
            ? `<div class="empty-state-compact" style="width:100%;">아직 ${year}년 헌금자 명단이 비어 있습니다. 우측 상단 <strong>명단 복사</strong>로 이전 연도 명단을 가져온 뒤 수정해 보세요!</div>`
            : state.donors.map(d => `
              <div class="manage-chip donor-manage-chip">
                <span>${escapeHtml(d.name)}</span>
                ${canWriteSettings ? `<button class="chip-del" data-del-donor="${d.id}" title="${year}년 명단에서 삭제">✕</button>` : ''}
              </div>
            `).join('')}
        </div>
      </section>

      <!-- 5. Activity Log (Member Edit Audit Trail + 10-Step Undo!) -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">📜</span>
            <h2>변경 로그 (Activity Log)</h2>
            <span class="card-hint">쓰기 권한 멤버의 모든 추가·수정·삭제 기록 · 최근 ${MAX_UNDO_STEPS}개 작업 되돌리기 가능</span>
          </div>
          <div class="filter-pills" role="group" aria-label="로그 필터">
            <button type="button" class="pill-tab ${state.logFilter === 'members' ? 'active' : ''}" data-log-filter="members">멤버 변경 로그 (관리자 제외)</button>
            <button type="button" class="pill-tab ${state.logFilter === 'all' ? 'active' : ''}" data-log-filter="all">전체 로그</button>
          </div>
        </div>

        ${(() => {
          const logs = state.logFilter === 'members'
            ? state.activityLogs.filter(l => l.actor_role !== 'admin')
            : state.activityLogs;
          const undoableIds = new Set(
            logs.filter(l => isLogUndoable(l)).slice(0, MAX_UNDO_STEPS).map(l => l.id)
          );

          if (logs.length === 0) {
            return `
              <div class="empty-state-compact">
                ${state.logFilter === 'members'
                  ? '아직 관리자 외 쓰기 권한 멤버가 수정하거나 입력한 기록이 없습니다.'
                  : '아직 기록된 변경 로그가 없습니다.'}
              </div>
            `;
          }

          const actionBadge = (act) => {
            if (act === 'create') return '<span class="badge badge-ok">추가</span>';
            if (act === 'update') return '<span class="badge badge-perm">수정</span>';
            if (act === 'delete') return '<span class="badge badge-danger">삭제</span>';
            return '<span class="badge badge-warn">실행취소</span>';
          };

          return `
            <div class="table-wrap">
              <table class="data-table log-table">
                <thead>
                  <tr>
                    <th style="width:165px;">일시</th>
                    <th style="width:160px;">멤버</th>
                    <th style="width:82px;">작업</th>
                    <th>변경 내용</th>
                    <th class="text-right" style="width:110px;">되돌리기</th>
                  </tr>
                </thead>
                <tbody>
                  ${logs.map(l => {
                    const canUndoRow = (admin || l.actor_user_id === state.user?.id) && undoableIds.has(l.id);
                    return `
                      <tr class="${l.is_undone ? 'log-row-undone' : ''}">
                        <td class="nowrap text-muted col-log-time" style="font-size:0.8rem;">${formatDateTime(l.created_at)}</td>
                        <td class="col-log-actor">
                          <div class="log-actor">
                            <strong>${escapeHtml(l.actor_name)}</strong>
                            ${l.actor_role === 'admin' ? '<span class="badge badge-neutral" style="font-size:0.66rem;">Admin</span>' : ''}
                          </div>
                          <div class="log-email">${escapeHtml(l.actor_email)}</div>
                        </td>
                        <td class="col-log-action">${actionBadge(l.action)}</td>
                        <td class="log-summary-cell col-log-summary">${escapeHtml(l.summary)}</td>
                        <td class="text-right nowrap col-log-undo">
                          ${l.is_undone
                            ? `<span class="status-unbudgeted">취소됨${l.undone_by_name ? ` (${escapeHtml(l.undone_by_name)})` : ''}</span>`
                            : canUndoRow
                              ? `<button type="button" class="btn-icon-sm" data-undo-log="${l.id}">↩ 취소</button>`
                              : '<span class="text-muted">-</span>'}
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `;
        })()}
      </section>

      <!-- 6. Backup & Excel Export (Admin Only for Export/Restore) -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">📊</span>
            <h2>${admin ? 'Excel 내보내기 & 클라우드 동기화 정보' : '클라우드 동기화 정보'}</h2>
          </div>
        </div>
        <div class="${admin ? 'settings-two-col' : ''}">
          ${admin ? `
            <div class="export-actions">
              <button id="btn-settings-excel" class="btn btn-primary" style="width:100%;">📥 ${year}년 회계 내역 Excel (.xlsx) 다운로드</button>
              <button id="btn-settings-json" class="btn btn-secondary" style="width:100%;">💾 JSON 원본 백업 다운로드</button>
              <button id="btn-settings-restore-json" class="btn btn-restore" style="width:100%;">📤 JSON 백업 파일에서 복원 (Restore)</button>
              <input id="input-restore-json-file" type="file" accept=".json,application/json" class="hidden" />
            </div>
          ` : ''}
          <div class="sync-info-box">
            <div><strong>내 계정:</strong> ${escapeHtml(getMemberDisplayName())} (${escapeHtml(state.user?.email || '')} · ${escapeHtml(getPermissionSummaryLabel(state.member))})</div>
            <div><strong>자동 로그아웃:</strong> ⏱️ ${escapeHtml(autoLogoutLabel)}</div>
            <div><strong>Supabase Cloud:</strong> bkc-finance (London eu-west-2)</div>
            <div><strong>실시간 동기화 상태:</strong> ${state.syncStatus === 'SUBSCRIBED' ? '🟢 실시간 연결됨' : '🟡 연결 확인 중'}</div>
            <div><strong>iPhone 16 앱 설치:</strong> Safari 공유 버튼 → <strong>홈 화면에 추가</strong></div>
            ${!admin ? '<div><strong>파일 다운로드:</strong> 🔒 Excel 및 JSON 백업/복원은 관리자(Admin) 전용입니다.</div>' : ''}
          </div>
        </div>
      </section>
    </div>
  `;

  // ---------- Admin Permission Handlers ----------
  if (admin) {
    // Open signup toggle
    document.getElementById('toggle-open-signup')?.addEventListener('change', async (e) => {
      try {
        await updateWorkspaceSettings({ allow_open_signup: e.target.checked });
        showToast(
          e.target.checked
            ? '신규 가입 멤버에게 [대시보드만 읽기] 기본 권한이 자동 부여됩니다.'
            : '초대된 이메일만 가입/접근할 수 있도록 변경되었습니다.',
          'success'
        );
      } catch (err) {
        showToast(`설정 저장 실패: ${err.message}`, 'error');
      }
    });

    // Auto-logout timeout selector
    document.getElementById('select-auto-logout')?.addEventListener('change', async (e) => {
      const minutes = Number(e.target.value);
      try {
        await updateWorkspaceSettings({ auto_logout_minutes: minutes });
        showToast(
          minutes > 0
            ? `자동 로그아웃 시간이 ${minutes}분으로 설정되었습니다.`
            : '자동 로그아웃이 해제되었습니다.',
          'success'
        );
      } catch (err) {
        showToast(`자동 로그아웃 설정 실패: ${err.message}`, 'error');
      }
    });

    // Invite form preset <-> tab dropdown sync
    const invPreset = document.getElementById('invite-preset');
    const invDash = document.getElementById('inv-perm-dashboard');
    const invInc = document.getElementById('inv-perm-income');
    const invExp = document.getElementById('inv-perm-expenses');
    const invSet = document.getElementById('inv-perm-settings');

    const applyInvitePreset = (key) => {
      const p = PERMISSION_PRESETS[key];
      if (!p) return;
      const isAdm = p.role === 'admin';
      invDash.value = p.perm_dashboard;
      invInc.value = p.perm_income;
      invExp.value = p.perm_expenses;
      invSet.value = p.perm_settings;
      [invDash, invInc, invExp, invSet].forEach(el => { el.disabled = isAdm; });
    };

    invPreset?.addEventListener('change', () => {
      if (invPreset.value === 'custom') {
        [invDash, invInc, invExp, invSet].forEach(el => { el.disabled = false; });
      } else {
        applyInvitePreset(invPreset.value);
      }
    });

    [invDash, invInc, invExp, invSet].forEach(el => {
      el?.addEventListener('change', () => {
        invPreset.value = detectPresetKey({
          role: 'member',
          perm_dashboard: invDash.value,
          perm_income: invInc.value,
          perm_expenses: invExp.value,
          perm_settings: invSet.value,
        });
      });
    });

    document.getElementById('invite-member-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('invite-email').value.trim();
      const display_name = document.getElementById('invite-name').value.trim();
      const role = invPreset.value === 'admin' ? 'admin' : 'member';
      try {
        await inviteTeamMember({
          email,
          display_name,
          role,
          perm_dashboard: invDash.value,
          perm_income: invInc.value,
          perm_expenses: invExp.value,
          perm_settings: invSet.value,
        });
        showToast(`${email} 멤버가 초대되었습니다.`, 'success');
      } catch (err) {
        showToast(`초대 실패: ${err.message}`, 'error');
      }
    });

    // Existing member preset <-> individual tab selects
    container.querySelectorAll('.member-preset-select').forEach(presetEl => {
      const mid = presetEl.dataset.presetFor;
      const getFieldEl = (field) => container.querySelector(`[data-mperm="${mid}"][data-field="${field}"]`);

      presetEl.addEventListener('change', () => {
        const key = presetEl.value;
        const fields = ['perm_dashboard', 'perm_income', 'perm_expenses', 'perm_settings'].map(getFieldEl);
        if (key === 'custom') {
          fields.forEach(el => { if (el) el.disabled = false; });
          return;
        }
        const p = PERMISSION_PRESETS[key];
        if (!p) return;
        const isAdm = p.role === 'admin';
        getFieldEl('perm_dashboard').value = p.perm_dashboard;
        getFieldEl('perm_income').value = p.perm_income;
        getFieldEl('perm_expenses').value = p.perm_expenses;
        getFieldEl('perm_settings').value = p.perm_settings;
        fields.forEach(el => { if (el) el.disabled = isAdm; });
      });

      ['perm_dashboard', 'perm_income', 'perm_expenses', 'perm_settings'].forEach(field => {
        getFieldEl(field)?.addEventListener('change', () => {
          presetEl.value = detectPresetKey({
            role: 'member',
            perm_dashboard: getFieldEl('perm_dashboard').value,
            perm_income: getFieldEl('perm_income').value,
            perm_expenses: getFieldEl('perm_expenses').value,
            perm_settings: getFieldEl('perm_settings').value,
          });
        });
      });
    });

    // Save own display name (Admin)
    container.querySelectorAll('[data-save-self-name]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const mid = Number(btn.dataset.saveSelfName);
        const nameInput = container.querySelector(`[data-mname="${mid}"]`);
        const newName = nameInput?.value.trim() || '';
        if (!newName) {
          showToast('표시 이름을 입력해 주세요.', 'error');
          return;
        }
        btn.disabled = true;
        try {
          await updateMemberDisplayName(mid, newName);
          showToast(`이름이 "${newName}"(으)로 저장되었습니다.`, 'success');
        } catch (err) {
          showToast(`이름 저장 실패: ${err.message}`, 'error');
          btn.disabled = false;
        }
      });
    });

    // Save member name & permissions button
    container.querySelectorAll('[data-save-member]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const mid = Number(btn.dataset.saveMember);
        const nameInput = container.querySelector(`[data-mname="${mid}"]`);
        const presetEl = container.querySelector(`[data-preset-for="${mid}"]`);
        const getVal = (field) => container.querySelector(`[data-mperm="${mid}"][data-field="${field}"]`)?.value;
        const role = presetEl?.value === 'admin' ? 'admin' : 'member';
        btn.disabled = true;
        btn.textContent = '저장 중...';
        try {
          await updateTeamMemberPermissions(mid, {
            display_name: nameInput?.value ?? undefined,
            role,
            perm_dashboard: getVal('perm_dashboard') || 'none',
            perm_income: getVal('perm_income') || 'none',
            perm_expenses: getVal('perm_expenses') || 'none',
            perm_settings: getVal('perm_settings') || 'none',
          });
          showToast('멤버 이름과 권한이 저장되어 실시간으로 반영되었습니다.', 'success');
        } catch (err) {
          showToast(`저장 실패: ${err.message}`, 'error');
          btn.disabled = false;
          btn.textContent = '저장';
        }
      });
    });

    container.querySelectorAll('[data-del-member]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('이 멤버의 접근 권한을 완전히 제거할까요?')) return;
        try {
          await removeTeamMember(Number(btn.dataset.delMember));
          showToast('멤버가 제거되었습니다.', 'info');
        } catch (err) {
          showToast(`제거 실패: ${err.message}`, 'error');
        }
      });
    });
  }

  // ---------- Budget & Lists Handlers ----------
  const saveBudgetsBtn = document.getElementById('btn-save-all-budgets');
  const recalcBudgetTableLive = (markDirty = false) => {
    const rows = container.querySelectorAll('tr[data-budget-row]');
    let totalBudgetLive = 0;
    const totalSpentAll = budgetSummary.totalExpensesAll;

    rows.forEach(tr => {
      const cid = Number(tr.dataset.budgetRow);
      const spent = Number(tr.dataset.spent || 0);
      const amtEl = tr.querySelector(`.budget-amount-input[data-cat-id="${cid}"]`);
      const threshEl = tr.querySelector(`.budget-thresh-input[data-cat-id="${cid}"]`);
      const remCell = tr.querySelector('.budget-rem-cell');
      const statusCell = tr.querySelector('.budget-status-cell');

      const annual = Math.max(0, Number(amtEl?.value || 0));
      const thresh = Math.min(100, Math.max(50, Number(threshEl?.value || 90)));
      totalBudgetLive += annual;

      const rem = Math.round((annual - spent) * 100) / 100;
      const pct = annual > 0 ? (spent / annual) * 100 : 0;
      const remPct = annual > 0 ? (rem / annual) * 100 : null;

      if (remCell) {
        remCell.textContent = annual > 0 ? formatGBPShort(rem) : '-';
        remCell.classList.toggle('text-rose', annual > 0 && rem < 0);
      }
      if (statusCell) {
        if (annual <= 0) {
          statusCell.innerHTML = '<span class="status-unbudgeted">예산 미입력</span>';
        } else if (spent > annual) {
          statusCell.innerHTML = '<span class="badge badge-danger">🚨 초과</span>';
        } else if (pct >= thresh || remPct <= (100 - thresh)) {
          statusCell.innerHTML = `<span class="badge badge-warn">⚠️ ≤10% (${pct.toFixed(0)}%)</span>`;
        } else {
          statusCell.innerHTML = `<span class="badge badge-ok">${pct.toFixed(1)}% 사용</span>`;
        }
      }
    });

    const totalBudgetEl = document.getElementById('budget-total-val');
    const totalRemEl = document.getElementById('budget-rem-total-val');
    const totalPctEl = document.getElementById('budget-pct-total-val');
    const overallRem = Math.round((totalBudgetLive - totalSpentAll) * 100) / 100;
    const overallPct = totalBudgetLive > 0 ? (totalSpentAll / totalBudgetLive) * 100 : 0;

    if (totalBudgetEl) totalBudgetEl.textContent = formatGBPShort(totalBudgetLive);
    if (totalRemEl) {
      totalRemEl.textContent = totalBudgetLive > 0 ? formatGBPShort(overallRem) : '-';
      totalRemEl.classList.toggle('text-rose', totalBudgetLive > 0 && overallRem < 0);
    }
    if (totalPctEl) totalPctEl.textContent = totalBudgetLive > 0 ? `${overallPct.toFixed(1)}%` : '-';

    if (markDirty && saveBudgetsBtn) {
      saveBudgetsBtn.classList.add('btn-dirty');
      saveBudgetsBtn.textContent = '예산 전체 저장 ●';
    }
  };

  container.querySelectorAll('.budget-amount-input, .budget-thresh-input').forEach(input => {
    input.addEventListener('input', () => recalcBudgetTableLive(true));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveBudgetsBtn?.click();
      }
    });
  });

  saveBudgetsBtn?.addEventListener('click', async () => {
    saveBudgetsBtn.disabled = true;
    saveBudgetsBtn.textContent = '저장 중...';
    try {
      const amtInputs = container.querySelectorAll('.budget-amount-input');
      const rowsToSave = [];
      amtInputs.forEach(input => {
        const cid = Number(input.dataset.catId);
        const val = Math.max(0, Number(input.value || 0));
        const threshEl = container.querySelector(`.budget-thresh-input[data-cat-id="${cid}"]`);
        const thresh = Math.min(100, Math.max(50, Number(threshEl?.value || 90)));
        rowsToSave.push({
          fiscal_year: year,
          category_id: cid,
          annual_budget: val,
          warning_threshold_pct: thresh,
        });
      });
      await upsertBudgetsBatch(rowsToSave);
      showToast(`${year}년 예산이 Supabase에 저장되었습니다!`, 'success');
    } catch (err) {
      showToast(`예산 저장 실패: ${err.message}`, 'error');
      saveBudgetsBtn.disabled = false;
      saveBudgetsBtn.textContent = '예산 전체 저장';
    }
  });

  document.getElementById('btn-copy-cats-year')?.addEventListener('click', async () => {
    const srcYear = Number(document.getElementById('select-copy-cat-year')?.value);
    if (!srcYear) return;
    if (!confirm(`${srcYear}년 지출 코드·항목을 ${year}년으로 복사할까요?`)) return;
    const btn = document.getElementById('btn-copy-cats-year');
    btn.disabled = true;
    btn.textContent = '복사 중...';
    try {
      const { copiedCount } = await copyExpenseCategoriesFromYear(srcYear, year);
      showToast(
        copiedCount > 0
          ? `${srcYear}년 지출 코드 ${copiedCount}개를 ${year}년으로 복사했습니다.`
          : `${srcYear}년 지출 코드가 이미 ${year}년에 모두 등록되어 있습니다.`,
        copiedCount > 0 ? 'success' : 'info'
      );
    } catch (err) {
      showToast(`복사 실패: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '📋 복사';
    }
  });

  document.getElementById('btn-copy-ots-year')?.addEventListener('click', async () => {
    const srcYear = Number(document.getElementById('select-copy-ot-year')?.value);
    if (!srcYear) return;
    if (!confirm(`${srcYear}년 헌금 종류를 ${year}년으로 복사할까요?`)) return;
    const btn = document.getElementById('btn-copy-ots-year');
    btn.disabled = true;
    btn.textContent = '복사 중...';
    try {
      const { copiedCount } = await copyOfferingTypesFromYear(srcYear, year);
      showToast(
        copiedCount > 0
          ? `${srcYear}년 헌금 종류 ${copiedCount}종을 ${year}년으로 복사했습니다.`
          : `${srcYear}년 헌금 종류가 이미 ${year}년에 모두 등록되어 있습니다.`,
        copiedCount > 0 ? 'success' : 'info'
      );
    } catch (err) {
      showToast(`복사 실패: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '📋 복사';
    }
  });

  document.getElementById('add-exp-cat-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('set-cat-code').value.trim();
    const name = document.getElementById('set-cat-name').value.trim();
    const color = document.querySelector('input[name="set-cat-color"]:checked')?.value || '#6366f1';
    try {
      await createExpenseCategory({ code, name, color, fiscal_year: year });
      showToast(`"${code}_${name}" 항목이 ${year}년 지출 코드에 추가되었습니다.`, 'success');
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-del-exp-cat]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(`이 지출 코드 항목을 ${year}년에서만 삭제할까요? (다른 연도 코드와 예산에는 영향이 없습니다)`)) return;
      try {
        await deleteExpenseCategory(Number(btn.dataset.delExpCat));
        showToast(`${year}년 지출 항목이 삭제되었습니다.`, 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });

  document.getElementById('add-offering-type-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('set-ot-name').value.trim();
    const payment_method = document.getElementById('set-ot-method')?.value || 'deposit';
    const color = document.querySelector('input[name="set-ot-color"]:checked')?.value || '#e11d48';
    try {
      await createOfferingType({ name, color, payment_method, fiscal_year: year });
      showToast(`"${name}" 항목이 ${year}년 헌금 종류에 추가되었습니다.`, 'success');
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-del-ot]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(`이 헌금 종류를 ${year}년에서만 삭제할까요? (다른 연도에는 영향을 주지 않습니다)`)) return;
      try {
        await deleteOfferingType(Number(btn.dataset.delOt));
        showToast(`${year}년 헌금 종류에서 삭제되었습니다.`, 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });

  document.getElementById('btn-copy-donors-year')?.addEventListener('click', async () => {
    const srcYear = Number(document.getElementById('select-copy-donor-year')?.value);
    if (!srcYear) return;
    if (!confirm(`${srcYear}년 헌금자 명단을 ${year}년 명단으로 복사할까요? (이미 있는 이름은 중복 없이 유지됩니다)`)) return;
    const btn = document.getElementById('btn-copy-donors-year');
    btn.disabled = true;
    btn.textContent = '복사 중...';
    try {
      const { copiedCount } = await copyDonorsFromYear(srcYear, year);
      if (copiedCount > 0) {
        showToast(`${srcYear}년 명단에서 ${copiedCount}명을 ${year}년으로 복사했습니다! 이제 떠난 분을 삭제하거나 새 분을 추가하세요.`, 'success', 4500);
      } else {
        showToast(`${srcYear}년 명단이 이미 ${year}년에 모두 등록되어 있습니다.`, 'info');
      }
    } catch (err) {
      showToast(`명단 복사 실패: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = `📋 ${year}년으로 복사`;
    }
  });

  document.getElementById('add-single-donor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('set-donor-name').value.trim();
    try {
      await createDonor({ name, fiscal_year: year });
      showToast(`"${name}" 님이 ${year}년 헌금자 명단에 추가되었습니다.`, 'success');
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });

  document.getElementById('bulk-donor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = document.getElementById('set-donor-bulk').value;
    const names = raw.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    if (!names.length) return;
    try {
      const count = await bulkCreateDonors(names, year);
      showToast(`${count}명의 헌금자가 ${year}년 명단에 등록되었습니다.`, 'success');
    } catch (err) {
      showToast(`일괄 등록 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-del-donor]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(`이 헌금자를 ${year}년 명단에서만 삭제할까요? (다른 연도 명단에는 영향을 주지 않습니다)`)) return;
      try {
        await deleteDonor(Number(btn.dataset.delDonor));
        showToast(`${year}년 명단에서 삭제되었습니다.`, 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });

  // ---------- Activity Log Filter & Undo Handlers ----------
  container.querySelectorAll('[data-log-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.logFilter = btn.dataset.logFilter;
      notifyState();
    });
  });

  container.querySelectorAll('[data-undo-log]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const logId = Number(btn.dataset.undoLog);
      if (!confirm('이 변경 작업을 원래 상태로 되돌릴까요?')) return;
      btn.disabled = true;
      btn.textContent = '취소 중...';
      try {
        const summary = await undoActivityLogById(logId);
        showToast(`↩ 되돌리기 완료: ${summary}`, 'success', 4000);
      } catch (err) {
        showToast(`되돌리기 실패: ${err.message}`, 'error');
        btn.disabled = false;
        btn.textContent = '↩ 취소';
      }
    });
  });

  const downloadJsonBackup = (filenameSuffix = 'backup') => {
    if (!isAdmin()) {
      showToast('JSON 백업 다운로드는 관리자(Admin)만 사용할 수 있습니다.', 'error');
      return;
    }
    const backup = {
      app: 'BKC Finance',
      version: 1,
      exportedAt: new Date().toISOString(),
      fiscalYear: state.selectedYear,
      offeringTypes: state.offeringTypes,
      donors: state.donors,
      incomeBatches: state.incomeBatches,
      incomeItems: state.incomeItems,
      expenseCategories: state.expenseCategories,
      budgets: state.budgets,
      expenses: state.expenses,
      expenseLinks: state.expenseLinks,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BKC_Finance_${state.selectedYear}_${filenameSuffix}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (admin) {
    document.getElementById('btn-settings-excel')?.addEventListener('click', exportFullExcel);
    document.getElementById('btn-settings-json')?.addEventListener('click', () => {
      downloadJsonBackup('backup');
      showToast('JSON 백업 파일이 다운로드되었습니다.', 'success');
    });

    const restoreBtn = document.getElementById('btn-settings-restore-json');
    const fileInput = document.getElementById('input-restore-json-file');

    restoreBtn?.addEventListener('click', () => {
      if (fileInput) {
        fileInput.value = '';
        fileInput.click();
      }
    });

    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const validated = validateBackupJson(parsed);
        openRestorePreviewModal(file.name, validated, parsed, downloadJsonBackup);
      } catch (err) {
        showToast(`백업 파일 읽기 실패: ${err.message}`, 'error', 4500);
      }
    });
  }
}

function openRestorePreviewModal(fileName, backup, rawParsed, downloadSafetyBackup) {
  const close = openModal(`
    <div class="modal-header">
      <h3>📤 JSON 백업 파일 복원</h3>
      <button class="btn-close" data-modal-close>✕</button>
    </div>
    <div class="form-stack">
      <div class="restore-preview-box">
        <div class="restore-file-meta">
          <div><strong>파일명:</strong> ${escapeHtml(fileName)}</div>
          <div><strong>백업 연도:</strong> ${backup.fiscalYear}년</div>
          ${backup.exportedAt ? `<div><strong>백업 일시:</strong> ${formatDateTime(backup.exportedAt)}</div>` : ''}
        </div>
        <div class="restore-counts-grid">
          <div class="restore-stat"><span>수입 시트</span><strong>${backup.incomeBatches.length}건</strong></div>
          <div class="restore-stat"><span>헌금 세부</span><strong>${backup.incomeItems.length}건</strong></div>
          <div class="restore-stat"><span>지출 내역</span><strong>${backup.expenses.length}건</strong></div>
          <div class="restore-stat"><span>연간 예산</span><strong>${backup.budgets.length}건</strong></div>
          <div class="restore-stat"><span>지출 코드</span><strong>${backup.expenseCategories.length}개</strong></div>
          <div class="restore-stat"><span>헌금자</span><strong>${backup.donors.length}명</strong></div>
        </div>
      </div>

      <div class="field">
        <label>복원 방식 선택</label>
        <label class="restore-option-card">
          <input type="radio" name="restore-mode" value="merge" checked />
          <div>
            <div class="restore-opt-title">병합 복원 (권장 · 안전)</div>
            <div class="restore-opt-desc">현재 데이터를 삭제하지 않고 누락된 항목만 안전하게 추가합니다. (동일 날짜·항목 중복 자동 제외)</div>
          </div>
        </label>
        <label class="restore-option-card restore-option-danger">
          <input type="radio" name="restore-mode" value="replace_year" />
          <div>
            <div class="restore-opt-title">${backup.fiscalYear}년 덮어쓰기 복원 (완전 복원)</div>
            <div class="restore-opt-desc">${backup.fiscalYear}년의 기존 수입·지출·예산을 지우고 이 백업 파일 시점으로 완전히 복원합니다. (다른 연도는 유지)</div>
          </div>
        </label>
      </div>

      <label id="restore-safety-wrap" class="switch-label hidden" style="padding:10px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;white-space:normal;">
        <input type="checkbox" id="chk-safety-backup" checked />
        <span style="font-size:0.82rem;color:#92400e;">덮어쓰기 전, 현재 데이터를 안전 JSON 백업 파일로 자동 다운로드</span>
      </label>

      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-modal-close>취소</button>
        <button type="button" id="btn-confirm-restore" class="btn btn-primary">복원 실행</button>
      </div>
    </div>
  `, { maxWidth: '540px' });

  const safetyWrap = document.getElementById('restore-safety-wrap');
  const confirmBtn = document.getElementById('btn-confirm-restore');

  document.querySelectorAll('input[name="restore-mode"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const isReplace = radio.value === 'replace_year' && radio.checked;
      safetyWrap?.classList.toggle('hidden', !isReplace);
      if (confirmBtn) {
        confirmBtn.textContent = isReplace ? `${backup.fiscalYear}년 덮어쓰기 복원 실행` : '병합 복원 실행';
      }
    });
  });

  confirmBtn?.addEventListener('click', async () => {
    const mode = document.querySelector('input[name="restore-mode"]:checked')?.value || 'merge';
    if (mode === 'replace_year') {
      if (!confirm(`정말 ${backup.fiscalYear}년의 기존 수입·지출·예산 데이터를 이 백업 파일로 완전히 덮어쓰시겠습니까?`)) {
        return;
      }
      if (document.getElementById('chk-safety-backup')?.checked) {
        downloadSafetyBackup(`pre_restore_${Date.now()}`);
      }
    }

    confirmBtn.disabled = true;
    confirmBtn.textContent = '복원 중...';
    try {
      const { year, stats } = await restoreFromJsonBackup(rawParsed, { mode });
      close();
      const dupMsg = stats.skippedDuplicates > 0 ? ` (중복 ${stats.skippedDuplicates}건 건너뜀)` : '';
      showToast(
        `${year}년 백업 복원 완료! 수입 ${stats.incomeBatches}건(세부 ${stats.incomeItems}건), 지출 ${stats.expenses}건, 예산 ${stats.budgets}건${dupMsg}`,
        'success',
        5500
      );
    } catch (err) {
      showToast(`복원 실패: ${err.message}`, 'error', 5000);
      confirmBtn.disabled = false;
      confirmBtn.textContent = '복원 실행';
    }
  });
}
