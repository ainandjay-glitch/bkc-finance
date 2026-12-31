import {
  state,
  getBudgetSummary,
  upsertBudget,
  createExpenseCategory,
  deleteExpenseCategory,
  createOfferingType,
  deleteOfferingType,
  createDonor,
  bulkCreateDonors,
  deleteDonor,
  createIncomeTag,
  inviteTeamMember,
  removeTeamMember,
} from '../state.js';
import { exportFullExcel } from '../exportExcel.js';
import {
  TAG_COLORS,
  escapeHtml,
  formatGBPShort,
  renderPill,
  showToast,
  tagLabel,
} from '../utils.js';

export function renderSettingsView(container) {
  const year = state.selectedYear;
  const budgetSummary = getBudgetSummary();
  const isAdmin = state.member?.role === 'admin';

  container.innerHTML = `
    <div class="page-stack">
      <!-- 1. Annual Budgets Editor -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">🎯</span>
            <h2>${year}년 항목별 예산 (Annual Budget)</h2>
            <span class="card-hint">예산 잔여 10% 이하(90% 이상 사용) 시 자동 경고 표시</span>
          </div>
          <button id="btn-save-all-budgets" class="btn btn-primary btn-sm">예산 전체 저장</button>
        </div>

        <div class="table-wrap">
          <table class="data-table">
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
                <tr data-budget-row="${r.category.id}">
                  <td>${renderPill(tagLabel(r.category), r.category.color)}</td>
                  <td>
                    <input type="number" class="table-input budget-amount-input" data-cat-id="${r.category.id}"
                           step="1" min="0" value="${r.annualBudget || ''}" placeholder="0" inputmode="decimal" />
                  </td>
                  <td>
                    <input type="number" class="table-input budget-thresh-input" data-cat-id="${r.category.id}"
                           step="1" min="50" max="100" value="${r.thresholdPct || 90}" />
                  </td>
                  <td class="text-right"><strong>${formatGBPShort(r.spent)}</strong></td>
                  <td class="text-right ${r.remaining < 0 ? 'text-rose' : ''}">
                    ${r.annualBudget > 0 ? formatGBPShort(r.remaining) : '-'}
                  </td>
                  <td class="text-right">
                    ${r.status === 'over'
                      ? '<span class="badge badge-danger">🚨 초과</span>'
                      : r.status === 'warning'
                        ? `<span class="badge badge-warn">⚠️ ≤10% (${r.usedPct.toFixed(0)}%)</span>`
                        : r.status === 'ok'
                          ? `<span class="badge badge-ok">${r.usedPct.toFixed(0)}% 사용</span>`
                          : '<span class="badge badge-neutral">미설정</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr class="table-sum-row">
                <td><strong>전체 예산 합계</strong></td>
                <td><strong>${formatGBPShort(budgetSummary.totalBudget)}</strong></td>
                <td></td>
                <td class="text-right"><strong>${formatGBPShort(budgetSummary.totalExpensesAll)}</strong></td>
                <td class="text-right"><strong>${formatGBPShort(budgetSummary.overallRemaining)}</strong></td>
                <td class="text-right"><strong>${budgetSummary.totalBudget > 0 ? `${budgetSummary.overallUsedPct.toFixed(1)}%` : '-'}</strong></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <!-- 2. Two-column Management: Expense Categories & Offering Types -->
      <div class="settings-two-col">
        <!-- Expense Code Categories -->
        <section class="card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">🏷️</span>
              <h2>지출 코드 · 항목 관리</h2>
            </div>
          </div>
          <p class="section-desc">코드와 항목을 추가하면 지출 입력의 다중 선택(Select) 목록에 즉시 반영됩니다.</p>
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

          <div class="chip-list">
            ${state.expenseCategories.map(c => `
              <div class="manage-chip">
                ${renderPill(tagLabel(c), c.color)}
                <button class="chip-del" data-del-exp-cat="${c.id}" title="삭제">✕</button>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- Offering Types & Income Tags -->
        <section class="card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">💚</span>
              <h2>헌금 종류 관리</h2>
            </div>
          </div>
          <p class="section-desc">수입 탭의 헌금 Select 드롭다운 항목을 관리합니다.</p>
          <form id="add-offering-type-form" class="inline-form-stack">
            <div class="form-row-inline">
              <input id="set-ot-name" type="text" required placeholder="헌금 종류 (예: 건축헌금)" style="flex:1;" />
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

          <div class="chip-list" style="margin-bottom:20px;">
            ${state.offeringTypes.map(ot => `
              <div class="manage-chip">
                ${renderPill(ot.name, ot.color)}
                <button class="chip-del" data-del-ot="${ot.id}" title="삭제">✕</button>
              </div>
            `).join('')}
          </div>

          <div class="divider"></div>
          <h3 class="sub-heading">수입 상위 태그 (Income Tags)</h3>
          <form id="add-inc-tag-form" class="form-row-inline" style="margin-bottom:10px;">
            <input id="set-it-code" type="text" required placeholder="코드 (예: 105)" style="width:95px;" />
            <input id="set-it-name" type="text" required placeholder="태그명 (예: Bank Interest)" style="flex:1;" />
            <button type="submit" class="btn btn-secondary btn-sm">추가</button>
          </form>
          <div class="chip-list">
            ${state.incomeTags.map(t => renderPill(tagLabel(t), t.color)).join('')}
          </div>
        </section>
      </div>

      <!-- 3. Donors List Manager (with Bulk Add!) -->
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon">👥</span>
            <h2>헌금 드린 사람 명단 (${state.donors.length}명)</h2>
            <span class="card-hint">명단에 등록하면 수입 입력 Select에 바로 표시됩니다</span>
          </div>
        </div>

        <div class="settings-two-col">
          <form id="add-single-donor-form" class="form-stack">
            <label style="font-size:0.84rem;font-weight:600;">개별 추가</label>
            <div class="form-row-inline">
              <input id="set-donor-name" type="text" required placeholder="이름 입력 (예: 홍길동 또는 홍길동+김영희)" style="flex:1;" />
              <button type="submit" class="btn btn-primary btn-sm">추가</button>
            </div>
          </form>

          <form id="bulk-donor-form" class="form-stack">
            <label style="font-size:0.84rem;font-weight:600;">여러 명 한꺼번에 추가 (줄바꿈 또는 쉼표 구분)</label>
            <div class="form-row-inline">
              <textarea id="set-donor-bulk" rows="2" placeholder="홍길동, 김철수, 이영희..." style="flex:1;"></textarea>
              <button type="submit" class="btn btn-secondary btn-sm">일괄 등록</button>
            </div>
          </form>
        </div>

        <div class="chip-list" style="margin-top:14px;">
          ${state.donors.map(d => `
            <div class="manage-chip donor-manage-chip">
              <span>${escapeHtml(d.name)}</span>
              <button class="chip-del" data-del-donor="${d.id}" title="삭제">✕</button>
            </div>
          `).join('')}
        </div>
      </section>

      <!-- 4. Team Access & Backup / Excel Export -->
      <div class="settings-two-col">
        <section class="card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">🔐</span>
              <h2>팀 공유 및 접근 권한</h2>
            </div>
          </div>
          <p class="section-desc">
            같은 계정으로 맥미니·맥북·아이폰 16에 로그인하거나, 아래에 다른 회계 담당자의 이메일을 추가해 팀으로 함께 관리할 수 있습니다.
          </p>

          ${isAdmin ? `
            <form id="invite-member-form" class="form-row-inline" style="margin-bottom:14px;">
              <input id="invite-email" type="email" required placeholder="초대할 팀원 이메일" style="flex:1;" />
              <input id="invite-name" type="text" placeholder="이름" style="width:110px;" />
              <select id="invite-role" style="width:96px;">
                <option value="member">멤버</option>
                <option value="admin">관리자</option>
              </select>
              <button type="submit" class="btn btn-primary btn-sm">초대</button>
            </form>
          ` : ''}

          <div class="member-list">
            ${state.teamMembers.map(m => `
              <div class="member-row">
                <div>
                  <div class="member-name">
                    ${escapeHtml(m.display_name || m.email.split('@')[0])}
                    <span class="badge ${m.role === 'admin' ? 'badge-ok' : 'badge-neutral'}">${m.role}</span>
                    ${m.user_id ? '<span class="badge badge-ok">연결됨</span>' : '<span class="badge badge-warn">가입 대기</span>'}
                  </div>
                  <div class="member-email">${escapeHtml(m.email)}</div>
                </div>
                ${isAdmin && m.email.toLowerCase() !== state.user?.email?.toLowerCase() ? `
                  <button class="btn-icon-sm text-rose" data-del-member="${m.id}">제거</button>
                ` : ''}
              </div>
            `).join('')}
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div class="card-title-group">
              <span class="card-icon">📊</span>
              <h2>Excel 내보내기 & 클라우드 백업</h2>
            </div>
          </div>
          <p class="section-desc">
            모든 수입(헌금 세부 내역 포함), 지출, 월별 요약, 예산 대비 실적 시트를 하나의 Excel(<code>.xlsx</code>) 파일로 내려받을 수 있습니다.
          </p>
          <div class="export-actions">
            <button id="btn-settings-excel" class="btn btn-primary" style="width:100%;">📥 ${year}년 전체 회계 내역 Excel (.xlsx) 다운로드</button>
            <button id="btn-settings-json" class="btn btn-secondary" style="width:100%;">💾 JSON 원본 백업 다운로드</button>
          </div>
          <div class="sync-info-box">
            <div><strong>Supabase Cloud 프로젝트:</strong> bkc-finance (London eu-west-2)</div>
            <div><strong>실시간 동기화 상태:</strong> ${state.syncStatus === 'SUBSCRIBED' ? '🟢 실시간 연결됨' : '🟡 연결 확인 중'}</div>
            <div><strong>아이폰 16 앱 설치 방법:</strong> Safari에서 이 주소 열기 → 하단 공유 버튼 → <strong>홈 화면에 추가</strong></div>
          </div>
        </section>
      </div>
    </div>
  `;

  // Save All Budgets
  document.getElementById('btn-save-all-budgets')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-save-all-budgets');
    btn.disabled = true;
    btn.textContent = '저장 중...';
    try {
      const amtInputs = container.querySelectorAll('.budget-amount-input');
      const tasks = [];
      amtInputs.forEach(input => {
        const cid = Number(input.dataset.catId);
        const val = Number(input.value || 0);
        const threshEl = container.querySelector(`.budget-thresh-input[data-cat-id="${cid}"]`);
        const thresh = Math.min(100, Math.max(50, Number(threshEl?.value || 90)));
        if (val >= 0) {
          tasks.push(upsertBudget({
            fiscal_year: year,
            category_id: cid,
            annual_budget: val,
            warning_threshold_pct: thresh,
          }));
        }
      });
      await Promise.all(tasks);
      showToast(`${year}년 예산이 Supabase에 저장되었습니다!`, 'success');
    } catch (err) {
      showToast(`예산 저장 실패: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '예산 전체 저장';
    }
  });

  // Add Expense Category
  document.getElementById('add-exp-cat-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('set-cat-code').value.trim();
    const name = document.getElementById('set-cat-name').value.trim();
    const color = document.querySelector('input[name="set-cat-color"]:checked')?.value || '#6366f1';
    try {
      await createExpenseCategory({ code, name, color });
      showToast(`"${code}_${name}" 지출 항목이 추가되었습니다.`, 'success');
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-del-exp-cat]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delExpCat);
      if (!confirm('이 지출 코드 항목을 삭제할까요? 연결된 예산도 함께 삭제됩니다.')) return;
      try {
        await deleteExpenseCategory(id);
        showToast('지출 항목이 삭제되었습니다.', 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });

  // Add Offering Type
  document.getElementById('add-offering-type-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('set-ot-name').value.trim();
    const color = document.querySelector('input[name="set-ot-color"]:checked')?.value || '#e11d48';
    try {
      await createOfferingType({ name, color });
      showToast(`"${name}" 헌금 종류가 추가되었습니다.`, 'success');
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-del-ot]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('이 헌금 종류를 삭제할까요?')) return;
      try {
        await deleteOfferingType(Number(btn.dataset.delOt));
        showToast('삭제되었습니다.', 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });

  // Add Income Tag
  document.getElementById('add-inc-tag-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('set-it-code').value.trim();
    const name = document.getElementById('set-it-name').value.trim();
    try {
      await createIncomeTag({ code, name, color: '#10b981' });
      showToast(`"${code}_${name}" 수입 태그가 추가되었습니다.`, 'success');
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });

  // Add Single Donor
  document.getElementById('add-single-donor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('set-donor-name').value.trim();
    try {
      await createDonor({ name });
      showToast(`"${name}" 님이 헌금자 명단에 추가되었습니다.`, 'success');
    } catch (err) {
      showToast(`추가 실패: ${err.message}`, 'error');
    }
  });

  // Bulk Add Donors
  document.getElementById('bulk-donor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = document.getElementById('set-donor-bulk').value;
    const names = raw.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    if (!names.length) return;
    try {
      const count = await bulkCreateDonors(names);
      showToast(`${count}명의 헌금자가 일괄 등록되었습니다.`, 'success');
    } catch (err) {
      showToast(`일괄 등록 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-del-donor]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('이 헌금자를 명단에서 삭제할까요?')) return;
      try {
        await deleteDonor(Number(btn.dataset.delDonor));
        showToast('삭제되었습니다.', 'info');
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, 'error');
      }
    });
  });

  // Invite Team Member
  document.getElementById('invite-member-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('invite-email').value.trim();
    const display_name = document.getElementById('invite-name').value.trim();
    const role = document.getElementById('invite-role').value;
    try {
      await inviteTeamMember({ email, display_name, role });
      showToast(`${email} 계정이 팀원 목록에 추가되었습니다. 해당 이메일로 회원가입하면 바로 공유됩니다.`, 'success', 4500);
    } catch (err) {
      showToast(`초대 실패: ${err.message}`, 'error');
    }
  });

  container.querySelectorAll('[data-del-member]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('이 팀원의 접근 권한을 제거할까요?')) return;
      try {
        await removeTeamMember(Number(btn.dataset.delMember));
        showToast('팀원이 제거되었습니다.', 'info');
      } catch (err) {
        showToast(`제거 실패: ${err.message}`, 'error');
      }
    });
  });

  // Exports
  document.getElementById('btn-settings-excel')?.addEventListener('click', exportFullExcel);
  document.getElementById('btn-settings-json')?.addEventListener('click', () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      fiscalYear: state.selectedYear,
      offeringTypes: state.offeringTypes,
      donors: state.donors,
      incomeTags: state.incomeTags,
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
    a.download = `BKC_Finance_${state.selectedYear}_backup.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON 백업 파일이 다운로드되었습니다.', 'success');
  });
}
