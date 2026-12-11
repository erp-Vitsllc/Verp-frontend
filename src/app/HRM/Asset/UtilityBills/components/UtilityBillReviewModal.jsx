'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Upload, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import {
    isEntryActive,
} from '../utils/utilityBillsStorage';
import { entryIdsWithOccupiedBillForMonth } from '../utils/utilityBillStats';
import { fetchUtilityConfigs, fetchUtilityEntries } from '../utils/utilityBillsApi';
import { openUtilityAttachment } from '../utils/openUtilityAttachment';
import UtilityBillTotalsBar, {
    computeRowPayTotals,
    sumLinePartyPayTotals,
    summarizeSelectedBillRows,
} from './UtilityBillTotalsBar';
import PayByChoiceModal, {
    PayByDoneSummary,
    assignedPartyDefaults,
    isPayByComplete,
    payByFieldsFromAssignment,
    payByPartyLabel,
    payByShortLabel,
} from './PayByChoiceModal';
import { usePayByPartyOptions } from './PayByPartySelects';
import AttachmentSourceModal from './AttachmentSourceModal';
import AddBillModal from './AddBillModal';
import { ERP_PDF_ACCEPT, validateErpPdfFile } from '@/utils/uploadFileTypes';
import { formatZohoDocumentNumber } from '@/utils/zohoDocumentNumber';

const PAY_BY_EMPLOYEE = 'employee';
const PAY_BY_COMPANY = 'company';
const PAY_BY_BOTH = 'employee_and_company';

function formatMoney(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0.00';
    return num.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function titleFromBillMonth(billMonth) {
    if (!billMonth || !/^\d{4}-\d{2}$/.test(String(billMonth))) return '';
    const [y, m] = String(billMonth).split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

function entryAccountNo(entry) {
    return String(entry?.values?.accountNumber || '').trim() || '—';
}

function entryProvider(entry) {
    return String(entry?.values?.provider || '').trim() || '—';
}

function entryContractAmount(entry) {
    const n = Number(entry?.values?.monthlyRental);
    return Number.isFinite(n) ? n : 0;
}

function normalizePayBy(value) {
    const v = String(value || '').trim();
    if (v === 'employee_balance') return PAY_BY_EMPLOYEE;
    if (v === PAY_BY_COMPANY || v === PAY_BY_EMPLOYEE) return v;
    // Legacy "employee and company" is no longer allowed
    return '';
}

function resolvePayShares(payBy, difference) {
    const diff = Math.abs(Number(difference) || 0);
    if (payBy === PAY_BY_COMPANY) {
        return { companyAmount: diff, employeeAmount: 0 };
    }
    if (payBy === PAY_BY_EMPLOYEE) {
        return { companyAmount: 0, employeeAmount: diff };
    }
    if (payBy === PAY_BY_BOTH) {
        const signed = Number(difference) || 0;
        if (signed < 0) return { companyAmount: 0, employeeAmount: diff };
        return { companyAmount: diff, employeeAmount: 0 };
    }
    return { companyAmount: 0, employeeAmount: 0 };
}

/**
 * Add-more lines belong to ONE utility bill (account row).
 * After HR Approve they post as line items inside one Zoho bill (each Debits its Account).
 * Batch rows (Etisalat + 3E…) are separate utility bills — not Add-more lines.
 */
function associatedZohoBillsFromRow(row = {}) {
    const baseBillNo = String(row.billNumber || '').trim();
    const sharedZohoBillId = String(
        row.zohoBillId ||
            (Array.isArray(row.zohoBillIds) ? row.zohoBillIds[0] : '') ||
            '',
    ).trim();
    const lines = Array.isArray(row.zohoLineItems) ? row.zohoLineItems : [];
    if (lines.length) {
        return lines.map((line, index) => {
            const amount = Number(line?.amount);
            const qty = Number(line?.quantity);
            return {
                key: `${row.billId || row.entryId || 'row'}-line-${index}`,
                item: String(line?.item || line?.description || `Line ${index + 1}`).trim(),
                accountName: String(line?.accountName || '').trim() || '—',
                accountId: String(line?.accountId || '').trim(),
                quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
                amount: Number.isFinite(amount) ? amount : 0,
                zohoBillId: String(line?.zohoBillId || sharedZohoBillId || '').trim(),
                // Same Zoho bill # for every Add-more line (they are line items, not separate bills).
                billNumber: baseBillNo || '—',
                zohoBillNumber: formatZohoDocumentNumber(row),
                payByEmployeeName: String(line?.payByEmployeeName || '').trim(),
                payByCompanyName: String(line?.payByCompanyName || '').trim(),
            };
        });
    }

    const ids = Array.from(
        new Set(
            [
                ...(Array.isArray(row.zohoBillIds) ? row.zohoBillIds : []),
                row.zohoBillId,
            ]
                .map((id) => String(id || '').trim())
                .filter(Boolean),
        ),
    );
    if (ids.length <= 1) return [];
    return ids.map((zohoBillId, index) => ({
        key: `${row.billId || row.entryId || 'row'}-zoho-${zohoBillId}`,
        item: `Zoho bill ${index + 1}`,
        accountName: String(row.expenseAccountName || '').trim() || '—',
        accountId: String(row.expenseAccountId || '').trim(),
        quantity: 1,
        amount: 0,
        zohoBillId,
        billNumber: baseBillNo || '—',
        zohoBillNumber: formatZohoDocumentNumber(row),
    }));
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
    });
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

function readApiError(err, fallback) {
    return (
        err?.response?.data?.message ||
        err?.message ||
        err?.originalError?.response?.data?.message ||
        fallback
    );
}

function buildReviewRows(entries, bills, { focusBillId } = {}) {
    const focusId = String(focusBillId || '').trim();
    const scopedBills = focusId
        ? (bills || []).filter((b) => String(b._id || b.billId || '') === focusId)
        : bills || [];
    const billByEntry = new Map(scopedBills.map((b) => [String(b.entryId || ''), b]));
    // Extra (not yet billed) rows: Active entries only. Already-submitted batch bills always stay.
    // A focused bill stays on its own — do not pull in the rest of the group.
    const listEntries = (entries || []).filter(
        (e) => billByEntry.has(String(e?.id)) || (!focusId && isEntryActive(e)),
    );
    const entryIds = new Set(listEntries.map((e) => String(e.id)));
    const rows = listEntries.map((entry) => {
        const bill = billByEntry.get(String(entry.id));
        if (bill) {
            const attachment = bill.attachment?.name ? bill.attachment : null;
            const payBy = normalizePayBy(bill.paymentBy);
            const assigned = assignedPartyDefaults(entry);
            return {
                entryId: String(entry.id),
                billId: bill._id,
                selected: true,
                inBatch: true,
                accountNo: bill.accountNo || entryAccountNo(entry),
                provider: bill.provider || entryProvider(entry),
                zohoVendorId: String(bill.zohoVendorId || '').trim(),
                zohoBillId: String(bill.zohoBillId || '').trim(),
                zohoBillNumber: String(bill.zohoBillNumber || '').trim(),
                zohoBillIds: Array.isArray(bill.zohoBillIds)
                    ? bill.zohoBillIds.map((id) => String(id || '').trim()).filter(Boolean)
                    : String(bill.zohoBillId || '').trim()
                      ? [String(bill.zohoBillId).trim()]
                      : [],
                zohoLineItems: Array.isArray(bill.zohoLineItems) ? bill.zohoLineItems : [],
                zohoBillStatus: String(bill.zohoBillStatus || '').trim(),
                zohoOrganizationId: String(bill.zohoOrganizationId || '').trim(),
                zohoSyncError: String(bill.zohoSyncError || '').trim(),
                partyAccountId: String(bill.partyAccountId || '').trim(),
                partyAccountName: String(bill.partyAccountName || '').trim(),
                partyAccountCode: String(bill.partyAccountCode || '').trim(),
                expenseAccountId: String(bill.expenseAccountId || '').trim(),
                expenseAccountName: String(bill.expenseAccountName || '').trim(),
                billNumber: String(bill.billNumber || '').trim(),
                billDate: String(bill.billDate || '').trim(),
                assignedToType: assigned.assignedToType,
                assignedToId: assigned.assignedToId,
                assignedToName: assigned.assignedToName,
                contractAmount: Number(bill.monthlyRental) || entryContractAmount(entry),
                actualAmount: String(bill.amount ?? ''),
                originalActualAmount: String(bill.amount ?? ''),
                payBy,
                originalPayBy: payBy,
                companyDiffAmount: bill.companyDiffAmount ?? '',
                employeeDiffAmount: bill.employeeDiffAmount ?? '',
                originalCompanyDiffAmount: bill.companyDiffAmount ?? '',
                originalEmployeeDiffAmount: bill.employeeDiffAmount ?? '',
                payByCompanyId: bill.payByCompanyId || '',
                payByCompanyName: bill.payByCompanyName || '',
                payByEmployeeId: bill.payByEmployeeId || '',
                payByEmployeeName: bill.payByEmployeeName || '',
                originalPayByCompanyId: bill.payByCompanyId || '',
                originalPayByCompanyName: bill.payByCompanyName || '',
                originalPayByEmployeeId: bill.payByEmployeeId || '',
                originalPayByEmployeeName: bill.payByEmployeeName || '',
                attachmentMode: attachment ? 'new' : null,
                attachment,
                originalAttachment: attachment,
                status: bill.status,
                statusLabel: bill.statusLabel,
            };
        }
        const assigned = assignedPartyDefaults(entry);
        const assignedPay = payByFieldsFromAssignment(entry);
        return {
            entryId: String(entry.id),
            billId: null,
            selected: false,
            inBatch: false,
            accountNo: entryAccountNo(entry),
            provider: entryProvider(entry),
            zohoVendorId: '',
            zohoBillId: '',
            zohoBillIds: [],
            zohoLineItems: [],
            zohoBillStatus: '',
            zohoOrganizationId: '',
            zohoSyncError: '',
            partyAccountId: '',
            partyAccountName: '',
            partyAccountCode: '',
            expenseAccountId: '',
            expenseAccountName: '',
            billNumber: '',
            billDate: '',
            assignedToType: assigned.assignedToType,
            assignedToId: assigned.assignedToId,
            assignedToName: assigned.assignedToName,
            contractAmount: entryContractAmount(entry),
            actualAmount: '',
            originalActualAmount: '',
            payBy: assignedPay.payBy,
            originalPayBy: '',
            companyDiffAmount: '',
            employeeDiffAmount: '',
            originalCompanyDiffAmount: '',
            originalEmployeeDiffAmount: '',
            payByCompanyId: assignedPay.payByCompanyId,
            payByCompanyName: assignedPay.payByCompanyName,
            payByEmployeeId: assignedPay.payByEmployeeId,
            payByEmployeeName: assignedPay.payByEmployeeName,
            originalPayByCompanyId: '',
            originalPayByCompanyName: '',
            originalPayByEmployeeId: '',
            originalPayByEmployeeName: '',
            attachmentMode: null,
            attachment: null,
            originalAttachment: null,
            status: '',
            statusLabel: '',
        };
    });

    (scopedBills || []).forEach((bill) => {
        const eid = String(bill.entryId || '');
        if (entryIds.has(eid)) return;
        const attachment = bill.attachment?.name ? bill.attachment : null;
        const payBy = normalizePayBy(bill.paymentBy);
        rows.push({
            entryId: eid,
            billId: bill._id,
            selected: true,
            inBatch: true,
            accountNo: bill.accountNo || '—',
            provider: bill.provider || '—',
            zohoVendorId: String(bill.zohoVendorId || '').trim(),
            zohoBillId: String(bill.zohoBillId || '').trim(),
            zohoBillNumber: String(bill.zohoBillNumber || '').trim(),
            zohoBillIds: Array.isArray(bill.zohoBillIds)
                ? bill.zohoBillIds.map((id) => String(id || '').trim()).filter(Boolean)
                : String(bill.zohoBillId || '').trim()
                  ? [String(bill.zohoBillId).trim()]
                  : [],
            zohoLineItems: Array.isArray(bill.zohoLineItems) ? bill.zohoLineItems : [],
            zohoBillStatus: String(bill.zohoBillStatus || '').trim(),
            zohoOrganizationId: String(bill.zohoOrganizationId || '').trim(),
            zohoSyncError: String(bill.zohoSyncError || '').trim(),
            partyAccountId: String(bill.partyAccountId || '').trim(),
            partyAccountName: String(bill.partyAccountName || '').trim(),
            partyAccountCode: String(bill.partyAccountCode || '').trim(),
            expenseAccountId: String(bill.expenseAccountId || '').trim(),
            expenseAccountName: String(bill.expenseAccountName || '').trim(),
            billNumber: String(bill.billNumber || '').trim(),
            billDate: String(bill.billDate || '').trim(),
            assignedToType: '',
            assignedToId: '',
            assignedToName: '',
            contractAmount: Number(bill.monthlyRental) || 0,
            actualAmount: String(bill.amount ?? ''),
            originalActualAmount: String(bill.amount ?? ''),
            payBy,
            originalPayBy: payBy,
            companyDiffAmount: bill.companyDiffAmount ?? '',
            employeeDiffAmount: bill.employeeDiffAmount ?? '',
            originalCompanyDiffAmount: bill.companyDiffAmount ?? '',
            originalEmployeeDiffAmount: bill.employeeDiffAmount ?? '',
            payByCompanyId: bill.payByCompanyId || '',
            payByCompanyName: bill.payByCompanyName || '',
            payByEmployeeId: bill.payByEmployeeId || '',
            payByEmployeeName: bill.payByEmployeeName || '',
            originalPayByCompanyId: bill.payByCompanyId || '',
            originalPayByCompanyName: bill.payByCompanyName || '',
            originalPayByEmployeeId: bill.payByEmployeeId || '',
            originalPayByEmployeeName: bill.payByEmployeeName || '',
            attachmentMode: attachment ? 'new' : null,
            attachment,
            originalAttachment: attachment,
            status: bill.status,
            statusLabel: bill.statusLabel,
        });
    });

    return rows;
}

/**
 * Accounts / HR review — same interactive layout as Add Bills.
 */
export default function UtilityBillReviewModal({
    isOpen,
    batchId,
    focusBillId = '',
    onClose,
    onChanged,
    entries: entriesProp = null,
    existingBills: existingBillsProp = null,
    utilityAttachment: utilityAttachmentProp = null,
}) {
    const { toast } = useToast();
    const fileInputRefs = useRef({});
    const [loading, setLoading] = useState(false);
    const [acting, setActing] = useState(false);
    const [batch, setBatch] = useState(null);
    const [rows, setRows] = useState([]);
    const [reviewEntries, setReviewEntries] = useState([]);
    const [utilityAttachment, setUtilityAttachment] = useState(null);
    const [error, setError] = useState('');
    const [attachMenuIndex, setAttachMenuIndex] = useState(null);
    const [payByRowIndex, setPayByRowIndex] = useState(null);
    const [reloadKey, setReloadKey] = useState(0);
    const [editOpen, setEditOpen] = useState(false);
    const [editSaving, setEditSaving] = useState(false);
    const { employeeOptions, companyOptions } = usePayByPartyOptions(isOpen && Boolean(batch));

    // Open as soon as the batch returns. Extra entry/bill fetches run in the background
    // so a notification click is not stuck on "Loading…" waiting for occupancy lists.
    useEffect(() => {
        if (!isOpen || !batchId) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError('');
            setAttachMenuIndex(null);
            setPayByRowIndex(null);
            setEditOpen(false);
            try {
                const res = await axiosInstance.get(
                    `/UtilityBill/batch/${encodeURIComponent(String(batchId))}`,
                    { skipToast: true },
                );
                if (cancelled) return;
                const data = res.data || null;
                setBatch(data);

                const utilityType = String(data?.utilityType || '').trim();
                const parentEntries = Array.isArray(entriesProp) ? entriesProp : [];
                const parentBills = Array.isArray(existingBillsProp) ? existingBillsProp : [];
                const typeKey = utilityType.toLowerCase();
                const typeEntriesNow = parentEntries.filter(
                    (e) => String(e?.type || '').trim().toLowerCase() === typeKey,
                );

                const paint = (typeEntries, billsForType) => {
                    const batchBillIds = (data?.bills || [])
                        .map((b) => b?._id)
                        .filter(Boolean)
                        .map(String);
                    const blockedEntryIds = entryIdsWithOccupiedBillForMonth(
                        billsForType,
                        data?.billMonth,
                        { excludeBillIds: batchBillIds },
                    );
                    const built = buildReviewRows(typeEntries, data?.bills || [], {
                        focusBillId,
                    });
                    const withBlocks = built.map((r) => {
                        const blocked = blockedEntryIds.has(String(r.entryId || ''));
                        if (!blocked) return { ...r, blockedByExisting: false };
                        return {
                            ...r,
                            blockedByExisting: true,
                            selected: false,
                        };
                    });
                    const active = withBlocks.filter((r) => r.selected);
                    const rest = withBlocks.filter((r) => !r.selected);
                    setReviewEntries(typeEntries);
                    setRows([...active, ...rest]);
                    if (blockedEntryIds.size > 0) {
                        const payStage =
                            String(data?.status || '') === 'Approved' || Boolean(data?.canPay);
                        setError(
                            payStage
                                ? `${blockedEntryIds.size} other account(s) already have Approved / Paid for ${
                                      data?.billMonth || 'this month'
                                  } — shown grayed out (not part of this Pay batch).`
                                : `${blockedEntryIds.size} account(s) already have Approved / Paid for ${
                                      data?.billMonth || 'this month'
                                  } — unchecked and excluded from Approve.`,
                        );
                    }
                };

                paint(typeEntriesNow, parentBills);
                if (utilityAttachmentProp?.name) {
                    setUtilityAttachment(utilityAttachmentProp);
                }
                setLoading(false);

                const needEntries = typeEntriesNow.length === 0;
                const needBills = parentBills.length === 0;
                const needAttach = !utilityAttachmentProp?.name;
                if (!needEntries && !needBills && !needAttach) return;

                const [fetchedEntries, fetchedBills, utilities] = await Promise.all([
                    needEntries
                        ? fetchUtilityEntries(utilityType ? { type: utilityType } : {}).catch(() => [])
                        : Promise.resolve(typeEntriesNow),
                    needBills && utilityType
                        ? axiosInstance
                              .get('/UtilityBill', { params: { utilityType }, skipToast: true })
                              .then((r) => (Array.isArray(r.data?.bills) ? r.data.bills : []))
                              .catch(() => parentBills)
                        : Promise.resolve(parentBills),
                    needAttach
                        ? fetchUtilityConfigs().catch(() => [])
                        : Promise.resolve([]),
                ]);
                if (cancelled) return;

                const typeEntries = (Array.isArray(fetchedEntries) ? fetchedEntries : []).filter(
                    (e) => String(e?.type || '').trim().toLowerCase() === typeKey,
                );
                paint(typeEntries.length ? typeEntries : typeEntriesNow, fetchedBills);
                if (needAttach) {
                    const util = (Array.isArray(utilities) ? utilities : []).find(
                        (u) =>
                            String(u?.type || '')
                                .trim()
                                .toLowerCase() === typeKey,
                    );
                    setUtilityAttachment(util?.attachment?.name ? util.attachment : null);
                }
            } catch (err) {
                if (!cancelled) {
                    const status = err?.response?.status || err?.originalError?.response?.status;
                    setError(
                        status === 404
                            ? 'This bill batch no longer exists (it may have been deleted or the link is outdated). Close and open the batch from the list or pending inbox.'
                            : readApiError(err, 'Could not load bill batch.'),
                    );
                    setBatch(null);
                    setRows([]);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
        // entriesProp / existingBillsProp / utilityAttachmentProp are read once at open;
        // including them re-ran the batch GET whenever the parent list refreshed.
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
    }, [isOpen, batchId, focusBillId, reloadKey]);

    const singleBillMode = Boolean(String(focusBillId || '').trim());
    const monthTitle = useMemo(() => titleFromBillMonth(batch?.billMonth), [batch?.billMonth]);
    const focusedRow = singleBillMode ? rows.find((r) => String(r.billId) === String(focusBillId)) || rows[0] : null;
    const headerTitle = monthTitle
        ? `${monthTitle} Bill${
              focusedRow?.accountNo && focusedRow.accountNo !== '—'
                  ? ` · ${focusedRow.accountNo}`
                  : focusedRow?.provider
                    ? ` · ${focusedRow.provider}`
                    : ''
          }`
        : 'Utility Bill Review';

    const selectedCount = rows.filter((r) => r.selected).length;
    const blockedSelectedCount = rows.filter(
        (r) => r.selected && r.blockedByExisting,
    ).length;
    const canApproveSelected =
        selectedCount > 0 && blockedSelectedCount === 0;

    const focusedBill = useMemo(() => {
        const bills = Array.isArray(batch?.bills) ? batch.bills : [];
        const focusId = String(focusBillId || '').trim();
        if (!focusId) return null;
        return bills.find((b) => String(b._id || b.billId || '') === focusId) || null;
    }, [batch?.bills, focusBillId]);
    const focusedStatus = String(focusedBill?.status || '');
    const focusedZohoDraft =
        focusedStatus === 'Approved' &&
        String(focusedBill?.zohoBillStatus || '').toLowerCase() === 'draft';

    // When a group bill is opened from one account, act on that bill only.
    const canApproveReject = Boolean(
        singleBillMode && focusedBill
            ? focusedBill.canApproveReject
            : batch?.canApproveReject,
    );
    const canEdit = canApproveReject;
    const canCreatorResend = Boolean(batch?.canCreatorResend) && !canApproveReject && (
        !singleBillMode ||
        ['Pending Accounts', 'Pending HR', 'Rejected'].includes(focusedStatus)
    );
    const canPay = singleBillMode && focusedStatus
        ? focusedStatus === 'Approved' && Boolean(batch?.actorIsAccounts) && !focusedZohoDraft
        : Boolean(batch?.canPay);
    const needsZohoOpen = singleBillMode
        ? focusedZohoDraft && (Boolean(batch?.actorIsAccounts) || Boolean(batch?.actorIsHr))
        : Boolean(batch?.needsZohoOpen);
    const isHrStage = String((singleBillMode && focusedStatus) || batch?.status || '') === 'Pending HR';
    const canHrDraft = canApproveReject && isHrStage;
    const isViewerOnly =
        Boolean(batch) && !canEdit && !canPay && !needsZohoOpen && !canCreatorResend;
    // Current approver / Pay only — not the other department, and not after first approver acted.
    const canEditDetails =
        Boolean(batch) &&
        String((singleBillMode && focusedStatus) || batch?.status || '') !== 'Paid' &&
        Boolean(canEdit || canPay || needsZohoOpen);
    const showCreatorResend = canCreatorResend && !canApproveReject && !canPay;

    const editBillsForModal = useMemo(() => {
        const bills = Array.isArray(batch?.bills) ? batch.bills : [];
        const focusId = String(focusBillId || '').trim();
        const scoped = focusId
            ? bills.filter((b) => String(b._id || b.billId || '') === focusId)
            : bills;
        const selectedIds = new Set(
            rows
                .filter((r) => r.selected && r.billId)
                .map((r) => String(r.billId)),
        );
        const selected = scoped.filter((b) => selectedIds.has(String(b._id || b.billId || '')));
        if (focusId) return selected.length ? selected : scoped;
        if (selected.length) return selected;
        if (String(batch?.status || '') === 'Rejected') {
            return scoped.filter((b) => String(b.status) === 'Rejected');
        }
        return [];
    }, [batch?.bills, batch?.status, rows, focusBillId]);

    const handleSaveEditedBills = async (payload) => {
        const id = String(batch?.batchId || batchId || '').trim();
        if (!id) return { ok: false };
        setEditSaving(true);
        try {
            const res = await axiosInstance.put(`/UtilityBill/batch/${id}`, {
                resend: showCreatorResend,
                rows: (payload?.rows || []).map((row) => ({
                    billId: row.billId,
                    entryId: row.entryId,
                    actualAmount: row.actualAmount,
                    contractAmount: row.contractAmount,
                    accountNo: row.accountNo,
                    provider: row.provider,
                    paymentDay: row.paymentDay,
                    billNumber: row.billNumber,
                    billDate: row.billDate || '',
                    expenseAccountId: row.expenseAccountId,
                    expenseAccountName: row.expenseAccountName,
                    partyAccountId: row.partyAccountId || '',
                    partyAccountName: row.partyAccountName || '',
                    partyAccountCode: row.partyAccountCode || '',
                    differenceAmount: row.difference,
                    payBy: row.payBy,
                    companyDiffAmount: row.companyDiffAmount,
                    employeeDiffAmount: row.employeeDiffAmount,
                    companyPayAmount: row.companyPayAmount,
                    employeePayAmount: row.employeePayAmount,
                    payByCompanyId: row.payByCompanyId,
                    payByCompanyName: row.payByCompanyName,
                    payByEmployeeId: row.payByEmployeeId,
                    payByEmployeeName: row.payByEmployeeName,
                    attachment: row.attachment || null,
                    lineItems: Array.isArray(row.lineItems) ? row.lineItems : [],
                })),
            });
            toast({
                title: res.data?.resent ? 'Edited and resent' : 'Bill details saved',
                description:
                    res.data?.message ||
                    (res.data?.resent
                        ? 'Sent again to the next approver.'
                        : 'Zoho will use the updated accounts on Retry / Pay.'),
            });
            setEditOpen(false);
            onChanged?.();
            setReloadKey((k) => k + 1);
            return { ok: true };
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not save',
                description: readApiError(err, 'Failed to update bill details.'),
            });
            return { ok: false };
        } finally {
            setEditSaving(false);
        }
    };

    // Pay total = company + employee pay (TOTAL bar), not contract / raw actual
    const selectedPayTotals = useMemo(() => summarizeSelectedBillRows(rows), [rows]);
    const selectedTotal =
        Number(selectedPayTotals.companyTotal || 0) +
        Number(selectedPayTotals.employeeTotal || 0);

    const updateRow = (index, patch) => {
        setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    };

    /** Same as Add Bills: uncheck clears row and moves it to the end; check enables editing. */
    const setRowSelected = (index, checked) => {
        if (!canEdit && !canPay) return;
        if (checked && rows[index]?.blockedByExisting) {
            setError(
                `Account ${rows[index]?.accountNo || ''} already has an Approved / Paid bill for ${
                    batch?.billMonth || 'this month'
                }.`,
            );
            return;
        }
        // Pay stage: only toggle select on existing bills (do not clear values)
        if (canPay && !canEdit) {
            setRows((prev) => {
                if (!prev[index]?.billId || prev[index]?.blockedByExisting) return prev;
                const next = prev.map((r, i) =>
                    i === index ? { ...r, selected: checked } : r,
                );
                if (!checked) {
                    const [moved] = next.splice(index, 1);
                    next.push(moved);
                }
                return next;
            });
            setError('');
            return;
        }
        setRows((prev) => {
            if (!checked) {
                const next = prev.map((r, i) => {
                    if (i !== index) return r;
                    return {
                        ...r,
                        selected: false,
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
                    };
                });
                const [moved] = next.splice(index, 1);
                next.push(moved);
                return next;
            }
            return prev.map((r, i) => {
                if (i !== index) return r;
                if (r.blockedByExisting) return r;
                // Re-check: restore submitted values if this account was in the batch
                if (r.inBatch) {
                    return {
                        ...r,
                        selected: true,
                        actualAmount: r.originalActualAmount ?? '',
                        attachment: r.originalAttachment ?? null,
                        attachmentMode: r.originalAttachment ? 'new' : null,
                        payBy: r.originalPayBy || '',
                        companyDiffAmount: r.originalCompanyDiffAmount ?? '',
                        employeeDiffAmount: r.originalEmployeeDiffAmount ?? '',
                        payByCompanyId: r.originalPayByCompanyId || '',
                        payByCompanyName: r.originalPayByCompanyName || '',
                        payByEmployeeId: r.originalPayByEmployeeId || '',
                        payByEmployeeName: r.originalPayByEmployeeName || '',
                    };
                }
                return { ...r, selected: true };
            });
        });
        if (!checked) {
            setAttachMenuIndex(null);
            setPayByRowIndex(null);
        }
        setError('');
    };

    const toggleAllRows = (checked) => {
        if (!canEdit && !canPay) return;
        if (canPay && !canEdit) {
            setRows((prev) =>
                prev.map((r) =>
                    r.billId && !r.blockedByExisting
                        ? { ...r, selected: checked }
                        : r.blockedByExisting
                          ? { ...r, selected: false }
                          : r,
                ),
            );
            setError('');
            return;
        }
        setRows((prev) =>
            prev.map((r) => {
                if (r.blockedByExisting) {
                    return { ...r, selected: false };
                }
                if (!checked) {
                    return {
                        ...r,
                        selected: false,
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
                    };
                }
                if (r.inBatch) {
                    return {
                        ...r,
                        selected: true,
                        actualAmount: r.originalActualAmount ?? '',
                        attachment: r.originalAttachment ?? null,
                        attachmentMode: r.originalAttachment ? 'new' : null,
                        payBy: r.originalPayBy || '',
                        companyDiffAmount: r.originalCompanyDiffAmount ?? '',
                        employeeDiffAmount: r.originalEmployeeDiffAmount ?? '',
                        payByCompanyId: r.originalPayByCompanyId || '',
                        payByCompanyName: r.originalPayByCompanyName || '',
                        payByEmployeeId: r.originalPayByEmployeeId || '',
                        payByEmployeeName: r.originalPayByEmployeeName || '',
                    };
                }
                return { ...r, selected: true };
            }),
        );
        if (!checked) {
            setAttachMenuIndex(null);
            setPayByRowIndex(null);
        }
        setError('');
    };

    const allSelected = rows.length > 0 && rows.every((r) => r.selected);
    const someSelected = rows.some((r) => r.selected) && !allSelected;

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

    const submittedCount = rows.filter((r) => r.inBatch).length;

    const handleRespond = async (decision) => {
        const id = batch?.batchId || batchId;
        if (!id) return;
        const picked = rows.filter((r) => r.selected);
        let selectedRows = picked;
        if (!selectedRows.length && singleBillMode) {
            const focused = rows.filter((r) => String(r.billId) === String(focusBillId));
            selectedRows = focused.length ? focused : rows;
        }
        if ((decision === 'approve' || decision === 'reject') && !selectedRows.length) {
            setError('Select at least one account.');
            return;
        }
        if (decision === 'approve') {
            const blocked = selectedRows.filter((r) => r.blockedByExisting);
            if (blocked.length) {
                setError(
                    `${blocked.length} selected account(s) already have Approved / Paid for ${
                        batch?.billMonth || 'this month'
                    }. Uncheck them to Approve.`,
                );
                return;
            }
            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                if (!row.selected) continue;
                const actual = Number(row.actualAmount);
                if (!Number.isFinite(actual) || row.actualAmount === '' || actual < 0) {
                    setError(`Enter a valid actual amount for account ${row.accountNo}.`);
                    return;
                }
                const contract = Number(row.contractAmount || 0);
                const lineTotals = sumLinePartyPayTotals(
                    Array.isArray(row.lineItems)
                        ? row.lineItems
                        : Array.isArray(row.zohoLineItems)
                          ? row.zohoLineItems
                          : [],
                );
                // Payable To on bill lines already covers difference parties — skip Contract Paid By.
                if (lineTotals.hasParty) continue;

                const rawPayBy = actual < contract ? PAY_BY_COMPANY : row.payBy;
                const payBy =
                    rawPayBy === PAY_BY_COMPANY || rawPayBy === PAY_BY_EMPLOYEE
                        ? rawPayBy
                        : '';
                if (!payBy) {
                    setError(
                        `Select Contract Paid By (Company or Employee) for account ${row.accountNo}, or set Payable to on bill lines.`,
                    );
                    return;
                }
                if (payBy === PAY_BY_COMPANY && !String(row.payByCompanyId || '').trim()) {
                    setError(`Select company name for account ${row.accountNo}.`);
                    return;
                }
                if (payBy === PAY_BY_EMPLOYEE && !String(row.payByEmployeeId || '').trim()) {
                    setError(`Select employee name for account ${row.accountNo}.`);
                    return;
                }
            }
        }
        setActing(true);
        setError('');
        try {
            const body = {
                decision,
                rows: selectedRows.map((r) => {
                    const rowIndex = rows.findIndex(
                        (x) =>
                            (r.billId && x.billId === r.billId) ||
                            (!r.billId && x.entryId === r.entryId),
                    );
                    const attachment = resolveRowAttachment(
                        rows,
                        rowIndex >= 0 ? rowIndex : 0,
                        utilityAttachment,
                    );
                    const actualAmt = Number(r.actualAmount);
                    const contractAmt = Number(r.contractAmount || 0);
                    const difference = contractAmt > 0.009 ? contractAmt - actualAmt : 0;
                    const lineTotals = sumLinePartyPayTotals(
                        Array.isArray(r.lineItems)
                            ? r.lineItems
                            : Array.isArray(r.zohoLineItems)
                              ? r.zohoLineItems
                              : [],
                    );
                    let payBy = '';
                    if (lineTotals.hasParty) {
                        payBy = lineTotals.payBy || '';
                    } else if (actualAmt < contractAmt) {
                        payBy = PAY_BY_COMPANY;
                    } else if (
                        r.payBy === PAY_BY_COMPANY ||
                        r.payBy === PAY_BY_EMPLOYEE ||
                        r.payBy === PAY_BY_BOTH
                    ) {
                        payBy = r.payBy;
                    }
                    const shares = resolvePayShares(payBy, difference);
                    const payTotals = computeRowPayTotals({
                        ...r,
                        payBy,
                        companyDiffAmount: shares.companyAmount,
                        employeeDiffAmount: shares.employeeAmount,
                        lineItems: r.lineItems || r.zohoLineItems,
                    });
                    const includeEmployee =
                        payBy === PAY_BY_EMPLOYEE || payBy === PAY_BY_BOTH;
                    return {
                        billId: r.billId || undefined,
                        entryId: r.entryId,
                        actualAmount: actualAmt,
                        contractAmount: r.contractAmount,
                        accountNo: r.accountNo,
                        difference,
                        attachment: attachment || null,
                        payBy,
                        companyDiffAmount: shares.companyAmount,
                        employeeDiffAmount: shares.employeeAmount,
                        // Totals as shown in TOTAL bar — stored in DB
                        companyPayAmount: payTotals.companyPayAmount,
                        employeePayAmount: payTotals.employeePayAmount,
                        payByCompanyId:
                            lineTotals.payByCompanyId || r.payByCompanyId || '',
                        payByCompanyName:
                            lineTotals.payByCompanyName || r.payByCompanyName || '',
                        payByEmployeeId: includeEmployee
                            ? lineTotals.payByEmployeeId || r.payByEmployeeId || ''
                            : '',
                        payByEmployeeName: includeEmployee
                            ? lineTotals.payByEmployeeName || r.payByEmployeeName || ''
                            : '',
                        expenseAccountId: r.expenseAccountId || '',
                        expenseAccountName: r.expenseAccountName || '',
                        partyAccountId: r.partyAccountId || '',
                        partyAccountName: r.partyAccountName || '',
                        partyAccountCode: r.partyAccountCode || '',
                        billNumber: r.billNumber || '',
                        billDate: r.billDate || '',
                    };
                }),
            };
            const res = await axiosInstance.put(`/UtilityBill/batch/${id}/respond`, body);
            const label = String(res.data?.statusLabel || res.data?.status || '');
            const returnedTo = String(res.data?.returnedTo || '').toLowerCase();
            const draftedCount = Number(res.data?.draftedCount || 0);
            const sentToHrCount = Number(res.data?.sentToHrCount || 0);
            const zohoSync = Array.isArray(res.data?.zohoSync) ? res.data.zohoSync : [];
            const zohoFailed = zohoSync.filter((r) => r && r.ok === false && !r.skipped);
            const zohoCreated = zohoSync.filter((r) => r && r.ok && !r.skipped);
            const differenceFailed = Boolean(res.data?.differenceJournalFailed);
            const differenceMsg = String(res.data?.message || '').trim();

            if (decision === 'approve' && (draftedCount > 0 || sentToHrCount > 0)) {
                toast({
                    title: draftedCount > 0 ? 'Zoho draft' : 'Bills updated',
                    description: String(res.data?.message || label),
                });
                onChanged?.();
                setReloadKey((k) => k + 1);
                if (!draftedCount) onClose?.();
                return;
            }

            if ((decision === 'approve' || decision === 'draft') && zohoFailed.length > 0) {
                const firstMsg =
                    zohoFailed[0]?.message ||
                    'Zoho bill was not created. Fix vendor / expense account, then retry.';
                toast({
                    variant: 'destructive',
                    title:
                        decision === 'draft'
                            ? 'Draft saved — Zoho sync failed'
                            : 'Approved — Zoho sync failed',
                    description: firstMsg,
                });
                setError(firstMsg);
                onChanged?.();
                setReloadKey((k) => k + 1);
                return;
            }

            if (decision === 'approve' && differenceFailed) {
                toast({
                    variant: 'destructive',
                    title: 'Bill approved — Chart of Accounts Debit failed',
                    description:
                        differenceMsg ||
                        'Zoho blocked the Difference Debit journal. Re-connect Zoho Books (need accountants.CREATE), then Retry Zoho sync.',
                });
                setError(
                    differenceMsg ||
                        'Chart of Accounts Difference Debit failed. Re-connect Zoho, then Retry Zoho sync.',
                );
                onChanged?.();
                setReloadKey((k) => k + 1);
                return;
            }

            const rejectTitle =
                returnedTo === 'accounts'
                    ? 'Returned to Accounts'
                    : returnedTo === 'creator'
                      ? 'Returned to creator'
                      : 'Rejected';
            const rejectDescription =
                returnedTo === 'accounts'
                    ? 'HR rejected — batch sent back to Accounts for re-review.'
                    : returnedTo === 'creator'
                      ? 'Accounts rejected — batch returned to the creator for correction.'
                      : label;

            toast({
                title:
                    decision === 'draft'
                        ? 'Saved as Zoho Draft'
                        : decision === 'approve'
                          ? label.toLowerCase() === 'not paid'
                              ? 'Not paid'
                              : 'Approved'
                          : rejectTitle,
                description:
                    decision === 'draft'
                        ? zohoCreated.length > 0
                            ? `${zohoCreated.length} bill(s) stored in Zoho as Draft (not shown in Payments Made until Approve).`
                            : zohoSync.length > 0
                              ? 'Zoho Draft already linked. Approve to mark Open for payment.'
                              : 'Still pending HR. Approve when ready to open in Zoho.'
                        : decision === 'approve' && label.toLowerCase() === 'not paid'
                          ? zohoCreated.length > 0
                              ? `Awaiting Accounts payment. ${zohoCreated.length} bill(s) Open in Zoho. Difference Debit posted to Chart of Accounts.`
                              : zohoSync.length > 0
                                ? 'Awaiting Accounts payment. Zoho bills Open / linked.'
                                : 'Awaiting Accounts payment.'
                          : decision === 'reject'
                            ? rejectDescription
                            : label,
            });
            onChanged?.();
            onClose?.();
        } catch (err) {
            setError(readApiError(err, 'Action failed.'));
        } finally {
            setActing(false);
        }
    };

    const rowHasZohoBill = (r) =>
        Boolean(
            String(r?.zohoBillId || '').trim() ||
                (Array.isArray(r?.zohoBillIds) &&
                    r.zohoBillIds.some((id) => String(id || '').trim())),
        );

    const needsZohoRetry = useMemo(
        () =>
            needsZohoOpen ||
            rows.some(
                (r) =>
                    r.inBatch &&
                    r.billId &&
                    (String(r.status) === 'Approved' || String(r.status) === 'Pending HR') &&
                    (!rowHasZohoBill(r) ||
                        String(r.zohoBillStatus || '').toLowerCase() === 'draft'),
            ),
        [rows, needsZohoOpen],
    );

    const handleRetryZohoSync = async () => {
        const id = batch?.batchId || batchId;
        if (!id) return;
        setActing(true);
        setError('');
        try {
            const res = await axiosInstance.post(`/UtilityBill/batch/${id}/sync-zoho`);
            const failed = Number(res.data?.failedCount) || 0;
            const created = Number(res.data?.createdCount) || 0;
            if (failed > 0) {
                const first =
                    (Array.isArray(res.data?.zohoSync)
                        ? res.data.zohoSync.find((r) => r && r.ok === false && !r.skipped)
                        : null)?.message ||
                    res.data?.message ||
                    'Zoho sync failed.';
                toast({
                    variant: 'destructive',
                    title: 'Zoho sync incomplete',
                    description: first,
                });
                setError(first);
            } else {
                toast({
                    title: 'Zoho synced',
                    description:
                        res.data?.message ||
                        (created > 0
                            ? `${created} bill(s) created in Zoho Books.`
                            : 'Bills already linked in Zoho.'),
                });
            }
            onChanged?.();
            setReloadKey((k) => k + 1);
        } catch (err) {
            setError(readApiError(err, 'Could not sync bills to Zoho.'));
        } finally {
            setActing(false);
        }
    };

    /**
     * Accounts Pay → ensure Zoho bill is stored/Open, then mark ERP Paid.
     * Shows payment success only after Zoho bill exists.
     */
    const openZohoBills = async () => {
        const payable = rows.filter(
            (r) => r.inBatch && r.billId && String(r.status) === 'Approved',
        );
        if (!payable.length) {
            setError('No bills available.');
            return;
        }
        const anySelected = payable.some((r) => r.selected);
        const selected = anySelected ? payable.filter((r) => r.selected) : payable;
        if (!selected.length) {
            setError('Select at least one bill.');
            return;
        }

        const id = String(batchId || '').trim();
        if (!id) {
            setError('Batch id is missing.');
            return;
        }

        setActing(true);
        setError('');
        try {
            const missingZoho = selected.filter((r) => !rowHasZohoBill(r));
            const needsOpen = selected.some(
                (r) => String(r.zohoBillStatus || '').toLowerCase() !== 'open',
            );

            if (missingZoho.length || needsOpen || needsZohoOpen) {
                const res = await axiosInstance.post(`/UtilityBill/batch/${id}/sync-zoho`);
                const failedCount = Number(res.data?.failedCount) || 0;
                const failedRows = Array.isArray(res.data?.failed)
                    ? res.data.failed
                    : Array.isArray(res.data?.zohoSync)
                      ? res.data.zohoSync.filter((r) => r && r.ok === false && !r.skipped)
                      : [];
                const refreshedBills = Array.isArray(res.data?.bills) ? res.data.bills : [];
                const selectedIds = new Set(
                    selected.map((r) => String(r.billId || '').trim()).filter(Boolean),
                );
                const refreshedSelected = refreshedBills.filter((b) =>
                    selectedIds.has(String(b._id || b.billId || '').trim()),
                );
                const stillMissing = refreshedSelected.filter(
                    (b) => !String(b.zohoBillId || '').trim(),
                );

                if (failedCount > 0 || failedRows.length || stillMissing.length) {
                    const firstError =
                        failedRows.map((f) => f?.message || f?.error).find(Boolean) ||
                        stillMissing
                            .map((b) => String(b.zohoSyncError || '').trim())
                            .find(Boolean) ||
                        res.data?.message ||
                        'Could not store bill in Zoho Books.';
                    toast({
                        variant: 'destructive',
                        title: 'Zoho bill failed',
                        description: firstError,
                    });
                    setError(firstError);
                    onChanged?.();
                    setReloadKey((k) => k + 1);
                    return;
                }
            }

            const payRes = await axiosInstance.put(`/UtilityBill/batch/${id}/pay`, {
                billIds: selected.map((r) => r.billId).filter(Boolean),
            });
            const paidCount = Number(payRes.data?.paidCount) || selected.length;
            toast({
                title: 'Payment successful',
                description:
                    payRes.data?.statusLabel === 'partially paid'
                        ? `${paidCount} bill(s) paid. Remaining bills still pending.`
                        : `${paidCount} bill(s) paid after Zoho bill was created.`,
            });
            onChanged?.();
            onClose?.();
        } catch (err) {
            const msg = readApiError(err, 'Could not complete payment.');
            setError(msg);
            toast({
                variant: 'destructive',
                title: 'Payment failed',
                description: msg,
            });
            onChanged?.();
            setReloadKey((k) => k + 1);
        } finally {
            setActing(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-[2px]">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[100rem] max-h-[95dvh] overflow-hidden flex flex-col border border-slate-200">
                <div className="flex items-center justify-between px-5 py-4 shrink-0 bg-gradient-to-r from-teal-700 via-teal-600 to-slate-800">
                    <div>
                        <h2 className="text-xl font-bold text-white tracking-tight">
                            {headerTitle}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                            {batch?.utilityType ? (
                                <p className="text-xs font-medium text-teal-50">{batch.utilityType}</p>
                            ) : null}
                            {batch?.statusLabel ? (
                                <span className="text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-white/15 text-white border border-white/25">
                                    {batch.statusLabel}
                                </span>
                            ) : null}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl hover:bg-white/15 text-white/90 transition-colors"
                        aria-label="Close"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="flex flex-col min-h-0 flex-1">
                    {loading ? (
                        <p className="text-sm text-gray-500 text-center py-16">Loading…</p>
                    ) : error && !batch ? (
                        <div className="px-5 py-12 text-center space-y-4">
                            <p className="text-sm text-red-600 font-medium">{error}</p>
                            <button
                                type="button"
                                onClick={() => setReloadKey((k) => k + 1)}
                                className="inline-flex items-center justify-center rounded-xl bg-teal-600 text-white text-sm font-semibold px-4 py-2 hover:bg-teal-700"
                            >
                                Retry
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className="px-5 pt-3 pb-1 flex items-center justify-between gap-2 shrink-0">
                                <span className="text-xs text-gray-500">
                                    {needsZohoOpen
                                        ? 'Zoho is still Draft. Click “Open Zoho bill” — then Accounts gets payment and Pay becomes available.'
                                        : canHrDraft
                                          ? 'Draft → stays on HR inbox, Zoho Draft. Approve → Zoho Open, then Accounts can pay.'
                                          : canEdit
                                            ? singleBillMode
                                              ? 'This one bill only — edit, then Approve or Reject. Other accounts from the group stay as they are.'
                                              : 'Same as Add Bills — full bill fields, edit Actual / Contract Paid By / Upload before Approve.'
                                            : canPay
                                              ? singleBillMode
                                                ? 'Pay this bill only. Other accounts from the group are not included.'
                                                : 'Select bills, then Pay — stores the Zoho bill and marks payment successful.'
                                              : showCreatorResend
                                                ? String(batch?.status || '') === 'Rejected'
                                                  ? 'This bill was rejected. Edit it and send it again through the same approval flow.'
                                                  : 'You created this bill. Edit and Resend while waiting on the next person. That button goes after they act.'
                                                : isViewerOnly
                                                ? `View only — pending ${batch?.pendingWithName || 'approver'} (${batch?.statusLabel || batch?.status || ''}).`
                                                : ''}
                                </span>
                                {singleBillMode ? null : (
                                <span className="text-xs text-gray-500 tabular-nums shrink-0">
                                    {selectedCount} of {rows.length} selected
                                    {submittedCount < rows.length
                                        ? ` · ${submittedCount} originally submitted`
                                        : ''}
                                </span>
                                )}
                            </div>

                            <div className="overflow-auto flex-1 min-h-0 px-4 sm:px-5 pb-3">
                                <div className="rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
                                    <table className="min-w-[80rem] w-full text-sm">
                                        <thead className="sticky top-0 z-10 bg-slate-800 shadow-sm">
                                            <tr className="text-[calc(10px*var(--erp-ui))] uppercase tracking-wider text-slate-100 [&_th]:bg-slate-800">
                                                {singleBillMode ? null : (
                                                <th className="w-12 px-3 py-3 text-center font-bold">
                                                    <input
                                                        type="checkbox"
                                                        checked={allSelected}
                                                        ref={(el) => {
                                                            if (el) el.indeterminate = someSelected;
                                                        }}
                                                        onChange={(e) =>
                                                            toggleAllRows(e.target.checked)
                                                        }
                                                        disabled={!canEdit && !canPay}
                                                        className="accent-teal-600 w-4 h-4"
                                                        title="Select all"
                                                        aria-label="Select all"
                                                    />
                                                </th>
                                                )}
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Account No
                                                </th>
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Provider
                                                </th>
                                                <th className="px-2 py-3 text-center font-bold whitespace-nowrap min-w-[10rem]">
                                                    Account <span className="text-red-500">*</span>
                                                    <span className="block text-[calc(10px*var(--erp-ui))] font-normal text-slate-300 normal-case">
                                                        to vendor
                                                    </span>
                                                </th>
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Bill #
                                                </th>
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Bill Date
                                                </th>
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Contract Amount
                                                </th>
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Actual Amount
                                                </th>
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Difference
                                                </th>
                                                <th className="px-2 py-3 text-center font-bold whitespace-nowrap min-w-[8rem]">
                                                    Company name
                                                </th>
                                                <th className="px-2 py-3 text-center font-bold whitespace-nowrap">
                                                    Contract Paid By
                                                </th>
                                                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">
                                                    Attach
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100 bg-white">
                                            {rows.map((row, index) => {
                                                const actualNum = Number(row.actualAmount);
                                                const hasActual =
                                                    row.actualAmount !== '' &&
                                                    Number.isFinite(actualNum);
                                                const contractNum = Number(row.contractAmount || 0);
                                                const contractAdded = contractNum > 0.009;
                                                const differenceSigned =
                                                    hasActual && contractAdded
                                                        ? contractNum - actualNum
                                                        : null;
                                                const difference =
                                                    differenceSigned == null
                                                        ? null
                                                        : Math.abs(differenceSigned);
                                                const rowActive = Boolean(row.selected);
                                                const resolved = resolveRowAttachment(
                                                    rows,
                                                    index,
                                                    utilityAttachment,
                                                );

                                                const isUnder =
                                                    contractAdded &&
                                                    hasActual &&
                                                    actualNum < contractNum;

                                                const associatedBills =
                                                    associatedZohoBillsFromRow(row);
                                                const showAssociated =
                                                    associatedBills.length > 0 &&
                                                    row.inBatch &&
                                                    !row.blockedByExisting;

                                                return (
                                                    <Fragment
                                                        key={
                                                            row.entryId ||
                                                            row.billId ||
                                                            `row-${index}`
                                                        }
                                                    >
                                                    <tr
                                                        className={
                                                            row.selected
                                                                ? 'hover:bg-teal-50/30'
                                                                : 'bg-gray-50/80 opacity-60'
                                                        }
                                                    >
                                                        {singleBillMode ? null : (
                                                        <td className="px-3 py-3.5 text-center align-middle">
                                                            <input
                                                                type="checkbox"
                                                                checked={Boolean(row.selected)}
                                                                disabled={
                                                                    (!canEdit && !canPay) ||
                                                                    Boolean(row.blockedByExisting)
                                                                }
                                                                title={
                                                                    row.blockedByExisting
                                                                        ? `Already has Approved / Paid for ${
                                                                              batch?.billMonth ||
                                                                              'this month'
                                                                          }`
                                                                        : undefined
                                                                }
                                                                onChange={(e) =>
                                                                    setRowSelected(
                                                                        index,
                                                                        e.target.checked,
                                                                    )
                                                                }
                                                                className="accent-teal-600 w-4 h-4 disabled:opacity-40"
                                                            />
                                                        </td>
                                                        )}
                                                        <td className="px-3 py-3.5 text-center align-middle font-semibold text-gray-800 tabular-nums">
                                                            {row.accountNo}
                                                        </td>
                                                        <td
                                                            className="px-3 py-3.5 text-center align-middle text-gray-700 font-medium truncate max-w-[8rem]"
                                                            title={row.provider}
                                                        >
                                                            {row.provider || '—'}
                                                        </td>
                                                        <td
                                                            className="px-2 py-3.5 text-left align-middle text-gray-700 text-xs max-w-[12rem]"
                                                            title={row.expenseAccountName || ''}
                                                        >
                                                            <span className="block truncate font-medium">
                                                                {row.expenseAccountName || '—'}
                                                            </span>
                                                        </td>
                                                        <td className="px-2 py-3.5 text-center align-middle text-gray-800 text-sm tabular-nums">
                                                            {row.billNumber || '—'}
                                                        </td>
                                                        <td className="px-2 py-3.5 text-center align-middle text-gray-700 text-xs tabular-nums whitespace-nowrap">
                                                            {row.billDate || '—'}
                                                        </td>
                                                        <td className="px-3 py-3.5 text-center align-middle tabular-nums text-gray-700">
                                                            {formatMoney(row.contractAmount)}
                                                        </td>
                                                        <td className="px-4 py-3.5 text-center align-middle">
                                                            {canEdit ? (
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    step="0.01"
                                                                    value={row.actualAmount}
                                                                    disabled={!rowActive}
                                                                    onChange={(e) => {
                                                                        const nextActual =
                                                                            e.target.value;
                                                                        const actualN =
                                                                            Number(nextActual);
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
                                                                        };
                                                                        if (has && actualN < contractN) {
                                                                            const shares =
                                                                                resolvePayShares(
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
                                                                                patch.payBy =
                                                                                    PAY_BY_COMPANY;
                                                                                patch.payByCompanyId =
                                                                                    row.assignedToId;
                                                                                patch.payByCompanyName =
                                                                                    row.assignedToName ||
                                                                                    '';
                                                                                patch.payByEmployeeId =
                                                                                    '';
                                                                                patch.payByEmployeeName =
                                                                                    '';
                                                                            } else if (
                                                                                row.payBy ===
                                                                                PAY_BY_COMPANY
                                                                            ) {
                                                                                patch.payBy =
                                                                                    PAY_BY_COMPANY;
                                                                            } else if (
                                                                                !String(
                                                                                    row.payBy || '',
                                                                                ).trim() &&
                                                                                row.assignedToType ===
                                                                                    'Employee' &&
                                                                                row.assignedToId
                                                                            ) {
                                                                                Object.assign(
                                                                                    patch,
                                                                                    payByFieldsFromAssignment(
                                                                                        row,
                                                                                    ),
                                                                                );
                                                                            }
                                                                        } else if (
                                                                            !String(row.payBy || '').trim() &&
                                                                            row.assignedToId
                                                                        ) {
                                                                            const assignedPay =
                                                                                payByFieldsFromAssignment(
                                                                                    row,
                                                                                );
                                                                            if (assignedPay.payBy) {
                                                                                const shares =
                                                                                    resolvePayShares(
                                                                                        assignedPay.payBy,
                                                                                        diff,
                                                                                    );
                                                                                Object.assign(
                                                                                    patch,
                                                                                    assignedPay,
                                                                                    {
                                                                                        companyDiffAmount:
                                                                                            shares.companyAmount,
                                                                                        employeeDiffAmount:
                                                                                            shares.employeeAmount,
                                                                                    },
                                                                                );
                                                                            }
                                                                        } else if (
                                                                            row.payBy ===
                                                                                PAY_BY_COMPANY ||
                                                                            row.payBy ===
                                                                                PAY_BY_EMPLOYEE
                                                                        ) {
                                                                            const shares =
                                                                                resolvePayShares(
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
                                                            ) : (
                                                                <span className="tabular-nums text-gray-700">
                                                                    {hasActual
                                                                        ? formatMoney(actualNum)
                                                                        : '—'}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td
                                                            className={`px-4 py-3.5 text-center align-middle tabular-nums font-semibold ${
                                                                !hasActual || difference == null
                                                                    ? 'text-gray-400'
                                                                    : isUnder
                                                                      ? 'text-emerald-600'
                                                                      : 'text-red-600'
                                                            }`}
                                                        >
                                                            {difference == null
                                                                ? '—'
                                                                : formatMoney(difference)}
                                                        </td>
                                                        <td
                                                            className="px-2 py-3.5 text-center align-middle text-gray-700 text-xs max-w-[10rem]"
                                                            title={row.payByCompanyName || ''}
                                                        >
                                                            <span className="block truncate font-medium">
                                                                {row.payByCompanyName || '—'}
                                                            </span>
                                                        </td>
                                                        <td className="px-2 py-3.5 text-center align-middle">
                                                            {canEdit ? (
                                                                (() => {
                                                                    const canOpen =
                                                                        rowActive && hasActual;
                                                                    const done = isPayByComplete(
                                                                        row,
                                                                        { isUnder },
                                                                    );
                                                                    const partyLabel =
                                                                        payByPartyLabel(row);
                                                                    const openPayBy = () => {
                                                                        if (!canOpen) return;
                                                                        setPayByRowIndex(index);
                                                                        setError('');
                                                                    };
                                                                    if (done && hasActual) {
                                                                        return (
                                                                            <PayByDoneSummary
                                                                                row={row}
                                                                                difference={
                                                                                    difference ?? 0
                                                                                }
                                                                                isUnder={isUnder}
                                                                                disabled={!canOpen}
                                                                                onEdit={openPayBy}
                                                                            />
                                                                        );
                                                                    }
                                                                    return (
                                                                        <button
                                                                            type="button"
                                                                            disabled={!canOpen}
                                                                            title={
                                                                                partyLabel
                                                                                    ? `${partyLabel} — click to edit`
                                                                                    : isUnder
                                                                                      ? 'Contract Paid By Company — select company'
                                                                                      : 'Choose Contract Paid By'
                                                                            }
                                                                            onClick={openPayBy}
                                                                            className={`min-w-[5.75rem] max-w-[11rem] mx-auto rounded-lg border px-2 py-1.5 text-xs font-medium truncate ${
                                                                                !canOpen
                                                                                    ? 'border-gray-100 bg-gray-100 text-gray-400 cursor-not-allowed'
                                                                                    : 'border-teal-200 bg-white text-teal-700 hover:bg-teal-50'
                                                                            }`}
                                                                        >
                                                                            {partyLabel || 'Select'}
                                                                        </button>
                                                                    );
                                                                })()
                                                            ) : isPayByComplete(row, {
                                                                  isUnder,
                                                              }) ? (
                                                                <PayByDoneSummary
                                                                    row={row}
                                                                    difference={difference ?? 0}
                                                                    isUnder={isUnder}
                                                                    disabled
                                                                />
                                                            ) : row.payBy ? (
                                                                <span className="text-xs font-medium text-gray-700">
                                                                    {payByShortLabel(row.payBy)}
                                                                </span>
                                                            ) : (
                                                                <span className="text-gray-400 text-xs">
                                                                    —
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3.5 text-center align-middle relative">
                                                            {canEdit ? (
                                                                <>
                                                                    <input
                                                                        ref={(el) => {
                                                                            fileInputRefs.current[
                                                                                index
                                                                            ] = el;
                                                                        }}
                                                                        type="file"
                                                                        accept={ERP_PDF_ACCEPT}
                                                                        className="hidden"
                                                                        onChange={(e) => {
                                                                            handleAttachmentFile(
                                                                                index,
                                                                                e.target.files,
                                                                            );
                                                                            e.target.value = '';
                                                                        }}
                                                                    />
                                                                    <div className="inline-flex flex-col items-center gap-1.5 min-w-[7.5rem]">
                                                                        <button
                                                                            type="button"
                                                                            disabled={!rowActive}
                                                                            onClick={(e) => {
                                                                                e.preventDefault();
                                                                                e.stopPropagation();
                                                                                setAttachMenuIndex(
                                                                                    index,
                                                                                );
                                                                            }}
                                                                            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-600 text-white text-xs font-semibold disabled:opacity-40 transition-colors shadow-sm"
                                                                        >
                                                                            <Upload
                                                                                size={13}
                                                                                strokeWidth={2.25}
                                                                            />
                                                                            Upload
                                                                        </button>
                                                                        {resolved?.name ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    openAttachmentView(
                                                                                        resolved,
                                                                                        toast,
                                                                                    )
                                                                                }
                                                                                className="inline-flex items-center gap-1 text-[calc(11px*var(--erp-ui))] font-semibold text-blue-600 hover:text-blue-700"
                                                                                title={
                                                                                    resolved.name
                                                                                }
                                                                            >
                                                                                <Eye size={12} />
                                                                                View
                                                                            </button>
                                                                        ) : null}
                                                                    </div>
                                                                </>
                                                            ) : resolved?.name ||
                                                              resolved?.dataUrl ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        openAttachmentView(
                                                                            resolved ||
                                                                                row.attachment,
                                                                            toast,
                                                                        )
                                                                    }
                                                                    className="inline-flex items-center gap-1 text-[calc(11px*var(--erp-ui))] font-semibold text-blue-600 hover:text-blue-700"
                                                                    title={
                                                                        resolved?.name ||
                                                                        row.attachment?.name
                                                                    }
                                                                >
                                                                    <Eye size={12} />
                                                                    View
                                                                </button>
                                                            ) : (
                                                                <span className="text-gray-400 text-xs">
                                                                    —
                                                                </span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                    {showAssociated ? (
                                                        <tr
                                                            key={`${row.entryId || row.billId || index}-zoho-children`}
                                                            className="bg-slate-50/90"
                                                        >
                                                            <td
                                                                colSpan={13}
                                                                className="px-4 py-2.5"
                                                            >
                                                                <div className="ml-6 sm:ml-10 rounded-lg border border-slate-200 bg-white overflow-hidden">
                                                                    <div className="px-3 py-1.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                                                                        <p className="text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wider text-slate-500">
                                                                            Bills under this
                                                                            account (Add more) —
                                                                            each line Debits its
                                                                            Account in Zoho
                                                                        </p>
                                                                        <span className="text-[calc(10px*var(--erp-ui))] text-slate-400 tabular-nums">
                                                                            {associatedBills.length}{' '}
                                                                            Zoho bill
                                                                            {associatedBills.length ===
                                                                            1
                                                                                ? ''
                                                                                : 's'}
                                                                        </span>
                                                                    </div>
                                                                    <table className="w-full text-xs">
                                                                        <thead>
                                                                            <tr className="text-[calc(10px*var(--erp-ui))] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                                                                                <th className="px-3 py-1.5 text-left font-semibold">
                                                                                    Zoho No.
                                                                                </th>
                                                                                <th className="px-3 py-1.5 text-left font-semibold">
                                                                                    Items
                                                                                </th>
                                                                                <th className="px-3 py-1.5 text-left font-semibold">
                                                                                    Account
                                                                                    (Debit)
                                                                                </th>
                                                                                <th className="px-3 py-1.5 text-left font-semibold">
                                                                                    Payable to
                                                                                </th>
                                                                                <th className="px-3 py-1.5 text-center font-semibold">
                                                                                    Qty
                                                                                </th>
                                                                                <th className="px-3 py-1.5 text-right font-semibold">
                                                                                    Amount
                                                                                </th>
                                                                                <th className="px-3 py-1.5 text-left font-semibold">
                                                                                    Zoho
                                                                                </th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody>
                                                                            {associatedBills.map(
                                                                                (child) => (
                                                                                    <tr
                                                                                        key={
                                                                                            child.key
                                                                                        }
                                                                                        className="border-b border-slate-50 last:border-0"
                                                                                    >
                                                                                        <td className="px-3 py-1.5 font-medium text-slate-700 tabular-nums">
                                                                                            {child.zohoBillNumber &&
                                                                                            child.zohoBillNumber !==
                                                                                                '—'
                                                                                                ? child.zohoBillNumber
                                                                                                : '—'}
                                                                                        </td>
                                                                                        <td className="px-3 py-1.5 text-slate-700">
                                                                                            {
                                                                                                child.item
                                                                                            }
                                                                                        </td>
                                                                                        <td className="px-3 py-1.5 text-slate-700">
                                                                                            {
                                                                                                child.accountName
                                                                                            }
                                                                                        </td>
                                                                                        <td className="px-3 py-1.5 text-slate-700">
                                                                                            {child.payByEmployeeName ||
                                                                                                child.payByCompanyName ||
                                                                                                '—'}
                                                                                        </td>
                                                                                        <td className="px-3 py-1.5 text-center tabular-nums text-slate-600">
                                                                                            {
                                                                                                child.quantity
                                                                                            }
                                                                                        </td>
                                                                                        <td className="px-3 py-1.5 text-right tabular-nums font-semibold text-slate-800">
                                                                                            {formatMoney(
                                                                                                child.amount,
                                                                                            )}
                                                                                        </td>
                                                                                        <td className="px-3 py-1.5 text-slate-600">
                                                                                            {child.zohoBillId ? (
                                                                                                <span
                                                                                                    className="inline-flex items-center gap-1 text-[calc(10px*var(--erp-ui))] font-semibold text-emerald-700"
                                                                                                    title={
                                                                                                        child.zohoBillId
                                                                                                    }
                                                                                                >
                                                                                                    Synced
                                                                                                </span>
                                                                                            ) : (
                                                                                                <span className="text-[calc(10px*var(--erp-ui))] text-amber-700 font-medium">
                                                                                                    Not in Zoho yet
                                                                                                </span>
                                                                                            )}
                                                                                        </td>
                                                                                    </tr>
                                                                                ),
                                                                            )}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    ) : null}
                                                    </Fragment>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                                {rows.length === 0 ? (
                                    <p className="text-sm text-gray-500 text-center py-10">
                                        No accounts to show.
                                    </p>
                                ) : null}
                            </div>

                            <UtilityBillTotalsBar rows={rows} />

                            {needsZohoRetry ? (
                                <div className="mx-5 mb-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 shrink-0">
                                    <p className="font-semibold">
                                        {needsZohoOpen
                                            ? 'Zoho bill is still Draft'
                                            : 'Not in Zoho Books yet'}
                                    </p>
                                    <p className="mt-1 text-amber-900/90">
                                        {needsZohoOpen
                                            ? 'Click “Open Zoho bill” to mark it Open in Zoho. Then Accounts gets the payment task and Pay becomes available.'
                                            : 'Vendor bill is not in Zoho yet (vendor name match, expense account, wrong org, or Zoho permissions). Fix that, then Retry / Approve again. Difference Debit on Salary Payable (Account 2) posts as a Journal Debit when Approve runs — check the error lines below if it failed.'}
                                    </p>
                                    {rows
                                        .filter(
                                            (r) =>
                                                r.inBatch &&
                                                (String(r.status) === 'Approved' ||
                                                    String(r.status) === 'Pending HR') &&
                                                (String(r.zohoBillStatus || '').toLowerCase() ===
                                                    'draft' ||
                                                    !rowHasZohoBill(r)) &&
                                                r.zohoSyncError,
                                        )
                                        .slice(0, 2)
                                        .map((r) => (
                                            <p
                                                key={String(r.billId || r.entryId)}
                                                className="mt-1 text-xs text-red-700"
                                            >
                                                {r.accountNo}: {r.zohoSyncError}
                                            </p>
                                        ))}
                                </div>
                            ) : null}

                            {error ? (
                                <p className="px-5 pb-2 text-sm text-red-600 shrink-0">{error}</p>
                            ) : null}

                            <div className="px-5 py-3.5 border-t border-slate-100 flex flex-wrap justify-end gap-2 shrink-0 bg-slate-50">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50"
                                >
                                    Close
                                </button>
                                {canEditDetails ? (
                                    <button
                                        type="button"
                                        disabled={acting || editSaving || !editBillsForModal.length}
                                        onClick={() => setEditOpen(true)}
                                        title="Open Add Bills form with this batch data to change accounts, amounts, lines"
                                        className="px-4 py-2 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-sm font-semibold disabled:opacity-50"
                                    >
                                        Edit
                                    </button>
                                ) : null}
                                {showCreatorResend ? (
                                    <button
                                        type="button"
                                        disabled={acting || editSaving || !editBillsForModal.length}
                                        onClick={() => setEditOpen(true)}
                                        title="Edit this bill and send it again to the next approver"
                                        className="px-4 py-2 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-sm font-semibold disabled:opacity-50"
                                    >
                                        {String(batch?.status || '') === 'Rejected'
                                            ? 'Edit'
                                            : 'Edit and Resend'}
                                    </button>
                                ) : null}
                                {needsZohoRetry ? (
                                    <button
                                        type="button"
                                        disabled={acting}
                                        onClick={handleRetryZohoSync}
                                        title={
                                            needsZohoOpen
                                                ? 'Mark Zoho bill Open so Accounts can pay in Payments Made'
                                                : undefined
                                        }
                                        className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-100 hover:bg-amber-200 text-amber-950 text-sm font-semibold disabled:opacity-50"
                                    >
                                        {acting
                                            ? 'Opening…'
                                            : needsZohoOpen
                                              ? 'Open Zoho bill'
                                              : 'Retry Zoho sync'}
                                    </button>
                                ) : null}
                                {canApproveReject ? (
                                    <>
                                        <button
                                            type="button"
                                            disabled={acting}
                                            onClick={() => handleRespond('reject')}
                                            className="px-4 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-sm font-semibold disabled:opacity-50"
                                        >
                                            Reject
                                        </button>
                                        {canHrDraft ? (
                                            <button
                                                type="button"
                                                disabled={acting || !canApproveSelected}
                                                onClick={() => handleRespond('draft')}
                                                title="Store bill in Zoho as Draft (not payable in Payments Made until Approve)"
                                                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold disabled:opacity-50"
                                            >
                                                {acting ? 'Saving…' : 'Draft'}
                                            </button>
                                        ) : null}
                                        <button
                                            type="button"
                                            disabled={acting || !canApproveSelected}
                                            onClick={() => handleRespond('approve')}
                                            title={
                                                blockedSelectedCount
                                                    ? 'Uncheck accounts that already have Approved / Paid for this month'
                                                    : canHrDraft
                                                      ? 'Approve and send to Accounts to create the Zoho bill'
                                                      : undefined
                                            }
                                            className="px-5 py-2 rounded-xl bg-teal-500 hover:bg-teal-600 text-white text-sm font-semibold disabled:opacity-50 shadow-sm"
                                        >
                                            {acting ? 'Saving…' : 'Approve'}
                                        </button>
                                    </>
                                ) : null}
                                {canPay ? (
                                    <button
                                        type="button"
                                        disabled={
                                            acting ||
                                            !rows.some((r) => r.selected && r.billId)
                                        }
                                        onClick={() => void openZohoBills()}
                                        title="Store bill in Zoho Books, then mark Paid"
                                        className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold disabled:opacity-50 shadow-sm"
                                    >
                                        {acting ? 'Paying…' : 'Pay'}
                                    </button>
                                ) : null}
                            </div>
                        </>
                    )}
                </div>
            </div>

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

            <PayByChoiceModal
                isOpen={payByRowIndex != null}
                onClose={() => setPayByRowIndex(null)}
                accountNo={payByRowIndex != null ? rows[payByRowIndex]?.accountNo : ''}
                differenceAmount={
                    payByRowIndex != null
                        ? Math.abs(
                              Number(rows[payByRowIndex]?.contractAmount || 0) -
                                  Number(rows[payByRowIndex]?.actualAmount || 0),
                          )
                        : 0
                }
                lockedPayBy={
                    payByRowIndex != null &&
                    Number(rows[payByRowIndex]?.actualAmount || 0) <
                        Number(rows[payByRowIndex]?.contractAmount || 0)
                        ? PAY_BY_COMPANY
                        : ''
                }
                initialPayBy={
                    payByRowIndex != null
                        ? Number(rows[payByRowIndex]?.actualAmount || 0) <
                          Number(rows[payByRowIndex]?.contractAmount || 0)
                            ? PAY_BY_COMPANY
                            : rows[payByRowIndex]?.payBy ||
                              assignedPartyDefaults(rows[payByRowIndex]).defaultPayBy ||
                              ''
                        : ''
                }
                initialCompanyId={
                    payByRowIndex != null ? rows[payByRowIndex]?.payByCompanyId || '' : ''
                }
                initialCompanyName={
                    payByRowIndex != null ? rows[payByRowIndex]?.payByCompanyName || '' : ''
                }
                initialEmployeeId={
                    payByRowIndex != null ? rows[payByRowIndex]?.payByEmployeeId || '' : ''
                }
                initialEmployeeName={
                    payByRowIndex != null ? rows[payByRowIndex]?.payByEmployeeName || '' : ''
                }
                assignedToType={
                    payByRowIndex != null ? rows[payByRowIndex]?.assignedToType || '' : ''
                }
                assignedToId={
                    payByRowIndex != null ? rows[payByRowIndex]?.assignedToId || '' : ''
                }
                assignedToName={
                    payByRowIndex != null ? rows[payByRowIndex]?.assignedToName || '' : ''
                }
                companyOptions={companyOptions}
                employeeOptions={employeeOptions}
                onConfirm={(choice) => {
                    if (payByRowIndex == null) return;
                    const idxRow = payByRowIndex;
                    const row = rows[idxRow];
                    const diff =
                        Number(row?.contractAmount || 0) - Number(row?.actualAmount || 0);
                    const shares = resolvePayShares(choice.payBy, diff);
                    updateRow(idxRow, {
                        payBy: choice.payBy,
                        companyDiffAmount: shares.companyAmount,
                        employeeDiffAmount: shares.employeeAmount,
                        payByCompanyId:
                            choice.payBy === PAY_BY_COMPANY
                                ? choice.payByCompanyId
                                : row.payByCompanyId || choice.payByCompanyId || '',
                        payByCompanyName:
                            choice.payBy === PAY_BY_COMPANY
                                ? choice.payByCompanyName
                                : row.payByCompanyName || choice.payByCompanyName || '',
                        payByEmployeeId:
                            choice.payBy === PAY_BY_EMPLOYEE
                                ? choice.payByEmployeeId
                                : '',
                        payByEmployeeName:
                            choice.payBy === PAY_BY_EMPLOYEE
                                ? choice.payByEmployeeName
                                : '',
                    });
                    setPayByRowIndex(null);
                    setError('');
                }}
            />

            <AddBillModal
                isOpen={editOpen}
                onClose={() => setEditOpen(false)}
                entries={reviewEntries}
                existingBills={Array.isArray(batch?.bills) ? batch.bills : []}
                utilityType={batch?.utilityType || ''}
                utilityAttachment={utilityAttachment}
                editBills={editBillsForModal}
                editBatchId={String(batch?.batchId || batchId || '')}
                creatorResend={showCreatorResend}
                onSubmit={handleSaveEditedBills}
                saving={editSaving}
            />
        </div>
    );
}
