import {
  state,
  isAdmin,
  canReadTab,
  getMonthlyFinanceFlow,
  getBudgetSummary,
  getBatchEffectiveTotal,
  getItemsForBatch,
  getExpenseCategoriesForExpense,
} from './state.js';
import { getQuarter, showToast, tagLabel, todayISO } from './utils.js';

export function exportFullExcel() {
  if (!isAdmin()) {
    showToast('Excel 내보내기는 관리자(Admin)만 사용할 수 있습니다.', 'error');
    return;
  }
  if (typeof window.XLSX === 'undefined') {
    showToast('Excel 내보내기 라이브러리를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.', 'error');
    return;
  }

  const XLSX = window.XLSX;
  const year = state.selectedYear;
  const wb = XLSX.utils.book_new();
  let sheetsAdded = 0;

  // 1. Summary_Monthly Sheet (only if user can view Dashboard)
  if (canReadTab('dashboard')) {
    const flow = getMonthlyFinanceFlow();
    const totalIncDeposit = flow.reduce((s, m) => s + m.incomeDeposit, 0);
    const totalIncCash = flow.reduce((s, m) => s + m.incomeCash, 0);
    const totalIncCard = flow.reduce((s, m) => s + m.incomeCard, 0);
    const totalInc = flow.reduce((s, m) => s + m.income, 0);
    const totalExp = flow.reduce((s, m) => s + m.expenses, 0);
    const totalNet = totalInc - totalExp;

    const summaryRows = flow.map(m => ({
      Year: year,
      Quarter: `Q${m.quarter}`,
      Month: m.name,
      'Month (KR)': m.ko,
      'Income(입금) (£)': Number(m.incomeDeposit.toFixed(2)),
      'Income(현금) (£)': Number(m.incomeCash.toFixed(2)),
      'Income(카드) (£)': Number(m.incomeCard.toFixed(2)),
      'Total Income (£)': Number(m.income.toFixed(2)),
      'Expenses (£)': Number(m.expenses.toFixed(2)),
      'Monthly Net (£)': Number(m.net.toFixed(2)),
      'Cumulative Net Saving (£)': Number(m.cumulativeNet.toFixed(2)),
    }));
    summaryRows.push({
      Year: year,
      Quarter: 'TOTAL',
      Month: 'Annual Total',
      'Month (KR)': '연간 합계',
      'Income(입금) (£)': Number(totalIncDeposit.toFixed(2)),
      'Income(현금) (£)': Number(totalIncCash.toFixed(2)),
      'Income(카드) (£)': Number(totalIncCard.toFixed(2)),
      'Total Income (£)': Number(totalInc.toFixed(2)),
      'Expenses (£)': Number(totalExp.toFixed(2)),
      'Monthly Net (£)': Number(totalNet.toFixed(2)),
      'Cumulative Net Saving (£)': Number(totalNet.toFixed(2)),
    });

    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary['!cols'] = [
      { wch: 8 }, { wch: 10 }, { wch: 14 }, { wch: 12 },
      { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 17 }, { wch: 15 }, { wch: 16 }, { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary_Monthly');
    sheetsAdded++;
  }

  // 2. Budget_vs_Actual Sheet (if dashboard, expenses, or settings readable)
  if (canReadTab('dashboard') || canReadTab('expenses') || canReadTab('settings')) {
    const budgetData = getBudgetSummary();
    const budgetRows = budgetData.rows.map(r => ({
      Code: r.category.code,
      Category: r.category.name,
      'Full Tag': tagLabel(r.category),
      'Annual Budget (£)': Number(r.annualBudget.toFixed(2)),
      'Actual Spent (£)': Number(r.spent.toFixed(2)),
      'Remaining (£)': Number(r.remaining.toFixed(2)),
      'Used (%)': r.annualBudget > 0 ? Number(r.usedPct.toFixed(1)) : 0,
      Status: r.status === 'over'
        ? 'OVER BUDGET'
        : r.status === 'warning'
          ? 'WARNING (<=10% left)'
          : r.status === 'ok'
            ? 'OK'
            : 'NO BUDGET SET',
    }));
    budgetRows.push({
      Code: 'TOTAL',
      Category: 'Overall Total',
      'Full Tag': '',
      'Annual Budget (£)': Number(budgetData.totalBudget.toFixed(2)),
      'Actual Spent (£)': Number(budgetData.totalExpensesAll.toFixed(2)),
      'Remaining (£)': Number(budgetData.overallRemaining.toFixed(2)),
      'Used (%)': budgetData.totalBudget > 0 ? Number(budgetData.overallUsedPct.toFixed(1)) : 0,
      Status: budgetData.overallStatus.toUpperCase(),
    });

    const wsBudget = XLSX.utils.json_to_sheet(budgetRows);
    wsBudget['!cols'] = [
      { wch: 10 }, { wch: 24 }, { wch: 26 },
      { wch: 18 }, { wch: 18 }, { wch: 16 }, { wch: 12 }, { wch: 22 },
    ];
    XLSX.utils.book_append_sheet(wb, wsBudget, 'Budget_vs_Actual');
    sheetsAdded++;
  }

  // 3 & 4. Income Sheets (only if user has Income read permission!)
  if (canReadTab('income')) {
    const typeMap = new Map(state.offeringTypes.map(t => [t.id, t]));
    const donorMap = new Map(state.donors.map(d => [d.id, d]));

    const sortedBatches = [...state.incomeBatches].sort((a, b) => (a.entry_date || '').localeCompare(b.entry_date || ''));
    const batchRows = sortedBatches.map(b => {
      const items = getItemsForBatch(b.id);
      const monthNum = b.entry_month || Number((b.entry_date || '').split('-')[1]) || 1;
      return {
        Date: b.entry_date,
        Month: monthNum,
        Quarter: `Q${getQuarter(monthNum)}`,
        Title: b.title,
        'Line Items': items.length,
        'Total Amount (£)': Number(getBatchEffectiveTotal(b).toFixed(2)),
        Notes: b.notes || '',
      };
    });

    const wsIncomeBatches = XLSX.utils.json_to_sheet(batchRows.length ? batchRows : [{ Message: 'No income batches for this year' }]);
    wsIncomeBatches['!cols'] = [
      { wch: 13 }, { wch: 8 }, { wch: 9 }, { wch: 24 }, { wch: 11 }, { wch: 17 }, { wch: 30 },
    ];
    XLSX.utils.book_append_sheet(wb, wsIncomeBatches, 'Income_Summary');
    sheetsAdded++;

    const detailRows = [];
    for (const b of sortedBatches) {
      const items = getItemsForBatch(b.id);
      const monthNum = b.entry_month || Number((b.entry_date || '').split('-')[1]) || 1;

      if (items.length > 0) {
        const sortedItems = [...items].sort((a, b) => {
          const ordA = Number(typeMap.get(a.offering_type_id)?.sort_order ?? 999);
          const ordB = Number(typeMap.get(b.offering_type_id)?.sort_order ?? 999);
          if (ordA !== ordB) return ordA - ordB;
          return a.id - b.id;
        });
        for (const item of sortedItems) {
          const ot = typeMap.get(item.offering_type_id);
          const donor = donorMap.get(item.donor_id);
          detailRows.push({
            Date: b.entry_date,
            Month: monthNum,
            Quarter: `Q${getQuarter(monthNum)}`,
            Batch: b.title,
            '헌금 (Offering Type)': ot ? ot.name : '',
            '헌금 드린 사람 (Donor)': donor ? donor.name : '',
            '금액 (£)': Number(Number(item.amount || 0).toFixed(2)),
            Memo: item.memo || '',
          });
        }
      } else {
        detailRows.push({
          Date: b.entry_date,
          Month: monthNum,
          Quarter: `Q${getQuarter(monthNum)}`,
          Batch: b.title,
          '헌금 (Offering Type)': '(Lump Sum)',
          '헌금 드린 사람 (Donor)': '',
          '금액 (£)': Number(getBatchEffectiveTotal(b).toFixed(2)),
          Memo: b.notes || '',
        });
      }
    }

    const wsIncomeDetails = XLSX.utils.json_to_sheet(detailRows.length ? detailRows : [{ Message: 'No income details for this year' }]);
    wsIncomeDetails['!cols'] = [
      { wch: 13 }, { wch: 8 }, { wch: 9 }, { wch: 22 },
      { wch: 20 }, { wch: 22 }, { wch: 14 }, { wch: 26 },
    ];
    XLSX.utils.book_append_sheet(wb, wsIncomeDetails, 'Income_Details');
    sheetsAdded++;
  }

  // 5. Expenses Sheet (only if user has Expenses read permission!)
  if (canReadTab('expenses')) {
    const sortedExpenses = [...state.expenses].sort((a, b) => (a.expense_date || '').localeCompare(b.expense_date || ''));
    const expenseRows = sortedExpenses.map(e => {
      const cats = getExpenseCategoriesForExpense(e.id);
      const monthNum = e.expense_month || Number((e.expense_date || '').split('-')[1]) || 1;
      return {
        Date: e.expense_date,
        Month: monthNum,
        Quarter: `Q${getQuarter(monthNum)}`,
        Source: e.source,
        'Amount (£)': Number(Number(e.amount || 0).toFixed(2)),
        Tags: cats.map(c => tagLabel(c)).join(', '),
        'Category Codes': cats.map(c => c.code).join(', '),
        Notes: e.notes || '',
      };
    });

    const wsExpenses = XLSX.utils.json_to_sheet(expenseRows.length ? expenseRows : [{ Message: 'No expenses for this year' }]);
    wsExpenses['!cols'] = [
      { wch: 13 }, { wch: 8 }, { wch: 9 }, { wch: 32 },
      { wch: 14 }, { wch: 30 }, { wch: 16 }, { wch: 28 },
    ];
    XLSX.utils.book_append_sheet(wb, wsExpenses, 'Expenses');
    sheetsAdded++;
  }

  if (sheetsAdded === 0) {
    showToast('내보낼 수 있는 권한이 있는 데이터가 없습니다.', 'error');
    return;
  }

  const stamp = todayISO().replace(/-/g, '');
  const filename = `BKC_Finance_${year}_${stamp}.xlsx`;
  XLSX.writeFile(wb, filename);
  showToast(`권한 범위 내 ${sheetsAdded}개 시트가 Excel로 저장되었습니다: ${filename}`, 'success');
}
