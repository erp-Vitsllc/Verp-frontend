'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Eye, Plus, Upload, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { mapZohoPaymentAccounts } from '@/utils/zohoVendorPayments';
import {
    getLoggedInUtilityUserKey,
    isEntryActive,
    loadUtilityBillDraft,
    saveUtilityBillDraft,
    entryRequiresMonthlyBill,
} from '../utils/utilityBillsStorage';
import {
    filterEntriesAvailableForBillMonth,
    normalizeBillMonthKey,
    entryAvailableFromMonth,
    openUtilityBillMonthKey,
    shiftUtilityMonthKey,
    isUtilityBillMonthOpen,
} from '../utils/utilityBillStats';
import { openUtilityAttachment } from '../utils/openUtilityAttachment';
import { ERP_PDF_ACCEPT, validateErpPdfFile } from '@/utils/uploadFileTypes';
import UtilityBillTotalsBar, {
    computeRowPayTotals,
    sumLinePartyPayTotals,
} from './UtilityBillTotalsBar';
import {
    assignedPartyDefaults,
    payByFieldsFromAssignment,
} from './PayByChoiceModal';
import { usePayByPartyOptions } from './PayByPartySelects';
import AttachmentSourceModal from './AttachmentSourceModal';
import UtilityBillLineItemsModal, {
    createDefaultLineItems,
    lineItemsMatchActual,
} from './UtilityBillLineItemsModal';
import {
    DUPLICATE_BILL_MESSAGES,
    findLocalVendorBillDuplicate,
} from '../utils/utilityBillDuplicateValidation';

const MONTH_SHORT = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
];

const PAY_BY_EMPLOYEE = 'employee';
const PAY_BY_COMPANY = 'company';
const PAY_BY_BOTH = 'employee_and_company';

function pickDefaultExpenseAccount(accounts = [], preferredId = '') {
    const preferred = String(preferredId || '').trim();
    if (preferred) {
        const match = accounts.find((a) => String(a?.id || '') === preferred);
        if (match) return match;
    }
    const expenseLike = accounts.find((a) =>
        /expense/i.test(String(a?.type || a?.account_type || '')),
    );
    return expenseLike || accounts[0] || null;
}

function pickPartyAccountFromList(accounts = [], row = {}) {
    // Only keep an Acc2 already chosen on the row. Do not match Payable to
    // company/employee ids (e.g. EST-001) against Zoho account codes — the
    // Account from Add more / line prices is the Zoho bill debit.
    const existingId = String(row?.partyAccountId || '').trim();
    if (!existingId) {
        return { partyAccountId: '', partyAccountName: '', partyAccountCode: '' };
    }
    const match = accounts.find((a) => String(a?.id || '') === existingId);
    if (match) {
        return {
            partyAccountId: match.id,
            partyAccountName: match.name || row.partyAccountName || '',
            partyAccountCode: match.code || row.partyAccountCode || '',
        };
    }
    return {
        partyAccountId: existingId,
        partyAccountName: String(row?.partyAccountName || '').trim(),
        partyAccountCode: String(row?.partyAccountCode || '').trim(),
    };
}

/** Bill month YYYY-MM + payment day (1–31) → default bill date. Clamps to last day of month. */
function billDateFromMonth(billMonth, paymentDay = 16) {
    const month = String(billMonth || '').trim();
    if (!/^\d{4}-\d{2}$/.test(month)) return '';

    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11) return '';

    const lastDay = new Date(year, monthIndex + 1, 0).getDate();
    let day = Number(paymentDay);
    if (!Number.isInteger(day) || day < 1) day = 16;
    day = Math.min(day, lastDay);

    return `${month}-${String(day).padStart(2, '0')}`;
}

function isValidBillDate(dateStr) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '').trim());
}

function resolvePayShares(payBy, difference) {
    // Never use a negative share — under/over both allocate as a positive amount
    const diff = Math.abs(Number(difference) || 0);
    if (payBy === PAY_BY_COMPANY) {
        return { companyAmount: diff, employeeAmount: 0 };
    }
    if (payBy === PAY_BY_EMPLOYEE) {
        return { companyAmount: 0, employeeAmount: diff };
    }
    if (payBy === PAY_BY_BOTH) {
        // Mixed lines: overage (actual > contract) → employee; under → company.
        const signed = Number(difference) || 0;
        if (signed < 0) return { companyAmount: 0, employeeAmount: diff };
        return { companyAmount: diff, employeeAmount: 0 };
    }
    return { companyAmount: 0, employeeAmount: 0 };
}

/**
 * Auto company for Company name column:
 * assigned Company → that company; else employee's company from Contract Paid By / assignment.
 */
function resolveAutoCompany(row = {}, employeeOptions = [], companyOptions = []) {
    const existingId = String(row?.payByCompanyId || '').trim();
    if (existingId) {
        const match = companyOptions.find((o) => String(o.value) === existingId);
        return {
            payByCompanyId: existingId,
            payByCompanyName:
                String(row?.payByCompanyName || '').trim() || match?.label || '',
        };
    }

    if (row?.assignedToType === 'Company' && row?.assignedToId) {
        const id = String(row.assignedToId).trim();
        const match = companyOptions.find((o) => String(o.value) === id);
        return {
            payByCompanyId: id,
            payByCompanyName: match?.label || String(row.assignedToName || '').trim(),
        };
    }

    const empRef = String(
        row?.payByEmployeeId ||
            (row?.assignedToType === 'Employee' ? row?.assignedToId : '') ||
            '',
    ).trim();
    if (!empRef) {
        return { payByCompanyId: '', payByCompanyName: '' };
    }

    const emp = employeeOptions.find(
        (o) => String(o.value) === empRef || String(o.employeeId || '') === empRef,
    );
    const companyId = String(emp?.companyMongoId || '').trim();
    if (!companyId) {
        return { payByCompanyId: '', payByCompanyName: '' };
    }
    const match = companyOptions.find((o) => String(o.value) === companyId);
    return {
        payByCompanyId: companyId,
        payByCompanyName: match?.label || String(emp?.companyName || '').trim(),
    };
}

function currentMonthTitle(date = new Date()) {
    return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

function currentBillMonthValue(date = new Date()) {
    return openUtilityBillMonthKey(date);
}

function nextBillMonthValue(billMonth) {
    if (!/^\d{4}-\d{2}$/.test(String(billMonth || ''))) {
        return currentBillMonthValue();
    }
    const [y, m] = String(billMonth).split('-').map(Number);
    return shiftUtilityMonthKey(`${y}-${String(m).padStart(2, '0')}`, 1);
}

function titleFromBillMonth(billMonth) {
    if (!billMonth || !/^\d{4}-\d{2}$/.test(String(billMonth))) return currentMonthTitle();
    const [y, m] = String(billMonth).split('-').map(Number);
    return currentMonthTitle(new Date(y, m - 1, 1));
}

function occupiesBillMonth(status) {
    const s = String(status || '').trim();
    return Boolean(s) && s !== 'Rejected';
}

function billedIdsByMonthMap(bills = []) {
    const map = new Map();
    (bills || []).forEach((bill) => {
        if (!occupiesBillMonth(bill?.status)) return;
        const ym = normalizeBillMonthKey(bill?.billMonth);
        const id = String(bill?.entryId || '');
        if (!ym || !id) return;
        if (!map.has(ym)) map.set(ym, new Set());
        map.get(ym).add(id);
    });
    return map;
}

function billedIdsForMonth(bills, billMonth) {
    const ym = normalizeBillMonthKey(billMonth);
    if (!ym) return new Set();
    return billedIdsByMonthMap(bills).get(ym) || new Set();
}

function filterUnbilledEntries(entries, existingBills, billMonth) {
    const occupied = billedIdsForMonth(existingBills, billMonth);
    return filterEntriesAvailableForBillMonth(entries, billMonth).filter((entry) => {
        if (!entryRequiresMonthlyBill(entry)) return false;
        return !occupied.has(String(entry?.id || ''));
    });
}

function isMonthBeforeCurrent(ym, currentYm = currentBillMonthValue()) {
    const a = String(ym || '');
    const b = String(currentYm || '');
    if (!/^\d{4}-\d{2}$/.test(a) || !/^\d{4}-\d{2}$/.test(b)) return false;
    return a < b;
}

function monthHasUnbilled(entries, billedMap, ym) {
    if (!/^\d{4}-\d{2}$/.test(String(ym || ''))) return false;
    const occupied = billedMap.get(ym) || new Set();
    return (entries || []).some((entry) => {
        if (!entryRequiresMonthlyBill(entry)) return false;
        const from = entryAvailableFromMonth(entry);
        if (from && from > ym) return false;
        return !occupied.has(String(entry?.id || ''));
    });
}

/**
 * Earliest still-unbilled month, walking backward from the last closed bill month.
 * The current calendar month is not selectable until the 1st of next month.
 */
function findFirstOpenMonth(entries, bills, preferredMonth) {
    const currentYm = currentBillMonthValue();
    if (!Array.isArray(entries) || !entries.length) {
        return preferredMonth && /^\d{4}-\d{2}$/.test(String(preferredMonth)) && String(preferredMonth) <= currentYm
            ? String(preferredMonth)
            : currentYm;
    }

    const billedMap = billedIdsByMonthMap(bills);
    let ym = currentYm;
    for (let i = 0; i < 48; i++) {
        if (monthHasUnbilled(entries, billedMap, ym)) return ym;
        const prev = shiftUtilityMonthKey(ym, -1);
        if (!prev || prev >= ym) break;
        ym = prev;
    }
    return currentYm;
}

/**
 * Month is selectable when it has at least one account created on/before that month
 * that is still unbilled. Months with no eligible rows (or fully billed) are disabled.
 */
function isMonthSelectable(ym, entries, bills) {
    if (!isUtilityBillMonthOpen(ym)) return false;
    return monthHasUnbilled(entries, billedIdsByMonthMap(bills), ym);
}

/**
 * Default: last closed bill month when it still has billable accounts.
 * Otherwise draft/preferred if that month is already open, else first incomplete closed month.
 */
function resolveWorkingMonth(entries, existingBills, preferredMonth) {
    const currentYm = currentBillMonthValue();
    const preferred =
        preferredMonth && /^\d{4}-\d{2}$/.test(String(preferredMonth)) && String(preferredMonth) <= currentYm
            ? String(preferredMonth)
            : '';

    if (isMonthSelectable(currentYm, entries, existingBills)) {
        return {
            billMonth: currentYm,
            unbilledEntries: filterUnbilledEntries(entries, existingBills, currentYm),
        };
    }

    if (preferred && isMonthSelectable(preferred, entries, existingBills)) {
        return {
            billMonth: preferred,
            unbilledEntries: filterUnbilledEntries(entries, existingBills, preferred),
        };
    }

    const firstOpen = findFirstOpenMonth(entries, existingBills, preferred || currentYm);
    return {
        billMonth: firstOpen,
        unbilledEntries: filterUnbilledEntries(entries, existingBills, firstOpen),
    };
}

function yearFromBillMonth(billMonth) {
    const y = Number(String(billMonth || '').slice(0, 4));
    return Number.isFinite(y) && y > 1900 ? y : new Date().getFullYear();
}

function monthKeyForYearMonth(year, monthIndex0) {
    return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
}

function formatMoney(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0.00';
    return num.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
    });
}

function entryAccountNo(entry) {
    return String(entry?.values?.accountNumber || '').trim() || '—';
}

function entryProvider(entry) {
    return String(entry?.values?.provider || '').trim() || '—';
}

function entryPaymentDay(entry) {
    const day = Number(entry?.values?.paymentDay ?? entry?.values?.paymentDate);
    if (Number.isInteger(day) && day >= 1 && day <= 31) return day;
    return null;
}

function entryContractAmount(entry) {
    const n = Number(entry?.values?.monthlyRental);
    return Number.isFinite(n) ? n : 0;
}

function resolveRowAttachment(rows, index, utilityAttachment) {
    if (index < 0 || index >= rows.length) return null;
    const row = rows[index];
    if (row.attachmentMode === 'new' || (!row.attachmentMode && row.attachment?.name)) {
        return row.attachment || null;
    }
    if (row.attachmentMode === 'above') {
        if (index === 0) {
            return utilityAttachment?.name ? utilityAttachment : null;
        }
        return resolveRowAttachment(rows, index - 1, utilityAttachment);
    }
    return row.attachment?.name ? row.attachment : null;
}

function attachmentIsPresent(attachment) {
    return Boolean(String(attachment?.name || '').trim());
}

function buildRowsFromEntries(entries, draftRows = []) {
    const draftByEntry = new Map(
        (draftRows || []).map((r) => [String(r.entryId || ''), r]),
    );
    return (entries || []).map((entry) => {
        const draft = draftByEntry.get(String(entry.id));
        const assigned = assignedPartyDefaults(entry);
        const assignedPay = payByFieldsFromAssignment(entry);
        const useDraftPayBy = Boolean(String(draft?.payBy || '').trim());
        return {
            entryId: entry.id,
            selected: draft ? draft.selected !== false : true,
            accountNo: entryAccountNo(entry),
            provider: entryProvider(entry),
            paymentDay: entryPaymentDay(entry),
            billDate: draft?.billDate ? String(draft.billDate) : '',
            expenseAccountId: draft?.expenseAccountId ? String(draft.expenseAccountId) : '',
            expenseAccountName: draft?.expenseAccountName
                ? String(draft.expenseAccountName)
                : '',
            partyAccountId: draft?.partyAccountId ? String(draft.partyAccountId) : '',
            partyAccountName: draft?.partyAccountName
                ? String(draft.partyAccountName)
                : '',
            partyAccountCode: draft?.partyAccountCode
                ? String(draft.partyAccountCode)
                : '',
            assignedToType: assigned.assignedToType,
            assignedToId: assigned.assignedToId,
            assignedToName: assigned.assignedToName,
            contractAmount: entryContractAmount(entry),
            billNumber: draft?.billNumber != null ? String(draft.billNumber) : '',
            actualAmount:
                draft?.actualAmount != null && draft.actualAmount !== ''
                    ? String(draft.actualAmount)
                    : '',
            payBy: useDraftPayBy ? draft.payBy : assignedPay.payBy,
            companyDiffAmount: draft?.companyDiffAmount ?? '',
            employeeDiffAmount: draft?.employeeDiffAmount ?? '',
            payByCompanyId: useDraftPayBy
                ? draft?.payByCompanyId || ''
                : assignedPay.payByCompanyId,
            payByCompanyName: useDraftPayBy
                ? draft?.payByCompanyName || ''
                : assignedPay.payByCompanyName,
            payByEmployeeId: useDraftPayBy
                ? draft?.payByEmployeeId || ''
                : assignedPay.payByEmployeeId,
            payByEmployeeName: useDraftPayBy
                ? draft?.payByEmployeeName || ''
                : assignedPay.payByEmployeeName,
            attachmentMode: draft?.attachmentMode || null,
            attachment: draft?.attachment || null,
            lineItems: Array.isArray(draft?.lineItems) ? draft.lineItems : null,
        };
    });
}

function normalizeViewPayBy(paymentBy) {
    const mode = String(paymentBy || '').trim();
    if (mode === 'employee_balance' || mode === 'employee') return PAY_BY_EMPLOYEE;
    if (mode === 'company') return PAY_BY_COMPANY;
    if (mode === 'employee_and_company') return PAY_BY_COMPANY;
    return mode;
}

function lineItemsFromViewBill(bill = {}) {
    const lines = Array.isArray(bill.zohoLineItems) ? bill.zohoLineItems : [];
    if (!lines.length) return null;

    const billPayByEmployeeId = String(bill.payByEmployeeId || '').trim();
    const billPayByCompanyId = String(bill.payByCompanyId || '').trim();
    const billPayByEmployeeName = String(bill.payByEmployeeName || '').trim();
    const billPayByCompanyName = String(bill.payByCompanyName || '').trim();
    const billPayBy = normalizeViewPayBy(bill.paymentBy);
    const billAccountId = String(bill.expenseAccountId || '').trim();
    const billAccountName = String(bill.expenseAccountName || '').trim();

    return lines.map((line, index) => {
        const payByEmployeeId =
            String(line.payByEmployeeId || '').trim() || billPayByEmployeeId;
        const payByCompanyId =
            String(line.payByCompanyId || '').trim() || billPayByCompanyId;
        const payByEmployeeName =
            String(line.payByEmployeeName || '').trim() || billPayByEmployeeName;
        const payByCompanyName =
            String(line.payByCompanyName || '').trim() || billPayByCompanyName;
        const payBy =
            String(line.payBy || '').trim() ||
            (payByEmployeeId || payByEmployeeName ? PAY_BY_EMPLOYEE : '') ||
            (payByCompanyId || payByCompanyName ? PAY_BY_COMPANY : '') ||
            billPayBy;
        return {
            key: line.key || `view-line-${index}`,
            item: String(line.item || line.description || '').trim(),
            description: String(line.description || line.item || '').trim(),
            accountId: String(line.accountId || '').trim() || billAccountId,
            accountName: String(line.accountName || '').trim() || billAccountName,
            quantity:
                line.quantity != null && line.quantity !== ''
                    ? String(line.quantity)
                    : '1',
            amount:
                line.amount != null && line.amount !== ''
                    ? String(line.amount)
                    : '',
            payBy,
            payByEmployeeId,
            payByEmployeeName,
            payByCompanyId,
            payByCompanyName,
        };
    });
}

function buildRowFromViewBill(bill, entries = [], monthlyRental = 0) {
    if (!bill) return null;
    const entry =
        (entries || []).find((e) => String(e?.id) === String(bill.entryId)) || null;
    const assigned = entry
        ? assignedPartyDefaults(entry)
        : { assignedToType: '', assignedToId: '', assignedToName: '' };
    const payBy = normalizeViewPayBy(bill.paymentBy);
    const attachment = bill.attachment?.name ? bill.attachment : null;
    return {
        billId: String(bill._id || bill.billId || ''),
        entryId: String(bill.entryId || entry?.id || ''),
        selected: true,
        accountNo: String(bill.accountNo || entryAccountNo(entry) || '—'),
        provider: String(bill.provider || entryProvider(entry) || '—'),
        paymentDay: entry ? entryPaymentDay(entry) : null,
        billDate: String(bill.billDate || ''),
        expenseAccountId: String(bill.expenseAccountId || ''),
        expenseAccountName: String(bill.expenseAccountName || ''),
        partyAccountId: String(bill.partyAccountId || ''),
        partyAccountName: String(bill.partyAccountName || ''),
        partyAccountCode: String(bill.partyAccountCode || ''),
        assignedToType: assigned.assignedToType,
        assignedToId: assigned.assignedToId,
        assignedToName: assigned.assignedToName,
        contractAmount:
            Number(bill.monthlyRental) ||
            (entry ? entryContractAmount(entry) : Number(monthlyRental) || 0),
        billNumber: String(bill.billNumber || ''),
        actualAmount:
            bill.amount != null && bill.amount !== '' ? String(bill.amount) : '',
        payBy,
        companyDiffAmount: bill.companyDiffAmount ?? '',
        employeeDiffAmount: bill.employeeDiffAmount ?? '',
        payByCompanyId: String(bill.payByCompanyId || ''),
        payByCompanyName: String(bill.payByCompanyName || ''),
        payByEmployeeId: String(bill.payByEmployeeId || ''),
        payByEmployeeName: String(bill.payByEmployeeName || ''),
        attachmentMode: attachment ? 'new' : null,
        attachment,
        lineItems:
            lineItemsFromViewBill(bill) ||
            createDefaultLineItems({
                contractAmount:
                    Number(bill.monthlyRental) ||
                    (entry ? entryContractAmount(entry) : Number(monthlyRental) || 0),
                actualAmount: Number(bill.amount) || 0,
                accountId: String(bill.expenseAccountId || ''),
                accountName: String(bill.expenseAccountName || ''),
                itemLabel: String(bill.provider || entryProvider(entry) || 'Utility charge'),
                payBy,
                payByEmployeeId: String(bill.payByEmployeeId || ''),
                payByEmployeeName: String(bill.payByEmployeeName || ''),
                payByCompanyId: String(bill.payByCompanyId || ''),
                payByCompanyName: String(bill.payByCompanyName || ''),
            }),
    };
}

/** Clear edits when a row is unchecked — excluded from totals/submit. */
function resetUncheckedRow(row) {
    return {
        ...row,
        selected: false,
        billNumber: '',
        billDate: '',
        expenseAccountId: '',
        expenseAccountName: '',
        partyAccountId: '',
        partyAccountName: '',
        partyAccountCode: '',
        actualAmount: '',
        payBy: '',
        companyDiffAmount: '',
        employeeDiffAmount: '',
        payByCompanyId: '',
        payByCompanyName: '',
        payByEmployeeId: '',
        payByEmployeeName: '',
        attachmentMode: null,
        attachment: null,
        lineItems: null,
    };
}

function restoreAssignedPayBy(row) {
    const assignedPay = payByFieldsFromAssignment(row);
    return {
        ...row,
        selected: true,
        ...assignedPay,
    };
}

function openAttachmentView(file, toast) {
    openUtilityAttachment(file, {
        onError: (message) => {
            toast?.({
                variant: 'destructive',
                title: 'Attachment',
                description: message,
            });
        },
    });
}

function collectPayloadRows(
    rows,
    utilityAttachment,
    {
        defaultExpenseAccountId,
        defaultExpenseAccountName,
        billMonth,
        expenseAccounts = [],
        employeeOptions = [],
        companyOptions = [],
    } = {},
) {
    const payloadRows = [];
    const defaultExpense = pickDefaultExpenseAccount(
        expenseAccounts,
        defaultExpenseAccountId,
    );

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row.selected) continue;
        const accountId =
            String(row.expenseAccountId || '').trim() ||
            String(defaultExpense?.id || defaultExpenseAccountId || '').trim();
        const accountName =
            String(row.expenseAccountId || '').trim()
                ? String(row.expenseAccountName || '').trim()
                : String(
                      defaultExpense?.name || defaultExpenseAccountName || '',
                  ).trim();
        const billNumber = String(row.billNumber || '').trim();
        if (!billNumber) {
            return {
                error: `Enter a bill number for account ${row.accountNo}.`,
                payloadRows: null,
            };
        }
        if (!String(row.provider || '').trim()) {
            return {
                error: `Provider is missing for account ${row.accountNo} (maps to Zoho vendor).`,
                payloadRows: null,
            };
        }
        const modalDuplicate = findLocalVendorBillDuplicate({
            vendor: row.provider,
            billNumber,
            rowIndex: i,
            modalRows: rows,
        });
        if (modalDuplicate.source === 'modal') {
            return { error: modalDuplicate.message, payloadRows: null };
        }
        const paymentDay = row.paymentDay;
        const manualBillDate = String(row.billDate || '').trim();
        if (manualBillDate && !isValidBillDate(manualBillDate)) {
            return {
                error: `Bill date for account ${row.accountNo} is invalid.`,
                payloadRows: null,
            };
        }
        if (
            !manualBillDate &&
            (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31)
        ) {
            return {
                error: `Pick a bill date for account ${row.accountNo}, or set Payment Day on the utility entry.`,
                payloadRows: null,
            };
        }
        const rowBillDate = manualBillDate || billDateFromMonth(billMonth, paymentDay);
        if (!rowBillDate) {
            return {
                error: `Could not build bill date for account ${row.accountNo}.`,
                payloadRows: null,
            };
        }
        const actual = Number(row.actualAmount);
        if (!Number.isFinite(actual) || row.actualAmount === '' || actual <= 0) {
            return {
                error: `Enter an actual amount greater than 0 for account ${row.accountNo}.`,
                payloadRows: null,
            };
        }
        const contract = Number(row.contractAmount) || 0;
        const contractAdded = contract > 0.009;
        const difference = contractAdded ? contract - actual : 0;
        const absDifference = Math.abs(difference);

        const assignedPay = payByFieldsFromAssignment(row);
        const autoCompany = resolveAutoCompany(row, employeeOptions, companyOptions);
        let payByCompanyId =
            String(row.payByCompanyId || '').trim() || autoCompany.payByCompanyId || '';
        let payByCompanyName =
            String(row.payByCompanyName || '').trim() ||
            autoCompany.payByCompanyName ||
            '';
        let payByEmployeeId =
            String(row.payByEmployeeId || '').trim() ||
            assignedPay.payByEmployeeId ||
            '';
        let payByEmployeeName =
            String(row.payByEmployeeName || '').trim() ||
            assignedPay.payByEmployeeName ||
            '';

        const linePartyTotals = sumLinePartyPayTotals(
            Array.isArray(row.lineItems) ? row.lineItems : [],
        );

        // Prefer Payable to from Add more lines — supports mixed company + employee.
        let payBy = '';
        if (linePartyTotals.hasParty) {
            payBy = linePartyTotals.payBy || '';
            if (linePartyTotals.payByCompanyId) {
                payByCompanyId = linePartyTotals.payByCompanyId;
            }
            if (linePartyTotals.payByCompanyName) {
                payByCompanyName = linePartyTotals.payByCompanyName;
            }
            if (linePartyTotals.payByEmployeeId) {
                payByEmployeeId = linePartyTotals.payByEmployeeId;
            }
            if (linePartyTotals.payByEmployeeName) {
                payByEmployeeName = linePartyTotals.payByEmployeeName;
            }
            if (
                (payBy === PAY_BY_EMPLOYEE || payBy === PAY_BY_BOTH) &&
                !payByCompanyId &&
                payByEmployeeId
            ) {
                const fromEmp = resolveAutoCompany(
                    {
                        payByEmployeeId,
                        assignedToType: 'Employee',
                        assignedToId: payByEmployeeId,
                    },
                    employeeOptions,
                    companyOptions,
                );
                payByCompanyId = fromEmp.payByCompanyId || '';
                payByCompanyName = fromEmp.payByCompanyName || '';
            }
        } else if (actual < contract) {
            // Under contract → company pay-by when no Add more party set
            payBy = PAY_BY_COMPANY;
        } else if (
            row.payBy === PAY_BY_COMPANY ||
            row.payBy === PAY_BY_EMPLOYEE ||
            row.payBy === PAY_BY_BOTH
        ) {
            payBy = row.payBy;
        } else if (assignedPay.payBy) {
            payBy = assignedPay.payBy;
            if (payBy === PAY_BY_EMPLOYEE) {
                payByEmployeeId = payByEmployeeId || assignedPay.payByEmployeeId || '';
                payByEmployeeName =
                    payByEmployeeName || assignedPay.payByEmployeeName || '';
            }
            if (payBy === PAY_BY_COMPANY) {
                payByCompanyId = payByCompanyId || assignedPay.payByCompanyId || '';
                payByCompanyName =
                    payByCompanyName || assignedPay.payByCompanyName || '';
            }
        } else if (row.assignedToType === 'Employee' && row.assignedToId) {
            payBy = PAY_BY_EMPLOYEE;
            payByEmployeeId = payByEmployeeId || String(row.assignedToId);
            payByEmployeeName = payByEmployeeName || String(row.assignedToName || '');
        } else if (row.assignedToType === 'Company' && row.assignedToId) {
            payBy = PAY_BY_COMPANY;
            payByCompanyId = payByCompanyId || String(row.assignedToId);
            payByCompanyName = payByCompanyName || String(row.assignedToName || '');
        } else if (absDifference <= 0.009) {
            payBy = PAY_BY_COMPANY;
            if (!payByCompanyId && companyOptions.length === 1) {
                payByCompanyId = String(companyOptions[0].value || '');
                payByCompanyName = String(companyOptions[0].label || '');
            }
        }

        if (
            !payBy &&
            Array.isArray(row.lineItems) &&
            row.lineItems.length > 0 &&
            !linePartyTotals.hasParty
        ) {
            return {
                error: `Account ${row.accountNo} (${row.provider || 'provider'}): Add more lines are saved, but Payable to is empty. Open Lines, pick Company or Employee on every line, Save lines, then Submit.`,
                payloadRows: null,
            };
        }

        if (!payBy) {
            return {
                error: `Account ${row.accountNo} (${row.provider || 'provider'}): open Add more on that row and set Payable to (Company or Employee) for each line, then Save lines and Submit.`,
                payloadRows: null,
            };
        }
        if (
            (payBy === PAY_BY_COMPANY || payBy === PAY_BY_BOTH) &&
            !payByCompanyId
        ) {
            if (companyOptions.length === 1) {
                payByCompanyId = String(companyOptions[0].value || '');
                payByCompanyName = String(companyOptions[0].label || '');
            }
        }
        if (
            (payBy === PAY_BY_COMPANY || payBy === PAY_BY_BOTH) &&
            !payByCompanyId
        ) {
            return {
                error: `Account ${row.accountNo}: pick a Company in Add more → Payable to, then Save lines.`,
                payloadRows: null,
            };
        }
        if (
            (payBy === PAY_BY_EMPLOYEE || payBy === PAY_BY_BOTH) &&
            !payByEmployeeId
        ) {
            return {
                error: `Account ${row.accountNo}: pick an Employee in Add more → Payable to, then Save lines.`,
                payloadRows: null,
            };
        }

        const party = pickPartyAccountFromList(expenseAccounts, {
            ...row,
            payBy: payBy === PAY_BY_BOTH ? PAY_BY_EMPLOYEE : payBy,
            payByCompanyId,
            payByEmployeeId,
        });
        // Acc2 is optional — Zoho bill debit uses Account from Add more (line prices).
        const shares = resolvePayShares(payBy, difference);
        const attachment = resolveRowAttachment(rows, i, utilityAttachment);
        if (!attachmentIsPresent(attachment)) {
            return {
                error: `Upload an attachment for account ${row.accountNo}.`,
                payloadRows: null,
            };
        }

        let lineItems = Array.isArray(row.lineItems) ? row.lineItems : null;
        if (!lineItems?.length) {
            const itemLabel = [row.provider, row.accountNo ? `Acc ${row.accountNo}` : '']
                .filter(Boolean)
                .join(' · ');
            // Company + employee: split lines so both parties (and full actual) are stored.
            if (payBy === PAY_BY_BOTH && actual > contract + 0.009 && contract > 0.009) {
                const overage = Number((actual - contract).toFixed(2));
                lineItems = [
                    {
                        key: `auto-co-${row.entryId || 'row'}`,
                        item: itemLabel || 'Utility charge',
                        description: itemLabel || 'Utility charge',
                        accountId,
                        accountName,
                        quantity: 1,
                        amount: contract,
                        rate: contract,
                        payBy: 'company',
                        payByCompanyId,
                        payByCompanyName,
                        payByEmployeeId: '',
                        payByEmployeeName: '',
                    },
                    {
                        key: `auto-emp-${row.entryId || 'row'}`,
                        item: itemLabel || 'Utility overage',
                        description: itemLabel || 'Utility overage',
                        accountId,
                        accountName,
                        quantity: 1,
                        amount: overage,
                        rate: overage,
                        payBy: 'employee',
                        payByEmployeeId,
                        payByEmployeeName,
                        payByCompanyId,
                        payByCompanyName,
                    },
                ];
            } else {
                const linePayBy =
                    payBy === PAY_BY_COMPANY
                        ? 'company'
                        : payBy === PAY_BY_EMPLOYEE || payBy === PAY_BY_BOTH
                          ? payBy === PAY_BY_BOTH && payByCompanyId
                              ? 'company'
                              : 'employee'
                          : '';
                // 1st line = contract; if Actual is higher, append overage so Total = Actual.
                lineItems = createDefaultLineItems({
                    contractAmount: contract,
                    actualAmount: actual,
                    accountId,
                    accountName,
                    payBy: linePayBy,
                    payByEmployeeId:
                        linePayBy === 'employee' ? payByEmployeeId : '',
                    payByEmployeeName:
                        linePayBy === 'employee' ? payByEmployeeName : '',
                    payByCompanyId,
                    payByCompanyName,
                    itemLabel,
                }).map((line) => {
                    const amount = Number(line.amount) || 0;
                    return {
                        ...line,
                        quantity: 1,
                        amount,
                        rate: amount,
                        description: line.item,
                        payBy: linePayBy || line.payBy || '',
                        payByEmployeeId:
                            linePayBy === 'employee' ? payByEmployeeId : '',
                        payByEmployeeName:
                            linePayBy === 'employee' ? payByEmployeeName : '',
                        payByCompanyId,
                        payByCompanyName,
                    };
                });
                const linesSum = lineItems.reduce(
                    (sum, line) => sum + (Number(line.amount) || 0),
                    0,
                );
                const overage = Number((actual - linesSum).toFixed(2));
                if (overage > 0.009) {
                    lineItems = [
                        ...lineItems,
                        {
                            key: `auto-overage-${row.entryId || 'row'}`,
                            item: itemLabel
                                ? `${itemLabel} · overage`
                                : 'Utility overage',
                            description: itemLabel
                                ? `${itemLabel} · overage`
                                : 'Utility overage',
                            accountId,
                            accountName,
                            quantity: 1,
                            amount: overage,
                            rate: overage,
                            payBy: linePayBy,
                            payByEmployeeId:
                                linePayBy === 'employee' ? payByEmployeeId : '',
                            payByEmployeeName:
                                linePayBy === 'employee' ? payByEmployeeName : '',
                            payByCompanyId,
                            payByCompanyName,
                        },
                    ];
                }
            }
        } else if (!lineItemsMatchActual(lineItems, actual)) {
            return {
                error: `Item amounts for account ${row.accountNo} must total Actual (${actual.toFixed(2)}). Open Add more to fix.`,
                payloadRows: null,
            };
        }

        const primaryLine = lineItems[0];
        const resolvedExpenseId =
            accountId || String(primaryLine?.accountId || '').trim();
        const resolvedExpenseName =
            accountName || String(primaryLine?.accountName || '').trim();
        if (!resolvedExpenseId) {
            return {
                error: `Select an account in Add more (item table) for ${row.accountNo}.`,
                payloadRows: null,
            };
        }

        const payTotals = computeRowPayTotals({
            ...row,
            payBy,
            contractAmount: contract,
            actualAmount: actual,
            companyDiffAmount: shares.companyAmount,
            employeeDiffAmount: shares.employeeAmount,
            lineItems,
        });
        const includeEmployee =
            payBy === PAY_BY_EMPLOYEE || payBy === PAY_BY_BOTH;
        const includeCompany =
            payBy === PAY_BY_COMPANY || payBy === PAY_BY_BOTH;
        payloadRows.push({
            billId: String(row.billId || '').trim(),
            entryId: row.entryId,
            accountNo: row.accountNo,
            provider: String(row.provider || '').trim(),
            paymentDay: row.paymentDay,
            billNumber,
            billDate: rowBillDate,
            contractAmount: contract,
            actualAmount: actual,
            difference,
            payBy,
            companyDiffAmount: shares.companyAmount,
            employeeDiffAmount: shares.employeeAmount,
            companyPayAmount: payTotals.companyPayAmount,
            employeePayAmount: payTotals.employeePayAmount,
            payByCompanyId: includeCompany || includeEmployee ? payByCompanyId : '',
            payByCompanyName: includeCompany || includeEmployee ? payByCompanyName : '',
            payByEmployeeId: includeEmployee ? payByEmployeeId : '',
            payByEmployeeName: includeEmployee ? payByEmployeeName : '',
            expenseAccountId: resolvedExpenseId,
            expenseAccountName: resolvedExpenseName,
            partyAccountId: absDifference > 0.009 ? party.partyAccountId : '',
            partyAccountName: absDifference > 0.009 ? party.partyAccountName : '',
            partyAccountCode: absDifference > 0.009 ? party.partyAccountCode : '',
            attachment: attachment || null,
            lineItems,
            sendForHr: actual > contract,
        });
    }
    return { error: null, payloadRows };
}

/**
 * Add Bills — Cancel / Draft (per logged-in user) / Submit.
 */
export default function AddBillModal({
    isOpen,
    onClose,
    entries = [],
    existingBills = [],
    utilityType = '',
    utilityAttachment = null,
    monthlyRental = 0,
    onSubmit,
    saving = false,
    viewBill = null,
    /** Existing batch bills to edit in the same Add Bills UI (Accounts / HR). */
    editBills = null,
    editBatchId = '',
    /** Creator waiting on first approver — Save becomes Edit and Resend. */
    creatorResend = false,
    /** Accounts may edit Account + Payable to on Item Table while viewing unpaid bills. */
    accountsCanEditLines = false,
    onAccountsSaveLines = null,
    /** YYYY-MM from a payment-day notification — open Add Bills on that month. */
    initialBillMonth = '',
    /** From view mode: open the same bill for edit / resend. */
    onEditViewBill = null,
}) {
    const isViewMode = Boolean(viewBill) && !editBills;
    const isEditMode = Array.isArray(editBills) && editBills.length > 0;
    const isRejectedResubmit =
        isEditMode &&
        (editBills || []).some((bill) => String(bill?.status || '') === 'Rejected');
    const accountPayableEditable = Boolean(isViewMode && accountsCanEditLines);
    const [rows, setRows] = useState([]);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const [attachMenuIndex, setAttachMenuIndex] = useState(null);
    const [lineItemsRowIndex, setLineItemsRowIndex] = useState(null);
    const [billMonth, setBillMonth] = useState(currentBillMonthValue());
    const [draftLoaded, setDraftLoaded] = useState(false);
    /** Bills submitted in this modal session (entryId+month) until parent prop refreshes. */
    const [sessionBilled, setSessionBilled] = useState([]);
    const [freshBills, setFreshBills] = useState(null);
    const [monthPickerOpen, setMonthPickerOpen] = useState(false);
    const [pickerYear, setPickerYear] = useState(() => yearFromBillMonth(currentBillMonthValue()));
    const [expenseAccounts, setExpenseAccounts] = useState([]);
    const [expenseAccountId, setExpenseAccountId] = useState('');
    const fileInputRefs = useRef({});
    const monthPickerRef = useRef(null);
    const duplicateCheckTimers = useRef({});
    const duplicateCheckSeq = useRef(0);
    const listEntriesRef = useRef([]);
    const mergedBillsRef = useRef([]);
    const billMonthRef = useRef(billMonth);
    const rowsRef = useRef([]);
    const didInitMonthRef = useRef(false);
    const occupancyFpRef = useRef('');
    const { toast } = useToast();
    const { employeeOptions, companyOptions } = usePayByPartyOptions(isOpen);

    const expenseAccountName = useMemo(() => {
        const match = expenseAccounts.find((a) => a.id === expenseAccountId);
        return match?.name || pickDefaultExpenseAccount(expenseAccounts)?.name || '';
    }, [expenseAccountId, expenseAccounts]);

    const expenseAccountOptions = useMemo(() => {
        const groups = new Map();
        expenseAccounts.forEach((account) => {
            const label = account.type || 'Other';
            if (!groups.has(label)) groups.set(label, []);
            const nameLabel = account.code
                ? `${account.name} (${account.code})`
                : account.name;
            groups.get(label).push({
                value: account.id,
                label: nameLabel,
                code: account.code || '',
                name: account.name || '',
            });
        });
        return [...groups.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([label, options]) => ({
                label,
                options: options.sort((a, b) => a.label.localeCompare(b.label)),
            }));
    }, [expenseAccounts]);

    const companySelectOptions = useMemo(
        () =>
            (companyOptions || []).map((opt) => ({
                value: String(opt.value || ''),
                label: String(opt.label || ''),
            })),
        [companyOptions],
    );

    // Auto-fill Company from assignment / employee's company when empty.
    useEffect(() => {
        if (!isOpen || isViewMode) return;
        if (!companySelectOptions.length && !employeeOptions.length) return;
        setRows((prev) => {
            let changed = false;
            const next = prev.map((row) => {
                if (!row.selected) return row;
                if (String(row.payByCompanyId || '').trim()) return row;
                const auto = resolveAutoCompany(row, employeeOptions, companySelectOptions);
                if (!auto.payByCompanyId) return row;
                changed = true;
                return {
                    ...row,
                    payByCompanyId: auto.payByCompanyId,
                    payByCompanyName: auto.payByCompanyName,
                };
            });
            return changed ? next : prev;
        });
    }, [isOpen, isViewMode, companySelectOptions, employeeOptions, rows.length]);

    useEffect(() => {
        if (!isOpen) {
            setExpenseAccounts([]);
            setExpenseAccountId('');
            return undefined;
        }

        let cancelled = false;
        const timer = window.setTimeout(() => {
            (async () => {
                try {
                    const response = await axiosInstance.get('/zoho/bills/support', {
                        skipToast: true,
                        timeout: 45000,
                    });
                    if (cancelled) return;
                    const mapped = mapZohoPaymentAccounts(response?.data?.data?.accounts);
                    setExpenseAccounts(mapped);
                    if (mapped.length) {
                        setExpenseAccountId(
                            (prev) => prev || pickDefaultExpenseAccount(mapped)?.id || '',
                        );
                    }
                } catch {
                    if (!cancelled) {
                        setExpenseAccounts([]);
                    }
                }
            })();
        }, 0);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [isOpen]);

    /** Add Bills shows Active (approved) records only — deactivated are excluded. */
    const listEntries = useMemo(() => {
        if (!Array.isArray(entries) || !entries.length) return [];
        return entries.filter((e) => isEntryActive(e));
    }, [entries]);

    const occupancyBills = useMemo(() => {
        const fresh = Array.isArray(freshBills) ? freshBills : [];
        const fromParent = Array.isArray(existingBills) ? existingBills : [];
        return fresh.length >= fromParent.length ? fresh : fromParent;
    }, [freshBills, existingBills]);

    const mergedBills = useMemo(
        () => [...occupancyBills, ...(sessionBilled || [])],
        [occupancyBills, sessionBilled],
    );

    listEntriesRef.current = listEntries;
    mergedBillsRef.current = mergedBills;
    billMonthRef.current = billMonth;
    rowsRef.current = rows;

    const pendingBills = useMemo(
        () =>
            (existingBills || []).filter((bill) => {
                const status = String(bill?.status || '').trim();
                return status === 'Pending Accounts' || status === 'Pending HR';
            }),
        [existingBills],
    );

    const hasDuplicateError = useMemo(
        () => rows.some((row) => row.selected && String(row.duplicateError || '').trim()),
        [rows],
    );

    const monthTitle = useMemo(() => titleFromBillMonth(billMonth), [billMonth]);

    const currentYm = useMemo(() => currentBillMonthValue(), []);

    const billedByMonth = useMemo(() => billedIdsByMonthMap(mergedBills), [mergedBills]);

    const monthOccupancy = useMemo(() => {
        const map = new Map();
        if (!monthPickerOpen) return map;
        for (let m = 0; m < 12; m++) {
            const ym = monthKeyForYearMonth(pickerYear, m);
            const available = filterEntriesAvailableForBillMonth(listEntries, ym);
            const occupied = billedByMonth.get(ym) || new Set();
            const unbilledCount = available.filter(
                (e) => !occupied.has(String(e?.id || '')),
            ).length;
            const noRows = available.length === 0;
            const full = available.length > 0 && unbilledCount === 0;
            const past = isMonthBeforeCurrent(ym, currentYm);
            const isCurrent = ym === currentYm;
            const notOpenYet = !isUtilityBillMonthOpen(ym);
            const disabled = noRows || full || notOpenYet;
            map.set(ym, {
                full,
                past,
                isCurrent,
                noRows,
                notOpenYet,
                partial: !full && !noRows && occupied.size > 0 && unbilledCount > 0,
                empty: !full && !noRows && occupied.size === 0,
                unbilledCount,
                availableCount: available.length,
                disabled,
            });
        }
        return map;
    }, [pickerYear, listEntries, billedByMonth, currentYm, monthPickerOpen]);

    const applyBillMonth = useCallback((ym, { preserveDraft = false, draftRows = [], closePicker = true } = {}) => {
        if (!/^\d{4}-\d{2}$/.test(String(ym || ''))) return;
        if (!isUtilityBillMonthOpen(ym)) {
            setError("This month's bill opens on the 1st of next month.");
            return;
        }
        const entries = listEntriesRef.current;
        const bills = mergedBillsRef.current;
        const available = filterEntriesAvailableForBillMonth(entries, ym);
        const occupied = billedIdsForMonth(bills, ym);
        if (!available.length) {
            setError(
                `${titleFromBillMonth(ym)} has no accounts — none were created on or before this month.`,
            );
            return;
        }
        if (available.length > 0 && available.every((e) => occupied.has(String(e?.id || '')))) {
            setError(
                `${titleFromBillMonth(ym)} is complete — every eligible account already has a bill.`,
            );
            return;
        }
        // Only accounts created on/before this month, and not already billed.
        const unbilled = filterUnbilledEntries(entries, bills, ym);
        billMonthRef.current = ym;

        if (!entries.length) {
            setBillMonth(ym);
            setPickerYear(yearFromBillMonth(ym));
            if (closePicker) setMonthPickerOpen(false);
            setError('');
            setInfo('');
            return;
        }

        const unbilledIds = new Set(unbilled.map((e) => String(e.id)));
        const scopedDraft = preserveDraft
            ? (draftRows || []).filter((r) => unbilledIds.has(String(r.entryId || '')))
            : [];

        const occupiedCount = available.length - unbilled.length;
        const skippedNew = entries.length - available.length;
        let nextInfo = '';
        if (unbilled.length === 0) {
            nextInfo = `No billable accounts for ${titleFromBillMonth(ym)} (none left unbilled, or none created yet for this month).`;
        } else if (occupiedCount > 0 || skippedNew > 0) {
            const parts = [
                `Showing ${unbilled.length} account${unbilled.length === 1 ? '' : 's'} for ${titleFromBillMonth(ym)}.`,
            ];
            if (skippedNew > 0) {
                parts.push(
                    `${skippedNew} created after this month ${skippedNew === 1 ? 'is' : 'are'} hidden.`,
                );
            }
            if (occupiedCount > 0) {
                parts.push(`${occupiedCount} already billed ${occupiedCount === 1 ? 'is' : 'are'} excluded.`);
            }
            nextInfo = parts.join(' ');
        }

        const commit = () => {
            setBillMonth(ym);
            setPickerYear(yearFromBillMonth(ym));
            if (closePicker) setMonthPickerOpen(false);
            setError('');
            setRows(buildRowsFromEntries(unbilled, scopedDraft));
            setInfo(nextInfo);
        };
        occupancyFpRef.current = `${ym}:${entries.length}:${[...occupied].sort().join(',')}`;
        if (closePicker) flushSync(commit);
        else commit();
    }, []);

    useEffect(() => {
        if (!monthPickerOpen) return;
        const onDoc = (e) => {
            const node = monthPickerRef.current;
            if (!node) return;
            const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
            if (node.contains(e.target) || path.includes(node)) return;
            setMonthPickerOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        return () => document.removeEventListener('mousedown', onDoc);
    }, [monthPickerOpen]);

    useEffect(() => {
        if (!isOpen || !utilityType || isViewMode || isEditMode) return undefined;
        let cancelled = false;
        axiosInstance
            .get('/UtilityBill', { params: { utilityType, occupancy: 1 }, skipToast: true })
            .then((res) => {
                if (cancelled) return;
                const bills = Array.isArray(res.data?.bills) ? res.data.bills : [];
                setFreshBills(bills);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [isOpen, utilityType, isViewMode, isEditMode]);

    useEffect(() => {
        if (!isOpen) {
            didInitMonthRef.current = false;
            occupancyFpRef.current = '';
            setMonthPickerOpen(false);
            setFreshBills(null);
            return;
        }

        if (didInitMonthRef.current) {
            if (viewBill && !isEditMode) return;
            if (isEditMode) return;
            const occupied = billedIdsForMonth(mergedBills, billMonthRef.current);
            const fp = `${billMonthRef.current}:${listEntries.length}:${[...occupied].sort().join(',')}`;
            if (fp === occupancyFpRef.current) return;
            occupancyFpRef.current = fp;
            applyBillMonth(billMonthRef.current, {
                preserveDraft: true,
                draftRows: rowsRef.current,
                closePicker: false,
            });
            return;
        }
        didInitMonthRef.current = true;

        setSessionBilled([]);
        setMonthPickerOpen(false);
        setError('');
        setAttachMenuIndex(null);
        setLineItemsRowIndex(null);

        if (viewBill && !isEditMode) {
            const ym =
                String(viewBill.billMonth || '').trim() || currentBillMonthValue();
            const viewRow = buildRowFromViewBill(viewBill, listEntries, monthlyRental);
            setBillMonth(ym);
            setPickerYear(yearFromBillMonth(ym));
            setExpenseAccountId(String(viewBill.expenseAccountId || ''));
            setRows(viewRow ? [viewRow] : []);
            setDraftLoaded(false);
            setInfo('Viewing submitted bill details (read only).');
            return;
        }

        if (isEditMode) {
            const first = editBills[0] || {};
            const ym =
                String(first.billMonth || '').trim() || currentBillMonthValue();
            const editRows = editBills
                .map((bill) => buildRowFromViewBill(bill, listEntries, monthlyRental))
                .filter(Boolean);
            setBillMonth(ym);
            setPickerYear(yearFromBillMonth(ym));
            setExpenseAccountId(
                String(first.expenseAccountId || editRows[0]?.expenseAccountId || ''),
            );
            setRows(editRows);
            setDraftLoaded(false);
            setInfo(
                isRejectedResubmit
                    ? 'This bill was rejected. Edit it, then Edit and Resend to send it through the same approval flow.'
                    : creatorResend
                    ? 'Edit this bill, then save. Only this bill in the group is updated. Accounts is not emailed for edits.'
                    : 'Edit bill details (Accounts / expense lines / amounts). Save, then Retry Zoho or Pay.',
            );
            return;
        }

        const forcedMonth = /^\d{4}-\d{2}$/.test(String(initialBillMonth || '').trim())
            ? String(initialBillMonth).trim()
            : '';
        if (forcedMonth) {
            applyBillMonth(forcedMonth);
            setBillMonth(forcedMonth);
            setPickerYear(yearFromBillMonth(forcedMonth));
            setDraftLoaded(false);
            return;
        }

        const userKey = getLoggedInUtilityUserKey();
        const draft = userKey ? loadUtilityBillDraft(utilityType) : null;
        const draftRows = Array.isArray(draft?.rows) ? draft.rows : [];
        const preferred = draft?.billMonth || currentBillMonthValue();
        if (draft?.expenseAccountId) {
            setExpenseAccountId(String(draft.expenseAccountId));
        }

        if (listEntries.length) {
            const { billMonth: workingMonth, unbilledEntries } = resolveWorkingMonth(
                listEntries,
                existingBills || [],
                preferred,
            );
            setBillMonth(workingMonth);
            setPickerYear(yearFromBillMonth(workingMonth));

            const draftForMonth =
                draft?.billMonth && String(draft.billMonth) === String(workingMonth)
                    ? draftRows
                    : [];
            const unbilledIds = new Set(unbilledEntries.map((e) => String(e.id)));
            const scopedDraft = draftForMonth.filter((r) =>
                unbilledIds.has(String(r.entryId || '')),
            );
            setRows(buildRowsFromEntries(unbilledEntries, scopedDraft));

            if (draft?.billMonth && String(draft.billMonth) === String(workingMonth)) {
                setDraftLoaded(true);
                setInfo(
                    `Draft restored for ${titleFromBillMonth(workingMonth)} (only you can see this).`,
                );
            } else if (preferred && preferred !== workingMonth) {
                setDraftLoaded(false);
                setInfo(
                    `${titleFromBillMonth(preferred)} is complete or unavailable. Showing ${titleFromBillMonth(workingMonth)}.`,
                );
            } else if (unbilledEntries.length < listEntries.length) {
                setDraftLoaded(false);
                setInfo(
                    `Showing ${unbilledEntries.length} of ${listEntries.length} accounts still not billed for ${titleFromBillMonth(workingMonth)}. Already billed accounts are excluded.`,
                );
            } else {
                setDraftLoaded(false);
                setInfo('');
            }
        } else {
            const draftRow = draftRows[0];
            setBillMonth(draft?.billMonth || currentBillMonthValue());
            setPickerYear(yearFromBillMonth(draft?.billMonth || currentBillMonthValue()));
            setRows([
                {
                    entryId: draftRow?.entryId || '',
                    selected: draftRow ? draftRow.selected !== false : true,
                    accountNo: '—',
                    provider: '—',
                    billDate: draftRow?.billDate || '',
                    expenseAccountId: draftRow?.expenseAccountId || '',
                    expenseAccountName: draftRow?.expenseAccountName || '',
                    partyAccountId: draftRow?.partyAccountId || '',
                    partyAccountName: draftRow?.partyAccountName || '',
                    partyAccountCode: draftRow?.partyAccountCode || '',
                    assignedToType: '',
                    assignedToId: '',
                    assignedToName: '',
                    contractAmount: Number(monthlyRental) || 0,
                    actualAmount:
                        draftRow?.actualAmount != null && draftRow.actualAmount !== ''
                            ? String(draftRow.actualAmount)
                            : '',
                    payBy: draftRow?.payBy || '',
                    companyDiffAmount: draftRow?.companyDiffAmount ?? '',
                    employeeDiffAmount: draftRow?.employeeDiffAmount ?? '',
                    payByCompanyId: draftRow?.payByCompanyId || '',
                    payByCompanyName: draftRow?.payByCompanyName || '',
                    payByEmployeeId: draftRow?.payByEmployeeId || '',
                    payByEmployeeName: draftRow?.payByEmployeeName || '',
                    attachmentMode: draftRow?.attachmentMode || null,
                    attachment: draftRow?.attachment || null,
                },
            ]);
            if (draft?.billMonth) {
                setDraftLoaded(true);
                setInfo(
                    `Draft restored for ${titleFromBillMonth(draft.billMonth)} (only you can see this).`,
                );
            } else {
                setDraftLoaded(false);
                setInfo('');
            }
        }
        // Re-filter only when occupancy actually changes (billed ids for this month).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, listEntries, occupancyBills, monthlyRental, utilityType, viewBill, editBills, isEditMode, isRejectedResubmit, creatorResend, initialBillMonth, applyBillMonth]);

    const allSelected = rows.length > 0 && rows.every((r) => r.selected);
    const someSelected = rows.some((r) => r.selected);
    const selectedCount = rows.filter((r) => r.selected).length;

    const toggleAll = (checked) => {
        setRows((prev) =>
            prev.map((r) => (checked ? restoreAssignedPayBy(r) : resetUncheckedRow(r))),
        );
        if (!checked) {
            setAttachMenuIndex(null);
            setLineItemsRowIndex(null);
            setError('');
        }
    };

    const setRowSelected = (index, checked) => {
        setRows((prev) => {
            if (!checked) {
                const next = prev.map((r, i) =>
                    i === index ? resetUncheckedRow(r) : r,
                );
                const [moved] = next.splice(index, 1);
                next.push(moved);
                return next;
            }
            return prev.map((r, i) => (i === index ? restoreAssignedPayBy(r) : r));
        });
        if (!checked) {
            setAttachMenuIndex(null);
            setLineItemsRowIndex(null);
            setError('');
        }
    };

    const updateRow = (index, patch) => {
        setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    };

    const excludeBillIdsForRow = (row) =>
        [row?.billId, row?._id].map((id) => String(id || '').trim()).filter(Boolean);

    const applyDuplicateResult = (index, result) => {
        const message = String(result?.message || '').trim();
        setRows((prev) =>
            prev.map((row, i) =>
                i === index ? { ...row, duplicateError: message, duplicateSource: result?.source || '' } : row,
            ),
        );
        if (message) setError(message);
        else {
            setError((prev) =>
                Object.values(DUPLICATE_BILL_MESSAGES).includes(String(prev || '').trim()) ? '' : prev,
            );
        }
    };

    const checkRowDuplicate = (index, nextRows = null, { remote = true } = {}) => {
        const list = nextRows || rows;
        const row = list[index];
        if (!row?.selected) {
            applyDuplicateResult(index, { source: null, message: '' });
            return;
        }
        const vendor = String(row.provider || '').trim();
        const billNumber = String(row.billNumber || '').trim();
        if (!vendor || !billNumber) {
            applyDuplicateResult(index, { source: null, message: '' });
            return;
        }

        const local = findLocalVendorBillDuplicate({
            vendor,
            billNumber,
            rowIndex: index,
            modalRows: list,
            pendingBills,
            excludeBillIds: excludeBillIdsForRow(row),
        });
        applyDuplicateResult(index, local);
        if (local.source || !remote) return;

        if (duplicateCheckTimers.current[index]) {
            clearTimeout(duplicateCheckTimers.current[index]);
        }
        duplicateCheckTimers.current[index] = setTimeout(async () => {
            const seq = (duplicateCheckSeq.current += 1);
            try {
                const res = await axiosInstance.post(
                    '/UtilityBill/check-duplicates',
                    {
                        items: [
                            {
                                provider: vendor,
                                billNumber,
                                billId: row.billId || row._id || '',
                            },
                        ],
                    },
                    { skipToast: true },
                );
                if (seq !== duplicateCheckSeq.current) return;
                const remoteHit = Array.isArray(res.data?.results)
                    ? res.data.results.find((item) => item?.source)
                    : null;
                if (remoteHit?.source) {
                    applyDuplicateResult(index, remoteHit);
                }
            } catch {
                /* submit still re-checks */
            }
        }, 350);
    };

    const checkAllSelectedDuplicatesRemote = async (list) => {
        const selected = (list || [])
            .map((row, index) => ({ row, index }))
            .filter(({ row }) => row.selected && String(row.billNumber || '').trim());
        if (!selected.length) return { ok: true, message: '' };

        for (const { row, index } of selected) {
            const local = findLocalVendorBillDuplicate({
                vendor: row.provider,
                billNumber: row.billNumber,
                rowIndex: index,
                modalRows: list,
                pendingBills,
                excludeBillIds: excludeBillIdsForRow(row),
            });
            if (local.source) {
                applyDuplicateResult(index, local);
                return { ok: false, message: local.message };
            }
        }

        try {
            const res = await axiosInstance.post(
                '/UtilityBill/check-duplicates',
                {
                    items: selected.map(({ row }) => ({
                        provider: row.provider,
                        billNumber: row.billNumber,
                        billId: row.billId || row._id || '',
                    })),
                },
                { skipToast: true },
            );
            const results = Array.isArray(res.data?.results) ? res.data.results : [];
            const hit = results.find((item) => item?.source);
            if (hit) {
                const target = selected[hit.index] || selected[0];
                applyDuplicateResult(target.index, hit);
                return { ok: false, message: hit.message };
            }
        } catch {
            /* backend submit still validates */
        }
        return { ok: true, message: '' };
    };

    useEffect(() => {
        return () => {
            Object.values(duplicateCheckTimers.current || {}).forEach((timer) => clearTimeout(timer));
        };
    }, []);

    const handleAttachmentFile = async (index, fileList) => {
        const file = fileList?.[0];
        if (!file) return;
        const check = validateErpPdfFile(file);
        if (!check.ok) {
            setError(check.message);
            return;
        }
        try {
            const dataUrl = await readFileAsDataUrl(file);
            updateRow(index, {
                attachmentMode: 'new',
                attachment: {
                    name: file.name,
                    mime: 'application/pdf',
                    dataUrl,
                },
            });
            setAttachMenuIndex(null);
            setError('');
        } catch {
            setError('Could not read the selected file.');
        }
    };

    const chooseUseAbove = (index) => {
        updateRow(index, { attachmentMode: 'above', attachment: null });
        setAttachMenuIndex(null);
        setError('');
    };

    const chooseNewUpload = (index) => {
        updateRow(index, { attachmentMode: 'new' });
        setAttachMenuIndex(null);
        requestAnimationFrame(() => {
            fileInputRefs.current[index]?.click();
        });
    };

    const buildDraftSnapshot = () => ({
        billMonth,
        billMonthLabel: monthTitle,
        utilityType,
        expenseAccountId,
        expenseAccountName,
        rows: rows.map((r) => ({
            entryId: r.entryId,
            selected: r.selected,
            accountNo: r.accountNo,
            provider: r.provider,
            billNumber: r.billNumber,
            billDate: r.billDate || '',
            expenseAccountId: r.expenseAccountId || '',
            expenseAccountName: r.expenseAccountName || '',
            partyAccountId: r.partyAccountId || '',
            partyAccountName: r.partyAccountName || '',
            partyAccountCode: r.partyAccountCode || '',
            contractAmount: r.contractAmount,
            actualAmount: r.actualAmount,
            payBy: r.payBy,
            companyDiffAmount: r.companyDiffAmount,
            employeeDiffAmount: r.employeeDiffAmount,
            payByCompanyId: r.payByCompanyId || '',
            payByCompanyName: r.payByCompanyName || '',
            payByEmployeeId: r.payByEmployeeId || '',
            payByEmployeeName: r.payByEmployeeName || '',
            attachmentMode: r.attachmentMode,
            attachment: r.attachment,
            lineItems: Array.isArray(r.lineItems) ? r.lineItems : null,
        })),
    });

    const handleDraft = () => {
        const userKey = getLoggedInUtilityUserKey();
        if (!userKey) {
            setError('Please log in again to save a draft.');
            return;
        }
        if (!utilityType) {
            setError('Utility type is missing.');
            return;
        }
        if (!rows.some((r) => r.selected)) {
            setError('Select at least one account to draft.');
            return;
        }
        const ok = saveUtilityBillDraft(utilityType, buildDraftSnapshot());
        if (!ok) {
            setError('Could not save draft on this device.');
            return;
        }
        setDraftLoaded(true);
        setError('');
        toast({
            title: 'Draft saved',
            description: `Only you will see this ${monthTitle} draft when you open Add Bills again.`,
        });
        onClose?.();
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isViewMode) return;
        if (!rows.some((r) => r.selected)) {
            setError('Select at least one account.');
            return;
        }
        const snapshotMonth = billMonth;
        const { error: rowError, payloadRows } = collectPayloadRows(rows, utilityAttachment, {
            defaultExpenseAccountId: expenseAccountId,
            defaultExpenseAccountName: expenseAccountName,
            billMonth: snapshotMonth,
            expenseAccounts,
            employeeOptions,
            companyOptions: companySelectOptions,
        });
        if (rowError) {
            setError(rowError);
            return;
        }

        const duplicateCheck = await checkAllSelectedDuplicatesRemote(rows);
        if (!duplicateCheck.ok) {
            setError(duplicateCheck.message || DUPLICATE_BILL_MESSAGES.pending);
            return;
        }

        const selectedEntryIds = rows
            .filter((r) => r.selected)
            .map((r) => String(r.entryId || ''))
            .filter(Boolean);

        try {
            if (selectedEntryIds.length) {
                setSessionBilled((prev) => [
                    ...(prev || []),
                    ...selectedEntryIds.map((entryId) => ({
                        entryId,
                        billMonth: snapshotMonth,
                        status: 'Pending Accounts',
                    })),
                ]);
                setRows((prev) =>
                    prev.filter((row) => !selectedEntryIds.includes(String(row.entryId || ''))),
                );
            }

            const result = await onSubmit?.({
                billMonth: snapshotMonth,
                billMonthLabel: titleFromBillMonth(snapshotMonth),
                utilityType,
                expenseAccountId: payloadRows[0]?.expenseAccountId || expenseAccountId,
                expenseAccountName: payloadRows[0]?.expenseAccountName || expenseAccountName,
                rows: payloadRows.map((row, index) => ({
                    ...row,
                    billId:
                        row.billId ||
                        editBills?.[index]?._id ||
                        editBills?.[index]?.billId ||
                        rows.find((r) => String(r.entryId) === String(row.entryId))?.billId ||
                        '',
                })),
                amount: payloadRows[0]?.actualAmount,
                notes: '',
                sendForHr: payloadRows[0]?.sendForHr,
                attachment: payloadRows[0]?.attachment || null,
                monthlyRental: payloadRows[0]?.contractAmount,
                clearDraftOnSuccess: !isEditMode,
                keepOpen: false,
                editBatchId: isEditMode ? String(editBatchId || '') : '',
                isEdit: isEditMode,
            });
            if (result === false || result?.ok === false) {
                if (selectedEntryIds.length) {
                    setRows(rows);
                    setSessionBilled((prev) =>
                        (prev || []).filter(
                            (bill) =>
                                !(
                                    String(bill?.billMonth || '') === snapshotMonth &&
                                    selectedEntryIds.includes(String(bill?.entryId || ''))
                                ),
                        ),
                    );
                }
                return;
            }

            toast({
                title: isEditMode
                    ? isRejectedResubmit
                        ? 'Edited and resent'
                        : 'Bill updated'
                    : 'Completed',
                description: isEditMode
                    ? isRejectedResubmit
                        ? `${titleFromBillMonth(snapshotMonth)} bill sent again through approval.`
                        : creatorResend
                          ? `${titleFromBillMonth(snapshotMonth)} bill was updated. Accounts is not emailed for edits.`
                          : `${titleFromBillMonth(snapshotMonth)} bill details updated.`
                    : `${titleFromBillMonth(snapshotMonth)} bills submitted.`,
            });
            onClose?.();
        } catch {
            if (selectedEntryIds.length) {
                setRows(rows);
                setSessionBilled((prev) =>
                    (prev || []).filter(
                        (bill) =>
                            !(
                                String(bill?.billMonth || '') === snapshotMonth &&
                                selectedEntryIds.includes(String(bill?.entryId || ''))
                            ),
                    ),
                );
            }
            // Parent toasts errors
        }
    };

    if (!isOpen) return null;

    return (
        <div className={`fixed inset-0 ${isEditMode ? 'z-[70]' : 'z-50'} flex items-center justify-center p-3 sm:p-4 bg-black/45`}>
            <div className="bg-white rounded-xl shadow-lg w-full max-w-[72rem] max-h-[95dvh] min-h-0 overflow-hidden flex flex-col border border-gray-200">
                <div className="flex items-center justify-between px-4 sm:px-5 py-3 sm:py-4 border-b border-gray-200 shrink-0 bg-white">
                    <div className="min-w-0 relative" ref={monthPickerRef}>
                        {isViewMode ? (
                            <div className="text-left -ml-1 px-1 py-0.5">
                                <h2 className="text-lg sm:text-xl font-bold text-gray-800">
                                    {monthTitle} Bill
                                </h2>
                                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                    {utilityType ? (
                                        <p className="text-xs font-medium text-teal-700">
                                            {utilityType}
                                        </p>
                                    ) : null}
                                    <span className="text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                        View
                                    </span>
                                </div>
                            </div>
                        ) : isEditMode ? (
                            <div className="text-left -ml-1 px-1 py-0.5">
                                <h2 className="text-lg sm:text-xl font-bold text-gray-800">
                                    {isRejectedResubmit ? 'Edit and Resend' : 'Edit'} {monthTitle} Bill
                                </h2>
                                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                    {utilityType ? (
                                        <p className="text-xs font-medium text-teal-700">
                                            {utilityType}
                                        </p>
                                    ) : null}
                                    <span className="text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                        {isRejectedResubmit ? 'Resend' : 'Edit'}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <>
                        <button
                            type="button"
                            onClick={() => {
                                setPickerYear(yearFromBillMonth(billMonth));
                                setMonthPickerOpen((o) => !o);
                            }}
                            className="group text-left rounded-lg -ml-1 px-1 py-0.5 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                            aria-expanded={monthPickerOpen}
                            aria-haspopup="dialog"
                            title="Choose bill month"
                        >
                            <h2 className="text-lg sm:text-xl font-bold text-gray-800 inline-flex items-center gap-1.5">
                                <span>
                                    {monthTitle} Bill
                                </span>
                                <ChevronDown
                                    size={18}
                                    className={`text-gray-400 group-hover:text-teal-600 transition-transform ${
                                        monthPickerOpen ? 'rotate-180 text-teal-600' : ''
                                    }`}
                                />
                            </h2>
                        </button>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                            {utilityType ? (
                                <p className="text-xs font-medium text-teal-700">{utilityType}</p>
                            ) : null}
                            {draftLoaded ? (
                                <span className="text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                    Draft
                                </span>
                            ) : null}
                        </div>
                            </>
                        )}

                        {monthPickerOpen ? (
                            <div className="absolute left-0 top-full mt-2 z-30 w-[min(100vw-2rem,18.5rem)] rounded-xl border border-gray-200 bg-white shadow-xl p-3">
                                <div className="flex items-center justify-between mb-3">
                                    <button
                                        type="button"
                                        onClick={() => setPickerYear((y) => y - 1)}
                                        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600"
                                        aria-label="Previous year"
                                    >
                                        <ChevronLeft size={16} />
                                    </button>
                                    <span className="text-sm font-bold text-gray-800 tabular-nums">
                                        {pickerYear}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setPickerYear((y) => y + 1)}
                                        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600"
                                        aria-label="Next year"
                                    >
                                        <ChevronRight size={16} />
                                    </button>
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
                                    {MONTH_SHORT.map((label, monthIndex) => {
                                        const ym = monthKeyForYearMonth(pickerYear, monthIndex);
                                        const occ = monthOccupancy.get(ym) || {
                                            full: false,
                                            past: false,
                                            partial: false,
                                            empty: true,
                                            noRows: false,
                                            disabled: false,
                                        };
                                        const selected = ym === billMonth;
                                        const disabled = Boolean(occ.disabled);
                                        return (
                                            <button
                                                key={ym}
                                                type="button"
                                                disabled={disabled}
                                                title={
                                                    occ.noRows
                                                        ? 'No accounts created on or before this month'
                                                        : occ.notOpenYet
                                                          ? "This month's bill opens on the 1st of next month"
                                                        : occ.full
                                                          ? 'All eligible accounts billed for this month — cannot select'
                                                          : occ.partial
                                                            ? 'Partially billed — only not-billed accounts will show'
                                                            : occ.empty
                                                              ? `Select ${label} ${pickerYear} — accounts created by this month will show`
                                                              : `Select ${label} ${pickerYear}`
                                                }
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    if (disabled) return;
                                                    applyBillMonth(ym);
                                                }}
                                                className={`relative rounded-lg px-2 py-2.5 text-xs font-semibold transition-colors ${
                                                    disabled
                                                        ? 'bg-gray-100 text-gray-400 cursor-not-allowed line-through decoration-gray-300'
                                                        : selected
                                                          ? 'bg-teal-500 text-white shadow-sm'
                                                          : 'bg-gray-50 text-gray-700 hover:bg-teal-50 hover:text-teal-800'
                                                }`}
                                            >
                                                {label}
                                                {occ.partial && !disabled ? (
                                                    <span
                                                        className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
                                                            selected ? 'bg-white/90' : 'bg-amber-500'
                                                        }`}
                                                        aria-hidden
                                                    />
                                                ) : null}
                                            </button>
                                        );
                                    })}
                                </div>
                                <p className="mt-2.5 text-[calc(10px*var(--erp-ui))] text-gray-500 leading-relaxed">
                                    Accounts appear only from the month they were created onward
                                    (e.g. created in Aug → not shown in Jul or earlier). Months with
                                    no eligible accounts, or fully billed months, are disabled.
                                </p>
                            </div>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors shrink-0"
                        aria-label="Close"
                    >
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
                    <div className="px-5 pt-3 pb-1 flex items-center justify-between gap-2 shrink-0">
                        {info ? (
                            <p className="text-xs text-amber-700">{info}</p>
                        ) : (
                            <span />
                        )}
                        <span className="text-xs text-gray-500 tabular-nums shrink-0">
                            {selectedCount} of {rows.length} selected
                        </span>
                    </div>

                    <div className="min-h-0 px-4 pb-3 sm:px-5">
                        <div className="max-h-[calc(95dvh-22rem)] overflow-auto overscroll-contain rounded-xl border border-gray-200">
                            <table className="w-max min-w-full text-sm">
                                <thead className="sticky top-0 z-10 bg-gray-50">
                                    <tr className="border-b border-gray-200 text-[calc(10px*var(--erp-ui))] sm:text-xs font-semibold text-gray-700 uppercase tracking-wider">
                                        <th className="w-12 px-3 py-3 text-center font-semibold">
                                            <input
                                                type="checkbox"
                                                checked={allSelected}
                                                disabled={isViewMode}
                                                ref={(el) => {
                                                    if (el) el.indeterminate = someSelected && !allSelected;
                                                }}
                                                onChange={(e) => toggleAll(e.target.checked)}
                                                className="accent-teal-600 w-4 h-4 disabled:opacity-50"
                                                title="Select all"
                                                aria-label="Select all"
                                            />
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">
                                            Account No
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">
                                            Provider
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">
                                            Bill #
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">
                                            Bill Date
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold whitespace-nowrap min-w-[10.75rem]">
                                            Contract Amount
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold whitespace-nowrap min-w-[10.5rem]">
                                            Actual Amount
                                        </th>
                                        <th className="px-3 py-3 text-center font-semibold whitespace-nowrap">
                                            Attachment <span className="text-red-500">*</span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 bg-white">
                                    {rows.map((row, index) => {
                                        const resolved = resolveRowAttachment(
                                            rows,
                                            index,
                                            utilityAttachment,
                                        );

                                        return (
                                            <tr
                                                key={row.entryId || `row-${index}`}
                                                className={
                                                    row.selected
                                                        ? 'hover:bg-teal-50/30'
                                                        : 'bg-gray-50/80 opacity-60'
                                                }
                                            >
                                                <td className="px-3 py-3.5 text-center align-middle">
                                                    <input
                                                        type="checkbox"
                                                        checked={row.selected}
                                                        disabled={isViewMode}
                                                        onChange={(e) =>
                                                            setRowSelected(index, e.target.checked)
                                                        }
                                                        className="accent-teal-600 w-4 h-4 disabled:opacity-50"
                                                    />
                                                </td>
                                                <td className="px-3 py-3.5 text-center align-middle font-semibold text-gray-800 tabular-nums">
                                                    {row.accountNo}
                                                </td>
                                                <td
                                                    className="px-3 py-3.5 text-center align-middle text-gray-700 font-medium truncate max-w-[8rem]"
                                                    title={row.provider}
                                                >
                                                    {row.provider || '—'}
                                                </td>
                                                <td className="px-2 py-3.5 text-center align-middle">
                                                    <input
                                                        type="text"
                                                        value={row.billNumber || ''}
                                                        disabled={!row.selected || isViewMode}
                                                        onChange={(e) => {
                                                            const value = e.target.value;
                                                            setRows((prev) => {
                                                                const next = prev.map((r, i) =>
                                                                    i === index
                                                                        ? {
                                                                              ...r,
                                                                              billNumber: value,
                                                                              duplicateError: '',
                                                                              duplicateSource: '',
                                                                          }
                                                                        : r,
                                                                );
                                                                queueMicrotask(() => {
                                                                    next.forEach((item, i) => {
                                                                        if (item.selected) {
                                                                            checkRowDuplicate(i, next, {
                                                                                remote: i === index,
                                                                            });
                                                                        }
                                                                    });
                                                                });
                                                                return next;
                                                            });
                                                        }}
                                                        placeholder="Bill #"
                                                        className={`w-full min-w-[5.5rem] h-9 rounded-lg border bg-white px-2 text-center text-sm text-gray-800 outline-none focus:ring-2 disabled:bg-gray-50 disabled:opacity-60 ${
                                                            row.duplicateError
                                                                ? 'border-red-400 focus:border-red-500 focus:ring-red-500/15'
                                                                : 'border-gray-200 focus:border-teal-500 focus:ring-teal-500/15'
                                                        }`}
                                                    />
                                                    {row.selected && row.duplicateError ? (
                                                        <p className="mt-1 text-[calc(10px*var(--erp-ui))] leading-tight text-red-600">
                                                            {row.duplicateError}
                                                        </p>
                                                    ) : null}
                                                </td>
                                                <td
                                                    className="px-2 py-3.5 text-center align-middle"
                                                    title="Date on the bill. Can be another month than the payment month (e.g. June payment billed in July)."
                                                >
                                                    <input
                                                        type="date"
                                                        value={
                                                            row.billDate ||
                                                            (row.paymentDay
                                                                ? billDateFromMonth(
                                                                      billMonth,
                                                                      row.paymentDay,
                                                                  )
                                                                : '')
                                                        }
                                                        disabled={!row.selected || isViewMode}
                                                        onChange={(e) => {
                                                            const next = e.target.value;
                                                            if (next && !isValidBillDate(next)) {
                                                                setError(
                                                                    `Bill date for account ${row.accountNo} is invalid.`,
                                                                );
                                                                return;
                                                            }
                                                            updateRow(index, { billDate: next });
                                                            setError('');
                                                        }}
                                                        className="w-full min-w-[8rem] h-9 rounded-lg border border-gray-200 bg-white px-2 text-center text-xs tabular-nums text-gray-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15 disabled:bg-gray-50 disabled:opacity-60"
                                                    />
                                                </td>
                                                <td className="px-3 py-3.5 text-center align-middle tabular-nums text-gray-700">
                                                    {formatMoney(row.contractAmount)}
                                                </td>
                                                <td className="px-4 py-3.5 text-center align-middle">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={row.actualAmount}
                                                        disabled={!row.selected || isViewMode}
                                                        onChange={(e) => {
                                                            const nextActual = e.target.value;
                                                            const actualN = Number(nextActual);
                                                            const has =
                                                                nextActual !== '' &&
                                                                Number.isFinite(actualN);
                                                            const contractN = Number(
                                                                row.contractAmount || 0,
                                                            );
                                                            const diff = has
                                                                ? contractN - actualN
                                                                : 0;
                                                            const patch = {
                                                                actualAmount: nextActual,
                                                                // Reset item lines so Add more regenerates
                                                                // 1st row from contract (not a stale Actual).
                                                                lineItems: null,
                                                            };
                                                            if (!has || Math.abs(diff) < 0.01) {
                                                                patch.partyAccountId = '';
                                                                patch.partyAccountName = '';
                                                                patch.partyAccountCode = '';
                                                            }
                                                            if (has && actualN < contractN) {
                                                                const shares = resolvePayShares(
                                                                    PAY_BY_COMPANY,
                                                                    diff,
                                                                );
                                                                patch.companyDiffAmount =
                                                                    shares.companyAmount;
                                                                patch.employeeDiffAmount =
                                                                    shares.employeeAmount;
                                                                if (
                                                                    row.assignedToType ===
                                                                        'Company' &&
                                                                    row.assignedToId
                                                                ) {
                                                                    patch.payBy = PAY_BY_COMPANY;
                                                                    patch.payByCompanyId =
                                                                        row.assignedToId;
                                                                    patch.payByCompanyName =
                                                                        row.assignedToName || '';
                                                                    patch.payByEmployeeId = '';
                                                                    patch.payByEmployeeName = '';
                                                                } else if (
                                                                    row.payBy === PAY_BY_COMPANY
                                                                ) {
                                                                    patch.payBy = PAY_BY_COMPANY;
                                                                } else if (
                                                                    !String(row.payBy || '').trim() &&
                                                                    row.assignedToType ===
                                                                        'Employee' &&
                                                                    row.assignedToId
                                                                ) {
                                                                    const assignedPay =
                                                                        payByFieldsFromAssignment(
                                                                            row,
                                                                        );
                                                                    Object.assign(patch, assignedPay);
                                                                }
                                                            } else if (
                                                                !String(row.payBy || '').trim() &&
                                                                row.assignedToId
                                                            ) {
                                                                const assignedPay =
                                                                    payByFieldsFromAssignment(row);
                                                                if (assignedPay.payBy) {
                                                                    const shares = resolvePayShares(
                                                                        assignedPay.payBy,
                                                                        diff,
                                                                    );
                                                                    Object.assign(patch, assignedPay, {
                                                                        companyDiffAmount:
                                                                            shares.companyAmount,
                                                                        employeeDiffAmount:
                                                                            shares.employeeAmount,
                                                                    });
                                                                }
                                                            } else if (
                                                                row.payBy === PAY_BY_COMPANY ||
                                                                row.payBy === PAY_BY_EMPLOYEE
                                                            ) {
                                                                const shares = resolvePayShares(
                                                                    row.payBy,
                                                                    diff,
                                                                );
                                                                patch.companyDiffAmount =
                                                                    shares.companyAmount;
                                                                patch.employeeDiffAmount =
                                                                    shares.employeeAmount;
                                                            }
                                                            updateRow(index, patch);
                                                            setError('');
                                                        }}
                                                        className="w-28 mx-auto block rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-center text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-400 disabled:bg-gray-100"
                                                        placeholder="0.00"
                                                    />
                                                </td>
                                                <td className="px-4 py-3.5 text-center align-middle relative">
                                                    <input
                                                        ref={(el) => {
                                                            fileInputRefs.current[index] = el;
                                                        }}
                                                        type="file"
                                                        accept={ERP_PDF_ACCEPT}
                                                        className="hidden"
                                                        onChange={(e) => {
                                                            handleAttachmentFile(index, e.target.files);
                                                            e.target.value = '';
                                                        }}
                                                    />

                                                    <div className="inline-flex flex-col items-center gap-1.5 min-w-[7.5rem]">
                                                        <button
                                                            type="button"
                                                            disabled={!row.selected || isViewMode}
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                setAttachMenuIndex(index);
                                                            }}
                                                            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-semibold disabled:opacity-40 transition-colors shadow-sm ${
                                                                row.selected && !resolved?.name
                                                                    ? 'bg-teal-500 hover:bg-teal-600 ring-2 ring-red-400 ring-offset-1'
                                                                    : 'bg-teal-500 hover:bg-teal-600'
                                                            }`}
                                                        >
                                                            <Upload size={13} strokeWidth={2.25} />
                                                            {resolved?.name ? 'Replace' : 'Upload'}
                                                        </button>
                                                        {row.selected && !resolved?.name ? (
                                                            <span className="text-[calc(10px*var(--erp-ui))] font-semibold text-red-500">
                                                                Required
                                                            </span>
                                                        ) : null}

                                                        {resolved?.name ? (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    openAttachmentView(resolved, toast)
                                                                }
                                                                className="inline-flex items-center gap-1 text-[calc(11px*var(--erp-ui))] font-semibold text-blue-600 hover:text-blue-700"
                                                                title={resolved.name}
                                                            >
                                                                <Eye size={12} />
                                                                View
                                                            </button>
                                                        ) : null}

                                                        {row.attachmentMode === 'above' &&
                                                        !resolved?.name ? (
                                                            <span className="text-[calc(10px*var(--erp-ui))] text-gray-400">
                                                                No file above
                                                            </span>
                                                        ) : null}

                                                        <button
                                                            type="button"
                                                            disabled={!row.selected || saving}
                                                            onClick={() => {
                                                                const actualN = Number(
                                                                    row.actualAmount,
                                                                );
                                                                if (
                                                                    !(
                                                                        row.actualAmount !== '' &&
                                                                        Number.isFinite(actualN) &&
                                                                        actualN > 0
                                                                    )
                                                                ) {
                                                                    setError(
                                                                        'Enter Actual Amount first, then open item lines.',
                                                                    );
                                                                    return;
                                                                }
                                                                setLineItemsRowIndex(index);
                                                                setError('');
                                                            }}
                                                            className="inline-flex items-center gap-1 text-[calc(11px*var(--erp-ui))] font-semibold text-teal-700 hover:text-teal-800 disabled:opacity-40"
                                                            title="Zoho-style item table"
                                                        >
                                                            <Plus size={12} />
                                                            {Array.isArray(row.lineItems) &&
                                                            row.lineItems.length
                                                                ? `Lines (${row.lineItems.length})`
                                                                : 'Add more'}
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        {rows.length === 0 ? (
                            <p className="text-sm text-gray-500 text-center py-10">
                                {listEntries.length
                                    ? `All active accounts already have an Approved / Paid bill for ${monthTitle}. Pick another month.`
                                    : 'No accounts to bill.'}
                            </p>
                        ) : (
                            <div className="shrink-0 pt-3">
                                <button
                                    type="button"
                                    disabled={saving || !rows.some((r) => r.selected) || hasDuplicateError}
                                    onClick={() => {
                                        if (hasDuplicateError) {
                                            setError(
                                                'Fix duplicate Vendor + Bill # before adding more.',
                                            );
                                            return;
                                        }
                                        const withActual = rows.findIndex(
                                            (r) =>
                                                r.selected &&
                                                Number(r.actualAmount) > 0 &&
                                                r.actualAmount !== '',
                                        );
                                        const fallback = rows.findIndex((r) => r.selected);
                                        const target =
                                            withActual >= 0 ? withActual : fallback;
                                        if (target < 0) {
                                            setError('Select an account first.');
                                            return;
                                        }
                                        const row = rows[target];
                                        const actualN = Number(row.actualAmount);
                                        if (
                                            !(
                                                row.actualAmount !== '' &&
                                                Number.isFinite(actualN) &&
                                                actualN > 0
                                            )
                                        ) {
                                            setError(
                                                'Enter Actual Amount first, then click Add more.',
                                            );
                                            return;
                                        }
                                        setLineItemsRowIndex(target);
                                        setError('');
                                    }}
                                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800 disabled:opacity-40"
                                >
                                    <Plus size={16} strokeWidth={2.25} />
                                    Add more
                                    {rows.some(
                                        (r) =>
                                            r.selected &&
                                            Array.isArray(r.lineItems) &&
                                            r.lineItems.length,
                                    ) ? (
                                        <span className="text-[calc(10px*var(--erp-ui))] font-medium text-emerald-600 normal-case">
                                            (lines set)
                                        </span>
                                    ) : null}
                                </button>
                            </div>
                        )}
                    </div>

                    <UtilityBillTotalsBar rows={rows} />

                    {error ? (
                        <p className="px-5 pb-2 text-sm text-red-600 shrink-0">{error}</p>
                    ) : null}

                    <div className="px-5 py-3.5 border-t border-gray-100 flex flex-wrap justify-end gap-2 shrink-0 bg-white">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50"
                        >
                            {isViewMode ? 'Close' : 'Cancel'}
                        </button>
                        {isViewMode &&
                        (viewBill?.canEditBill || viewBill?.canCreatorResend) &&
                        typeof onEditViewBill === 'function' ? (
                            <button
                                type="button"
                                onClick={() => onEditViewBill(viewBill)}
                                className="px-4 py-2 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-sm font-semibold"
                            >
                                Edit
                            </button>
                        ) : null}
                        {!isViewMode ? (
                            <>
                                {!isEditMode ? (
                                    <button
                                        type="button"
                                        onClick={handleDraft}
                                        disabled={saving || !rows.length}
                                        className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-sm font-semibold disabled:opacity-50"
                                    >
                                        Draft
                                    </button>
                                ) : null}
                                <button
                                    type="submit"
                                    disabled={saving || !rows.length || hasDuplicateError}
                                    className="px-5 py-2 rounded-xl bg-teal-500 hover:bg-teal-600 text-white text-sm font-semibold disabled:opacity-50 shadow-sm"
                                >
                                    {saving
                                        ? isEditMode
                                          ? isRejectedResubmit
                                            ? 'Resending…'
                                            : 'Saving…'
                                          : 'Submitting…'
                                        : isEditMode
                                          ? isRejectedResubmit
                                            ? 'Edit and Resend'
                                            : 'Save'
                                          : 'Submit'}
                                </button>
                            </>
                        ) : null}
                    </div>
                </form>
            </div>

            <UtilityBillLineItemsModal
                isOpen={lineItemsRowIndex != null}
                onClose={() => setLineItemsRowIndex(null)}
                readOnly={isViewMode}
                accountPayableEditable={accountPayableEditable}
                accountNo={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.accountNo || ''
                        : ''
                }
                provider={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.provider || ''
                        : ''
                }
                contractAmount={
                    lineItemsRowIndex != null
                        ? Number(rows[lineItemsRowIndex]?.contractAmount || 0)
                        : 0
                }
                actualAmount={
                    lineItemsRowIndex != null
                        ? Number(rows[lineItemsRowIndex]?.actualAmount || 0)
                        : 0
                }
                initialLines={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.lineItems || null
                        : null
                }
                accountOptions={expenseAccountOptions}
                employeeOptions={employeeOptions}
                companyOptions={companySelectOptions}
                defaultAccountId={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.expenseAccountId ||
                          expenseAccountId ||
                          ''
                        : expenseAccountId
                }
                defaultAccountName={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.expenseAccountName ||
                          expenseAccountName ||
                          ''
                        : expenseAccountName
                }
                defaultPayBy={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.payBy ||
                          (rows[lineItemsRowIndex]?.assignedToType === 'Employee'
                              ? PAY_BY_EMPLOYEE
                              : rows[lineItemsRowIndex]?.assignedToType === 'Company'
                                ? PAY_BY_COMPANY
                                : '') ||
                          ''
                        : ''
                }
                defaultPayByEmployeeId={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.payByEmployeeId ||
                          (rows[lineItemsRowIndex]?.assignedToType === 'Employee'
                              ? rows[lineItemsRowIndex]?.assignedToId
                              : '') ||
                          ''
                        : ''
                }
                defaultPayByEmployeeName={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.payByEmployeeName ||
                          (rows[lineItemsRowIndex]?.assignedToType === 'Employee'
                              ? rows[lineItemsRowIndex]?.assignedToName
                              : '') ||
                          ''
                        : ''
                }
                defaultPayByCompanyId={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.payByCompanyId ||
                          (rows[lineItemsRowIndex]?.assignedToType === 'Company'
                              ? rows[lineItemsRowIndex]?.assignedToId
                              : '') ||
                          ''
                        : ''
                }
                defaultPayByCompanyName={
                    lineItemsRowIndex != null
                        ? rows[lineItemsRowIndex]?.payByCompanyName ||
                          (rows[lineItemsRowIndex]?.assignedToType === 'Company'
                              ? rows[lineItemsRowIndex]?.assignedToName
                              : '') ||
                          ''
                        : ''
                }
                itemLabel={
                    lineItemsRowIndex != null
                        ? [
                              utilityType,
                              rows[lineItemsRowIndex]?.provider,
                              rows[lineItemsRowIndex]?.accountNo
                                  ? `Acc ${rows[lineItemsRowIndex].accountNo}`
                                  : '',
                          ]
                              .filter(Boolean)
                              .join(' · ')
                        : utilityType
                }
                onSave={async (lines) => {
                    if (lineItemsRowIndex == null) return;
                    const first = lines[0];
                    const payBy =
                        first?.payBy === PAY_BY_COMPANY || first?.payBy === PAY_BY_EMPLOYEE
                            ? first.payBy
                            : String(first?.payByCompanyId || '').trim()
                              ? PAY_BY_COMPANY
                              : String(first?.payByEmployeeId || '').trim()
                                ? PAY_BY_EMPLOYEE
                                : '';
                    const empId = String(first?.payByEmployeeId || '').trim();
                    const empName = String(first?.payByEmployeeName || '').trim();
                    let companyId = String(first?.payByCompanyId || '').trim();
                    let companyName = String(first?.payByCompanyName || '').trim();
                    if (payBy === PAY_BY_EMPLOYEE && empId && !companyId) {
                        const auto = resolveAutoCompany(
                            {
                                payByEmployeeId: empId,
                                assignedToType: 'Employee',
                                assignedToId: empId,
                            },
                            employeeOptions,
                            companySelectOptions,
                        );
                        companyId = auto.payByCompanyId || '';
                        companyName = auto.payByCompanyName || '';
                    }
                    const patch = {
                        lineItems: lines,
                        expenseAccountId:
                            first?.accountId ||
                            rows[lineItemsRowIndex]?.expenseAccountId ||
                            expenseAccountId ||
                            '',
                        expenseAccountName:
                            first?.accountName ||
                            rows[lineItemsRowIndex]?.expenseAccountName ||
                            expenseAccountName ||
                            '',
                        ...(payBy
                            ? {
                                  payBy,
                                  payByEmployeeId:
                                      payBy === PAY_BY_EMPLOYEE ? empId : '',
                                  payByEmployeeName:
                                      payBy === PAY_BY_EMPLOYEE ? empName : '',
                                  payByCompanyId: companyId,
                                  payByCompanyName: companyName,
                              }
                            : {}),
                    };

                    if (accountPayableEditable && typeof onAccountsSaveLines === 'function') {
                        const row = rows[lineItemsRowIndex] || {};
                        const ok = await onAccountsSaveLines({
                            billId: row._id || row.billId || viewBill?._id || '',
                            batchId: row.batchId || viewBill?.batchId || editBatchId || '',
                            lines,
                            patch,
                        });
                        if (ok === false) return;
                        updateRow(lineItemsRowIndex, patch);
                        setLineItemsRowIndex(null);
                        setError('');
                        return;
                    }

                    updateRow(lineItemsRowIndex, patch);
                    setLineItemsRowIndex(null);
                    setError('');
                }}
            />

            <AttachmentSourceModal
                isOpen={attachMenuIndex != null}
                accountNo={
                    attachMenuIndex != null ? rows[attachMenuIndex]?.accountNo || '' : ''
                }
                previousAvailable={
                    attachMenuIndex == null
                        ? false
                        : attachMenuIndex === 0
                          ? Boolean(utilityAttachment?.name)
                          : Boolean(
                                resolveRowAttachment(
                                    rows,
                                    attachMenuIndex - 1,
                                    utilityAttachment,
                                )?.name,
                            )
                }
                previousLabel={
                    attachMenuIndex == null
                        ? ''
                        : attachMenuIndex === 0
                          ? utilityAttachment?.name
                              ? `Use type attachment (${utilityAttachment.name})`
                              : 'No type attachment available'
                          : resolveRowAttachment(
                                  rows,
                                  attachMenuIndex - 1,
                                  utilityAttachment,
                              )?.name
                            ? `Use file from previous row (${
                                  resolveRowAttachment(
                                      rows,
                                      attachMenuIndex - 1,
                                      utilityAttachment,
                                  ).name
                              })`
                            : 'No file on previous row'
                }
                onClose={() => setAttachMenuIndex(null)}
                onUsePrevious={() => {
                    if (attachMenuIndex == null) return;
                    chooseUseAbove(attachMenuIndex);
                }}
                onUseNew={() => {
                    if (attachMenuIndex == null) return;
                    chooseNewUpload(attachMenuIndex);
                }}
            />
        </div>
    );
}
