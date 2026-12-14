import {
    entryRequiresMonthlyBill,
    isEntryActive,
} from './utilityBillsStorage';
import { entryAvailableFromMonth, formatBillMoney, normalizeBillMonthKey, openUtilityBillMonthKey } from './utilityBillStats';
import { ALL_MONTHS, MONTH_OPTIONS } from './utilityOverviewStats';
import { entryAccountCandidates, summaryIdentityForMonth } from './utilityEntryMonthDetails';

export const SUMMARY_STATUS = {
    NOT_UPDATED: 'not updated',
    NOT_PAID: 'not paid',
    PAID: 'paid',
};

/** Workflow label when no bill was entered for that account and month. */
export const NOT_UPDATED_WORKFLOW_STATUS = 'Not updated';

function sameType(a, b) {
    return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function calendarYm(refDate = new Date()) {
    return openUtilityBillMonthKey(refDate);
}

function nextYm(ym) {
    const year = Number(String(ym).slice(0, 4));
    const month = Number(String(ym).slice(5, 7));
    if (month >= 12) return `${year + 1}-01`;
    return `${year}-${String(month + 1).padStart(2, '0')}`;
}

function monthKeysFromTo(fromYm, toYm) {
    if (!fromYm || !toYm || fromYm > toYm) return [];
    const keys = [];
    let cursor = fromYm;
    while (cursor <= toYm) {
        keys.push(cursor);
        cursor = nextYm(cursor);
    }
    return keys;
}

export function formatSummaryMonth(ym) {
    const key = normalizeBillMonthKey(ym);
    if (!key) return '—';
    const month = MONTH_OPTIONS.find((opt) => opt.value === key.slice(5, 7));
    return `${month?.label || key.slice(5, 7)} ${key.slice(0, 4)}`;
}

export function formatSummaryMoney(value) {
    if (value == null || value === '') return '—';
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return `${formatBillMoney(n)} AED`;
}

/** True when the ERP bill was created in Zoho Books. */
export function utilityBillEnteredInZoho(bill) {
    if (!bill) return false;
    if (String(bill.zohoBillId || '').trim()) return true;
    if (String(bill.zohoBillNumber || '').trim()) return true;
    if (Array.isArray(bill.zohoBillIds) && bill.zohoBillIds.some((id) => String(id || '').trim())) {
        return true;
    }
    const lines = Array.isArray(bill.zohoLineItems) ? bill.zohoLineItems : [];
    return lines.some((line) => String(line?.zohoBillId || '').trim());
}

/**
 * Summary status:
 * - no bill created → not updated
 * - bill created but not entered in Zoho → not paid
 * - bill entered in Zoho and paid → paid
 * - bill entered in Zoho but not paid yet → not paid
 */
export function summaryBillStatus(bill) {
    if (!bill) return SUMMARY_STATUS.NOT_UPDATED;
    if (String(bill.status || '') === 'Paid') return SUMMARY_STATUS.PAID;
    if (!utilityBillEnteredInZoho(bill)) return SUMMARY_STATUS.NOT_PAID;
    return SUMMARY_STATUS.NOT_PAID;
}

function pendingWithWhom(bill) {
    const name = String(bill?.pendingWithName || '').trim();
    if (name) return `Pending with ${name}`;
    const status = String(bill?.status || '');
    const role = String(bill?.pendingWithRole || '').trim().toLowerCase();
    if (status === 'Pending HR' || role === 'hr') return 'Pending with HR';
    return 'Pending with accounts';
}

/**
 * Summary workflow status for one month bill:
 * no bill entered → Not updated (it is not pending, because nothing was added);
 * bill entered and still pending → Pending with the person it is waiting on;
 * already in Zoho → that Zoho bill number;
 * otherwise → Pending with the person still holding it.
 */
export function summaryWorkflowStatus(bill) {
    if (!bill) return NOT_UPDATED_WORKFLOW_STATUS;
    const status = String(bill.status || '');
    if (status === 'Pending Accounts' || status === 'Pending HR') return pendingWithWhom(bill);
    if (utilityBillEnteredInZoho(bill)) return String(bill.zohoBillNumber || '').trim() || 'Zoho bill';
    return pendingWithWhom(bill);
}

export function summaryWorkflowBadgeClass(status) {
    const value = String(status || '').trim().toLowerCase();
    if (value === SUMMARY_STATUS.NOT_UPDATED) return 'bg-gray-100 text-gray-600 border-gray-200';
    if (value.startsWith('pending with')) return 'bg-amber-50 text-amber-800 border-amber-200';
    return 'bg-sky-50 text-sky-800 border-sky-200';
}

function assignedIsCompany(row) {
    return String(row?.assignedToType || '').trim().toLowerCase() === 'company';
}

/** The negative difference an assigned employee still has to pay. A company has none. */
export function employeeDifferencePayable(row) {
    if (assignedIsCompany(row)) return 0;
    const difference = Number(row?.difference);
    if (Number.isFinite(difference) && difference < -0.009) return Math.abs(difference);
    return 0;
}

function employeeDifferenceSettled(row, payable) {
    const bill = row?.bill || {};
    const paid = Number(bill.employeePortionPaidAmount);
    if (Number.isFinite(paid) && paid + 0.009 >= payable) return true;
    if (bill.employeeDifferencePaid !== true) return false;
    const portion = Number(bill.employeePortionAmount);
    return !(portion > 0.009) || portion + 0.009 >= payable;
}

/**
 * Difference colour:
 * green when the assigned employee has paid it,
 * red while that employee portion is still unpaid,
 * neutral when a company is assigned or there is nothing to pay.
 */
export function differenceDisplayTone(row) {
    if (assignedIsCompany(row)) return 'neutral';
    const difference = Number(row?.difference);
    if (!Number.isFinite(difference) || Math.abs(difference) <= 0.009) return 'neutral';
    if (difference > 0.009) return 'green';
    const payable = employeeDifferencePayable(row);
    if (payable <= 0.009) return 'neutral';
    return employeeDifferenceSettled(row, payable) ? 'green' : 'red';
}

export function monthDifferenceTone(rows) {
    const tones = (Array.isArray(rows) ? rows : []).map((row) => differenceDisplayTone(row));
    if (tones.includes('red')) return 'red';
    if (tones.includes('green')) return 'green';
    return 'neutral';
}

export function differenceToneClass(tone) {
    if (tone === 'red') return 'text-red-600';
    if (tone === 'green') return 'text-emerald-600';
    return 'text-gray-700';
}

export function summaryStatusBadgeClass(status) {
    const s = String(status || '').toLowerCase();
    if (s === SUMMARY_STATUS.PAID) return 'bg-teal-50 text-teal-800 border-teal-200';
    if (s === SUMMARY_STATUS.NOT_PAID) return 'bg-orange-50 text-orange-700 border-orange-200';
    return 'bg-gray-100 text-gray-600 border-gray-200';
}

function billDisplayAmount(bill) {
    if (!bill) return null;
    const amount = Number(bill.amount) || 0;
    const paySum = (Number(bill.companyPayAmount) || 0) + (Number(bill.employeePayAmount) || 0);
    return Math.max(amount, paySum);
}

function billRank(bill) {
    if (!bill) return 0;
    if (String(bill.status || '') === 'Paid') return 4;
    if (utilityBillEnteredInZoho(bill)) return 3;
    if (String(bill.status || '') === 'Approved') return 2;
    return 1;
}

function pickPreferredBill(current, next) {
    if (!current) return next;
    if (!next) return current;
    if (billRank(next) !== billRank(current)) {
        return billRank(next) > billRank(current) ? next : current;
    }
    const nextTime = next.createdAt ? new Date(next.createdAt).getTime() : 0;
    const currentTime = current.createdAt ? new Date(current.createdAt).getTime() : 0;
    return nextTime >= currentTime ? next : current;
}

function periodYearMonth(year, month) {
    const rawYear = year == null ? '' : String(year).trim();
    const periodYear =
        !rawYear || rawYear.toLowerCase() === 'all' ? null : rawYear;
    const periodMonth = String(month || ALL_MONTHS);
    return { periodYear, periodMonth };
}

function ymInPeriod(ym, { periodYear, periodMonth }) {
    if (periodYear && ym.slice(0, 4) !== periodYear) return false;
    if (periodMonth && periodMonth !== ALL_MONTHS && ym.slice(5, 7) !== periodMonth) {
        return false;
    }
    return true;
}

function billMonthFromBill(bill) {
    const fromField = normalizeBillMonthKey(bill?.billMonth);
    if (fromField) return fromField;
    if (bill?.createdAt) {
        const d = new Date(bill.createdAt);
        if (!Number.isNaN(d.getTime())) {
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        }
    }
    return '';
}

function entryIdCandidates(entry) {
    return [entry?.id, entry?._id]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
}

function resolveBillEntryId(bill, typeEntries) {
    const direct = String(bill?.entryId || bill?.entry?._id || bill?.entry || '').trim();
    if (direct && typeEntries.some((entry) => entryIdCandidates(entry).includes(direct))) {
        const match = typeEntries.find((entry) => entryIdCandidates(entry).includes(direct));
        return String(match?.id || direct);
    }
    const account = String(bill?.accountNo || '').trim();
    if (account) {
        const byAccount = typeEntries.find((entry) => entryAccountCandidates(entry).has(account));
        if (byAccount) return String(byAccount.id);
    }
    return direct;
}

function monthsForEntryInPeriod(entry, { year, month, capYm }) {
    const fromYm = entryAvailableFromMonth(entry) || capYm;
    const period = periodYearMonth(year, month);
    return monthKeysFromTo(fromYm, capYm).filter((ym) => ymInPeriod(ym, period));
}

function buildSummaryRow(entry, ym, bill, currentMonth) {
    const identity = summaryIdentityForMonth(entry, ym, bill, currentMonth);
    const contractAmount = identity.contractAmount;
    const billAmount = billDisplayAmount(bill);
    const contractAdded = Number(contractAmount) > 0.009;
    const difference =
        bill && billAmount != null && contractAdded
            ? Number(contractAmount) - Number(billAmount)
            : null;
    const status = summaryBillStatus(bill);
    const workflowStatus = summaryWorkflowStatus(bill);
    const assigneeName = identity.assigneeName;

    return {
        key: `${entry.id}::${ym}`,
        entryId: String(entry.id || ''),
        billId: String(bill?._id || bill?.id || ''),
        batchId: bill?.batchId ? String(bill.batchId) : '',
        monthKey: ym,
        monthLabel: formatSummaryMonth(ym),
        accountNo: identity.accountNo,
        assigneeName,
        assignedToType: identity.assignedToType,
        assignedToId: identity.assignedToId,
        contractAmount,
        billAmount,
        difference,
        status,
        workflowStatus,
        bill,
        href: `/HRM/Asset/UtilityBills/details/${encodeURIComponent(String(entry.id || ''))}${
            bill?._id ? `?billId=${encodeURIComponent(String(bill._id))}` : ''
        }`,
        searchText: [
            formatSummaryMonth(ym),
            ym,
            identity.accountNo,
            assigneeName,
            identity.source?.values?.provider,
            status,
            workflowStatus,
        ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase(),
    };
}

/**
 * One row per account × month for the selected utility type.
 * Pass year/month to limit the period; omit year (or use "all") and month=ALL_MONTHS for full history.
 * Missing months on active accounts are included as “not updated”.
 */
export function buildUtilityTypeSummaryRows({
    entries = [],
    bills = [],
    utilityType = '',
    year,
    month,
    refDate = new Date(),
} = {}) {
    const typeEntries = (Array.isArray(entries) ? entries : []).filter((entry) =>
        sameType(entry?.type, utilityType),
    );
    const typeBills = (Array.isArray(bills) ? bills : []).filter((bill) =>
        sameType(bill?.utilityType, utilityType),
    );

    const billsByEntryMonth = new Map();
    typeBills.forEach((bill) => {
        const entryId = resolveBillEntryId(bill, typeEntries);
        const ym = billMonthFromBill(bill);
        if (!entryId || !ym) return;
        const key = `${entryId}::${ym}`;
        billsByEntryMonth.set(key, pickPreferredBill(billsByEntryMonth.get(key), bill));
    });

    const capYm = calendarYm(refDate);
    const period = { year, month, capYm };
    const periodFilter = periodYearMonth(year, month);
    const rows = [];

    typeEntries.forEach((entry) => {
        const entryId = String(entry?.id || '').trim();
        if (!entryId) return;
        const active = isEntryActive(entry);
        const billable = entryRequiresMonthlyBill(entry);

        const monthSet = new Set(monthsForEntryInPeriod(entry, period));
        // Bills already saved for a month must still appear even if that month is
        // before the entry createdAt / available-from (otherwise Updated/Not Paid
        // rows vanish from Summary).
        const prefix = `${entryId}::`;
        billsByEntryMonth.forEach((_bill, mapKey) => {
            if (!mapKey.startsWith(prefix)) return;
            const ym = mapKey.slice(prefix.length);
            if (!/^\d{4}-\d{2}$/.test(ym)) return;
            if (!ymInPeriod(ym, periodFilter)) return;
            monthSet.add(ym);
        });

        monthSet.forEach((ym) => {
            const bill = billsByEntryMonth.get(`${entryId}::${ym}`) || null;
            if (!bill && (!active || !billable)) return;
            rows.push(buildSummaryRow(entry, ym, bill, capYm));
        });
    });

    rows.sort((a, b) => {
        const monthCmp = String(b.monthKey).localeCompare(String(a.monthKey));
        if (monthCmp !== 0) return monthCmp;
        return String(a.accountNo || '').localeCompare(String(b.accountNo || ''), undefined, {
            numeric: true,
            sensitivity: 'base',
        });
    });

    return rows;
}

function monthAggregateStatus(billRows = []) {
    const list = (Array.isArray(billRows) ? billRows : []).filter(
        (row) => row?.status !== SUMMARY_STATUS.NOT_UPDATED,
    );
    if (!list.length) return SUMMARY_STATUS.NOT_UPDATED;
    if (list.every((row) => row.status === SUMMARY_STATUS.PAID)) return SUMMARY_STATUS.PAID;
    if (list.some((row) => row.status === SUMMARY_STATUS.NOT_PAID)) return SUMMARY_STATUS.NOT_PAID;
    return SUMMARY_STATUS.NOT_UPDATED;
}

function isNotUpdatedWorkflow(label) {
    return String(label || '').trim().toLowerCase() === SUMMARY_STATUS.NOT_UPDATED;
}

/**
 * Month status uses only bills that were entered.
 * A not-updated account was never added for that month, so it does not
 * turn the month into “Pending with accounts”.
 */
function monthWorkflowStatus(billRows = []) {
    const entered = (Array.isArray(billRows) ? billRows : []).filter(
        (row) => row?.status !== SUMMARY_STATUS.NOT_UPDATED && row?.bill,
    );
    const labels = [...new Set(
        entered
            .map((row) => String(row?.workflowStatus || '').trim())
            .filter((label) => label && !isNotUpdatedWorkflow(label)),
    )];
    if (!labels.length) return NOT_UPDATED_WORKFLOW_STATUS;
    const pending = labels.filter((label) => /^pending with /i.test(label));
    if (pending.length) return pending.join(', ');
    return labels.join(', ');
}

/**
 * Month-level summary: one parent row per month, with nested billed account rows.
 */
export function buildUtilityTypeMonthSummaryRows(args = {}) {
    const detailRows = buildUtilityTypeSummaryRows(args);
    const byMonth = new Map();

    detailRows.forEach((row) => {
        const ym = String(row.monthKey || '');
        if (!ym) return;
        if (!byMonth.has(ym)) {
            byMonth.set(ym, {
                key: `month::${ym}`,
                monthKey: ym,
                monthLabel: row.monthLabel || formatSummaryMonth(ym),
                bills: [],
            });
        }
        byMonth.get(ym).bills.push(row);
    });

    const months = [...byMonth.values()].map((group) => {
        const allRows = group.bills;
        const contractAmount = allRows.reduce((sum, row) => sum + (Number(row.contractAmount) || 0), 0);
        const billAmount = allRows.reduce((sum, row) => sum + (Number(row.billAmount) || 0), 0);
        const contractedRows = allRows.filter(
            (row) => row.difference != null && Number.isFinite(Number(row.difference)),
        );
        const difference = contractedRows.length
            ? contractedRows.reduce((sum, row) => sum + Number(row.difference), 0)
            : null;
        const status = monthAggregateStatus(allRows);
        const workflowStatus = monthWorkflowStatus(allRows);
        const billRows = allRows;

        return {
            key: group.key,
            monthKey: group.monthKey,
            monthLabel: group.monthLabel,
            billCount: allRows.length,
            assignedCount: allRows.filter((row) => String(row.assigneeName || '').trim()).length,
            contractAmount,
            billAmount,
            difference,
            status,
            workflowStatus,
            bills: billRows,
            searchText: [
                group.monthLabel,
                group.monthKey,
                status,
                workflowStatus,
                ...billRows.flatMap((row) => [
                    row.accountNo,
                    row.assigneeName,
                    row.status,
                    row.workflowStatus,
                ]),
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase(),
        };
    });

    months.sort((a, b) => String(b.monthKey).localeCompare(String(a.monthKey)));
    return months;
}

export function filterSummaryRows(rows = [], searchQuery = '') {
    const q = String(searchQuery || '').trim().toLowerCase();
    if (!q) return Array.isArray(rows) ? rows : [];
    return (rows || []).filter((row) => String(row?.searchText || '').includes(q));
}
