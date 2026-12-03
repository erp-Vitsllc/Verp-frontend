/** Period filtering + aggregation for the Utility Bills overview header cards. */

import { getMonthlyRentalAmount, isEntryActive, normalizePaymentDay, entryRequiresMonthlyBill } from './utilityBillsStorage';
import {
    billDisplayStatus,
    entryAvailableFromMonth,
    normalizeBillMonthKey,
    openUtilityBillMonthKey,
    utilityCalendarMonthKey,
    shiftUtilityMonthKey,
} from './utilityBillStats';

export const ALL_MONTHS = 'all';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const MONTH_OPTIONS = [
    { value: '01', label: 'January' },
    { value: '02', label: 'February' },
    { value: '03', label: 'March' },
    { value: '04', label: 'April' },
    { value: '05', label: 'May' },
    { value: '06', label: 'June' },
    { value: '07', label: 'July' },
    { value: '08', label: 'August' },
    { value: '09', label: 'September' },
    { value: '10', label: 'October' },
    { value: '11', label: 'November' },
    { value: '12', label: 'December' },
];

const sameName = (a, b) =>
    String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function parseBillMonth(billMonth) {
    const value = String(billMonth || '').trim();
    if (!/^\d{4}-\d{2}$/.test(value)) return null;
    return { year: value.slice(0, 4), month: value.slice(5, 7) };
}

export function currentPeriod() {
    const ym = utilityCalendarMonthKey();
    return {
        year: ym.slice(0, 4) || String(new Date().getFullYear()),
        month: ym.slice(5, 7) || String(new Date().getMonth() + 1).padStart(2, '0'),
    };
}

export function billMatchesPeriod(billMonth, year, month) {
    const parsed = parseBillMonth(billMonth);
    if (!parsed) return false;
    if (year && parsed.year !== String(year)) return false;
    if (month && month !== ALL_MONTHS && parsed.month !== String(month)) return false;
    return true;
}

/** Years that have bills, plus the current year so the filter is never empty. */
export function utilityBillYears(bills = []) {
    const years = new Set([currentPeriod().year]);
    (Array.isArray(bills) ? bills : []).forEach((bill) => {
        const parsed = parseBillMonth(bill?.billMonth);
        if (parsed) years.add(parsed.year);
    });
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
}

/**
 * Contract vs actual billed amount for one utility type in the selected period.
 * With no bills in the period, the standing contract of active entries is used.
 */
export function summarizeTypePeriodAmount({ typeName, entries = [], bills = [], year, month }) {
    const typeEntries = entries.filter((entry) => sameName(entry?.type, typeName));
    const periodBills = bills.filter(
        (bill) =>
            sameName(bill?.utilityType, typeName) && billMatchesPeriod(bill?.billMonth, year, month),
    );

    const standingContract = typeEntries
        .filter(isEntryActive)
        .reduce((sum, entry) => sum + getMonthlyRentalAmount(entry), 0);
    const contractAmount = periodBills.length
        ? periodBills.reduce((sum, bill) => sum + (Number(bill.monthlyRental) || 0), 0)
        : standingContract;
    const actualAmount = periodBills.reduce((sum, bill) => sum + (Number(bill.amount) || 0), 0);

    return {
        count: periodBills.length,
        recordCount: typeEntries.length,
        contractAmount,
        actualAmount,
        difference: periodBills.length ? Math.abs(contractAmount - actualAmount) : 0,
        payments: periodBills
            .map((bill) => ({
                id: String(bill?._id || bill?.id || ''),
                entryId: String(bill?.entryId || ''),
                label: String(
                    bill?.provider ||
                        bill?.payByCompanyName ||
                        bill?.payByEmployeeName ||
                        typeName,
                ).trim(),
                accountNo: String(bill?.accountNo || '').trim(),
                billMonth: String(bill?.billMonth || '').trim(),
                amount: Number(bill?.amount) || 0,
                status: String(bill?.status || '').trim(),
            }))
            .sort((a, b) => b.billMonth.localeCompare(a.billMonth)),
    };
}

/**
 * Overview boxes for the selected month / year.
 * Always includes every utility type that has records; bill count / amounts
 * follow the selected month (or the full year when month = All months).
 */
export function buildTypeOverviewCards({ typeTabs = [], entries = [], bills = [], year, month }) {
    return typeTabs
        .map((tab) => {
            const typeName = String(tab?.type || '');
            return {
                type: typeName,
                label: typeName,
                ...summarizeTypePeriodAmount({ typeName, entries, bills, year, month }),
            };
        })
        .filter((item) => item.recordCount > 0);
}

function startOfToday() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Bill month YYYY-MM is payable on that payment day in the *next* calendar month. */
export function payableDueDateForBillMonth(billMonth, paymentDay = 16) {
    const month = String(billMonth || '').trim();
    if (!/^\d{4}-\d{2}$/.test(month)) return null;

    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11) return null;

    const dueYear = monthIndex === 11 ? year + 1 : year;
    const dueMonthIndex = monthIndex === 11 ? 0 : monthIndex + 1;
    const lastDay = new Date(dueYear, dueMonthIndex + 1, 0).getDate();
    let day = Number(paymentDay);
    if (!Number.isInteger(day) || day < 1) day = 16;
    day = Math.min(day, lastDay);

    return new Date(dueYear, dueMonthIndex, day);
}

/** True once today is after the account's payable day for that bill month. */
export function isPayableDatePassed(billMonth, paymentDay, refDate = new Date()) {
    const due = payableDueDateForBillMonth(billMonth, paymentDay);
    if (!due) return false;
    const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    return today.getTime() > due.getTime();
}

function resolvePaymentDay(bill, entry) {
    if (entry && !entryRequiresMonthlyBill(entry)) return null;
    const fromBill = Number(bill?.paymentDay);
    if (Number.isInteger(fromBill) && fromBill >= 1 && fromBill <= 31) return fromBill;
    const values = normalizePaymentDay(entry?.values || {});
    const fromEntry = Number(values.paymentDay);
    if (Number.isInteger(fromEntry) && fromEntry >= 1 && fromEntry <= 31) return fromEntry;
    return null;
}

function calendarMonthKeyOffset(refDate = new Date(), monthsBack = 0) {
    return shiftUtilityMonthKey(utilityCalendarMonthKey(refDate), -monthsBack);
}

function calendarCurrentMonthKey(refDate = new Date()) {
    return calendarMonthKeyOffset(refDate, 0);
}

function calendarPreviousMonthKey(refDate = new Date()) {
    return calendarMonthKeyOffset(refDate, 1);
}

export function monthLabelFromYm(ym) {
    const parsed = parseBillMonth(ym);
    if (!parsed) return '';
    const opt = MONTH_OPTIONS.find((m) => m.value === parsed.month);
    return opt?.label || '';
}

/** Paid-bills window: this month and last month only. */
function paidOverviewMonthKeys(refDate = new Date()) {
    return new Set([calendarCurrentMonthKey(refDate), calendarPreviousMonthKey(refDate)]);
}

function isPaidOverviewMonth(billMonth, refDate = new Date()) {
    const ym = normalizeBillMonthKey(billMonth);
    return ym ? paidOverviewMonthKeys(refDate).has(ym) : false;
}

function formatExpiryDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || '');
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function mapBillToOverviewRow(bill, entry = null) {
    const id = String(bill?._id || bill?.id || '');
    const entryId = String(bill?.entryId || bill?.entry?._id || bill?.entry || '').trim();
    const href = entryId
        ? `/HRM/Asset/UtilityBills/details/${encodeURIComponent(entryId)}${
              id ? `?billId=${encodeURIComponent(id)}` : ''
          }`
        : '';
    const rawStatus = String(bill?.status || '').trim();
    const billMonth = normalizeBillMonthKey(bill?.billMonth) || String(bill?.billMonth || '').trim();
    const paymentDay = resolvePaymentDay(bill, entry);
    const overdue = isPayableDatePassed(billMonth, paymentDay);
    let statusLabel =
        rawStatus === 'Approved'
            ? 'Not Paid'
            : rawStatus === 'Paid'
              ? 'Paid'
              : billDisplayStatus(bill) || rawStatus;
    if (overdue && rawStatus !== 'Paid') {
        statusLabel = `Overdue · ${statusLabel}`;
    }
    return {
        id,
        entryId,
        batchId: String(bill?.batchId || ''),
        type: String(bill?.utilityType || ''),
        title: String(bill?.provider || bill?.utilityType || 'Utility').trim(),
        subtitle: [bill?.accountNo, billMonth].filter(Boolean).join(' · '),
        amount: Number(bill?.amount) || 0,
        status: statusLabel,
        rawStatus,
        billMonth,
        paymentDay,
        isOverdue: overdue,
        href,
        isMissingBill: false,
    };
}

function sortOverviewBillRows(a, b) {
    const monthCmp = String(b.billMonth || '').localeCompare(String(a.billMonth || ''));
    if (monthCmp !== 0) return monthCmp;
    const typeCmp = String(a.type).localeCompare(String(b.type));
    if (typeCmp !== 0) return typeCmp;
    if (Boolean(a.isMissingBill) !== Boolean(b.isMissingBill)) {
        return a.isMissingBill ? 1 : -1;
    }
    return Number(b.amount) - Number(a.amount);
}

/** Paid bills for the current calendar month and the previous month. */
export function buildPaidBillRows({ bills = [], refDate = new Date() } = {}) {
    return (Array.isArray(bills) ? bills : [])
        .filter((bill) => isPaidOverviewMonth(bill?.billMonth, refDate))
        .filter((bill) => String(bill?.status || '').trim() === 'Paid')
        .map((bill) => mapBillToOverviewRow(bill))
        .sort(sortOverviewBillRows);
}

function entryRecordIds(entry) {
    return [entry?.id, entry?._id].map((value) => String(value || '').trim()).filter(Boolean);
}

function monthsFromThrough(fromYm, endYm) {
    const start = normalizeBillMonthKey(fromYm);
    const end = normalizeBillMonthKey(endYm);
    if (!start || !end || start > end) return [];
    const keys = [];
    let cursor = start;
    let guard = 0;
    while (cursor && cursor <= end && guard < 36) {
        keys.push(cursor);
        cursor = shiftUtilityMonthKey(cursor, 1);
        guard += 1;
    }
    return keys;
}

function accountMatchKey(value) {
    return String(value || '').replace(/\s+/g, '').trim().toLowerCase();
}

function entryAccountKeys(entry) {
    const keys = new Set();
    const add = (value) => {
        const key = accountMatchKey(value);
        if (key) keys.add(key);
    };
    add(entry?.values?.accountNumber);
    add(entry?.values?.accountNo);
    add(entry?.accountNo);
    for (const revision of Array.isArray(entry?.detailRevisions) ? entry.detailRevisions : []) {
        add(revision?.values?.accountNumber);
        add(revision?.values?.accountNo);
    }
    return keys;
}

function mapMissingOverviewRow(entry, ym) {
    const entryId = String(entry?.id || entry?._id || '').trim();
    const values = entry?.values || {};
    const accountNo = String(values.accountNumber || values.accountNo || '').trim();
    const type = String(entry?.type || '').trim();
    return {
        id: `missing:${entryId}:${ym}`,
        entryId,
        batchId: '',
        type,
        title: String(values.provider || type || 'Utility').trim(),
        subtitle: [accountNo, ym].filter(Boolean).join(' · '),
        amount: getMonthlyRentalAmount(entry),
        status: 'Not billed',
        rawStatus: 'Not updated',
        billMonth: ym,
        paymentDay: null,
        isOverdue: false,
        href: entryId
            ? `/HRM/Asset/UtilityBills/details/${encodeURIComponent(entryId)}`
            : '',
        isMissingBill: true,
    };
}

/**
 * Pending rows for the open bill month and earlier.
 * On the 1st, the previous calendar month becomes the open month.
 * A month stays here only while no bill has been created for that account.
 * A created bill, paid or not, is no longer pending. A number is included
 * only from the month it was created.
 */
export function buildNotUploadedBillRows({ bills = [], entries = [], refDate = new Date() } = {}) {
    const endYm = openUtilityBillMonthKey(refDate);
    const entryList = Array.isArray(entries) ? entries : [];

    const billsByEntry = new Map();
    const billsByAccount = new Map();
    for (const bill of Array.isArray(bills) ? bills : []) {
        if (String(bill?.status || '').trim() === 'Rejected') continue;
        const ym = normalizeBillMonthKey(bill?.billMonth);
        if (!ym) continue;
        const entryId = String(bill?.entryId || bill?.entry?._id || bill?.entry || '').trim();
        if (entryId) {
            const key = `${entryId}|${ym}`;
            const list = billsByEntry.get(key) || [];
            list.push(bill);
            billsByEntry.set(key, list);
        }
        const account = accountMatchKey(bill?.accountNo);
        if (account) {
            const key = `${account}|${ym}`;
            const list = billsByAccount.get(key) || [];
            list.push(bill);
            billsByAccount.set(key, list);
        }
    }

    const liveBillsFor = (entry, ym) => {
        const found = [];
        const seen = new Set();
        const push = (bill) => {
            const id = String(bill?._id || bill?.id || '');
            if (id && seen.has(id)) return;
            if (id) seen.add(id);
            found.push(bill);
        };
        for (const id of entryRecordIds(entry)) {
            for (const bill of billsByEntry.get(`${id}|${ym}`) || []) push(bill);
        }
        for (const account of entryAccountKeys(entry)) {
            for (const bill of billsByAccount.get(`${account}|${ym}`) || []) push(bill);
        }
        return found;
    };

    const rows = [];
    const seen = new Set();
    const pushRow = (row) => {
        const key = `${row.entryId}|${row.billMonth}|${row.id}`;
        if (!row.entryId || !row.billMonth || seen.has(key)) return;
        seen.add(key);
        rows.push(row);
    };

    for (const entry of entryList) {
        if (!isEntryActive(entry) || !entryRequiresMonthlyBill(entry)) continue;
        const created = entryAvailableFromMonth(entry);
        if (!created || !endYm) continue;
        for (const ym of monthsFromThrough(created, endYm)) {
            if (liveBillsFor(entry, ym).length) continue;
            pushRow(mapMissingOverviewRow(entry, ym));
        }
    }

    return rows.sort(sortOverviewBillRows);
}

/** Active (not expired) contracts with an end date, soonest end first. */
export function buildContractExpiryRows(entries = []) {
    const today = startOfToday();

    return (Array.isArray(entries) ? entries : [])
        .map((entry) => {
            const end = String(entry?.values?.contractEnd || '').trim();
            if (!end) return null;
            const endDate = new Date(end);
            if (Number.isNaN(endDate.getTime())) return null;
            const endDay = new Date(
                endDate.getFullYear(),
                endDate.getMonth(),
                endDate.getDate(),
            ).getTime();
            const daysLeft = Math.ceil((endDay - today.getTime()) / MS_PER_DAY);
            // Only list contracts that are still active (not expired).
            if (daysLeft < 0) return null;
            return {
                id: String(entry.id || ''),
                type: String(entry.type || ''),
                title: String(entry?.values?.provider || entry.type || 'Utility'),
                subtitle: String(entry?.values?.accountNumber || entry?.values?.location || ''),
                endDate: end,
                endLabel: formatExpiryDate(end),
                daysLeft,
                time: endDay,
            };
        })
        .filter(Boolean)
        .sort((a, b) => a.time - b.time);
}

/** Entry counts per utility type for the overview pie chart. */
export function buildTypeDistribution(entries = []) {
    const counts = new Map();
    (Array.isArray(entries) ? entries : []).forEach((entry) => {
        const name = String(entry?.type || '').trim();
        if (!name) return;
        counts.set(name, (counts.get(name) || 0) + 1);
    });
    return Array.from(counts.entries())
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value);
}

export const UTILITY_TYPE_COLORS = [
    '#00B5A3',
    '#3B82F6',
    '#F58220',
    '#8A5CF5',
    '#22c55e',
    '#ec4899',
    '#eab308',
    '#6366f1',
];

export const CHART_QTY_KEY = 'billQty';

export function typeChartKey(typeName) {
    return `type:${String(typeName || '')}`;
}

/**
 * Jan–Dec series for the selected year: billed amount per utility type + bill quantity.
 */
export function buildMonthWiseAmountQty({ bills = [], typeNames = [], year } = {}) {
    const types = (Array.isArray(typeNames) ? typeNames : [])
        .map((name) => String(name || '').trim())
        .filter(Boolean);
    const yearStr = String(year || currentPeriod().year);

    const rows = MONTH_OPTIONS.map((month) => {
        const row = {
            month: month.label.slice(0, 3),
            monthKey: month.value,
            [CHART_QTY_KEY]: 0,
        };
        types.forEach((type) => {
            row[typeChartKey(type)] = 0;
        });
        return row;
    });
    const byMonth = new Map(rows.map((row) => [row.monthKey, row]));

    for (const bill of Array.isArray(bills) ? bills : []) {
        const parsed = parseBillMonth(bill?.billMonth);
        if (!parsed || parsed.year !== yearStr) continue;
        const row = byMonth.get(parsed.month);
        if (!row) continue;
        const matched = types.find((type) => sameName(type, bill?.utilityType));
        if (!matched) continue;
        row[typeChartKey(matched)] += Number(bill.amount) || 0;
        row[CHART_QTY_KEY] += 1;
    }

    return { rows, types };
}

function sumOverviewRows(rows = []) {
    return {
        count: rows.length,
        amount: rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
    };
}

/**
 * Pending bills split into:
 * - current: the previous calendar month, from the 1st, while no bill is created
 * - previous: earlier months that still have no bill
 * A created bill drops off. The same rule applies on the 1st of every month.
 */
export function buildPendingBillOverview({ bills = [], entries = [], refDate = new Date() } = {}) {
    const pendingRows = buildNotUploadedBillRows({ bills, entries, refDate });
    const currentYm = openUtilityBillMonthKey(refDate);
    const currentLabel = monthLabelFromYm(currentYm);

    const withPeriod = pendingRows
        .filter((row) => {
            const ym = String(row.billMonth || '');
            return ym && ym <= currentYm;
        })
        .map((row) => {
            const ym = String(row.billMonth || '');
            return {
                ...row,
                period: ym === currentYm ? 'current' : 'previous',
            };
        });

    const currentRows = withPeriod.filter((row) => row.period === 'current');
    const previousRows = withPeriod.filter((row) => row.period === 'previous');
    const windowRows = [...currentRows, ...previousRows].sort(sortOverviewBillRows);
    const windowTotals = sumOverviewRows(windowRows);

    return {
        current: {
            ...sumOverviewRows(currentRows),
            rows: currentRows,
            monthKey: currentYm,
            monthLabel: currentLabel,
        },
        previous: {
            ...sumOverviewRows(previousRows),
            rows: previousRows,
            monthKey: '',
            monthLabel: '',
        },
        windowRows,
        allRows: withPeriod,
        totalCount: windowTotals.count,
        totalAmount: windowTotals.amount,
    };
}
