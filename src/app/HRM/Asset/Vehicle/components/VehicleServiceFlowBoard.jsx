'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Building2, Check, ChevronDown, CircleCheck, CircleX, ClipboardCheck, CloudUpload, Download, Droplet, Eye, FileText, Loader2, Lock, Plus, Trash2, Upload, UserRound, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { openAttachmentInNewTab } from '@/utils/attachmentPreview';
import { useToast } from '@/hooks/use-toast';
import { useDrivingLicenseHolders } from '@/hooks/useDrivingLicenseHolders';
import ZohoPayAccountSelect from './ZohoPayAccountSelect';
import ZohoVendorSelect from '@/components/ZohoVendorSelect';
import ZohoExpenseSupportSelects from './ZohoExpenseSupportSelects';
import SearchableSelect from './SearchableSelect';
import { resolveVehicleServiceFlowStep, serviceRemarkObject, serviceInitiatorName, vehicleServiceWorkFinished } from '../utils/vehicleServiceFlowStep';
import { adminForwardButtonLabel, serviceResubmitsToAccounts } from '../utils/vehicleServiceResend';
import { formatVehicleServiceReqNo } from '../utils/vehicleServiceReqNo';
import { getVehicleBrandLabel } from '../lib/vehicleProfileCompletion';
import { vehicleHasActiveWarranty } from '../utils/vehicleOilServiceWarranty';
import { normalizeOilPaymentMethod, normalizeOilPaymentType, OIL_PAYMENT_METHOD_OPTIONS } from '../utils/vehicleOilServiceDetailForm';
import { ERP_PDF_ACCEPT, validateErpPdfFile } from '@/utils/uploadFileTypes';
import GarageLocationField, { googleMapsHref } from './GarageLocationField';
import { DatePicker } from '@/components/ui/date-picker';
import { completeServiceKmReading, serviceKmReadingError } from '../utils/vehicleServiceKmReading';
import { hydrateServiceFormKeepingDraft } from '../utils/vehicleServiceFormDraft';

const STEPS = [
    { n: 1, title: 'Initiate Service' },
    { n: 2, title: 'Vehicle Admin Review' },
    { n: 3, title: 'HR Service Approval' },
    { n: 4, title: 'Accounts Approval' },
    { n: 5, title: 'Vehicle Service Schedule' },
    { n: 6, title: 'Complete Vehicle Service' },
    { n: 7, title: 'Accounts & Payment' },
    { n: 8, title: 'Service Completed' },
];

const GARAGE_PATH = {
    'Tire Change': 'tire-change/garage',
    'Mechanical Work': 'mechanical-work/garage',
    'Body Work': 'body-work/garage',
    'Accident Repair': 'accident-repair/garage',
};

const COMPLETE_PATH = {
    'Tire Change': 'tire-change/complete',
    'Mechanical Work': 'mechanical-work/complete',
    'Body Work': 'body-work/complete',
    'Accident Repair': 'accident-repair/complete',
};

function money(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

const VEHICLE_DAMAGE_FINE_TYPES = new Set([
    'Oil Service',
    'Tire Change',
    'Mechanical Work',
    'Body Work',
    'Accident Repair',
]);

function vehicleDamageFineIds(remark = {}) {
    const ids = [];
    const push = (value) => {
        const id = String(value || '').trim();
        if (id && !ids.includes(id)) ids.push(id);
    };
    for (const id of Array.isArray(remark.serviceCompletionVehicleDamageFineIds)
        ? remark.serviceCompletionVehicleDamageFineIds
        : []) {
        push(id);
    }
    for (const row of Array.isArray(remark.zohoBillVehicleDamageFines) ? remark.zohoBillVehicleDamageFines : []) {
        for (const id of Array.isArray(row?.fineIds) ? row.fineIds : []) push(id);
    }
    return ids;
}

function vehicleDamageFineCreated(remark = {}) {
    return vehicleDamageFineIds(remark).length > 0
        || Boolean(String(remark.vehicleDamageFinesCreatedAt || '').trim());
}

function zohoBillSerialNumbers(remark = {}) {
    const serials = [];
    const push = (value) => {
        const text = String(value || '').trim();
        if (text && !serials.includes(text)) serials.push(text);
    };
    push(remark.zohoBillNumber);
    for (const row of Array.isArray(remark.zohoBills) ? remark.zohoBills : []) {
        push(row?.zohoBillNumber);
    }
    push(remark.zohoExpenseNumber);
    if (!serials.length) {
        push(remark.zohoBillId);
        for (const row of Array.isArray(remark.zohoBills) ? remark.zohoBills : []) {
            push(row?.zohoBillId || row?.bill_id || row?.billId);
        }
        push(remark.zohoExpenseId);
    }
    return serials;
}

function employeePayNeedsVehicleDamageFine(serviceType, employeeAmount) {
    return VEHICLE_DAMAGE_FINE_TYPES.has(String(serviceType || '').trim()) && money(employeeAmount) > 0;
}

function moneyText(value) {
    return money(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function aedPlain(value) {
    const amount = money(value);
    const text = Number.isInteger(amount) ? String(amount) : moneyText(amount);
    return `${text} AED`;
}

function firstFilled(...values) {
    for (const value of values) {
        if (value == null || String(value).trim() === '') continue;
        return value;
    }
    return '';
}

function accountsEmployeeRowsFromRemark(remark) {
    const source = Array.isArray(remark?.hrReviewEmployeeRows) && remark.hrReviewEmployeeRows.length
        ? remark.hrReviewEmployeeRows
        : Array.isArray(remark?.employeeLiabilityRows)
            ? remark.employeeLiabilityRows
            : [];
    return source
        .filter((row) => row && (String(row.employeeId || '').trim() || String(row.employeeName || row.name || '').trim()))
        .map((row) => ({
            employeeId: String(row.employeeId || '').trim(),
            employeeName: String(row.employeeName || row.name || '').trim(),
            paidAmount: row.paidAmount != null && row.paidAmount !== '' ? String(row.paidAmount) : '',
        }));
}

function sumAccountsEmployeeRows(rows) {
    return (Array.isArray(rows) ? rows : []).reduce((sum, row) => sum + money(row?.paidAmount), 0);
}

function roundMoney2(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * 100) / 100;
}

/** Employee shares round up to the next fils. */
function roundEmployeeUp(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.ceil((n * 100) - 1e-8) / 100;
}

function accountsEmployeeBaseRows(rows, employeeShare) {
    if (Array.isArray(rows) && rows.length) return rows;
    return [{ employeeId: '', employeeName: '', paidAmount: employeeShare || '' }];
}

function companyOnlyHrShares(amount) {
    return {
        companyShare: String(amount),
        employeeShare: '',
        accountsEmployeeRows: [{ employeeId: '', employeeName: '', paidAmount: '' }],
    };
}

function resolveServicePaymentByMode(remark = {}) {
    const raw = String(remark.paymentByMode || remark.liableOn || '').toLowerCase().trim();
    if (raw === 'person' || raw === 'employee') return 'person';
    if (raw === 'split' || raw === 'both') return 'split';
    if (raw === 'company') return 'company';
    return '';
}

function resolveHrDefaultPaymentMode(serviceType, remark = {}) {
    if (String(serviceType || '') === 'Oil Service') return 'company';
    const fromAdmin = resolveServicePaymentByMode({
        paymentByMode: remark.adminPaymentByMode || remark.paymentByMode,
        liableOn: remark.adminLiableOn || remark.liableOn,
    });
    if (fromAdmin) return fromAdmin;
    const adminPay = adminSplitPayAmounts(remark);
    if (adminPay.company > 0 && adminPay.employee > 0) return 'split';
    if (adminPay.employee > 0 && !(adminPay.company > 0)) return 'person';
    return 'company';
}

function adminHrEmployeeRows(remark = {}, formRows = []) {
    const source = Array.isArray(remark.adminEmployeeLiabilityRows) && remark.adminEmployeeLiabilityRows.length
        ? remark.adminEmployeeLiabilityRows
        : Array.isArray(remark.employeeLiabilityRows) && remark.employeeLiabilityRows.length
            ? remark.employeeLiabilityRows
            : [];
    const named = source
        .filter((row) => row && (String(row.employeeId || '').trim() || String(row.employeeName || row.name || '').trim()))
        .map((row) => ({
            employeeId: String(row.employeeId || '').trim(),
            employeeName: String(row.employeeName || row.name || '').trim(),
            paidAmount: row.paidAmount != null && row.paidAmount !== '' ? String(row.paidAmount) : '',
        }));
    if (named.length) return named;
    return hrNamedEmployeeRows(remark, formRows);
}

function adminPaymentSnapshot(remark = {}) {
    const mode = resolveServicePaymentByMode(remark) || 'company';
    const employeeRows = (Array.isArray(remark.employeeLiabilityRows) && remark.employeeLiabilityRows.length
        ? remark.employeeLiabilityRows
        : Array.isArray(remark.hrReviewEmployeeRows)
            ? remark.hrReviewEmployeeRows
            : []
    ).map((row) => ({
        employeeId: String(row?.employeeId || '').trim(),
        employeeName: String(row?.employeeName || row?.name || '').trim(),
        paidAmount: row?.paidAmount != null && row.paidAmount !== '' ? String(row.paidAmount) : '',
    }));
    return {
        adminPaymentByMode: remark.adminPaymentByMode || mode,
        adminLiableOn: remark.adminLiableOn || remark.liableOn || mode,
        adminCompanyPayAmount: remark.adminCompanyPayAmount ?? remark.companyPayAmount ?? remark.hrReviewCompanyPay ?? remark.companyShare ?? '',
        adminEmployeePayAmount: remark.adminEmployeePayAmount ?? remark.employeePayAmount ?? remark.hrReviewEmployeePay ?? remark.employeeShare ?? '',
        adminCompanyPayPercent: remark.adminCompanyPayPercent ?? remark.companyPayPercent ?? '',
        adminEmployeePayPercent: remark.adminEmployeePayPercent ?? remark.employeePayPercent ?? '',
        adminEstimatedCost: remark.adminEstimatedCost ?? remark.estimatedCost ?? remark.estimatedServiceCost ?? '',
        adminEmployeeLiabilityRows: Array.isArray(remark.adminEmployeeLiabilityRows) && remark.adminEmployeeLiabilityRows.length
            ? remark.adminEmployeeLiabilityRows
            : employeeRows,
        adminCompanyPayPartyId: remark.adminCompanyPayPartyId || remark.companyPayPartyId || remark.companyId || '',
        adminCompanyPayPartyName: remark.adminCompanyPayPartyName || remark.companyPayPartyName || remark.companyName || '',
    };
}

function remarkPayAmount(...values) {
    for (const value of values) {
        if (value == null || String(value).trim() === '') continue;
        return money(value);
    }
    return 0;
}

function hrNamedEmployeeRows(remark = {}, formRows = []) {
    const fromForm = (Array.isArray(formRows) ? formRows : []).filter(
        (row) => String(row?.employeeId || '').trim() || String(row?.employeeName || '').trim(),
    );
    if (fromForm.length) return fromForm;
    const fromRemark = accountsEmployeeRowsFromRemark(remark);
    if (fromRemark.length) return fromRemark;
    return [{
        employeeId: String(remark.vehicleDrivenById || remark.carDrivenByEmployeeId || '').trim(),
        employeeName: String(remark.vehicleDrivenByName || '').trim(),
        paidAmount: '',
    }];
}

function employeeOnlyHrShares(amount, rows) {
    const employeeRows = splitAccountsEmployeeTotal(rows, amount);
    return {
        companyShare: '',
        employeeShare: String(roundMoney2(sumAccountsEmployeeRows(employeeRows)) || amount),
        accountsEmployeeRows: employeeRows,
    };
}

function splitHrShares(amount, rows) {
    const total = Math.max(0, money(amount));
    let employee = roundEmployeeUp(total / 2);
    if (employee > total) employee = total;
    if (!(employee > 0) && total > 0) employee = roundEmployeeUp(total / 2);
    const employeeRows = splitAccountsEmployeeTotal(rows, employee);
    return balanceAccountsShares(total, total - employee, employeeRows);
}

function adminSplitPayAmounts(remark = {}) {
    const pairs = [
        [remark.companyShare, remark.employeeShare],
        [remark.hrReviewCompanyPay, remark.hrReviewEmployeePay],
        [remark.companyPayAmount, remark.employeePayAmount],
    ];
    for (const [companyValue, employeeValue] of pairs) {
        const company = remarkPayAmount(companyValue);
        const employee = remarkPayAmount(employeeValue);
        if (company > 0 && employee > 0) return { company, employee };
    }
    return {
        company: remarkPayAmount(remark.companyShare, remark.hrReviewCompanyPay, remark.companyPayAmount),
        employee: remarkPayAmount(remark.employeeShare, remark.hrReviewEmployeePay, remark.employeePayAmount),
    };
}

function hrApprovalSharesFromPayment(remark = {}, amount, form = {}, serviceType = '') {
    const total = Math.max(0, money(amount));
    if (!(total > 0)) return {};
    const mode = resolveHrDefaultPaymentMode(serviceType, remark);
    const rows = adminHrEmployeeRows(remark, form.accountsEmployeeRows);
    if (mode === 'person') return employeeOnlyHrShares(total, rows);
    if (mode === 'split') return splitHrShares(total, rows);
    return companyOnlyHrShares(total);
}

function hrShareVisibility(shares = {}) {
    return {
        hrCompanyActive: money(shares.companyShare) > 0,
        hrEmployeeActive: money(shares.employeeShare) > 0,
    };
}

function splitAccountsEmployeeTotal(rows, total) {
    const list = accountsEmployeeBaseRows(rows, total);
    const target = Math.max(0, money(total));
    if (list.length === 1) {
        if (!(target > 0)) {
            return [{ ...list[0], employeeId: '', employeeName: '', paidAmount: '' }];
        }
        return [{ ...list[0], paidAmount: String(roundEmployeeUp(target)) }];
    }
    if (!(target > 0)) {
        return list.map((row) => ({ ...row, paidAmount: '' }));
    }
    const each = roundEmployeeUp(target / list.length);
    return list.map((row) => ({ ...row, paidAmount: String(each) }));
}

/** Keep the company share fixed and move the leftover employee total onto the other employees. */
function redistributeOtherEmployeeShares(rows, editedIndex, editedValue, employeeTotal, roundUp) {
    const list = accountsEmployeeBaseRows(rows, employeeTotal).map((row) => ({ ...row }));
    const target = Math.max(0, money(employeeTotal));
    const typed = roundUp ? roundEmployeeUp(editedValue) : money(editedValue);
    const edited = Math.min(target, Math.max(0, typed));
    list[editedIndex] = {
        ...list[editedIndex],
        paidAmount: roundUp || editedValue === '' ? String(edited) : String(editedValue),
    };
    const others = list.map((_, index) => index).filter((index) => index !== editedIndex);
    if (!others.length) return list;
    const remainder = Math.max(0, roundMoney2(target - edited));
    if (others.length === 1) {
        list[others[0]] = { ...list[others[0]], paidAmount: String(remainder) };
        return list;
    }
    const each = roundEmployeeUp(remainder / others.length);
    others.forEach((rowIndex, position) => {
        if (position === others.length - 1) {
            const used = others.slice(0, -1).reduce((sum, index) => sum + money(list[index].paidAmount), 0);
            list[rowIndex] = { ...list[rowIndex], paidAmount: String(Math.max(0, roundMoney2(remainder - used))) };
            return;
        }
        list[rowIndex] = { ...list[rowIndex], paidAmount: String(each) };
    });
    return list;
}

function balanceAccountsShares(approvedAmount, companyShare, employeeRows) {
    const approved = Math.max(0, money(approvedAmount));
    const rows = (Array.isArray(employeeRows) ? employeeRows : []).map((row) => ({
        ...row,
        paidAmount: row?.paidAmount === '' || row?.paidAmount == null ? '' : String(roundEmployeeUp(row.paidAmount)),
    }));
    let employee = roundMoney2(sumAccountsEmployeeRows(rows));
    if (employee > approved && rows.length) {
        const overflow = roundMoney2(employee - approved);
        const last = rows.length - 1;
        const nextLast = Math.max(0, roundMoney2(money(rows[last].paidAmount) - overflow));
        rows[last] = { ...rows[last], paidAmount: String(nextLast) };
        employee = roundMoney2(sumAccountsEmployeeRows(rows));
    }
    const company = roundMoney2(Math.max(0, approved - employee));
    return {
        companyShare: String(company),
        employeeShare: String(employee),
        accountsEmployeeRows: rows,
    };
}

/** No employee/company split means the whole cost is the company's. */
function resolveCostShares(amount, companyShare, employeeShare, warranty) {
    const company = money(companyShare);
    const employee = money(employeeShare);
    if (warranty || company > 0 || employee > 0) {
        return { company, employee };
    }
    return { company: money(amount), employee: 0 };
}

function companyPaysFullAmount(total, companyShare) {
    const approved = money(total);
    const company = money(companyShare);
    return approved > 0 && company + 0.009 >= approved;
}

function clearEmployeePaidAmounts(rows) {
    const list = Array.isArray(rows) && rows.length
        ? rows
        : [{ employeeId: '', employeeName: '', paidAmount: '' }];
    return list.map((row) => ({
        ...row,
        paidAmount: '',
    }));
}

function companyOnlyAllocation(total, rows) {
    const approved = money(total);
    return {
        companyShare: approved > 0 ? String(roundMoney2(approved)) : '',
        employeeShare: '',
        accountsEmployeeRows: clearEmployeePaidAmounts(rows),
    };
}

function shareAmountInput(value) {
    return money(value) > 0 ? value : '';
}

function payableEmployeeRows(rows, nameOf) {
    return (Array.isArray(rows) ? rows : [])
        .filter((row) => money(row?.paidAmount) > 0)
        .map((row) => ({
            employeeId: row.employeeId,
            employeeName: nameOf ? nameOf(row) : (row.employeeName || ''),
            paidAmount: money(row.paidAmount),
        }));
}

function shareAllocationProblem(company, employee, rows) {
    const companyAmount = money(company);
    const employeeAmount = money(employee);
    const paidRows = (Array.isArray(rows) ? rows : []).filter((row) => money(row?.paidAmount) > 0);
    const employeeChosen = (Array.isArray(rows) ? rows : []).some(
        (row) => String(row?.employeeId || '').trim() && money(row?.paidAmount) > 0,
    );
    if (!(companyAmount > 0) && !(employeeAmount > 0)) {
        return 'Enter a company share, an employee share, or both.';
    }
    if ((companyAmount > 0 && employeeChosen) || (companyAmount > 0 && employeeAmount > 0)) {
        if (!(companyAmount > 0) || !(employeeAmount > 0)) {
            return 'Company share and employee share must both be greater than 0.';
        }
    }
    if (employeeAmount > 0 && (!paidRows.length || paidRows.some((row) => !String(row?.employeeId || '').trim()))) {
        return 'Choose the employee for each employee share.';
    }
    return '';
}

function personName(emp) {
    if (!emp) return '';
    if (typeof emp === 'string') return emp;
    return [emp.firstName, emp.lastName].filter(Boolean).join(' ').trim() || emp.employeeId || emp.name || '';
}

function vendorPersonName(person) {
    if (!person || typeof person !== 'object') return '';
    return [person.first_name, person.last_name].filter(Boolean).join(' ').trim()
        || String(person.contact_person_name || '').trim();
}

/** Contact person and phone on a Zoho vendor, when the vendor has one. */
function vendorContactDetails(source) {
    const raw = source?.raw && typeof source.raw === 'object' ? source.raw : (source || {});
    const people = Array.isArray(raw.contact_persons) ? raw.contact_persons : [];
    const primary = people.find((person) => person?.is_primary_contact) || people[0] || null;
    const person = vendorPersonName(primary)
        || [raw.first_name, raw.last_name].filter(Boolean).join(' ').trim();
    const phone = String(
        primary?.mobile || primary?.phone || raw.mobile || raw.phone || source?.phone || '',
    ).trim();
    const vendorLabel = String(source?.label || raw.contact_name || raw.company_name || '').trim().toLowerCase();
    const personIsVendor = person && vendorLabel && person.toLowerCase() === vendorLabel;
    return { person: personIsVendor ? '' : person, phone };
}

function apiMessage(error, fallback) {
    return error?.response?.data?.message || error?.message || fallback;
}

function SupportingFileLinks({ files }) {
    const { toast } = useToast();
    const list = Array.isArray(files)
        ? files.filter((file) => file?.url || file?.publicId || typeof file === 'string')
        : [];
    if (!list.length) return null;

    const openFile = async (file) => {
        const url = typeof file === 'string' ? file : file.url || file.publicId;
        try {
            const result = await openAttachmentInNewTab(url, {
                name: (typeof file === 'object' && file?.name) || 'Attachment',
                mimeType: typeof file === 'object' ? file?.mime || file?.mimeType : undefined,
            });
            if (!result?.ok) {
                toast({
                    variant: 'destructive',
                    title: 'Cannot open file',
                    description: result?.error || 'Attachment is unavailable.',
                });
            }
        } catch {
            toast({
                variant: 'destructive',
                title: 'Cannot open file',
                description: 'Attachment is unavailable.',
            });
        }
    };

    return (
        <div className="mt-2 flex flex-wrap gap-2">
            {list.map((file, index) => (
                <button
                    key={`${typeof file === 'string' ? file : file.url || file.publicId}-${index}`}
                    type="button"
                    title="Open attachment"
                    onClick={() => void openFile(file)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-emerald-700 hover:border-emerald-200 hover:bg-emerald-50"
                >
                    <Download size={16} />
                </button>
            ))}
        </div>
    );
}

function readFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
            resolve({
                name: file.name,
                data: String(reader.result || ''),
                mime: file.type || 'application/pdf',
            });
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

const SERVICE_KM_GPS_MESSAGE = 'Update your GPS before complete this service';

function vehicleCurrentKm(asset) {
    const raw = asset?.currentKilometer ?? asset?.locator?.currentKilometer;
    const km = Number(raw);
    return Number.isFinite(km) ? km : null;
}

function serviceKmAheadOfVehicle(reading, asset) {
    const entered = Number(reading);
    const current = vehicleCurrentKm(asset);
    return Number.isFinite(entered) && current != null && entered > current;
}

function formatWhen(value) {
    if (!value) return '';
    const raw = value instanceof Date ? value.toISOString() : String(value).trim();
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return String(value);
    const midnightUtc = date.getUTCHours() === 0
        && date.getUTCMinutes() === 0
        && date.getUTCSeconds() === 0
        && date.getUTCMilliseconds() === 0;
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw) || midnightUtc;
    return date.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }),
    });
}

function dayLabel(value) {
    if (!value) return '';
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function placeLabel(location) {
    const text = String(location || '').trim();
    if (!text || /^https?:\/\//i.test(text)) return 'View on map';
    return text;
}

function calendarParts(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return null;
    return {
        month: date.toLocaleString('en-US', { month: 'short' }).toUpperCase(),
        day: String(date.getDate()),
        year: String(date.getFullYear()),
    };
}

function Field({ label, children }) {
    return (
        <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">{label}</span>
            {children}
        </label>
    );
}

const inputClass =
    'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800 outline-none focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-500';

function TextInput(props) {
    return <input {...props} className={inputClass} />;
}

function CardShell({ step, title, open, onToggle, state, children, badge, icon, iconClass, hideNumber, headerNote }) {
    const locked = state === 'future';
    const done = state === 'done';
    const expanded = open;
    const [keptMounted, setKeptMounted] = useState(Boolean(open));
    useEffect(() => {
        if (open) setKeptMounted(true);
    }, [open]);
    const mounted = expanded || keptMounted;
    return (
        <section className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white">
            <button
                type="button"
                className="flex h-14 w-full items-center gap-3 px-4 text-left"
                onClick={onToggle}
                aria-expanded={expanded}
            >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center">
                    {icon ? (
                        <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${iconClass || 'bg-blue-50 text-blue-600'}`}>{icon}</span>
                    ) : done ? (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                            <Check size={12} strokeWidth={3} />
                        </span>
                    ) : locked ? (
                        <Lock size={16} className="text-slate-400" />
                    ) : null}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold leading-5 text-slate-900">
                    {icon && hideNumber ? title : icon ? `${step}. ${title}` : `${String(step).padStart(2, '0')}. ${title}`}
                </span>
                {headerNote ? <span className="shrink-0 text-sm font-semibold text-orange-500">{headerNote}</span> : null}
                {badge ? <span className="shrink-0 text-sm font-medium text-orange-500">{badge}</span> : null}
                {done && !badge ? <span className="shrink-0 text-sm font-normal text-slate-400">Completed</span> : null}
                {locked && !badge ? <span className="shrink-0 text-sm font-normal text-slate-400">Locked</span> : null}
                <ChevronDown size={16} className={`shrink-0 text-slate-400 transition ${expanded ? 'rotate-180' : ''}`} />
            </button>
            {mounted ? (
                <div className={expanded ? 'border-t border-slate-100 px-5 py-5' : 'hidden'} hidden={!expanded}>
                    {locked ? (
                        <fieldset
                            disabled
                            className="min-w-0 [&_a]:pointer-events-none [&_button]:cursor-not-allowed [&_button]:opacity-60 [&_input]:bg-slate-50 [&_select]:bg-slate-50 [&_textarea]:bg-slate-50"
                        >
                            {children}
                        </fieldset>
                    ) : (
                        children
                    )}
                </div>
            ) : null}
        </section>
    );
}

function Modal({ title, subtitle, warning, reason, setReason, busy, onClose, onConfirm, confirmLabel, confirmClass, reasonLabel, reasonPlaceholder, alert = false }) {
    const showAlert = alert || String(title || '').startsWith('Cancel') || String(title || '').startsWith('Reject');
    if (typeof document === 'undefined') return null;
    return createPortal(
        <div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vehicle-service-confirm-title"
            onClick={() => { if (!busy) onClose(); }}
        >
            <div
                className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
                    <div className="flex min-w-0 items-start gap-3">
                        {showAlert ? (
                            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                                <AlertTriangle size={18} />
                            </span>
                        ) : null}
                        <div className="min-w-0">
                            <h3 id="vehicle-service-confirm-title" className="text-base font-semibold text-slate-900">{title}</h3>
                            {subtitle ? <p className="mt-1 text-sm font-normal text-slate-500">{subtitle}</p> : null}
                        </div>
                    </div>
                    <button
                        type="button"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
                        onClick={onClose}
                        disabled={busy}
                        aria-label="Close"
                    >
                        <X size={18} />
                    </button>
                </div>
                <div className="px-6 py-5">
                    {warning ? <p className="text-sm font-normal leading-6 text-slate-600">{warning}</p> : null}
                    <label className="mt-4 block text-sm font-medium text-slate-800">
                        {reasonLabel || (String(title || '').startsWith('Cancel') ? 'Cancellation Reason' : 'Reason')} <span className="text-red-500">*</span>
                        <textarea
                            className="mt-2 min-h-28 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-400"
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            placeholder={reasonPlaceholder || (String(title || '').startsWith('Cancel') ? 'Enter the reason for cancellation...' : 'Enter the reason...')}
                            autoFocus
                        />
                    </label>
                    <div className="mt-5 flex justify-end gap-2">
                        <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={onClose} disabled={busy}>
                            Go Back
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-60 ${confirmClass}`}
                            onClick={onConfirm}
                        >
                            {busy ? 'Saving...' : confirmLabel}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
}

export default function VehicleServiceFlowBoard({
    asset,
    service,
    vehicleId,
    serviceId,
    serviceType,
    canAdmin = false,
    canAdminReview = false,
    canHr = false,
    canAccounts = false,
    onUpdated,
    afterInitiate = false,
    skipApproval = false,
    skipPayment = false,
    externalComplete = false,
    completeSlot = null,
    reviewForm = null,
    workflowStage = '',
}) {
    const { toast } = useToast();
    const resolved = useMemo(
        () => resolveVehicleServiceFlowStep(asset, service, workflowStage),
        [asset, service, workflowStage],
    );
    const remark = resolved.remark || serviceRemarkObject(service);
    const warrantyPayment = String(remark.amountMode || '').toLowerCase() === 'warranty';
    const hidePaymentCard = skipPayment || warrantyPayment;
    const workFinished = vehicleServiceWorkFinished(remark);
    const pendingStep = resolved.closed ? 8 : resolved.step;
    const rawFocus = pendingStep === 7 && !workFinished ? 6 : pendingStep;
    const warrantyFocus = warrantyPayment && rawFocus === 4 ? 5 : rawFocus;
    const focusStep = skipApproval && warrantyFocus >= 3 && warrantyFocus <= 4 ? 5 : warrantyFocus;
    const [openStep, setOpenStep] = useState(focusStep);
    useEffect(() => {
        setOpenStep(focusStep);
    }, [focusStep]);
    const [busy, setBusy] = useState(false);
    const [oilTypes, setOilTypes] = useState(['Engine Oil']);
    const [employees, setEmployees] = useState([]);
    const licensedDrivers = useDrivingLicenseHolders({
        preserveEmployeeId: remark.vehicleDrivenById || remark.carDrivenByEmployeeId || '',
        sourceEmployees: employees,
    });
    const [companies, setCompanies] = useState([]);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [rejectOpen, setRejectOpen] = useState(null);
    const [reason, setReason] = useState('');
    const [scheduleEditing, setScheduleEditing] = useState(false);
    const [quotes, setQuotes] = useState({});
    const [invoiceFile, setInvoiceFile] = useState(null);
    const [reportFile, setReportFile] = useState(null);
    const [scheduleFile, setScheduleFile] = useState(null);
    const [form, setForm] = useState({});
    const formHydratedRef = useRef(null);
    const formServiceKeyRef = useRef('');
    if (formHydratedRef.current == null) {
        formHydratedRef.current = form;
        formServiceKeyRef.current = String(serviceId || '');
    }
    const garageVendorRequest = useRef(0);

    useEffect(() => {
        setOpenStep(focusStep);
        setScheduleEditing(false);
    }, [focusStep, serviceId]);

    useEffect(() => {
        const payableAmount =
            remark.invoiceAmount ??
            remark.actualServiceCost ??
            remark.garageBillAmount ??
            remark.estimatedServiceCost ??
            remark.estimatedCost ??
            service?.value;
        const payableCompanyShare = remark.companyShare ?? remark.hrReviewCompanyPay ?? remark.companyPayAmount;
        const payableApprovedAmount = [
            remark.hrReviewApprovedAmount,
            remark.estimatedServiceCost,
            remark.estimatedCost,
            payableAmount,
            service?.value,
        ].map(money).find((value) => value > 0) || 0;
        const companyPaysInvoice = companyPaysFullAmount(payableApprovedAmount, payableCompanyShare);
        const defaultShares = companyPaysInvoice
            ? { company: money(payableAmount) || money(payableCompanyShare), employee: 0 }
            : resolveCostShares(
                payableAmount,
                remark.companyShare,
                remark.employeeShare,
                String(remark.amountMode || '').toLowerCase() === 'warranty',
            );
        const namedEmployeeRows = (() => {
            const employeeAmount = remark.employeeShare ?? remark.hrReviewEmployeePay ?? remark.employeePayAmount;
            const namedRows = accountsEmployeeRowsFromRemark(remark);
            const paidRows = namedRows.filter((row) => money(row.paidAmount) > 0);
            if (paidRows.length) return paidRows;
            if (namedRows.length) return namedRows;
            if (money(employeeAmount) > 0) {
                return [{
                    employeeId: String(remark.vehicleDrivenById || remark.carDrivenByEmployeeId || '').trim(),
                    employeeName: String(remark.vehicleDrivenByName || '').trim(),
                    paidAmount: String(employeeAmount),
                }];
            }
            return [{ employeeId: '', employeeName: '', paidAmount: '' }];
        })();
        const hrStillOpen = !remark.hrApprovedAt && !remark.hrReviewApprovedAt;
        const accidentGarageQuoteFiles = (Array.isArray(remark.accidentGarageQuotes) ? remark.accidentGarageQuotes : [])
            .filter((row) => row?.url || row?.name);
        const hrQuoteCount = String(serviceType || '').trim() === 'Accident Repair'
            ? accidentGarageQuoteFiles.length
            : [
                service?.attachment || remark.attachmentName || remark.quotation1Name,
                service?.quotation2 || remark.quotation2Name,
                service?.quotation3 || remark.quotation3Name,
                ...(Array.isArray(remark.accidentGarageQuotes) ? remark.accidentGarageQuotes : []),
            ].filter(Boolean).length;
        const chosenHrQuoteKey = String(remark.approvedQuotationChoice || '').trim();
        const chosenHrQuoteAmount = money(
            remark.quotationAmounts?.[chosenHrQuoteKey] ??
            (chosenHrQuoteKey === 'q1' ? remark.quotation1Amount : null) ??
            (chosenHrQuoteKey === 'q2' ? remark.quotation2Amount : null) ??
            (chosenHrQuoteKey === 'q3' ? remark.quotation3Amount : null),
        );
        const hrInitAmount = hrQuoteCount > 0
            ? (chosenHrQuoteAmount > 0
                ? chosenHrQuoteAmount
                : (hrQuoteCount === 1
                    ? money(remark.quotation1Amount ?? remark.quotationAmounts?.q1 ?? service?.value)
                    : 0))
            : ([
                remark.hrReviewApprovedAmount,
                remark.estimatedServiceCost,
                remark.estimatedCost,
                service?.value,
            ].map(money).find((value) => value > 0) || 0);
        const initialHrShares = hrStillOpen && hrInitAmount > 0
            ? hrApprovalSharesFromPayment(remark, hrInitAmount, { accountsEmployeeRows: namedEmployeeRows }, serviceType)
            : null;
        const savedApprovedAmount = [
            remark.hrReviewApprovedAmount,
            chosenHrQuoteAmount,
            remark.estimatedServiceCost,
            remark.estimatedCost,
            service?.value,
        ].map(money).find((value) => value > 0) || hrInitAmount;
        const savedHrCompany = remark.hrReviewCompanyPay ?? remark.companyShare ?? remark.companyPayAmount;
        const savedHrEmployee = remark.hrReviewEmployeePay ?? remark.employeeShare ?? remark.employeePayAmount;
        const savedCompanyShare = remark.companyShare ?? remark.hrReviewCompanyPay ?? remark.companyPayAmount ?? '';
        const companyPaidFull = !hrStillOpen && companyPaysFullAmount(savedApprovedAmount, savedCompanyShare);
        const companyFullShares = companyPaidFull
            ? companyOnlyAllocation(savedApprovedAmount, namedEmployeeRows)
            : null;
        const hrVisibility = initialHrShares
            ? hrShareVisibility(initialHrShares)
            : companyPaidFull
                ? { hrCompanyActive: true, hrEmployeeActive: false }
                : {
                    hrCompanyActive: money(savedHrCompany) > 0 || !(money(savedHrEmployee) > 0),
                    hrEmployeeActive: money(savedHrEmployee) > 0,
                };
        const nextForm = {

            problem: remark.problemDescription || remark.serviceIssue || service?.description || '',
            drivenById: remark.vehicleDrivenById || remark.carDrivenByEmployeeId || '',
            oilType: remark.oilServiceTypeText || '',
            amountMode: normalizeOilPaymentType(remark.amountMode) || 'amount',
            paymentMethod: normalizeOilPaymentMethod(remark.paymentMethod) || 'cash',
            adminRemarks: remark.adminReviewRemarks || '',
            estimatedCost: remark.hrReviewApprovedAmount ?? remark.estimatedServiceCost ?? remark.estimatedCost ?? service?.value ?? '',
            quotation1Amount: remark.quotation1Amount ?? remark.quotationAmounts?.q1 ?? '',
            quotation2Amount: remark.quotation2Amount ?? remark.quotationAmounts?.q2 ?? '',
            quotation3Amount: remark.quotation3Amount ?? remark.quotationAmounts?.q3 ?? '',
            responsibility: remark.costResponsibility || 'company',
            companyId: remark.adminCompanyPayPartyId || remark.companyPayPartyId || remark.companyId || '',
            hrCompanyId: remark.hrCompanyPayPartyId || remark.companyPayPartyId || remark.companyId || '',
            hrCompanyActive: hrVisibility.hrCompanyActive,
            hrEmployeeActive: hrVisibility.hrEmployeeActive,
            companyShare: initialHrShares?.companyShare ?? companyFullShares?.companyShare ?? remark.companyShare ?? remark.hrReviewCompanyPay ?? remark.companyPayAmount ?? '',
            employeeShare: initialHrShares?.employeeShare ?? companyFullShares?.employeeShare ?? remark.employeeShare ?? remark.hrReviewEmployeePay ?? remark.employeePayAmount ?? '',
            accountsEmployeeRows: initialHrShares?.accountsEmployeeRows || companyFullShares?.accountsEmployeeRows || namedEmployeeRows,
            hrRemarks: remark.hrRemarks || '',
            approvedQuotationChoice: remark.approvedQuotationChoice || '',
            accountsRemarks: remark.accountsRemarks || '',
            garageName: remark.garageName || remark.vendorName || '',
            zohoVendorId: remark.zohoVendorId || '',
            contactPerson: remark.garageContactPerson || '',
            contactNumber: remark.garageContact || '',
            location: remark.garageLocation || '',
            mapLink: remark.garageMapLink && remark.garageMapLink !== remark.garageLocation ? remark.garageMapLink : '',
            startDate: String(remark.serviceStartDate || remark.scheduledServiceDate || '').slice(0, 10),
            startTime: remark.serviceStartTime || '',
            endDate: String(remark.serviceEndDate || '').slice(0, 10),
            endTime: remark.serviceEndTime || '',
            instructions: remark.serviceInstructions || remark.scheduleDescription || remark.serviceIssue || '',
            scheduleChangeReason: '',
            completionDate: String(remark.actualCompletionDate || remark.vehicleServiceCompletedAt || '').slice(0, 10),
            returnDate: String(remark.returnDate || '').slice(0, 10),
            handoverDate: String(remark.handOverDate || '').slice(0, 10),
            handedToId: remark.handedOverToId || '',
            actualCost: remark.actualServiceCost ?? remark.totalServiceCharge ?? remark.garageBillAmount ?? '',
            nextOilDate: String(remark.nextServiceDate || '').slice(0, 10),
            nextOilKm: remark.nextChangeKm ?? '',
            serviceKmReading: completeServiceKmReading(remark),
            completionRemarks: remark.returnDescription || remark.completionRemarks || '',
            vendorName: remark.vendorName || remark.garageName || '',
            billNumber: remark.billNumber || '',
            billDate: String(remark.billDate || '').slice(0, 10),
            payAccountId: remark.payAccountId || remark.garagePayAccountId || '',
            payAccountName: remark.payAccountName || '',
            invoiceAmount: firstFilled(
                remark.invoiceAmount,
                remark.garageBillAmount,
                remark.actualServiceCost,
                remark.hrReviewApprovedAmount,
                remark.estimatedServiceCost,
                remark.estimatedCost,
                service?.value,
            ),
            paymentStatus: remark.paymentStatus || 'Pending',
            paymentReference: remark.paymentReference || '',
            companyLiability: companyPaysInvoice
                ? (money(payableAmount) || defaultShares.company)
                : remark.finalCompanyLiability != null && remark.finalCompanyLiability !== ''
                    ? remark.finalCompanyLiability
                    : defaultShares.company,
            employeeLiability: companyPaysInvoice
                ? 0
                : remark.finalEmployeeLiability != null && remark.finalEmployeeLiability !== ''
                    ? remark.finalEmployeeLiability
                    : defaultShares.employee,
            paymentEmployeeRows: (() => {
                const saved = Array.isArray(remark.employeeLiabilityRows) && remark.employeeLiabilityRows.length
                    ? remark.employeeLiabilityRows
                    : accountsEmployeeRowsFromRemark(remark);
                if (saved.length) {
                    return saved.map((row) => ({
                        employeeId: String(row.employeeId || '').trim(),
                        employeeName: String(row.employeeName || row.name || '').trim(),
                        paidAmount: companyPaysInvoice
                            ? ''
                            : row.paidAmount != null && row.paidAmount !== '' ? String(row.paidAmount) : '',
                    }));
                }
                return [{
                    employeeId: String(remark.vehicleDrivenById || remark.carDrivenByEmployeeId || '').trim(),
                    employeeName: String(remark.vehicleDrivenByName || '').trim(),
                    paidAmount: companyPaysInvoice
                        ? ''
                        : String(
                            remark.finalEmployeeLiability != null && remark.finalEmployeeLiability !== ''
                                ? remark.finalEmployeeLiability
                                : defaultShares.employee,
                        ),
                }];
            })(),
            thirdParty: remark.finalThirdParty != null && remark.finalThirdParty !== ''
                ? remark.finalThirdParty
                : 0,
            paymentRemarks: remark.accountsPaymentRemarks || '',
            expenseAccountId: remark.expenseAccountId || '',
            expenseAccountName: remark.expenseAccountName || '',
            paidThroughAccountId: remark.paidThroughAccountId || '',
            paidThroughAccountName: remark.paidThroughAccountName || '',
            drivenByName: remark.vehicleDrivenByName || '',
        };
        setForm((prev) => hydrateServiceFormKeepingDraft({
            prev,
            next: nextForm,
            hydratedRef: formHydratedRef,
            serviceKey: serviceId,
            serviceKeyRef: formServiceKeyRef,
        }));
    }, [service?.remark, service?.updatedAt, serviceId]);

    useEffect(() => {
        setForm((prev) => {
            if (!Object.prototype.hasOwnProperty.call(prev, 'invoiceAmount')) return prev;
            const blank = (value) => value == null || String(value).trim() === '';
            if (!blank(prev.companyLiability) && !blank(prev.employeeLiability) && !blank(prev.thirdParty)) return prev;
            const warranty = String(prev.amountMode || remark.amountMode || '').toLowerCase() === 'warranty';
            const invoice = money(prev.invoiceAmount || prev.estimatedCost);
            const shares = warranty
                ? { company: 0, employee: 0 }
                : resolveCostShares(
                    invoice,
                    blank(prev.companyLiability) ? '' : prev.companyLiability,
                    blank(prev.employeeLiability) ? '' : prev.employeeLiability,
                    false,
                );
            const companyLiability = blank(prev.companyLiability) ? shares.company : prev.companyLiability;
            const employeeLiability = blank(prev.employeeLiability) ? shares.employee : prev.employeeLiability;
            const thirdParty = blank(prev.thirdParty) ? 0 : prev.thirdParty;
            if (
                companyLiability === prev.companyLiability &&
                employeeLiability === prev.employeeLiability &&
                thirdParty === prev.thirdParty
            ) {
                return prev;
            }
            return {
                ...prev,
                companyLiability,
                employeeLiability,
                thirdParty,
                paymentEmployeeRows: splitAccountsEmployeeTotal(
                    paymentRows(prev),
                    Math.max(0, money(employeeLiability)),
                ),
            };
        });
    }, [
        form.amountMode,
        form.companyLiability,
        form.employeeLiability,
        form.estimatedCost,
        form.invoiceAmount,
        form.thirdParty,
        remark.amountMode,
    ]);

    useEffect(() => {
        let active = true;
        Promise.all([
            axiosInstance.get('/employee'),
            axiosInstance.get('/Company'),
            axiosInstance.get('/AssetItem/oil-service-types').catch(() => ({ data: [] })),
        ])
            .then(([empRes, companyRes, oilRes]) => {
                if (!active) return;
                const list = Array.isArray(empRes.data) ? empRes.data : empRes.data?.employees || empRes.data?.data || [];
                setEmployees(Array.isArray(list) ? list : []);
                const companyList = companyRes.data?.companies || companyRes.data || [];
                setCompanies(Array.isArray(companyList) ? companyList : []);
                const types = Array.isArray(oilRes.data) ? oilRes.data.filter(Boolean) : [];
                setOilTypes(types.length ? types : ['Engine Oil']);
            })
            .catch(() => {
                if (active) {
                    setEmployees([]);
                    setCompanies([]);
                }
            });
        return () => {
            active = false;
        };
    }, []);

    const vehicleName = asset?.name || asset?.assetId || 'Vehicle';
    const vehicleBrand = getVehicleBrandLabel(asset);
    const reviewVehicleName = vehicleBrand && vehicleName && !String(vehicleName).toLowerCase().includes(vehicleBrand.toLowerCase())
        ? `${vehicleBrand} ${vehicleName}`
        : vehicleName;
    const plate = [asset?.plateEmirate, asset?.plateNumber].filter(Boolean).join(' ').trim();
    const serviceNo = service?.serviceReqNo || service?.serviceNumber || '';
    const requester = serviceInitiatorName(remark, service);
    const estimate = money(form.estimatedCost);
    const actualInvoice = money(form.invoiceAmount || form.actualCost);
    const variance = estimate - actualInvoice;
    const approvedCompanyShare = money(remark.companyShare ?? remark.hrReviewCompanyPay ?? remark.companyPayAmount);
    const approvedShareTotal = [
        remark.hrReviewApprovedAmount,
        remark.estimatedServiceCost,
        remark.estimatedCost,
        service?.value,
    ].map(money).find((value) => value > 0) || 0;
    const approvedEmployee = companyPaysFullAmount(approvedShareTotal, approvedCompanyShare)
        ? 0
        : money(remark.employeeShare ?? remark.hrReviewEmployeePay);
    const accidentQuote = (key) =>
        (Array.isArray(remark.accidentGarageQuotes) ? remark.accidentGarageQuotes : []).find(
            (row) => String(row?.key || '').toLowerCase() === key,
        );
    const accidentRepairQuotes = String(serviceType || '').trim() === 'Accident Repair';
    const quotesView = [
        {
            key: 'q1',
            label: 'Quotation 1',
            url: accidentRepairQuotes ? accidentQuote('q1')?.url : (service?.attachment || accidentQuote('q1')?.url),
            name: accidentRepairQuotes
                ? accidentQuote('q1')?.name
                : (remark.attachmentName || remark.quotation1Name || accidentQuote('q1')?.name),
            amount: accidentRepairQuotes
                ? (accidentQuote('q1')?.amount ?? remark.quotation1Amount ?? remark.quotationAmounts?.q1)
                : (remark.quotation1Amount ?? remark.quotationAmounts?.q1 ?? accidentQuote('q1')?.amount),
        },
        {
            key: 'q2',
            label: 'Quotation 2',
            url: accidentRepairQuotes ? accidentQuote('q2')?.url : (service?.quotation2 || accidentQuote('q2')?.url),
            name: accidentRepairQuotes ? accidentQuote('q2')?.name : (remark.quotation2Name || accidentQuote('q2')?.name),
            amount: accidentRepairQuotes
                ? (accidentQuote('q2')?.amount ?? remark.quotation2Amount ?? remark.quotationAmounts?.q2)
                : (remark.quotation2Amount ?? remark.quotationAmounts?.q2 ?? accidentQuote('q2')?.amount),
        },
        {
            key: 'q3',
            label: 'Quotation 3',
            url: accidentRepairQuotes ? accidentQuote('q3')?.url : (service?.quotation3 || accidentQuote('q3')?.url),
            name: accidentRepairQuotes ? accidentQuote('q3')?.name : (remark.quotation3Name || accidentQuote('q3')?.name),
            amount: accidentRepairQuotes
                ? (accidentQuote('q3')?.amount ?? remark.quotation3Amount ?? remark.quotationAmounts?.q3)
                : (remark.quotation3Amount ?? remark.quotationAmounts?.q3 ?? accidentQuote('q3')?.amount),
        },
    ].filter((row) => row.url || row.name);
    const chosenQuoteAmount = money(
        quotesView.find((row) => row.key === (remark.approvedQuotationChoice || form.approvedQuotationChoice))?.amount,
    );
    const initiateAmount = [
        chosenQuoteAmount,
        remark.estimatedServiceCost,
        remark.estimatedCost,
        remark.garageBillAmount,
        remark.quotationAmounts?.q1,
        remark.quotation1Amount,
        service?.value,
    ].map(money).find((value) => value > 0) || 0;
    const selectedHrQuoteKey = form.approvedQuotationChoice || (quotesView.length === 1 ? quotesView[0].key : '');
    const selectedHrQuoteAmount = money(quotesView.find((row) => row.key === selectedHrQuoteKey)?.amount);
    const accountsApprovedAmount = [
        remark.hrReviewApprovedAmount,
        selectedHrQuoteAmount,
        remark.estimatedServiceCost,
        remark.estimatedCost,
        form.estimatedCost,
        service?.value,
    ].map(money).find((value) => value > 0) || 0;
    const hrSelectedAmount = quotesView.length
        ? selectedHrQuoteAmount
        : ([
            remark.hrReviewApprovedAmount,
            remark.estimatedServiceCost,
            remark.estimatedCost,
            form.estimatedCost,
            service?.value,
        ].map(money).find((value) => value > 0) || 0);
    const shareApprovedAmount = resolved.step === 3 && hrSelectedAmount > 0
        ? hrSelectedAmount
        : (accountsApprovedAmount > 0 ? accountsApprovedAmount : hrSelectedAmount);
    const accountsEmployeeRows = Array.isArray(form.accountsEmployeeRows) ? form.accountsEmployeeRows : [];

    function employeeRowName(row) {
        const listed = employees.find((item) => {
            const rowId = String(row?.employeeId || '');
            return String(item._id || item.id) === rowId || String(item.employeeId || '') === rowId;
        });
        return personName(listed) || row?.employeeName || 'Employee';
    }

    function setAccountsEmployeeAmount(index, value, roundUp = false) {
        setForm((prev) => {
            const current = accountsEmployeeBaseRows(prev.accountsEmployeeRows, prev.employeeShare);
            if (current.length > 1) {
                const employeeTotal = Math.max(0, shareApprovedAmount - money(prev.companyShare));
                const rows = redistributeOtherEmployeeShares(current, index, value, employeeTotal, roundUp);
                return {
                    ...prev,
                    accountsEmployeeRows: rows,
                    employeeShare: String(roundMoney2(sumAccountsEmployeeRows(rows))),
                    companyShare: String(roundMoney2(prev.companyShare)),
                };
            }
            const amount = roundUp ? roundEmployeeUp(value) : money(value);
            const employee = Math.min(shareApprovedAmount, Math.max(0, amount));
            const rows = [{
                ...current[0],
                employeeId: employee > 0 ? current[0].employeeId : '',
                employeeName: employee > 0 ? current[0].employeeName : '',
                paidAmount: employee > 0 ? (roundUp || value === '' ? String(employee) : String(value)) : '',
            }];
            return {
                ...prev,
                accountsEmployeeRows: rows,
                employeeShare: employee > 0 ? String(roundMoney2(employee)) : '',
                companyShare: employee >= shareApprovedAmount ? '' : String(roundMoney2(Math.max(0, shareApprovedAmount - employee))),
            };
        });
    }

    function setAccountsEmployeeShare(value) {
        setAccountsEmployeeAmount(0, value, true);
    }

    function setAccountsCompanyShare(value) {
        setForm((prev) => {
            const company = Math.min(Math.max(0, money(value)), shareApprovedAmount);
            const employeeTotal = Math.max(0, shareApprovedAmount - company);
            const rows = splitAccountsEmployeeTotal(prev.accountsEmployeeRows, employeeTotal);
            return {
                ...prev,
                ...balanceAccountsShares(shareApprovedAmount, company, rows),
            };
        });
    }

    function setAccountsEmployee(index, employeeId) {
        const listed = employees.find((item) => String(item._id || item.id) === String(employeeId || ''));
        setForm((prev) => {
            const current = Array.isArray(prev.accountsEmployeeRows) && prev.accountsEmployeeRows.length
                ? prev.accountsEmployeeRows
                : [{ employeeId: '', employeeName: '', paidAmount: prev.employeeShare || '' }];
            const rows = current.map((row, rowIndex) =>
                rowIndex === index
                    ? { ...row, employeeId: String(employeeId || ''), employeeName: personName(listed) || row.employeeName || '' }
                    : row,
            );
            return { ...prev, accountsEmployeeRows: rows };
        });
    }

    function addAccountsEmployee() {
        setForm((prev) => {
            const rows = [
                ...accountsEmployeeBaseRows(prev.accountsEmployeeRows, prev.employeeShare),
                { employeeId: '', employeeName: '', paidAmount: '' },
            ];
            const employeeTotal = Math.max(0, shareApprovedAmount - money(prev.companyShare));
            return {
                ...prev,
                ...balanceAccountsShares(shareApprovedAmount, prev.companyShare, splitAccountsEmployeeTotal(rows, employeeTotal)),
            };
        });
    }

    function removeAccountsEmployee(index) {
        setForm((prev) => {
            const rows = [...accountsEmployeeBaseRows(prev.accountsEmployeeRows, prev.employeeShare)];
            rows.splice(index, 1);
            if (!rows.length) {
                return {
                    ...prev,
                    accountsEmployeeRows: [{ employeeId: '', employeeName: '', paidAmount: '' }],
                    employeeShare: '',
                    companyShare: String(roundMoney2(shareApprovedAmount)),
                };
            }
            return { ...prev, ...balanceAccountsShares(shareApprovedAmount, prev.companyShare, rows) };
        });
    }

    function setHrCompanyShare(value) {
        setForm((prev) => {
            if (!prev.hrEmployeeActive) {
                return {
                    ...prev,
                    ...companyOnlyHrShares(hrSelectedAmount),
                    hrCompanyActive: true,
                    hrEmployeeActive: false,
                };
            }
            const company = Math.min(Math.max(0, money(value)), hrSelectedAmount);
            const employeeTotal = Math.max(0, hrSelectedAmount - company);
            const rows = splitAccountsEmployeeTotal(prev.accountsEmployeeRows, employeeTotal);
            return {
                ...prev,
                ...balanceAccountsShares(hrSelectedAmount, company, rows),
            };
        });
    }

    function setHrEmployeeAmount(index, value, roundUp = false) {
        setForm((prev) => {
            if (!prev.hrCompanyActive) {
                const rows = splitAccountsEmployeeTotal(prev.accountsEmployeeRows, hrSelectedAmount);
                return {
                    ...prev,
                    ...employeeOnlyHrShares(hrSelectedAmount, rows),
                    hrCompanyActive: false,
                    hrEmployeeActive: true,
                };
            }
            const current = accountsEmployeeBaseRows(prev.accountsEmployeeRows, prev.employeeShare);
            if (current.length > 1) {
                const employeeTotal = Math.max(0, hrSelectedAmount - money(prev.companyShare));
                const nextRows = redistributeOtherEmployeeShares(current, index, value, employeeTotal, roundUp);
                return {
                    ...prev,
                    accountsEmployeeRows: nextRows,
                    employeeShare: String(roundMoney2(sumAccountsEmployeeRows(nextRows))),
                    companyShare: String(roundMoney2(prev.companyShare)),
                };
            }
            const employee = Math.min(Math.max(0, roundUp ? roundEmployeeUp(value) : money(value)), hrSelectedAmount);
            return {
                ...prev,
                accountsEmployeeRows: [{
                    ...(current[0] || { employeeId: '', employeeName: '' }),
                    paidAmount: roundUp || value === '' ? String(employee) : String(value),
                }],
                employeeShare: roundUp || value === '' ? String(roundMoney2(employee)) : String(value),
                companyShare: employee >= hrSelectedAmount ? '' : String(roundMoney2(Math.max(0, hrSelectedAmount - employee))),
            };
        });
    }

    function addHrCompany() {
        setForm((prev) => {
            const rows = adminHrEmployeeRows(remark, prev.accountsEmployeeRows);
            const shares = prev.hrEmployeeActive
                ? splitHrShares(hrSelectedAmount, rows)
                : companyOnlyHrShares(hrSelectedAmount);
            return {
                ...prev,
                ...shares,
                hrCompanyId: prev.hrCompanyId || prev.companyId || remark.companyPayPartyId || remark.companyId || '',
                hrCompanyActive: true,
                hrEmployeeActive: Boolean(prev.hrEmployeeActive),
            };
        });
    }

    function removeHrCompany() {
        setForm((prev) => {
            const rows = adminHrEmployeeRows(remark, prev.accountsEmployeeRows);
            return {
                ...prev,
                ...employeeOnlyHrShares(hrSelectedAmount, rows),
                hrCompanyActive: false,
                hrEmployeeActive: true,
            };
        });
    }

    function addHrEmployee() {
        setForm((prev) => {
            const rows = [
                ...accountsEmployeeBaseRows(
                    prev.hrEmployeeActive ? prev.accountsEmployeeRows : adminHrEmployeeRows(remark, prev.accountsEmployeeRows),
                    prev.employeeShare,
                ),
            ];
            if (prev.hrEmployeeActive) {
                rows.push({ employeeId: '', employeeName: '', paidAmount: '' });
                const employeeTotal = prev.hrCompanyActive
                    ? Math.max(0, hrSelectedAmount - money(prev.companyShare))
                    : hrSelectedAmount;
                return {
                    ...prev,
                    ...balanceAccountsShares(hrSelectedAmount, prev.hrCompanyActive ? prev.companyShare : 0, splitAccountsEmployeeTotal(rows, employeeTotal)),
                    hrEmployeeActive: true,
                };
            }
            const shares = prev.hrCompanyActive
                ? splitHrShares(hrSelectedAmount, adminHrEmployeeRows(remark, rows))
                : employeeOnlyHrShares(hrSelectedAmount, adminHrEmployeeRows(remark, rows));
            return {
                ...prev,
                ...shares,
                hrEmployeeActive: true,
                hrCompanyActive: Boolean(prev.hrCompanyActive),
            };
        });
    }

    function removeHrEmployee(index) {
        setForm((prev) => {
            const rows = [...accountsEmployeeBaseRows(prev.accountsEmployeeRows, prev.employeeShare)];
            rows.splice(index, 1);
            if (!rows.length) {
                return {
                    ...prev,
                    ...companyOnlyHrShares(hrSelectedAmount),
                    hrCompanyId: prev.hrCompanyId || prev.companyId || remark.companyPayPartyId || remark.companyId || '',
                    hrCompanyActive: true,
                    hrEmployeeActive: false,
                };
            }
            const employeeTotal = prev.hrCompanyActive
                ? Math.max(0, hrSelectedAmount - money(prev.companyShare))
                : hrSelectedAmount;
            return {
                ...prev,
                ...balanceAccountsShares(hrSelectedAmount, prev.hrCompanyActive ? prev.companyShare : 0, splitAccountsEmployeeTotal(rows, employeeTotal)),
                hrEmployeeActive: true,
            };
        });
    }

    function paymentRows(prev) {
        if (Array.isArray(prev.paymentEmployeeRows) && prev.paymentEmployeeRows.length) return prev.paymentEmployeeRows;
        return accountsEmployeeBaseRows(prev.accountsEmployeeRows, prev.employeeLiability);
    }

    function applyPaymentEmployeeTotal(prev, employeeTotal) {
        const rows = splitAccountsEmployeeTotal(paymentRows(prev), employeeTotal);
        const employee = roundMoney2(sumAccountsEmployeeRows(rows));
        return {
            paymentEmployeeRows: rows,
            employeeLiability: String(employee),
        };
    }

    function paymentInvoiceTotal(prev, invoiceValue = prev.invoiceAmount) {
        return Math.max(0, money(invoiceValue || prev.actualCost));
    }

    function setPaymentInvoiceAmount(value) {
        setForm((prev) => {
            const invoice = paymentInvoiceTotal(prev, value);
            const third = Math.min(Math.max(0, money(prev.thirdParty)), invoice);
            const company = Math.min(Math.max(0, money(prev.companyLiability)), Math.max(0, invoice - third));
            const next = applyPaymentEmployeeTotal(prev, Math.max(0, invoice - company - third));
            return {
                ...prev,
                invoiceAmount: value,
                thirdParty: String(roundMoney2(third)),
                companyLiability: String(roundMoney2(Math.max(0, invoice - third - money(next.employeeLiability)))),
                ...next,
            };
        });
    }

    function setPaymentCompanyLiability(value) {
        setForm((prev) => {
            const invoice = paymentInvoiceTotal(prev);
            const third = Math.min(Math.max(0, money(prev.thirdParty)), invoice);
            const company = Math.min(Math.max(0, money(value)), Math.max(0, invoice - third));
            const next = applyPaymentEmployeeTotal(prev, Math.max(0, invoice - company - third));
            return {
                ...prev,
                thirdParty: String(roundMoney2(third)),
                companyLiability: String(roundMoney2(Math.max(0, invoice - third - money(next.employeeLiability)))),
                ...next,
            };
        });
    }

    function setPaymentThirdParty(value) {
        setForm((prev) => {
            const invoice = paymentInvoiceTotal(prev);
            const third = Math.min(Math.max(0, money(value)), invoice);
            const company = Math.min(Math.max(0, money(prev.companyLiability)), Math.max(0, invoice - third));
            const next = applyPaymentEmployeeTotal(prev, Math.max(0, invoice - company - third));
            return {
                ...prev,
                thirdParty: value === '' ? '' : String(roundMoney2(third)),
                companyLiability: String(roundMoney2(Math.max(0, invoice - third - money(next.employeeLiability)))),
                ...next,
            };
        });
    }

    function setPaymentEmployeeAmount(index, value, roundUp = false) {
        setForm((prev) => {
            const invoice = paymentInvoiceTotal(prev);
            const third = Math.min(Math.max(0, money(prev.thirdParty)), invoice);
            const rowsNow = paymentRows(prev);
            if (rowsNow.length > 1) {
                const employeeTotal = Math.max(0, invoice - money(prev.companyLiability) - third);
                const rows = redistributeOtherEmployeeShares(rowsNow, index, value, employeeTotal, roundUp);
                return {
                    ...prev,
                    paymentEmployeeRows: rows,
                    employeeLiability: String(roundMoney2(sumAccountsEmployeeRows(rows))),
                };
            }
            const amount = roundUp ? roundEmployeeUp(value) : money(value);
            const employee = Math.min(Math.max(0, invoice - third), Math.max(0, amount));
            return {
                ...prev,
                paymentEmployeeRows: [{
                    ...rowsNow[0],
                    paidAmount: roundUp || value === '' ? String(employee) : String(value),
                }],
                employeeLiability: roundUp || value === '' ? String(roundMoney2(employee)) : String(value),
                companyLiability: String(roundMoney2(Math.max(0, invoice - third - employee))),
            };
        });
    }

    function selectHrQuotation(quote) {
        const amount = money(quote?.amount);
        setForm((prev) => {
            if (!(amount > 0)) {
                return { ...prev, approvedQuotationChoice: quote.key };
            }
            const shares = hrApprovalSharesFromPayment(remark, amount, prev, serviceType);
            return {
                ...prev,
                approvedQuotationChoice: quote.key,
                estimatedCost: String(amount),
                ...shares,
                ...hrShareVisibility(shares),
            };
        });
    }

    function set(key, value) {
        setForm((prev) => ({ ...prev, [key]: value }));
    }

    function applyGarageVendor(name, vendor) {
        const requestId = garageVendorRequest.current + 1;
        garageVendorRequest.current = requestId;
        const listed = vendorContactDetails(vendor);
        const vendorId = String(vendor?.id || '').trim();
        const nextName = String(name || '').trim();
        setForm((prev) => ({
            ...prev,
            garageName: nextName,
            vendorName: nextName,
            zohoVendorId: vendorId,
            contactPerson: nextName ? listed.person : '',
            contactNumber: nextName ? listed.phone : '',
        }));
        if (!nextName || !vendorId) return;
        axiosInstance
            .get(`/zoho/vendors/${encodeURIComponent(vendorId)}`, { skipToast: true })
            .then((response) => {
                if (garageVendorRequest.current !== requestId) return;
                const detail = vendorContactDetails({
                    label: nextName,
                    phone: listed.phone,
                    raw: response?.data?.data?.raw || response?.data?.data,
                });
                if (!detail.person && !detail.phone) return;
                setForm((prev) => {
                    if (String(prev.garageName || '') !== nextName) return prev;
                    if (String(prev.zohoVendorId || '') !== vendorId) return prev;
                    const personUntouched = String(prev.contactPerson || '') === listed.person;
                    const phoneUntouched = String(prev.contactNumber || '') === listed.phone;
                    if (!personUntouched && !phoneUntouched) return prev;
                    return {
                        ...prev,
                        contactPerson: personUntouched ? (detail.person || prev.contactPerson) : prev.contactPerson,
                        contactNumber: phoneUntouched ? (detail.phone || prev.contactNumber) : prev.contactNumber,
                    };
                });
            })
            .catch(() => {});
    }

    function driverOptions() {
        return licensedDrivers
            .map((row) => ({
                id: String(row._id || row.id || ''),
                name: personName(row) || row.employeeId || 'Employee',
            }))
            .filter((row) => row.id);
    }

    function companyName(id) {
        const row = companies.find((item) => String(item._id || item.id) === String(id));
        return row?.nickName || row?.companyName || row?.name || remark.companyName || '';
    }

    function allocationOk() {
        const company = money(form.companyShare);
        const employee = money(form.employeeShare);
        if (form.responsibility === 'company') return Math.abs(company - estimate) < 0.02 && estimate > 0;
        if (form.responsibility === 'employee') return Math.abs(employee - estimate) < 0.02 && estimate > 0;
        return Math.abs(company + employee - estimate) < 0.02 && estimate > 0;
    }

    async function saveWorkflow(remarkPatch, files = {}, value) {
        const next = { ...remark, ...remarkPatch };
        const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
            action: 'save',
            serviceRecordId: serviceId,
            serviceUpdates: {
                remark: JSON.stringify(next),
                ...(value != null ? { value } : {}),
                ...(files.attachment ? { attachment: files.attachment } : {}),
                ...(files.quotation2 ? { quotation2: files.quotation2 } : {}),
                ...(files.quotation3 ? { quotation3: files.quotation3 } : {}),
                ...(files.shopInvoice ? { shopInvoice: files.shopInvoice } : {}),
                ...(files.completionReport ? { completionReport: files.completionReport } : {}),
                ...(files.garageBillAttachment ? { garageBillAttachment: files.garageBillAttachment } : {}),
            },
        });
        return data;
    }

    function finish(data, title) {
        toast({ title, description: data?.message || 'Saved.' });
        if (typeof onUpdated === 'function') onUpdated(data?.asset);
    }

    function fail(error, title) {
        toast({ variant: 'destructive', title, description: apiMessage(error, 'Try again.') });
    }

    function adminPatch() {
        const driven = driverOptions().find((row) => row.id === String(form.drivenById));
        const company = companyName(form.companyId);
        const warranty = serviceType === 'Oil Service' && form.amountMode === 'warranty' && vehicleHasActiveWarranty(asset);
        const quoteAmount = (value) => {
            const amount = money(value);
            return amount > 0 ? amount : '';
        };
        const quotation1Amount = quoteAmount(form.quotation1Amount);
        const quotation2Amount = quoteAmount(form.quotation2Amount);
        const quotation3Amount = quoteAmount(form.quotation3Amount);
        return {
            problemDescription: form.problem,
            serviceIssue: form.problem,
            vehicleDrivenById: form.drivenById,
            carDrivenByEmployeeId: form.drivenById,
            vehicleDrivenByName: driven?.name || '',
            oilServiceTypeText: serviceType === 'Oil Service' ? form.oilType : remark.oilServiceTypeText,
            amountMode: warranty ? 'warranty' : 'amount',
            paymentMethod: warranty ? '' : (form.paymentMethod || 'cash'),
            companyPayPartyId: form.companyId,
            companyId: form.companyId,
            companyName: company,
            companyPayPartyName: company,
            costResponsibility: 'company',
            paymentByMode: 'company',
            liableOn: 'company',
            attachmentName: quotes.q1?.name || remark.attachmentName,
            quotation1Name: quotes.q1?.name || remark.quotation1Name,
            quotation2Name: quotes.q2?.name || remark.quotation2Name,
            quotation3Name: quotes.q3?.name || remark.quotation3Name,
            quotation1Amount,
            quotation2Amount,
            quotation3Amount,
            quotationAmounts: {
                q1: quotation1Amount,
                q2: quotation2Amount,
                q3: quotation3Amount,
            },
        };
    }

    function adminReviewProblem() {
        if (!form.drivenById) return 'Choose who drove the vehicle.';
        if (serviceType === 'Oil Service' && !String(form.oilType || '').trim()) return 'Choose the oil type.';
        const oilWarranty = serviceType === 'Oil Service' && form.amountMode === 'warranty' && vehicleHasActiveWarranty(asset);
        if (serviceType !== 'Oil Service' || form.amountMode !== 'warranty' || !vehicleHasActiveWarranty(asset)) {
            if (!form.paymentMethod) return 'Choose a payment method.';
        }
        if (!form.companyId) return 'Choose the company.';
        if (!String(form.problem || '').trim()) return 'Enter the problem description.';
        if (!oilWarranty) {
            const amountKeys = { q1: 'quotation1Amount', q2: 'quotation2Amount', q3: 'quotation3Amount' };
            for (const slot of quoteSlots) {
                const hasFile = Boolean(quotes[slot.key] || slot.url || slot.name);
                if (hasFile && !(money(form[amountKeys[slot.key]]) > 0)) {
                    return `Enter the amount for ${slot.label}.`;
                }
            }
        }
        return '';
    }

    async function saveAdmin(forward) {
        if (!canAdminReview) return;
        if (forward) {
            const problem = adminReviewProblem();
            if (problem) {
                toast({ variant: 'destructive', title: 'Admin review is incomplete', description: problem });
                return;
            }
        }
        setBusy(true);
        try {
            const patch = adminPatch();
            if (forward && serviceType === 'Oil Service' && !String(remark.oilServiceInitiatedAt || '').trim()) {
                patch.oilServiceInitiatedAt = new Date().toISOString();
            }
            const saved = await saveWorkflow(patch, {
                attachment: quotes.q1,
                quotation2: quotes.q2,
                quotation3: quotes.q3,
            });
            if (!forward) {
                finish(saved, 'Draft saved');
                return;
            }
            const toAccounts = serviceResubmitsToAccounts(remark);
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'approve',
                serviceRecordId: serviceId,
                comment: toAccounts
                    ? 'Vehicle Admin Review submitted to Accounts'
                    : 'Vehicle Admin Review submitted to HR',
            });
            finish(data, toAccounts ? 'Sent to Accounts' : 'Sent to HR');
        } catch (error) {
            fail(error, 'Could not save the review');
        } finally {
            setBusy(false);
        }
    }

    async function recallFromHr() {
        setBusy(true);
        try {
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'recall',
                serviceRecordId: serviceId,
            });
            finish(data, 'Recalled to Admin');
        } catch (error) {
            fail(error, 'Could not recall the request');
        } finally {
            setBusy(false);
        }
    }

    async function approveRole(kind) {
        setBusy(true);
        try {
            if (kind === 'hr') {
                if (quotesView.length > 1 && !form.approvedQuotationChoice) {
                    setBusy(false);
                    toast({
                        variant: 'destructive',
                        title: 'Select a quotation',
                        description: 'Choose one quotation before approving.',
                    });
                    return;
                }
                const approvedQuotationChoice = form.approvedQuotationChoice || (quotesView.length === 1 ? quotesView[0].key : '');
                const chosenQuote = quotesView.find((row) => row.key === approvedQuotationChoice);
                const chosenAmount = money(chosenQuote?.amount);
                const warrantyChoice = String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty';
                if (quotesView.length && !warrantyChoice && !(chosenAmount > 0)) {
                    setBusy(false);
                    toast({
                        variant: 'destructive',
                        title: 'Quote amount is missing',
                        description: 'The chosen quotation needs an amount.',
                    });
                    return;
                }
                const approvedTotal = chosenAmount > 0 ? chosenAmount : hrSelectedAmount;
                if (!warrantyChoice && !(approvedTotal > 0)) {
                    setBusy(false);
                    toast({
                        variant: 'destructive',
                        title: 'Amount is missing',
                        description: 'The service needs an amount before HR can approve.',
                    });
                    return;
                }
                const companyPaidFull = companyPaysFullAmount(approvedTotal, form.companyShare)
                    || (!(form.hrEmployeeActive === true || money(form.employeeShare) > 0) && money(form.companyShare) > 0);
                const shareRows = companyPaidFull
                    ? clearEmployeePaidAmounts(accountsEmployeeRows)
                    : accountsEmployeeRows;
                const balanced = companyPaidFull
                    ? companyOnlyAllocation(approvedTotal, shareRows)
                    : balanceAccountsShares(approvedTotal, form.companyShare, shareRows);
                const employeeRows = payableEmployeeRows(balanced.accountsEmployeeRows, employeeRowName);
                const employeeAmount = employeeRows.length
                    ? sumAccountsEmployeeRows(employeeRows)
                    : money(balanced.employeeShare);
                const approvedShares = resolveCostShares(
                    approvedTotal,
                    balanced.companyShare,
                    employeeAmount,
                    warrantyChoice,
                );
                if (!warrantyChoice && approvedTotal > 0 && Math.abs(approvedShares.company + approvedShares.employee - approvedTotal) > 0.02) {
                    setBusy(false);
                    toast({
                        variant: 'destructive',
                        title: 'Shares do not match the selected amount',
                        description: `Company share + employee share must equal AED ${moneyText(approvedTotal)}.`,
                    });
                    return;
                }
                const shareProblem = !warrantyChoice ? shareAllocationProblem(approvedShares.company, approvedShares.employee, balanced.accountsEmployeeRows) : '';
                if (shareProblem) {
                    setBusy(false);
                    toast({
                        variant: 'destructive',
                        title: shareProblem.startsWith('Choose') ? 'Employee is required' : 'Share amount is required',
                        description: shareProblem,
                    });
                    return;
                }
                const hrCompanyId = String(form.hrCompanyId || form.companyId || remark.companyPayPartyId || remark.companyId || '').trim();
                if (!warrantyChoice && approvedShares.company > 0 && !hrCompanyId) {
                    setBusy(false);
                    toast({
                        variant: 'destructive',
                        title: 'Company is required',
                        description: 'Choose the company for the company share.',
                    });
                    return;
                }
                const hrCompanyLabel = companyName(hrCompanyId) || remark.hrCompanyPayPartyName || remark.companyPayPartyName || remark.companyName || '';
                const hrMode = approvedShares.employee > 0 && approvedShares.company > 0
                    ? 'split'
                    : approvedShares.employee > 0
                        ? 'person'
                        : 'company';
                const amountPatch = approvedTotal > 0
                    ? {
                        ...adminPaymentSnapshot(remark),
                        estimatedCost: approvedTotal,
                        estimatedServiceCost: approvedTotal,
                        companyShare: approvedShares.company,
                        employeeShare: approvedShares.employee,
                        companyPayAmount: approvedShares.company,
                        employeePayAmount: approvedShares.employee,
                        hrReviewApprovedAmount: approvedTotal,
                        hrReviewCompanyPay: approvedShares.company,
                        hrReviewEmployeePay: approvedShares.employee,
                        hrReviewEmployeeRows: employeeRows,
                        employeeLiabilityRows: employeeRows,
                        employeeLiabilityTotal: approvedShares.employee,
                        hrCompanyPayPartyId: approvedShares.company > 0 ? hrCompanyId : '',
                        hrCompanyPayPartyName: approvedShares.company > 0 ? hrCompanyLabel : '',
                        paymentByMode: hrMode,
                        liableOn: hrMode,
                        companyPayPercent: approvedTotal > 0 ? String(Math.round((approvedShares.company / approvedTotal) * 100)) : '0',
                        employeePayPercent: approvedTotal > 0 ? String(Math.round((approvedShares.employee / approvedTotal) * 100)) : '0',
                    }
                    : { ...adminPaymentSnapshot(remark) };
                await saveWorkflow({
                    hrRemarks: form.hrRemarks,
                    approvedQuotationChoice,
                    ...amountPatch,
                }, {}, approvedTotal > 0 ? approvedTotal : undefined);
                const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                    action: 'approve',
                    serviceRecordId: serviceId,
                    comment: form.hrRemarks || 'HR approved',
                    serviceUpdates: {
                        remark: JSON.stringify({
                            ...remark,
                            hrRemarks: form.hrRemarks,
                            approvedQuotationChoice,
                            ...amountPatch,
                        }),
                        ...(approvedTotal > 0 ? { value: approvedTotal } : {}),
                    },
                });
                finish(data, String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty' ? 'Sent for scheduling' : 'Sent to Accounts');
                return;
            }
            const warrantyPay = String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty';
            const chosenMethod = warrantyPay ? '' : (form.paymentMethod || remark.paymentMethod || 'cash');
            const approvedTotal = accountsApprovedAmount;
            const companyPaidFull = companyPaysFullAmount(approvedTotal, form.companyShare);
            const shareRows = companyPaidFull
                ? clearEmployeePaidAmounts(accountsEmployeeRows)
                : accountsEmployeeRows;
            const balanced = companyPaidFull
                ? companyOnlyAllocation(approvedTotal, shareRows)
                : balanceAccountsShares(approvedTotal, form.companyShare, shareRows);
            const employeeRows = payableEmployeeRows(balanced.accountsEmployeeRows, employeeRowName);
            const employeeAmount = employeeRows.length
                ? sumAccountsEmployeeRows(employeeRows)
                : money(balanced.employeeShare);
            const approvedShares = resolveCostShares(
                approvedTotal,
                balanced.companyShare,
                employeeAmount,
                warrantyPay,
            );
            if (!warrantyPay && Math.abs(approvedShares.company + approvedShares.employee - approvedTotal) > 0.02) {
                toast({
                    variant: 'destructive',
                    title: 'Shares do not match the approved amount',
                    description: `Company share + employee share must equal AED ${moneyText(approvedTotal)}.`,
                });
                return;
            }
            const accountsShareProblem = !warrantyPay ? shareAllocationProblem(approvedShares.company, approvedShares.employee, balanced.accountsEmployeeRows) : '';
            if (accountsShareProblem) {
                toast({
                    variant: 'destructive',
                    title: accountsShareProblem.startsWith('Choose') ? 'Employee is required' : 'Share amount is required',
                    description: accountsShareProblem,
                });
                return;
            }
            await saveWorkflow({
                accountsRemarks: form.accountsRemarks,
                estimatedServiceCost: approvedTotal,
                estimatedCost: approvedTotal,
                hrReviewApprovedAmount: approvedTotal,
                companyShare: approvedShares.company,
                employeeShare: approvedShares.employee,
                companyPayAmount: approvedShares.company,
                employeePayAmount: approvedShares.employee,
                hrReviewCompanyPay: approvedShares.company,
                hrReviewEmployeePay: approvedShares.employee,
                employeeLiabilityRows: employeeRows,
                hrReviewEmployeeRows: employeeRows,
                employeeLiabilityTotal: approvedShares.employee,
                paymentByMode: approvedShares.employee > 0 && approvedShares.company > 0
                    ? 'split'
                    : approvedShares.employee > 0
                        ? 'person'
                        : 'company',
                ...(warrantyPay ? { amountMode: 'warranty' } : { amountMode: 'amount', paymentMethod: chosenMethod }),
            }, {}, approvedTotal);
            if (serviceType === 'Oil Service') {
                const { data } = await axiosInstance.put(
                    `/AssetItem/${vehicleId}/service/${serviceId}/oil-accounts-quote-approve`,
                    {
                        amountMode: warrantyPay ? 'warranty' : 'amount',
                        paymentMethod: chosenMethod || 'cash',
                        description: form.accountsRemarks || '',
                    },
                );
                finish(data, 'Sent for scheduling');
                return;
            }
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'approve',
                serviceRecordId: serviceId,
                comment: form.accountsRemarks || 'Accounts approved',
            });
            finish(data, 'Sent for scheduling');
        } catch (error) {
            fail(error, 'Could not approve');
        } finally {
            setBusy(false);
        }
    }

    function schedulePatch() {
        return {
            garageName: form.garageName,
            vendorName: form.garageName,
            zohoVendorId: form.zohoVendorId || '',
            garageContactPerson: form.contactPerson,
            garageContact: form.contactNumber,
            garageLocation: form.location,
            garageMapLink: form.mapLink || googleMapsHref('', form.location),
            serviceStartDate: form.startDate,
            serviceStartTime: form.startTime,
            serviceEndDate: form.endDate,
            serviceEndTime: form.endTime,
            scheduledServiceDate: form.startDate,
            serviceInstructions: form.instructions,
            scheduleDescription: form.instructions,
            scheduleChangeReason: form.scheduleChangeReason || '',
        };
    }

    function scheduleTimesOk() {
        if (!form.garageName || !form.contactPerson || !form.contactNumber || !form.location || !form.startDate || !form.startTime || !form.endDate || !form.endTime) {
            return 'Fill every required schedule field.';
        }
        if (scheduleSaved && !String(form.scheduleChangeReason || '').trim()) {
            return 'Enter the reason for the schedule change.';
        }
        const today = todayInputValue();
        if (form.startDate < today || form.endDate < today) {
            return 'Choose today or a future date.';
        }
        const start = new Date(`${form.startDate}T${form.startTime}`);
        const end = new Date(`${form.endDate}T${form.endTime}`);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
            return 'The expected end must be after the start.';
        }
        return '';
    }

    async function saveSchedule(create) {
        const problem = scheduleTimesOk();
        if (create && problem) {
            toast({ variant: 'destructive', title: 'Schedule is incomplete', description: problem });
            return;
        }
        setBusy(true);
        try {
            if (scheduleFile) {
                await saveWorkflow(schedulePatch(), { garageBillAttachment: scheduleFile });
            }
            if (!create) {
                const data = scheduleFile ? null : await saveWorkflow(schedulePatch());
                finish(data, 'Draft saved');
                return;
            }
            let data;
            if (serviceType === 'Oil Service') {
                const response = await axiosInstance.put(`/AssetItem/${vehicleId}/service/${serviceId}/oil-dates`, {
                    ...schedulePatch(),
                    remark: JSON.stringify(schedulePatch()),
                });
                data = response.data;
            } else if (serviceType === 'Car Wash') {
                const response = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                    action: 'create-schedule',
                    serviceRecordId: serviceId,
                    serviceUpdates: { remark: JSON.stringify({ ...remark, ...schedulePatch() }) },
                });
                data = response.data;
            } else {
                const path = GARAGE_PATH[serviceType];
                const response = await axiosInstance.put(`/AssetItem/${vehicleId}/service/${serviceId}/${path}`, {
                    serviceType,
                    date: form.startDate,
                    remark: JSON.stringify(schedulePatch()),
                });
                data = response.data;
            }
            const wasReschedule = scheduleSaved;
            setScheduleEditing(false);
            finish(data, wasReschedule ? 'Service rescheduled' : 'Service scheduled');
        } catch (error) {
            fail(error, 'Could not save the schedule');
        } finally {
            setBusy(false);
        }
    }

    function completionPatch() {
        const handed = driverOptions().find((row) => row.id === String(form.handedToId));
        return {
            actualCompletionDate: form.completionDate,
            returnDate: form.returnDate,
            handOverDate: form.handoverDate,
            handedOverToId: form.handedToId,
            handedOverToName: handed?.name || '',
            actualServiceCost: money(form.actualCost),
            totalServiceCharge: money(form.actualCost),
            garageBillAmount: money(form.actualCost),
            nextServiceDate: form.nextOilDate,
            nextChangeKm: form.nextOilKm,
            returnDescription: form.completionRemarks,
            completionRemarks: form.completionRemarks,
            serviceKmReading: form.serviceKmReading,
            currentKm: form.serviceKmReading,
        };
    }

    async function saveNextOilKm() {
        const nextKm = Number(form.nextOilKm);
        if (!Number.isFinite(nextKm) || nextKm < 0) {
            toast({ variant: 'destructive', title: 'Next oil change KM', description: 'Enter the next oil change kilometres.' });
            return;
        }
        setBusy(true);
        try {
            const { data } = await axiosInstance.put(`/AssetItem/${vehicleId}/service/${serviceId}/oil-next-km`, {
                nextChangeKm: nextKm,
            });
            finish(data, 'Next oil change KM saved');
        } catch (error) {
            fail(error, 'Could not save next oil change KM');
        } finally {
            setBusy(false);
        }
    }

    async function saveCompletionDraft() {
        setBusy(true);
        try {
            const data = await saveWorkflow(completionPatch(), {
                shopInvoice: invoiceFile,
                completionReport: reportFile,
            }, money(form.actualCost) || undefined);
            finish(data, 'Draft saved');
        } catch (error) {
            fail(error, 'Could not save the draft');
        } finally {
            setBusy(false);
        }
    }

    async function completeService() {
        const warrantyComplete = String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty';
        if (!form.completionDate || !form.returnDate || !form.handoverDate || !form.handedToId || (!warrantyComplete && !form.actualCost)) {
            toast({
                variant: 'destructive',
                title: 'Complete the service details',
                description: warrantyComplete
                    ? 'Dates and handover employee are required.'
                    : 'Dates, handover employee, and actual cost are required.',
            });
            return;
        }
        if (serviceType === 'Oil Service' && (!form.nextOilDate || !form.nextOilKm)) {
            toast({ variant: 'destructive', title: 'Next oil service is required', description: 'Enter the next oil change date and kilometres.' });
            return;
        }
        const kmError = serviceKmReadingError(form.serviceKmReading, asset, service);
        if (kmError) {
            toast({ variant: 'destructive', title: 'KM reading during service', description: kmError });
            return;
        }
        if (!warrantyComplete && !invoiceFile && !service?.shopInvoice && !remark.shopInvoiceUrl && !remark.garageInvoiceUrl) {
            toast({ variant: 'destructive', title: 'Garage invoice is required', description: 'Upload the garage invoice before completing the service.' });
            return;
        }
        const patch = completionPatch();
        setBusy(true);
        try {
            if (serviceType === 'Oil Service') {
                const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service/${serviceId}/oil-details/submit`, {
                    serviceUpdates: {
                        remark: JSON.stringify({ ...remark, ...patch }),
                        value: money(form.actualCost),
                        ...(invoiceFile ? { shopInvoice: invoiceFile } : {}),
                        ...(reportFile ? { invoice: reportFile } : {}),
                    },
                });
                finish(data, 'Service completed');
                return;
            }
            if (serviceType === 'Car Wash') {
                await saveWorkflow(patch, {
                    shopInvoice: invoiceFile,
                    completionReport: reportFile,
                }, money(form.actualCost));
                const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                    action: 'approve',
                    serviceRecordId: serviceId,
                    completeService: true,
                    comment: form.completionRemarks || 'Service completed',
                });
                finish(data, 'Service completed');
                return;
            }
            const path = COMPLETE_PATH[serviceType];
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service/${serviceId}/${path}`, {
                serviceType,
                value: money(form.actualCost),
                remark: JSON.stringify(patch),
                ...(invoiceFile ? { shopInvoice: invoiceFile } : {}),
                ...(reportFile ? { completionReport: reportFile } : {}),
            });
            finish(data, 'Service completed');
        } catch (error) {
            fail(error, 'Could not complete the service');
        } finally {
            setBusy(false);
        }
    }

    function paymentPatch() {
        const company = money(form.companyLiability);
        const employee = money(form.employeeLiability);
        const third = money(form.thirdParty);
        const driven = driverOptions().find((row) => row.id === String(remark.vehicleDrivenById || form.drivenById));
        const lines = [];
        if (company > 0) {
            lines.push({
                partyType: 'company',
                partyName: remark.hrCompanyPayPartyName || companyName(form.hrCompanyId || form.companyId) || remark.companyName || 'Company',
                payAccountId: form.payAccountId,
                payAccountName: form.payAccountName,
                amount: company,
                description: 'Company liability',
            });
        }
        if (employee > 0) {
            const payableRows = paymentRows(form).filter((row) => money(row.paidAmount) > 0);
            const rowsMatchTotal = payableRows.length
                && Math.abs(sumAccountsEmployeeRows(payableRows) - employee) < 0.02;
            if (rowsMatchTotal) {
                payableRows.forEach((row) => {
                    lines.push({
                        partyType: 'employee',
                        employeeId: String(row.employeeId || remark.vehicleDrivenById || form.drivenById || remark.carDrivenByEmployeeId || '').trim(),
                        partyName: employeeRowName(row) || remark.vehicleDrivenByName || driven?.name || 'Employee',
                        payAccountId: form.payAccountId,
                        amount: money(row.paidAmount),
                        description: 'Employee liability',
                    });
                });
            } else {
                lines.push({
                    partyType: 'employee',
                    employeeId: String(
                        payableRows.find((row) => String(row.employeeId || '').trim())?.employeeId
                        || remark.vehicleDrivenById
                        || form.drivenById
                        || remark.carDrivenByEmployeeId
                        || '',
                    ).trim(),
                    partyName: employeeRowName(payableRows[0]) || remark.vehicleDrivenByName || driven?.name || 'Employee',
                    payAccountId: form.payAccountId,
                    amount: employee,
                    description: 'Employee liability',
                });
            }
        }
        if (third > 0) {
            lines.push({
                partyType: 'third-party',
                partyName: 'Third party',
                payAccountId: form.payAccountId,
                amount: third,
                description: 'Third-party contribution',
            });
        }
        return {
            vendorName: form.vendorName,
            garageName: form.vendorName || remark.garageName,
            companyPayPartyId: form.hrCompanyId || form.companyId || remark.hrCompanyPayPartyId || remark.companyPayPartyId,
            companyName: remark.hrCompanyPayPartyName || companyName(form.hrCompanyId || form.companyId) || remark.companyName,
            billNumber: form.billNumber,
            billDate: form.billDate,
            payAccountId: form.payAccountId,
            payAccountName: form.payAccountName,
            garagePayAccountId: form.payAccountId,
            garagePayAccountName: form.payAccountName,
            invoiceAmount: money(form.invoiceAmount),
            garageBillAmount: money(form.invoiceAmount),
            billingTotalAmount: money(form.invoiceAmount),
            paymentStatus: form.paymentStatus || 'Pending',
            paymentReference: form.paymentReference,
            finalCompanyLiability: company,
            finalEmployeeLiability: employee,
            finalThirdParty: third,
            accountsPaymentRemarks: form.paymentRemarks,
            billingPayables: lines,
            expenseAccountId: form.expenseAccountId,
            expenseAccountName: form.expenseAccountName,
            paidThroughAccountId: form.paidThroughAccountId,
            paidThroughAccountName: form.paidThroughAccountName,
            employeeLiabilityRows:
                employee > 0
                    ? (() => {
                        const savedRows = paymentRows(form).map((row) => ({
                            employeeId: row.employeeId,
                            employeeName: employeeRowName(row),
                            paidAmount: money(row.paidAmount),
                        }));
                        if (savedRows.length && Math.abs(sumAccountsEmployeeRows(savedRows) - employee) < 0.02) {
                            return savedRows;
                        }
                        const fallbackRow = paymentRows(form).find((row) => String(row?.employeeId || '').trim()) || {};
                        return [{
                            employeeId: fallbackRow.employeeId || remark.vehicleDrivenById || form.drivenById || remark.carDrivenByEmployeeId,
                            employeeName: employeeRowName(fallbackRow) || remark.vehicleDrivenByName || driven?.name || '',
                            paidAmount: employee,
                        }];
                    })()
                    : [],
            paymentByMode: employee > 0 && company > 0 ? 'split' : employee > 0 ? 'person' : 'company',
        };
    }

    function paymentReady() {
        const company = money(form.companyLiability);
        const employee = money(form.employeeLiability);
        const third = money(form.thirdParty);
        const invoice = money(form.invoiceAmount);
        if (!(invoice > 0)) return 'Enter the invoice amount.';
        if (Math.abs(company + employee + third - invoice) > 0.02) {
            return 'Company, employee, and third-party amounts must equal the invoice amount.';
        }
        if (employee > approvedEmployee + 0.009 && !remark.employeeLiabilityIncreaseApprovedAt) {
            return 'Employee liability is above the approved share. Additional financial approval is required before this can be finalized.';
        }
        if (serviceType === 'Car Wash') {
            if (!form.expenseAccountId || !form.paidThroughAccountId) return 'Choose the expense account and the paid-through account.';
            if (form.expenseAccountId === form.paidThroughAccountId) return 'The expense account and paid-through account must be different.';
        } else if (!form.vendorName || !form.companyId || !form.billNumber || !form.billDate || !form.payAccountId) {
            return 'Vendor, company, bill number, bill date, and chart of accounts are required.';
        }
        const employeePayForFine = Math.max(employee, sumAccountsEmployeeRows(form.paymentEmployeeRows));
        if (employeePayNeedsVehicleDamageFine(serviceType, employeePayForFine) && !vehicleDamageFineCreated(remark)) {
            return 'Add the Vehicle Damage Fine before finalizing this service.';
        }
        return '';
    }

    async function finalizePayment() {
        const problem = paymentReady();
        if (problem) {
            toast({ variant: 'destructive', title: 'Payment is incomplete', description: problem });
            return;
        }
        setBusy(true);
        try {
            await saveWorkflow(paymentPatch(), {}, money(form.invoiceAmount));
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'approve',
                serviceRecordId: serviceId,
                comment: form.paymentRemarks || 'Accounts finalized the service',
            });
            finish(data, 'Service closed');
        } catch (error) {
            fail(error, 'Could not close the service');
        } finally {
            setBusy(false);
        }
    }

    async function savePaymentDraft() {
        setBusy(true);
        try {
            const data = await saveWorkflow(paymentPatch(), {}, money(form.invoiceAmount) || undefined);
            finish(data, 'Draft saved');
        } catch (error) {
            fail(error, 'Could not save the draft');
        } finally {
            setBusy(false);
        }
    }

    async function linkFine() {
        if (money(form.employeeLiability) <= 0 && approvedEmployee <= 0) {
            toast({ title: 'No employee fine', description: 'This service has no employee share to send into the fine workflow.' });
            return;
        }
        setBusy(true);
        try {
            await saveWorkflow(paymentPatch(), {}, money(form.invoiceAmount) || undefined);
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service/${serviceId}/vehicle-damage-fine`);
            const ids = Array.isArray(data?.fineIds) ? data.fineIds.filter(Boolean) : [];
            if (!ids.length) {
                toast({
                    variant: 'destructive',
                    title: 'Fine was not created',
                    description: data?.message || 'The Vehicle Damage Fine must be created before this service can be closed.',
                });
            } else {
                toast({
                    title: 'Fine submitted',
                    description: data?.message || `Linked fine ${ids.join(', ')}`,
                });
            }
            if (typeof onUpdated === 'function') onUpdated(data?.asset);
        } catch (error) {
            fail(error, 'Could not submit the fine');
        } finally {
            setBusy(false);
        }
    }

    async function confirmReason() {
        if (rejectOpen === 'cancel' && !canAdminReview) return;
        const text = String(reason || '').trim();
        if (!text) {
            toast({ variant: 'destructive', title: 'A reason is required', description: 'Write the reason before continuing.' });
            return;
        }
        setBusy(true);
        try {
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'reject',
                serviceRecordId: serviceId,
                comment: text,
                rejectFrom: rejectOpen === 'cancel' ? 'admin' : rejectOpen,
            });
            setCancelOpen(false);
            setRejectOpen(null);
            setReason('');
            finish(data, rejectOpen === 'cancel' ? 'Service cancelled' : 'Sent back for correction');
        } catch (error) {
            fail(error, 'Could not update the service');
        } finally {
            setBusy(false);
        }
    }

    async function approveFromInitiate() {
        setBusy(true);
        try {
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'approve',
                serviceRecordId: serviceId,
                comment: form.adminRemarks || 'Approved',
            });
            finish(data, 'Sent to HR');
        } catch (error) {
            fail(error, 'Could not approve');
        } finally {
            setBusy(false);
        }
    }

    const tireSections = serviceType === 'Tire Change' || Boolean(afterInitiate);
    const stepTitle = (index) => STEPS[index].title;
    const warrantyEnabled = serviceType === 'Oil Service' && vehicleHasActiveWarranty(asset);
    const adminEditable = canAdminReview && !resolved.cancelled && !resolved.closed && resolved.step === 2;
    const withHr = canAdmin && !resolved.cancelled && !resolved.closed && resolved.step === 3;
    const paymentType = warrantyEnabled && form.amountMode === 'warranty' ? 'warranty' : 'amount';
    const quoteSlots = [
        { key: 'q1', label: 'Quotation 1', url: service?.attachment, name: quotes.q1?.name || remark.attachmentName || remark.quotation1Name },
        { key: 'q2', label: 'Quotation 2', url: service?.quotation2, name: quotes.q2?.name || remark.quotation2Name },
        { key: 'q3', label: 'Quotation 3', url: service?.quotation3, name: quotes.q3?.name || remark.quotation3Name },
    ];
    const fieldClass = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-normal text-slate-800 outline-none disabled:bg-slate-50';
    const editable = (step, permission) => !resolved.cancelled && !resolved.closed && resolved.step === step && permission;
    const canEditNextOilKm = serviceType === 'Oil Service' && canAdmin && !resolved.cancelled;
    const cardState = (step) => {
        if (resolved.closed) return 'done';
        if (resolved.cancelled) return step === 2 ? 'current' : step < 2 ? 'done' : 'future';
        if (step === 1) return 'done';
        if (resolved.step <= 2) return step === 2 ? 'current' : 'future';
        if (step < resolved.step) return 'done';
        if (step === resolved.step) return 'current';
        return 'future';
    };

    const calendar = calendarParts(form.startDate);
    const today = todayInputValue();
    const endDateMin = form.startDate && form.startDate > today ? form.startDate : today;
    const scheduleSaved = vehicleServiceScheduleSaved(remark);
    const canEditSchedule = canAdmin && !resolved.cancelled && !resolved.closed && resolved.step <= 6;
    const schedulePreview = cardState(5) === 'future';
    const showScheduleForm = schedulePreview || (canEditSchedule && !scheduleSaved) || scheduleEditing;
    const scheduleDocumentUrl = remark.garageAttachmentUrl || remark.garageBillAttachmentUrl || '';
    const scheduleDocumentName = remark.garageAttachmentName || 'Service document';
    const invoiceUrl = service?.shopInvoice || remark.garageInvoiceUrl || remark.shopInvoiceUrl || '';
    const invoiceName = remark.garageInvoiceName || remark.shopInvoiceName || 'Garage invoice';
    const reportUrl = service?.serviceCompletionReport || remark.garageReportUrl || '';
    const reportName = remark.garageReportName || 'Garage report';
    const initiateSummary = (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Info label="Service number" value={serviceNo} />
            <Info label="Vehicle" value={vehicleName} />
            <Info label="Vehicle number" value={plate} />
            <Info label="Service type" value={serviceType} />
            {tireSections ? null : <Info label="Oil type" value={remark.oilServiceTypeText} />}
            {tireSections ? null : (
                <Info label="Current KM" value={service?.currentKm != null && service.currentKm !== '' ? `${Number(service.currentKm).toLocaleString()} km` : ''} />
            )}
            <Info label="Payment type" value={remark.amountMode} />
            <Info label="Payment method" value={remark.paymentMethod} />
            <Info label="Amount" value={service?.value != null && service.value !== '' ? `AED ${moneyText(service.value)}` : ''} />
            <Info label="Problem" value={remark.problemDescription || remark.serviceIssue || service?.description} />
            <SupportingFileLinks files={remark.supportingFiles} />
            <Info label="Vehicle driven by" value={remark.vehicleDrivenByName} />
            <Info label="Estimated cost" value={remark.estimatedServiceCost || remark.estimatedCost ? `AED ${moneyText(remark.estimatedServiceCost || remark.estimatedCost)}` : ''} />
            <Info label="Cost responsibility" value={remark.costResponsibility} />
            <Info label="Company share" value={remark.companyShare != null && remark.companyShare !== '' ? `AED ${moneyText(remark.companyShare)}` : ''} />
            <Info label="Employee share" value={remark.employeeShare != null && remark.employeeShare !== '' ? `AED ${moneyText(remark.employeeShare)}` : ''} />
            <Info label="Admin remarks" value={remark.adminReviewRemarks} />
        </div>
    );

    const drivenByField = (
        <label className="block">
            <QuietLabel required>Vehicle Driven By</QuietLabel>
            <SearchableSelect
                disabled={!adminEditable}
                value={form.drivenById || ''}
                onChange={(nextId) => set('drivenById', nextId)}
                placeholder="Select employee with driving license"
                options={driverOptions().map((row) => ({ value: row.id, label: row.name }))}
            />
        </label>
    );
    const paymentMethodField = (
        <div>
            <QuietLabel required>Payment Method</QuietLabel>
            <div className="grid grid-cols-3 gap-2">
                {OIL_PAYMENT_METHOD_OPTIONS.map((option) => (
                    <ChoiceButton
                        key={option.id}
                        selected={form.paymentMethod === option.id && paymentType !== 'warranty'}
                        disabled={!adminEditable || paymentType === 'warranty'}
                        onClick={() => set('paymentMethod', option.id)}
                    >
                        {option.label}
                    </ChoiceButton>
                ))}
            </div>
        </div>
    );
    const companyField = (
        <label className="mt-4 block">
            <QuietLabel required>Company</QuietLabel>
            <SearchableSelect
                disabled={!adminEditable}
                value={form.companyId || ''}
                onChange={(nextId) => set('companyId', nextId)}
                placeholder="Select company"
                options={companies.map((row) => ({
                    value: String(row._id || row.id || ''),
                    label: row.nickName || row.companyName || row.name,
                }))}
            />
        </label>
    );
    const descriptionField = (
        <label className="mt-4 block">
            <QuietLabel required>Problem Description</QuietLabel>
            <GrowingText
                value={form.problem || ''}
                disabled={!adminEditable}
                placeholder="Describe the problem"
                onChange={(event) => set('problem', event.target.value)}
            />
        </label>
    );
    const quotationsBlock = (
        <div className="mt-4">
            <QuietLabel>Service Quotations (Optional)</QuietLabel>
            <p className="mb-2 text-xs font-normal text-slate-500">PDF only, max 5 MB</p>
            <div className="grid gap-3 sm:grid-cols-3">
                {quoteSlots.map((slot) => {
                    const amountKey = slot.key === 'q1' ? 'quotation1Amount' : slot.key === 'q2' ? 'quotation2Amount' : 'quotation3Amount';
                    return (
                        <div key={slot.key}>
                            <label className="flex min-h-[84px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-3 py-3 text-center">
                                <Upload size={18} className="text-slate-300" />
                                <span className="mt-2 text-sm font-normal text-slate-700">{slot.label}</span>
                                <span className="mt-0.5 max-w-full truncate text-xs font-normal text-slate-400">{slot.name || 'Upload PDF'}</span>
                                <input
                                    type="file"
                                    accept={ERP_PDF_ACCEPT}
                                    className="hidden"
                                    disabled={!adminEditable}
                                    onChange={async (event) => {
                                        const file = event.target.files?.[0];
                                        event.target.value = '';
                                        if (!file || !adminEditable) return;
                                        const check = validateErpPdfFile(file);
                                        if (!check.ok) {
                                            toast({
                                                variant: 'destructive',
                                                title: 'Invalid quotation',
                                                description: check.message,
                                            });
                                            return;
                                        }
                                        const read = await readFile(file);
                                        setQuotes((current) => ({ ...current, [slot.key]: read }));
                                    }}
                                />
                            </label>
                            <label className="mt-2 block">
                                <QuietLabel>Amount (AED)</QuietLabel>
                                <input
                                    className={fieldClass}
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    disabled={!adminEditable}
                                    value={form[amountKey] ?? ''}
                                    onChange={(event) => set(amountKey, event.target.value)}
                                    placeholder="0.00"
                                />
                            </label>
                        </div>
                    );
                })}
            </div>
        </div>
    );

    return (
        <div className="flex w-full flex-col gap-3">
            <CardShell step={1} title={stepTitle(0)} state={cardState(1)} open={openStep === 1} onToggle={() => setOpenStep(openStep === 1 ? 0 : 1)}>
                <InitiatedRequestView
                    asset={asset}
                    service={service}
                    remark={remark}
                    serviceType={serviceType}
                    requester={requester}
                />
            </CardShell>

            {reviewForm ? (
                <CardShell
                    step={2}
                    title={stepTitle(1)}
                    state={cardState(2)}
                    open={openStep === 2}
                    onToggle={() => setOpenStep(openStep === 2 ? 0 : 2)}
                >
                    {reviewForm}
                </CardShell>
            ) : null}

            {afterInitiate || reviewForm ? null : <>
            <CardShell step={2} title={stepTitle(1)} state={cardState(2)} open={openStep === 2} onToggle={() => setOpenStep(openStep === 2 ? 0 : 2)}>
                {remark.awaitingResend && remark.workflowReturnNote ? (
                    <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-normal text-red-800">
                        Rejected by {remark.workflowRejectedBy || 'the previous officer'} on {formatWhen(remark.workflowRejectedAt)}. {remark.workflowReturnNote}
                    </p>
                ) : null}
                {serviceType === 'Tire Change' ? (
                    <>
                        <div className="grid gap-3 sm:grid-cols-2">
                            {drivenByField}
                            {paymentMethodField}
                        </div>
                        {quotationsBlock}
                        {companyField}
                        {descriptionField}
                    </>
                ) : (
                    <>
                        <div className="grid gap-3 sm:grid-cols-2">
                            {drivenByField}
                            {serviceType === 'Oil Service' ? (
                                <label className="block">
                                    <QuietLabel required>Oil Type</QuietLabel>
                                    <SearchableSelect
                                        disabled={!adminEditable}
                                        value={form.oilType || ''}
                                        onChange={(nextType) => set('oilType', nextType)}
                                        placeholder="Select oil type"
                                        options={(form.oilType && !oilTypes.includes(form.oilType) ? [form.oilType, ...oilTypes] : oilTypes).map((type) => ({ value: type, label: type }))}
                                    />
                                </label>
                            ) : null}
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            {serviceType === 'Oil Service' ? (
                                <div>
                                    <QuietLabel required>Payment Type</QuietLabel>
                                    <div className="grid grid-cols-2 gap-2">
                                        <ChoiceButton selected={paymentType === 'amount'} disabled={!adminEditable} onClick={() => set('amountMode', 'amount')}>Cash</ChoiceButton>
                                        <ChoiceButton
                                            selected={paymentType === 'warranty'}
                                            disabled={!adminEditable || !warrantyEnabled}
                                            onClick={() => warrantyEnabled && set('amountMode', 'warranty')}
                                        >
                                            Warranty
                                        </ChoiceButton>
                                    </div>
                                </div>
                            ) : null}
                            <div className={serviceType === 'Oil Service' ? '' : 'sm:col-span-2'}>
                                {paymentMethodField}
                            </div>
                        </div>
                        {companyField}
                        {descriptionField}
                        {quotationsBlock}
                    </>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
                    {adminEditable ? (
                        <>
                            <button type="button" className="text-sm font-normal text-red-500" disabled={busy} onClick={() => { setReason(''); setRejectOpen('cancel'); setCancelOpen(true); }}>Cancel Service</button>
                            <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700" disabled={busy} onClick={() => saveAdmin(false)}>Save Draft</button>
                            <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-normal text-white disabled:opacity-60" disabled={busy} onClick={() => saveAdmin(true)}>{adminForwardButtonLabel(remark)}</button>
                        </>
                    ) : withHr ? (
                        <>
                            <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700" disabled={busy} onClick={recallFromHr}>Recall</button>
                            <button type="button" className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-normal text-slate-500" disabled>HR Submitted</button>
                        </>
                    ) : resolved.step > 2 ? (
                        <button type="button" className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-normal text-slate-500" disabled>{resolved.step >= 4 ? 'Accounts Submitted' : 'HR Submitted'}</button>
                    ) : (
                        <p className="text-sm font-normal text-slate-500">Waiting for the Vehicle Admin Officer.</p>
                    )}
                </div>
            </CardShell>
            </>}

            {skipApproval ? null : <>
            <CardShell step={3} title={stepTitle(2)} state={cardState(3)} open={openStep === 3} onToggle={() => setOpenStep(openStep === 3 ? 0 : 3)}>
                <HrServiceApprovalPanel
                    quotes={quotesView}
                    selectedKey={selectedHrQuoteKey}
                    selectedAmount={hrSelectedAmount}
                    companyShare={form.companyShare}
                    employeeShare={form.employeeShare}
                    employeeRows={accountsEmployeeRows}
                    employees={employees}
                    employeeName={employeeRowName}
                    companyName={companyName(form.hrCompanyId) || remark.hrCompanyPayPartyName || remark.companyPayPartyName || remark.companyName || ''}
                    companyId={form.hrCompanyId || ''}
                    companies={companies}
                    companyActive={form.hrCompanyActive !== false && (form.hrCompanyActive || money(form.companyShare) > 0)}
                    employeeActive={form.hrEmployeeActive === true || money(form.employeeShare) > 0}
                    warranty={String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty'}
                    remarks={form.hrRemarks || ''}
                    editable={editable(3, canHr)}
                    busy={busy}
                    onSelectQuote={selectHrQuotation}
                    onCompanyShare={setHrCompanyShare}
                    onCompanyChange={(nextId) => set('hrCompanyId', nextId)}
                    onEmployeeShare={(value) => setHrEmployeeAmount(0, value, true)}
                    onEmployeeAmount={setHrEmployeeAmount}
                    onEmployeeAmountBlur={(index, value) => setHrEmployeeAmount(index, value, true)}
                    onEmployeeChange={setAccountsEmployee}
                    onAddCompany={addHrCompany}
                    onRemoveCompany={removeHrCompany}
                    onAddEmployee={addHrEmployee}
                    onRemoveEmployee={removeHrEmployee}
                    onRemarks={(value) => set('hrRemarks', value)}
                    onReject={() => { setReason(''); setCancelOpen(false); setRejectOpen('hr'); }}
                    onApprove={() => approveRole('hr')}
                />
            </CardShell>

            {warrantyPayment || String(form.amountMode || '').toLowerCase() === 'warranty' ? null : <CardShell
                step={4}
                title={stepTitle(3)}
                state={cardState(4)}
                open={openStep === 4}
                onToggle={() => setOpenStep(openStep === 4 ? 0 : 4)}
                icon={<FileText size={18} />}
                subtitle="Financial Review & Approval"
                headerNote={accountsApprovedAmount > 0 ? aedPlain(accountsApprovedAmount) : ''}
                badge={cardState(4) === 'current' ? 'Pending Approval' : ''}
            >
                {serviceType === 'Car Wash' ? (
                    <AccountsApprovalPanel
                        amount={accountsApprovedAmount}
                        companyShare={form.companyShare}
                        employeeShare={form.employeeShare}
                        employeeRows={accountsEmployeeRows}
                        employees={employees}
                        employeeName={employeeRowName}
                        onCompanyShare={setAccountsCompanyShare}
                        onEmployeeShare={setAccountsEmployeeShare}
                        onEmployeeAmount={setAccountsEmployeeAmount}
                        onEmployeeAmountBlur={(index, value) => setAccountsEmployeeAmount(index, value, true)}
                        onEmployeeChange={setAccountsEmployee}
                        onAddEmployee={addAccountsEmployee}
                        onRemoveEmployee={removeAccountsEmployee}
                        companyName={remark.hrCompanyPayPartyName || remark.companyPayPartyName || remark.companyName || companyName(form.hrCompanyId || form.companyId)}
                        paymentMethod={form.paymentMethod || ''}
                        warranty={String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty'}
                        editable={editable(4, canAccounts)}
                        quotes={quotesView}
                        chosenKey={remark.approvedQuotationChoice || form.approvedQuotationChoice}
                        remarks={form.accountsRemarks || ''}
                        hrRemarks={remark.hrRemarks || ''}
                        busy={busy}
                        onMethod={(value) => set('paymentMethod', value)}
                        onRemarks={(value) => set('accountsRemarks', value)}
                        onReject={() => { setReason(''); setCancelOpen(false); setRejectOpen('accounts'); }}
                        onApprove={() => approveRole('accounts')}
                    />
                ) : (
                    <AccountsApprovalSummaryPanel
                        amount={accountsApprovedAmount}
                        companyShare={form.companyShare}
                        employeeShare={form.employeeShare}
                        employeeRows={accountsEmployeeRows}
                        employeeName={employeeRowName}
                        companyName={remark.hrCompanyPayPartyName || remark.companyPayPartyName || remark.companyName || companyName(form.hrCompanyId || form.companyId)}
                        paymentMethod={form.paymentMethod || ''}
                        warranty={String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty'}
                        editable={editable(4, canAccounts)}
                        quotes={quotesView}
                        chosenKey={remark.approvedQuotationChoice || form.approvedQuotationChoice}
                        remarks={form.accountsRemarks || ''}
                        busy={busy}
                        onMethod={(value) => set('paymentMethod', value)}
                        onRemarks={(value) => set('accountsRemarks', value)}
                        onReject={() => { setReason(''); setCancelOpen(false); setRejectOpen('accounts'); }}
                        onApprove={() => approveRole('accounts')}
                    />
                )}
            </CardShell>}
            </>}

            <CardShell step={5} title={stepTitle(4)} state={cardState(5)} open={openStep === 5} onToggle={() => setOpenStep(openStep === 5 ? 0 : 5)} subtitle={remark.garageSubmittedByName ? `Scheduled by ${remark.garageSubmittedByName}` : ''}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-3 text-sm text-emerald-700">
                        {resolved.step > 3 ? <span>✓ HR Approved</span> : null}
                        {!warrantyPayment && resolved.step > 4 ? <span>✓ Accounts Approved</span> : null}
                    </div>
                    {canEditSchedule && scheduleSaved && !scheduleEditing ? (
                        <button
                            type="button"
                            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-800"
                            onClick={() => {
                                set('scheduleChangeReason', '');
                                setScheduleEditing(true);
                            }}
                        >
                            Reschedule
                        </button>
                    ) : null}
                </div>
                {showScheduleForm ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="block text-sm">
                            <span className="mb-1 block font-medium text-slate-700">Garage name *</span>
                            {warrantyPayment ? (
                                <TextInput
                                    value={form.garageName || ''}
                                    disabled={schedulePreview || !canEditSchedule}
                                    onChange={(event) => {
                                        set('garageName', event.target.value);
                                        set('vendorName', event.target.value);
                                        set('zohoVendorId', '');
                                    }}
                                    placeholder="Enter garage name"
                                />
                            ) : (
                                <ZohoVendorSelect
                                    value={form.garageName || ''}
                                    onChange={applyGarageVendor}
                                    disabled={schedulePreview || !canEditSchedule}
                                    placeholder="Select vendor"
                                />
                            )}
                        </div>
                        <Field label="Garage contact person *"><TextInput value={form.contactPerson || ''} onChange={(event) => set('contactPerson', event.target.value)} /></Field>
                        <Field label="Garage contact number *"><TextInput value={form.contactNumber || ''} onChange={(event) => set('contactNumber', event.target.value)} /></Field>
                        <div className="text-sm">
                            <span className="mb-1 block font-medium text-slate-700">Garage location / map link *</span>
                            <GarageLocationField
                                location={form.location || ''}
                                mapLink={form.mapLink || ''}
                                onChange={({ location, mapLink }) => setForm((prev) => ({ ...prev, location, mapLink }))}
                            />
                        </div>
                        <Field label="Service start date *"><CompleteDateInput min={today} disabled={schedulePreview || !canEditSchedule} value={form.startDate || ''} onChange={(value) => set('startDate', value)} /></Field>
                        <Field label="Service start time *"><TextInput type="time" value={form.startTime || ''} onChange={(event) => set('startTime', event.target.value)} /></Field>
                        <Field label="Expected end date *"><CompleteDateInput min={endDateMin} disabled={schedulePreview || !canEditSchedule} value={form.endDate || ''} onChange={(value) => set('endDate', value)} /></Field>
                        <Field label="Expected end time *"><TextInput type="time" value={form.endTime || ''} onChange={(event) => set('endTime', event.target.value)} /></Field>
                        {scheduleSaved ? (
                            <div className="sm:col-span-2">
                                <Field label="Reason for schedule change *">
                                    <textarea className={`${inputClass} min-h-20`} value={form.scheduleChangeReason || ''} onChange={(event) => set('scheduleChangeReason', event.target.value)} placeholder="Enter why the schedule changed" />
                                </Field>
                            </div>
                        ) : null}
                        <div className="sm:col-span-2">
                            <Field label="Service instructions">
                                <textarea className={`${inputClass} min-h-20`} value={form.instructions || ''} onChange={(event) => set('instructions', event.target.value)} />
                            </Field>
                            <label className="mt-1 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center hover:border-slate-400">
                                <CloudUpload size={22} className="text-slate-400" strokeWidth={1.75} />
                                <span className="mt-3 text-sm font-semibold text-slate-900">Service Documents & Attachments</span>
                                <span className="mt-1 text-sm font-normal text-slate-500">Upload quotation, authorization letter or supporting documents</span>
                                <input
                                    className="sr-only"
                                    type="file"
                                    accept="application/pdf,image/*"
                                    onChange={async (event) => {
                                        const file = event.target.files?.[0];
                                        if (file) setScheduleFile(await readFile(file));
                                    }}
                                />
                            </label>
                            {scheduleFile ? <FileView name={scheduleFile.name} url={scheduleFile.data} /> : null}
                            {scheduleDocumentUrl ? <FileView name={scheduleDocumentName} url={scheduleDocumentUrl} /> : null}
                        </div>
                        <div className="sm:col-span-2 flex justify-end gap-2">
                            {scheduleSaved ? (
                                <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold" disabled={busy} onClick={() => { setScheduleEditing(false); setScheduleFile(null); }}>Cancel</button>
                            ) : (
                                <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold" disabled={busy} onClick={() => saveSchedule(false)}>Save Draft</button>
                            )}
                            <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white" disabled={busy} onClick={() => saveSchedule(true)}>{scheduleSaved ? 'Update schedule' : 'Create Service Schedule'}</button>
                        </div>
                    </div>
                ) : (
                    <div className="flex gap-4">
                        {calendar ? (
                            <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                                <span className="text-[10px] font-bold">{calendar.month}</span>
                                <span className="text-xl font-bold leading-none">{calendar.day}</span>
                                <span className="text-[10px]">{calendar.year}</span>
                            </div>
                        ) : null}
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900">{serviceType} – {vehicleName}</p>
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                {scheduleEditing ? (
                                    <>
                                        <Field label="Service date *"><CompleteDateInput min={today} value={form.startDate || ''} onChange={(value) => set('startDate', value)} /></Field>
                                        <Field label="Service time *"><TextInput type="time" value={form.startTime || ''} onChange={(event) => set('startTime', event.target.value)} /></Field>
                                        <Field label="Complete service date *"><CompleteDateInput min={endDateMin} value={form.endDate || ''} onChange={(value) => set('endDate', value)} /></Field>
                                        <Field label="Complete service time *"><TextInput type="time" value={form.endTime || ''} onChange={(event) => set('endTime', event.target.value)} /></Field>
                                    </>
                                ) : (
                                    <>
                                        <Info label="Start" value={[dayLabel(form.startDate), form.startTime].filter(Boolean).join(' · ')} />
                                        <Info label="Expected end" value={[dayLabel(form.endDate), form.endTime].filter(Boolean).join(' · ')} />
                                    </>
                                )}
                                <Info label="Garage" value={form.garageName} />
                                <Info label="Contact" value={[form.contactPerson, form.contactNumber].filter(Boolean).join(' · ')} />
                                <Info label="Assigned employee" value={asset?.assignedTo ? personName(asset.assignedTo) : 'Vehicle assignee'} />
                                <div>
                                    <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Location</p>
                                    {form.location ? (
                                        <a className="text-sm font-semibold text-teal-700 underline" href={googleMapsHref(form.mapLink, form.location)} target="_blank" rel="noreferrer">
                                            {placeLabel(form.location)}
                                        </a>
                                    ) : (
                                        <p className="text-sm font-semibold text-slate-800">—</p>
                                    )}
                                </div>
                                {form.instructions ? <div className="sm:col-span-2"><Info label="Instructions" value={form.instructions} /></div> : null}
                            </div>
                            {scheduleDocumentUrl ? (
                                <div className="mt-3">
                                    <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Service document</p>
                                    <FileView name={scheduleDocumentName} url={scheduleDocumentUrl} />
                                </div>
                            ) : null}
                            {remark.whatsAppScheduleNotifiedAt ? <p className="mt-3 text-sm text-emerald-700">WhatsApp sent to the assigned employee</p> : null}
                            {scheduleEditing ? (
                                <div className="mt-4 flex justify-end gap-2">
                                    <button
                                        type="button"
                                        className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800"
                                        disabled={busy}
                                        onClick={() => {
                                            setForm((prev) => ({
                                                ...prev,
                                                startDate: String(remark.serviceStartDate || remark.scheduledServiceDate || '').slice(0, 10),
                                                startTime: remark.serviceStartTime || '',
                                                endDate: String(remark.serviceEndDate || '').slice(0, 10),
                                                endTime: remark.serviceEndTime || '',
                                            }));
                                            setScheduleEditing(false);
                                        }}
                                    >
                                        Cancel
                                    </button>
                                    <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={busy} onClick={() => saveSchedule(true)}>Save</button>
                                </div>
                            ) : null}
                        </div>
                    </div>
                )}
            </CardShell>

            {externalComplete ? completeSlot : <CardShell
                step={6}
                title={stepTitle(5)}
                state={cardState(6)}
                open={openStep === 6}
                onToggle={() => setOpenStep(openStep === 6 ? 0 : 6)}
                icon={<ClipboardCheck size={18} strokeWidth={2.25} />}
                iconClass="bg-emerald-50 text-emerald-600"
                hideNumber
            >
                <p className="mb-4 text-sm font-normal text-slate-500">
                    {[serviceNo, vehicleName, serviceType === 'Tire Change' ? 'Tyre Change' : serviceType].filter(Boolean).join(' | ')}
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-700">Actual Service Completion Date *</span>
                        <CompleteServiceDatePicker min={today} disabled={!editable(6, canAdmin)} value={form.completionDate || ''} onChange={(value) => set('completionDate', value)} />
                    </div>
                    <div className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-700">Vehicle Return Date *</span>
                        <CompleteServiceDatePicker min={today} disabled={!editable(6, canAdmin)} value={form.returnDate || ''} onChange={(value) => set('returnDate', value)} />
                    </div>
                    <div className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-700">Vehicle Handover Date *</span>
                        <CompleteServiceDatePicker min={today} disabled={!editable(6, canAdmin)} value={form.handoverDate || ''} onChange={(value) => set('handoverDate', value)} />
                    </div>
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-700">Handed Over To *</span>
                        <SearchableSelect
                            disabled={!editable(6, canAdmin)}
                            value={form.handedToId || ''}
                            onChange={(nextId) => set('handedToId', nextId)}
                            placeholder="Select employee with driving license"
                            options={driverOptions().map((row) => ({ value: row.id, label: row.name }))}
                        />
                    </label>
                </div>
                <div className="mt-4 grid items-start gap-4 sm:grid-cols-2">
                    <CompleteDocPick
                        title="Garage Report"
                        hint="PDF only, max 5 MB"
                        disabled={!editable(6, canAdmin)}
                        onChange={async (event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (!file) return;
                            const check = validateErpPdfFile(file);
                            if (!check.ok) {
                                toast({ variant: 'destructive', title: 'Garage Report', description: check.message });
                                return;
                            }
                            setReportFile(await readFile(file));
                        }}
                        picked={reportFile}
                        savedName={reportName}
                        savedUrl={reportUrl}
                    />
                    <CompleteDocPick
                        title="Garage Invoice"
                        hint="PDF only, max 5 MB"
                        tone="blue"
                        disabled={!editable(6, canAdmin)}
                        onChange={async (event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (!file) return;
                            const check = validateErpPdfFile(file);
                            if (!check.ok) {
                                toast({ variant: 'destructive', title: 'Garage Invoice', description: check.message });
                                return;
                            }
                            setInvoiceFile(await readFile(file));
                        }}
                        picked={invoiceFile}
                        savedName={invoiceName}
                        savedUrl={invoiceUrl}
                    />
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    {warrantyPayment ? null : (
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-700">Actual Service Cost (AED) *</span>
                        <TextInput type="number" min="0" step="0.01" placeholder="Enter amount" disabled={!editable(6, canAdmin)} value={form.actualCost} onChange={(event) => set('actualCost', event.target.value)} />
                    </label>
                    )}
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-700">KM reading during service *</span>
                        <TextInput
                            type="number"
                            min="0"
                            step="0.1"
                            placeholder="Enter KM"
                            disabled={!editable(6, canAdmin)}
                            value={form.serviceKmReading}
                            onChange={(event) => set('serviceKmReading', event.target.value)}
                        />
                        {String(form.serviceKmReading ?? '').trim() && serviceKmReadingError(form.serviceKmReading, asset, service) ? (
                            <span className="mt-1 block text-xs text-red-600">{serviceKmReadingError(form.serviceKmReading, asset, service)}</span>
                        ) : null}
                    </label>
                </div>
                {serviceType === 'Oil Service' ? (
                    <div className="mt-4 rounded-xl border border-slate-200 px-4 py-4">
                        <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <Droplet size={16} className="text-blue-500" />
                            Oil Service – Next Service Details
                        </p>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="block text-sm">
                                <span className="mb-1.5 block font-medium text-slate-800">Next Oil Change Date *</span>
                                <CompleteServiceDatePicker min={today} disabled={!editable(6, canAdmin)} value={form.nextOilDate || ''} onChange={(value) => set('nextOilDate', value)} />
                            </div>
                            <label className="block text-sm">
                                <span className="mb-1.5 block font-medium text-slate-800">Next Oil Change KM *</span>
                                <TextInput type="number" min="0" placeholder="Enter KM" disabled={!canEditNextOilKm} value={form.nextOilKm} onChange={(event) => set('nextOilKm', event.target.value)} />
                            </label>
                        </div>
                        {canEditNextOilKm && !editable(6, canAdmin) ? (
                            <div className="mt-4 flex justify-end">
                                <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={busy} onClick={saveNextOilKm}>
                                    Save Next KM
                                </button>
                            </div>
                        ) : null}
                    </div>
                ) : null}
                <label className="mt-4 block text-sm">
                    <span className="mb-1.5 block font-medium text-slate-700">Service Completion Remarks / Short Note</span>
                    <textarea
                        className={`${inputClass} min-h-24`}
                        disabled={!editable(6, canAdmin)}
                        placeholder="Enter completed service details and additional remarks..."
                        value={form.completionRemarks || ''}
                        onChange={(event) => set('completionRemarks', event.target.value)}
                    />
                </label>
                {editable(6, canAdmin) ? (
                    <div className="mt-4 flex justify-end gap-3 border-t border-slate-100 pt-4">
                        <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800" disabled={busy} onClick={saveCompletionDraft}>Save Draft</button>
                        <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60" disabled={busy} onClick={completeService}>{busy ? <Loader2 className="animate-spin" size={16} /> : 'Complete Service'}</button>
                    </div>
                ) : null}
            </CardShell>}

            {hidePaymentCard ? null : <div id="service-focus-payment"><CardShell
                step={7}
                title={stepTitle(6)}
                state={cardState(7)}
                open={openStep === 7}
                onToggle={() => setOpenStep(openStep === 7 ? 0 : 7)}
                icon={<FileText size={18} />}
                iconClass="bg-slate-100 text-slate-600"
                hideNumber
                badge={cardState(7) === 'current' ? 'Payment Pending' : ''}
            >
                <AccountsPaymentPanel
                    form={form}
                    set={set}
                    remark={remark}
                    serviceType={serviceType}
                    serviceNo={formatVehicleServiceReqNo(service, asset)}
                    companies={companies}
                    estimate={estimate}
                    actualInvoice={actualInvoice}
                    variance={variance}
                    approvedEmployee={approvedEmployee}
                    employeeRows={Array.isArray(form.paymentEmployeeRows) ? form.paymentEmployeeRows : []}
                    employeeName={employeeRowName}
                    onInvoiceAmount={setPaymentInvoiceAmount}
                    onCompanyLiability={setPaymentCompanyLiability}
                    onEmployeeLiability={(value, roundUp) => setPaymentEmployeeAmount(0, value, roundUp)}
                    onEmployeeAmount={setPaymentEmployeeAmount}
                    onThirdParty={setPaymentThirdParty}
                    invoiceName={invoiceName}
                    invoiceUrl={invoiceUrl}
                    garageAttachmentName={remark.garageAttachmentName || remark.garageBillAttachmentName || ''}
                    garageAttachmentUrl={scheduleDocumentUrl}
                    editable={editable(7, canAccounts)}
                    busy={busy}
                    onLinkFine={linkFine}
                    onSaveDraft={savePaymentDraft}
                    onFinalize={finalizePayment}
                    onExpenseAccountChange={(row) => { set('expenseAccountId', row?.id || ''); set('expenseAccountName', row?.name || ''); }}
                    onPaidThroughChange={(row) => { set('paidThroughAccountId', row?.id || ''); set('paidThroughAccountName', row?.name || ''); }}
                    onPayAccountChange={(row) => { set('payAccountId', row?.id || ''); set('payAccountName', row?.name || ''); }}
                />
            </CardShell></div>}

            {resolved.closed ? (
                <CardShell step={8} title={stepTitle(7)} state="done" open={openStep === 8} onToggle={() => setOpenStep(openStep === 8 ? 0 : 8)} subtitle="Closed after Accounts finalization">
                    <p className="text-sm text-emerald-700">This service is closed. The task stays closed and the original requester is unchanged.</p>
                    <Info label="Closed by" value={remark.accountsBillingApprovedByName || ''} />
                    <Info label="Closed on" value={formatWhen(remark.accountsBillingApprovedAt)} />
                </CardShell>
            ) : null}

            {cancelOpen ? (
                <Modal
                    title="Cancel Vehicle Service"
                    subtitle={[serviceNo, reviewVehicleName, serviceType === 'Tire Change' ? 'Tyre Change' : serviceType].filter(Boolean).join(' | ')}
                    warning="Cancelling this request will close the associated Task Manager task and notify the original requester."
                    reason={reason}
                    setReason={setReason}
                    busy={busy}
                    onClose={() => setCancelOpen(false)}
                    onConfirm={confirmReason}
                    confirmLabel="Confirm Cancellation"
                    confirmClass="bg-red-600"
                />
            ) : null}
            {rejectOpen === 'hr' ? (
                <Modal
                    title="Reject Vehicle Service"
                    alert
                    subtitle={[serviceNo, reviewVehicleName, serviceType === 'Tire Change' ? 'Tyre Change' : serviceType].filter(Boolean).join(' | ')}
                    warning="Rejecting this request sends it back to the Vehicle Admin Officer. The task returns to Admin Review."
                    reasonLabel="Rejection Reason"
                    reasonPlaceholder="Enter the reason for rejection..."
                    reason={reason}
                    setReason={setReason}
                    busy={busy}
                    onClose={() => setRejectOpen(null)}
                    onConfirm={confirmReason}
                    confirmLabel="Confirm Rejection"
                    confirmClass="bg-red-600"
                />
            ) : null}
            {rejectOpen && rejectOpen !== 'cancel' && rejectOpen !== 'hr' ? (
                <Modal
                    title="Reject Request"
                    subtitle={rejectOpen === 'accounts-to-hr' ? 'Return this approval to HR' : 'The same task goes back to the officer who must correct it.'}
                    warning={rejectOpen === 'accounts' ? 'Service or cost corrections return to Vehicle Admin and require HR and Accounts approval again. Choose Return to HR if only the HR approval needs correction.' : ''}
                    reason={reason}
                    setReason={setReason}
                    busy={busy}
                    onClose={() => setRejectOpen(null)}
                    onConfirm={confirmReason}
                    confirmLabel={rejectOpen === 'accounts' ? 'Return to Vehicle Admin' : 'Confirm'}
                    confirmClass="bg-red-600"
                />
            ) : null}
            {rejectOpen === 'accounts' ? (
                <div className="fixed bottom-6 right-6 z-[90]">
                    <button
                        type="button"
                        className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white"
                        onClick={() => setRejectOpen('accounts-to-hr')}
                    >
                        Return to HR instead
                    </button>
                </div>
            ) : null}
        </div>
    );
}

function vehicleServiceScheduleSaved(remark) {
    return Boolean(remark?.garageSubmittedByName || remark?.serviceScheduleCompletedAt || remark?.oilServiceScheduledAt);
}

function LockedView({ label, value }) {
    return (
        <label className="block">
            <span className="text-sm text-slate-600">{label}</span>
            <span className="mt-1 flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
                <span className="min-w-0 flex-1 truncate">{value || '—'}</span>
                <Lock size={14} className="ml-2 shrink-0 text-slate-400" />
            </span>
        </label>
    );
}

function InitiatedRequestView({ asset, service, remark, serviceType, requester }) {
    const brand = getVehicleBrandLabel(asset);
    const model = String(asset?.assetName || asset?.name || '').trim();
    const vehicleName = brand && model && !model.toLowerCase().includes(brand.toLowerCase())
        ? `${brand} ${model}`
        : model || brand || asset?.assetId || '—';
    const plate = [asset?.plateEmirate, asset?.plateNumber].filter(Boolean).join(' ').trim();
    const kmValue = remark?.currentKm ?? service?.currentKm ?? asset?.locator?.currentKilometer ?? asset?.currentKilometer;
    const km = kmValue == null || String(kmValue).trim() === '' || !Number.isFinite(Number(kmValue))
        ? ''
        : `${Number(kmValue).toLocaleString()} km`;
    const typeLabel = serviceType === 'Tire Change' ? 'Tyre Change' : serviceType;
    const problem = remark?.problemDescription || remark?.serviceIssue || service?.description || '';
    const files = Array.isArray(remark?.supportingFiles) ? remark.supportingFiles.filter((file) => file?.url || file?.name) : [];
    return (
        <div className="grid gap-4 sm:grid-cols-2">
            <LockedView label="Vehicle Name" value={vehicleName} />
            <LockedView label="Vehicle Plate Number" value={plate} />
            <LockedView label="Asset Number" value={asset?.assetId || ''} />
            <LockedView label="Service Number" value={formatVehicleServiceReqNo(service, asset)} />
            <LockedView label="Requested By" value={requester} />
            <LockedView label="Requested Date" value={formatWhen(remark?.initiatedAt || service?.createdAt || service?.date)} />
            <LockedView label="Service Type" value={typeLabel} />
            <LockedView label="Current KM" value={km} />
            <div className="sm:col-span-2">
                <span className="text-sm text-slate-600">Problem Description</span>
                <span className="mt-1 flex items-start rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
                    <span className="min-w-0 flex-1 whitespace-pre-wrap">{problem || '—'}</span>
                    <Lock size={14} className="ml-2 mt-0.5 shrink-0 text-slate-400" />
                </span>
            </div>
            <div className="sm:col-span-2">
                <p className="text-sm text-slate-600">Attachments</p>
                {files.length ? (
                    <SupportingFileLinks files={files} />
                ) : (
                    <p className="mt-1 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
                        No supporting photos or documents
                    </p>
                )}
            </div>
        </div>
    );
}

function QuietLabel({ children, required }) {
    return (
        <span className="mb-1.5 block text-sm font-normal text-slate-600">
            {children}
            {required ? <span className="text-red-500"> *</span> : null}
        </span>
    );
}

function ChoiceButton({ selected, disabled, onClick, children }) {
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            className={`h-9 rounded-lg border px-3 py-1.5 text-left text-sm font-normal disabled:cursor-not-allowed disabled:opacity-50 ${
                selected ? 'border-blue-500 bg-blue-50 text-slate-800' : 'border-slate-200 bg-white text-slate-600'
            }`}
        >
            {children}
        </button>
    );
}

function GrowingText({ value, disabled, onChange, placeholder }) {
    const ref = useRef(null);
    useEffect(() => {
        const node = ref.current;
        if (!node) return;
        node.style.height = 'auto';
        node.style.height = `${node.scrollHeight}px`;
    }, [value]);
    return (
        <textarea
            ref={ref}
            rows={1}
            disabled={disabled}
            value={value}
            placeholder={placeholder}
            onChange={onChange}
            className="w-full resize-none overflow-hidden rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-normal text-slate-800 outline-none disabled:bg-slate-50"
        />
    );
}

function Info({ label, value }) {
    return (
        <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
            <p className="text-sm font-normal text-slate-800">{value || '—'}</p>
        </div>
    );
}

function todayInputValue() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${now.getFullYear()}-${month}-${day}`;
}

function dateBeforeMin(min) {
    if (!min) return undefined;
    return { before: new Date(`${String(min).slice(0, 10)}T00:00:00`) };
}

function CompleteDateInput({ value, disabled, onChange, min }) {
    return (
        <DatePicker
            value={value || ''}
            onChange={(next) => onChange(next || '')}
            placeholder="Pick a date"
            disabled={disabled}
            disabledDays={dateBeforeMin(min)}
            className={`${inputClass} justify-start font-normal`}
        />
    );
}

function CompleteServiceDatePicker({ value, disabled, onChange, min }) {
    return (
        <DatePicker
            value={value || ''}
            onChange={(next) => onChange(next || '')}
            placeholder="Pick a date"
            disabled={disabled}
            className="h-9 w-full justify-start rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800"
            disabledDays={dateBeforeMin(min)}
        />
    );
}

function CompleteDocPick({ title, hint, tone, disabled, onChange, picked, savedName, savedUrl }) {
    const fileName = picked?.name || (savedUrl ? savedName : '');
    const fileUrl = picked?.data || savedUrl || '';
    const invoiceTone = tone === 'blue';
    return (
        <div className="block text-sm">
            <span className="mb-1.5 block font-medium text-slate-700">{title}</span>
            <label className={`flex min-h-[88px] cursor-pointer flex-col items-center justify-center rounded-xl border bg-white px-3 py-3 text-center ${invoiceTone ? 'border-blue-300' : 'border-slate-200'} ${disabled ? 'cursor-default' : 'hover:bg-slate-50'}`}>
                <FileText size={20} className="text-blue-500" />
                <span className="mt-1.5 max-w-full truncate text-xs font-medium text-slate-800">{fileName || (disabled ? hint : 'Upload PDF')}</span>
                <span className="mt-0.5 text-[11px] font-normal text-slate-400">{hint}</span>
                {fileUrl ? <CompleteDocView name={fileName} url={fileUrl} /> : null}
                <input className="sr-only" type="file" accept={ERP_PDF_ACCEPT} disabled={disabled} onChange={onChange} />
            </label>
        </div>
    );
}

function CompleteDocView({ name, url }) {
    const { toast } = useToast();
    const [viewing, setViewing] = useState(false);

    async function view(event) {
        event.preventDefault();
        event.stopPropagation();
        if (!url || viewing) return;
        setViewing(true);
        try {
            const result = await openAttachmentInNewTab(url, { name: name || 'Document' });
            if (result && result.ok === false) {
                toast({ variant: 'destructive', title: 'Cannot open file', description: result.error || 'The file is unavailable.' });
            }
        } catch {
            toast({ variant: 'destructive', title: 'Cannot open file', description: 'The file is unavailable.' });
        } finally {
            setViewing(false);
        }
    }

    return (
        <button type="button" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-600" onClick={view}>
            <Eye size={13} />
            {viewing ? 'Opening…' : 'View'}
        </button>
    );
}

function FileView({ name, url }) {
    const { toast } = useToast();
    const [viewing, setViewing] = useState(false);
    if (!url && !name) return null;

    async function view() {
        if (!url || viewing) return;
        setViewing(true);
        try {
            const result = await openAttachmentInNewTab(url, { name: name || 'Document' });
            if (result && result.ok === false) {
                toast({ variant: 'destructive', title: 'Cannot open file', description: result.error || 'The file is unavailable.' });
            }
        } catch {
            toast({ variant: 'destructive', title: 'Cannot open file', description: 'The file is unavailable.' });
        } finally {
            setViewing(false);
        }
    }

    return (
        <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <span className="min-w-0 truncate text-slate-800">{name || 'Document'}</span>
            {url ? (
                <button type="button" className="inline-flex shrink-0 items-center gap-1 font-semibold text-teal-700" onClick={view}>
                    <Eye size={15} />
                    {viewing ? 'Opening…' : 'View'}
                </button>
            ) : null}
        </div>
    );
}

function AccountsPayFile({ name, detail, url, compact = false }) {
    const { toast } = useToast();
    const [opening, setOpening] = useState(false);
    if (!url && !name) return null;

    async function openFile() {
        if (!url || opening) return;
        setOpening(true);
        try {
            const result = await openAttachmentInNewTab(url, { name: name || 'Document' });
            if (result && result.ok === false) {
                toast({ variant: 'destructive', title: 'Cannot open file', description: result.error || 'The file is unavailable.' });
            }
        } catch {
            toast({ variant: 'destructive', title: 'Cannot open file', description: 'The file is unavailable.' });
        } finally {
            setOpening(false);
        }
    }

    return (
        <div
            className={compact
                ? 'flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2'
                : 'flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3'}
            title={[name, detail].filter(Boolean).join(' | ')}
        >
            <span className={`flex shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-500 ${compact ? 'h-6 w-6' : 'h-9 w-9'}`}>
                <FileText size={compact ? 14 : 18} />
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-normal text-slate-800">
                <span>{name || 'Document'}</span>
                {detail ? <span className="font-normal text-slate-500"> | {detail}</span> : null}
            </span>
            {url ? (
                <span className={`flex shrink-0 items-center text-slate-400 ${compact ? 'gap-0.5' : 'gap-2'}`}>
                    <button type="button" className="rounded-md p-1 hover:bg-slate-50 hover:text-slate-700" onClick={openFile} aria-label="View file">
                        <Eye size={16} />
                    </button>
                    <button type="button" className="rounded-md p-1 hover:bg-slate-50 hover:text-slate-700" onClick={openFile} aria-label="Download file">
                        <Download size={16} />
                    </button>
                </span>
            ) : null}
        </div>
    );
}

function PayLabel({ children }) {
    return <span className="mb-1.5 block text-sm font-normal text-slate-600">{children}</span>;
}

function AedAmountInput({ value, onChange, onBlur, disabled }) {
    const shown = value == null || String(value).trim() === '' ? '' : value;
    const width = Math.min(12, Math.max(String(shown === '' ? '0' : shown).length, 1));
    return (
        <label className="inline-flex items-baseline text-sm font-medium leading-none text-slate-900">
            <input
                type="number"
                min="0"
                step="0.01"
                disabled={disabled}
                value={shown}
                onChange={onChange}
                onBlur={onBlur}
                style={{ width: `${width + 1}ch` }}
                className="bg-transparent p-0 text-right text-sm font-medium leading-none text-slate-900 outline-none [appearance:textfield] disabled:cursor-default [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <span className="ml-1 text-sm font-medium leading-none text-slate-900">AED</span>
        </label>
    );
}

function AllocationAmount({ label, value, onChange, onBlur, disabled }) {
    const shown = value == null || String(value).trim() === '' ? 0 : value;
    return (
        <div className="flex items-center justify-between gap-4 py-2.5">
            <span className="text-sm font-normal text-slate-700">{label}</span>
            <AedAmountInput disabled={disabled} value={shown} onChange={onChange} onBlur={onBlur} />
        </div>
    );
}

function paymentStatusLabel(value) {
    const status = String(value || '').trim().toLowerCase();
    if (status === 'paid') return 'Paid';
    if (status === 'partially paid') return 'Partially Paid';
    return 'Payment Pending';
}

function PaymentSummaryCard({ label, children }) {
    return (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <p className="text-sm font-normal text-slate-500">{label}</p>
            <div className="mt-1">{children}</div>
        </div>
    );
}

function FineDetailRow({ label, value }) {
    return (
        <div className="flex items-center justify-between gap-4 py-1.5">
            <span className="text-sm font-normal text-slate-500">{label}</span>
            <span className="text-sm font-medium text-slate-900">{value || '—'}</span>
        </div>
    );
}

function AccountsPaymentPanel({
    form,
    set,
    remark,
    serviceType,
    serviceNo,
    companies,
    estimate,
    actualInvoice,
    variance,
    approvedEmployee,
    employeeRows = [],
    employeeName,
    onInvoiceAmount,
    onCompanyLiability,
    onEmployeeLiability,
    onEmployeeAmount,
    onThirdParty,
    invoiceName,
    invoiceUrl,
    garageAttachmentName,
    garageAttachmentUrl,
    editable,
    busy,
    onLinkFine,
    onSaveDraft,
    onFinalize,
    onExpenseAccountChange,
    onPaidThroughChange,
    onPayAccountChange,
}) {
    const below = variance >= 0;
    const fineEmployeeName = remark.vehicleDrivenByName || form.drivenByName || '—';
    const hasEmployeeShare = money(form.employeeLiability) > 0 || approvedEmployee > 0;
    const paymentRows = Array.isArray(employeeRows) && employeeRows.length
        ? employeeRows
        : [{ employeeId: '', employeeName: fineEmployeeName, paidAmount: form.employeeLiability || '' }];
    const fineIds = vehicleDamageFineIds(remark);
    const fineCreated = vehicleDamageFineCreated(remark);
    const billSerials = zohoBillSerialNumbers(remark);
    const employeePayForFine = Math.max(money(form.employeeLiability), sumAccountsEmployeeRows(employeeRows));
    const finalizeNeedsFine = employeePayNeedsVehicleDamageFine(serviceType, employeePayForFine) && !fineCreated;
    const fineEmployeeLabel = paymentRows
        .map((row) => employeeName?.(row) || row.employeeName)
        .filter(Boolean)
        .join(', ') || (hasEmployeeShare ? fineEmployeeName : '—');
    const uploadedBy = remark.serviceCompletedByName || remark.garageSubmittedByName || 'Vehicle Admin';
    const garageInvoiceLinked = Boolean(invoiceUrl || invoiceName);
    const garageAttachmentLinked = Boolean(garageAttachmentUrl || garageAttachmentName);
    const attachmentMatchesInvoice = Boolean(
        (garageAttachmentUrl && invoiceUrl && garageAttachmentUrl === invoiceUrl) ||
        (garageAttachmentName && invoiceName && garageAttachmentName === invoiceName),
    );
    const paymentGarageUrl = garageAttachmentUrl || invoiceUrl;
    const paymentGarageName = garageAttachmentLinked
        ? (garageAttachmentName || 'Garage attachment')
        : (invoiceName || 'Garage attachment');
    const garageInvoiceField = (
        <div className="block min-w-0">
            <PayLabel>Garage Invoice</PayLabel>
            {garageInvoiceLinked ? (
                <AccountsPayFile
                    compact
                    name={invoiceName || 'Garage invoice'}
                    detail={`Uploaded by ${uploadedBy}`}
                    url={invoiceUrl}
                />
            ) : (
                <p className="flex h-9 items-center rounded-lg border border-slate-200 px-3 text-sm font-normal text-slate-400">No garage invoice linked yet</p>
            )}
        </div>
    );
    const garageAttachmentField = (
        <div className="block min-w-0">
            <PayLabel>Garage Attachment</PayLabel>
            {paymentGarageUrl || garageAttachmentLinked || garageInvoiceLinked ? (
                <AccountsPayFile
                    compact
                    name={paymentGarageName}
                    detail={`Uploaded by ${uploadedBy}`}
                    url={paymentGarageUrl}
                />
            ) : (
                <p className="flex h-9 items-center rounded-lg border border-slate-200 px-3 text-sm font-normal text-slate-400">No garage attachment</p>
            )}
        </div>
    );
    return (
        <div className="space-y-5 text-sm text-slate-800">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <PaymentSummaryCard label="Approved Estimated Cost">
                    <p className="text-sm font-normal text-slate-800">{moneyText(estimate)} AED</p>
                </PaymentSummaryCard>
                <PaymentSummaryCard label="Actual Invoice Amount">
                    <p className="text-sm font-normal text-slate-800">{moneyText(actualInvoice)} AED</p>
                </PaymentSummaryCard>
                <PaymentSummaryCard label="Cost Variance">
                    <p className={`text-sm font-normal ${below ? 'text-emerald-600' : 'text-red-600'}`}>
                        {moneyText(Math.abs(variance))} AED {below ? 'below estimate' : 'above estimate'}
                    </p>
                </PaymentSummaryCard>
                <PaymentSummaryCard label="Payment Status">
                    <p className="text-sm font-normal text-slate-800">{paymentStatusLabel(form.paymentStatus || remark.paymentStatus)}</p>
                </PaymentSummaryCard>
            </div>

            {serviceType === 'Car Wash' ? (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <ZohoExpenseSupportSelects
                        disabled={!editable}
                        expenseAccountId={form.expenseAccountId}
                        paidThroughAccountId={form.paidThroughAccountId}
                        onExpenseAccountChange={onExpenseAccountChange}
                        onPaidThroughChange={onPaidThroughChange}
                    />
                    {garageInvoiceField}
                </div>
            ) : (
                <>
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        <label className="block">
                            <PayLabel>Vendor Name *</PayLabel>
                            <ZohoVendorSelect
                                className="w-full"
                                compact
                                value={form.vendorName || ''}
                                disabled={!editable}
                                placeholder="Select vendor"
                                onChange={(nextValue) => set('vendorName', nextValue || '')}
                            />
                        </label>
                        <label className="block">
                            <PayLabel>Company *</PayLabel>
                            <SearchableSelect
                                plain
                                disabled={!editable}
                                value={form.companyId || ''}
                                onChange={(nextId) => set('companyId', nextId)}
                                placeholder="Select company"
                                options={companies.map((row) => ({
                                    value: String(row._id || row.id || ''),
                                    label: row.nickName || row.companyName || row.name,
                                }))}
                            />
                        </label>
                        <label className="block">
                            <PayLabel>Bill Number *</PayLabel>
                            <TextInput placeholder="Enter invoice number" disabled={!editable} value={form.billNumber || ''} onChange={(event) => set('billNumber', event.target.value)} />
                        </label>
                        <label className="block">
                            <PayLabel>Bill Date *</PayLabel>
                            <CompleteDateInput disabled={!editable} value={form.billDate || ''} onChange={(value) => set('billDate', value)} />
                        </label>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        <label className="block">
                            <PayLabel>Chart of Accounts *</PayLabel>
                            <ZohoPayAccountSelect
                                compact
                                disabled={!editable}
                                value={form.payAccountId}
                                name={form.payAccountName}
                                onChange={onPayAccountChange}
                            />
                        </label>
                        <label className="block">
                            <PayLabel>Invoice Amount *</PayLabel>
                            <div className="relative">
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0.00"
                                    disabled={!editable}
                                    value={form.invoiceAmount ?? ''}
                                    onChange={(event) => onInvoiceAmount?.(event.target.value)}
                                    className={`${inputClass} pr-12`}
                                />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">AED</span>
                            </div>
                        </label>
                        <label className="block">
                            <PayLabel>Payment Reference</PayLabel>
                            <TextInput placeholder="Enter payment reference" disabled={!editable} value={form.paymentReference || ''} onChange={(event) => set('paymentReference', event.target.value)} />
                        </label>
                        {garageInvoiceField}
                    </div>
                    {garageAttachmentLinked && !attachmentMatchesInvoice ? garageAttachmentField : null}
                </>
            )}

            <div className="grid items-start gap-6 border-t border-slate-200 pt-4 lg:grid-cols-2">
                <div>
                    <p className="text-sm font-normal text-slate-800">Final Cost Allocation</p>
                    <AllocationAmount label="Company Liability" disabled={!editable} value={form.companyLiability} onChange={(event) => onCompanyLiability?.(event.target.value)} />
                    {paymentRows.length > 1 ? (
                        <div className="py-2">
                            <div className="flex items-center justify-between gap-4 py-1">
                                <span className="text-sm font-normal text-slate-700">Employee Liability</span>
                                <span className="text-sm font-medium text-slate-900">{moneyText(form.employeeLiability)} AED</span>
                            </div>
                            <div className="mt-1 space-y-1">
                                {paymentRows.map((row, index) => (
                                    <div key={`${row.employeeId || 'employee'}-${index}`} className="flex items-center justify-between gap-4 pl-3">
                                        <span className="min-w-0 truncate text-sm text-slate-600">{employeeName?.(row) || row.employeeName || 'Employee'}</span>
                                        <AedAmountInput
                                            disabled={!editable}
                                            value={row.paidAmount}
                                            onChange={(event) => onEmployeeAmount?.(index, event.target.value)}
                                            onBlur={(event) => onEmployeeAmount?.(index, event.target.value, true)}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <AllocationAmount
                            label="Employee Liability"
                            disabled={!editable}
                            value={form.employeeLiability}
                            onChange={(event) => onEmployeeLiability?.(event.target.value)}
                            onBlur={(event) => onEmployeeLiability?.(event.target.value, true)}
                        />
                    )}
                    <AllocationAmount label="Third-party contribution" disabled={!editable} value={form.thirdParty} onChange={(event) => onThirdParty?.(event.target.value)} />
                    <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
                        <span className="text-sm font-normal text-slate-700">Total Invoice Value</span>
                        <span className="text-sm font-medium text-slate-900">{moneyText(actualInvoice)} AED</span>
                    </div>
                    {billSerials.length ? (
                        <div className="flex items-center justify-between gap-4 pt-2">
                            <span className="text-sm font-normal text-slate-700">Bill SL No</span>
                            <span className="text-sm font-medium text-slate-900">{billSerials.join(', ')}</span>
                        </div>
                    ) : null}
                </div>
                <div className={`rounded-xl border border-slate-200 px-4 py-3 ${hasEmployeeShare ? 'bg-white' : 'bg-slate-50 opacity-60'}`}>
                    <p className="mb-2 flex items-center gap-2 text-sm font-normal text-slate-800">
                        <FileText size={16} className="text-orange-500" />
                        Vehicle Damage Fine
                    </p>
                    <FineDetailRow label="Employee Name" value={hasEmployeeShare ? fineEmployeeLabel : '—'} />
                    <FineDetailRow label="Fine Amount" value={hasEmployeeShare ? `${moneyText(form.employeeLiability || approvedEmployee)} AED` : '—'} />
                    <FineDetailRow label="Fine Type" value={hasEmployeeShare ? 'Vehicle Damage' : '—'} />
                    <FineDetailRow label="Reference" value={fineIds[0] || serviceNo || '—'} />
                    {fineIds.length ? (
                        <div className="mt-3">
                            <FineDetailRow label="Fine ID" value={fineIds.join(', ')} />
                        </div>
                    ) : null}
                    {!fineCreated && editable && hasEmployeeShare ? (
                        <button
                            type="button"
                            className="mt-3 inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={busy}
                            onClick={onLinkFine}
                        >
                            Vehicle Damage Fine
                        </button>
                    ) : null}
                </div>
            </div>

            <label className="block">
                <PayLabel>Accounts Remarks</PayLabel>
                <textarea
                    className={`${inputClass} min-h-20`}
                    disabled={!editable}
                    placeholder="Enter remarks..."
                    value={form.paymentRemarks || ''}
                    onChange={(event) => set('paymentRemarks', event.target.value)}
                />
            </label>

            {editable ? (
                <div className="flex flex-wrap items-center justify-end gap-3">
                    <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800" disabled={busy} onClick={onSaveDraft}>Save Draft</button>
                    <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60" disabled={busy || finalizeNeedsFine} title={finalizeNeedsFine ? 'Add the Vehicle Damage Fine first' : undefined} onClick={onFinalize}>Finalize & Close Service</button>
                </div>
            ) : null}
        </div>
    );
}

function HrServiceApprovalPanel({
    quotes = [],
    selectedKey,
    selectedAmount,
    companyShare,
    employeeShare,
    employeeRows = [],
    employees = [],
    employeeName,
    companyName = '',
    companyId = '',
    companies = [],
    companyActive = false,
    employeeActive = false,
    warranty,
    remarks,
    editable,
    busy,
    onSelectQuote,
    onCompanyShare,
    onCompanyChange,
    onEmployeeShare,
    onEmployeeAmount,
    onEmployeeAmountBlur,
    onEmployeeChange,
    onAddCompany,
    onRemoveCompany,
    onAddEmployee,
    onRemoveEmployee,
    onRemarks,
    onReject,
    onApprove,
}) {
    const rows = Array.isArray(employeeRows) && employeeRows.length
        ? employeeRows
        : [{ employeeId: '', employeeName: '', paidAmount: employeeShare || '' }];
    const companyPaysAll = companyPaysFullAmount(selectedAmount, companyShare);
    const employeeTotal = companyPaysAll
        ? 0
        : Array.isArray(employeeRows) && employeeRows.length
            ? sumAccountsEmployeeRows(employeeRows)
            : money(employeeShare);
    const shares = resolveCostShares(selectedAmount, companyPaysAll ? selectedAmount : companyShare, employeeTotal, warranty);
    const allocated = money(shares.company) + money(shares.employee);
    const allocatedMatches = selectedAmount > 0 && Math.abs(allocated - money(selectedAmount)) <= 0.02;
    const base = allocated;
    const companyPct = base > 0 ? (money(shares.company) / base) * 100 : 0;
    const employeePct = base > 0 ? (money(shares.employee) / base) * 100 : 0;
    const showCompanyShare = Boolean(companyActive) || companyPaysAll;
    const showEmployeeShare = Boolean(employeeActive) && !companyPaysAll;
    const fieldClass = 'h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-blue-400 disabled:bg-slate-50 disabled:text-slate-500';
    return (
        <div className="space-y-4 text-sm text-slate-800">
            {quotes.length ? (
                <div>
                    <p className="mb-2 text-sm font-normal text-slate-700">Select one quotation</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                        {quotes.map((quote) => {
                            const selected = selectedKey === quote.key;
                            return (
                                <label
                                    key={quote.key}
                                    className={`block cursor-pointer rounded-lg border px-3 py-2.5 ${selected ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white'}`}
                                >
                                    <span className="flex items-center justify-between gap-2">
                                        <span className="flex min-w-0 items-center gap-2">
                                            <input
                                                type="radio"
                                                name="hr-quotation"
                                                disabled={!editable}
                                                checked={selected}
                                                onChange={() => onSelectQuote?.(quote)}
                                            />
                                            <span className="truncate text-sm font-normal text-slate-800">{quote.name || quote.label}</span>
                                        </span>
                                        {quote.url ? (
                                            <a
                                                href={quote.url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="shrink-0 text-slate-400"
                                                aria-label={`Open ${quote.label}`}
                                                onClick={(event) => event.stopPropagation()}
                                            >
                                                <Eye size={16} />
                                            </a>
                                        ) : null}
                                    </span>
                                    <span className="mt-2 block text-sm font-normal text-slate-600">Amount: AED {moneyText(quote.amount)}</span>
                                </label>
                            );
                        })}
                    </div>
                </div>
            ) : null}

            {selectedAmount > 0 ? (
                <p className="text-sm font-normal text-slate-800">
                    Selected Amount: <span className="font-semibold text-blue-600">AED {moneyText(selectedAmount)}</span>
                </p>
            ) : null}

            {selectedAmount > 0 ? (
                <>
                    <div className={`grid gap-3 ${showCompanyShare && showEmployeeShare ? 'lg:grid-cols-2' : ''}`}>
                        {showCompanyShare ? (
                        <div className="rounded-xl border border-slate-200 bg-white px-4 py-4">
                            <div className="mb-3 flex items-center justify-between gap-3">
                                <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                                    <Building2 size={16} className="text-blue-500" />
                                    Company Share
                                </p>
                                <span className="flex items-center gap-2">
                                    <span className="text-sm font-semibold text-blue-600">AED {moneyText(shares.company)}</span>
                                    {editable && !warranty ? (
                                        <button
                                            type="button"
                                            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-red-200 text-red-500 hover:bg-red-50"
                                            onClick={() => onRemoveCompany?.()}
                                            aria-label="Remove company"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    ) : null}
                                </span>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <label className="block text-sm font-normal text-slate-600">
                                    Company Name
                                    <div className="mt-1.5">
                                        <SearchableSelect
                                            disabled={!editable || warranty}
                                            value={companyId || ''}
                                            onChange={(nextId) => onCompanyChange?.(nextId)}
                                            placeholder={companyName || 'Select company'}
                                            fallbackLabel={companyName || ''}
                                            options={companies.map((row) => ({
                                                value: String(row._id || row.id || ''),
                                                label: row.nickName || row.companyName || row.name,
                                            }))}
                                        />
                                    </div>
                                </label>
                                <label className="block text-sm font-normal text-slate-600">
                                    Company Amount (AED)
                                    <input
                                        className={`${fieldClass} mt-1.5`}
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        disabled={!editable || warranty}
                                        value={shareAmountInput(shares.company)}
                                        onChange={(event) => onCompanyShare?.(event.target.value)}
                                    />
                                </label>
                            </div>
                        </div>
                        ) : null}

                        {showEmployeeShare ? (
                        <div className="rounded-xl border border-slate-200 bg-white px-4 py-4">
                            <div className="mb-3 flex items-center justify-between gap-3">
                                <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                                    <UserRound size={16} className="text-orange-500" />
                                    Employee Share
                                </p>
                                <span className="text-sm font-semibold text-orange-500">AED {moneyText(shares.employee)}</span>
                            </div>
                            <div className="mb-2 hidden gap-3 text-sm font-normal text-slate-600 sm:grid sm:grid-cols-[minmax(0,1fr)_7.5rem_auto]">
                                <span>Employee Name</span>
                                <span>Share Amount (AED)</span>
                                <span />
                            </div>
                            <div className="space-y-2">
                                {rows.map((row, index) => (
                                    <div key={`${row.employeeId || 'employee'}-${index}`} className="grid grid-cols-[minmax(0,1fr)_7.5rem_auto] items-center gap-3">
                                        <SearchableSelect
                                            disabled={!editable || warranty}
                                            value={row.employeeId || ''}
                                            onChange={(nextId) => onEmployeeChange?.(index, nextId)}
                                            placeholder={employeeName?.(row) || row.employeeName || 'Select employee'}
                                            options={employees.map((emp) => ({
                                                value: String(emp._id || emp.id || ''),
                                                label: personName(emp) || emp.employeeId || 'Employee',
                                            }))}
                                        />
                                        <input
                                            className={fieldClass}
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            disabled={!editable || warranty}
                                            value={shareAmountInput(row.paidAmount)}
                                            onChange={(event) => {
                                                if (Array.isArray(employeeRows) && employeeRows.length) onEmployeeAmount?.(index, event.target.value);
                                                else onEmployeeShare?.(event.target.value);
                                            }}
                                            onBlur={(event) => onEmployeeAmountBlur?.(index, event.target.value)}
                                        />
                                        {editable && !warranty ? (
                                            <button
                                                type="button"
                                                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-red-200 text-red-500 hover:bg-red-50"
                                                onClick={() => onRemoveEmployee?.(index)}
                                                aria-label="Remove employee"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        ) : <span className="h-9 w-9" />}
                                    </div>
                                ))}
                            </div>
                            {editable && !warranty ? (
                                <div className="mt-3 flex justify-end">
                                    <button
                                        type="button"
                                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50"
                                        onClick={() => onAddEmployee?.()}
                                    >
                                        <Plus size={14} />
                                        Add Employee
                                    </button>
                                </div>
                            ) : null}
                            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-sm">
                                <span className="text-slate-600">Total Employee Share ({rows.length} Employee{rows.length === 1 ? '' : 's'})</span>
                                <span className="font-semibold text-orange-500">AED {moneyText(shares.employee)}</span>
                            </div>
                        </div>
                        ) : null}
                    </div>

                    {editable && !warranty && (!showCompanyShare || !showEmployeeShare) ? (
                        <div className="flex flex-wrap gap-2">
                            {!showCompanyShare ? (
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50"
                                    onClick={() => onAddCompany?.()}
                                >
                                    <Plus size={14} />
                                    Add Company
                                </button>
                            ) : null}
                            {!showEmployeeShare ? (
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50"
                                    onClick={() => onAddEmployee?.()}
                                >
                                    <Plus size={14} />
                                    Add Employee
                                </button>
                            ) : null}
                        </div>
                    ) : null}

                    <div>
                        <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                            <div className="bg-blue-600" style={{ width: `${companyPct}%` }} />
                            <div className="bg-orange-500" style={{ width: `${employeePct}%` }} />
                        </div>
                        <div className="mt-2 flex justify-between text-xs font-normal text-slate-500">
                            <span>Company: {companyPct.toFixed(2)}%</span>
                            <span>Employees: {employeePct.toFixed(2)}%</span>
                        </div>
                    </div>

                    <div className={`flex items-center justify-between rounded-lg px-3 py-2.5 ${allocatedMatches ? 'bg-emerald-50' : 'bg-slate-50'}`}>
                        <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-800">
                            {allocatedMatches ? <Check size={16} className="text-emerald-600" /> : null}
                            Total Allocated Amount
                        </span>
                        <span className={`text-sm font-semibold ${allocatedMatches ? 'text-emerald-700' : 'text-slate-900'}`}>
                            AED {moneyText(allocated)}
                        </span>
                    </div>
                </>
            ) : null}

            <label className="block">
                <span className="mb-1.5 block text-sm font-normal text-slate-700">HR remarks</span>
                <textarea
                    className="min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 disabled:bg-slate-50"
                    disabled={!editable}
                    placeholder="Enter HR remarks"
                    value={remarks}
                    onChange={(event) => onRemarks?.(event.target.value)}
                />
            </label>
            {editable ? (
                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
                    <button type="button" className="text-sm font-normal text-red-500" disabled={busy} onClick={onReject}>Reject</button>
                    <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-normal text-white disabled:opacity-60" disabled={busy} onClick={onApprove}>Approve and Send to Accounts</button>
                </div>
            ) : null}
        </div>
    );
}

function AccountsApprovalSummaryPanel({
    amount,
    companyShare,
    employeeShare,
    employeeRows = [],
    employeeName,
    companyName = '',
    paymentMethod,
    warranty,
    editable,
    quotes = [],
    chosenKey,
    remarks,
    busy,
    onMethod,
    onRemarks,
    onReject,
    onApprove,
}) {
    const rows = Array.isArray(employeeRows) && employeeRows.length
        ? employeeRows
        : [{ employeeId: '', employeeName: '', paidAmount: employeeShare || '' }];
    const companyPaysAll = companyPaysFullAmount(amount, companyShare);
    const employeeTotal = companyPaysAll
        ? 0
        : Array.isArray(employeeRows) && employeeRows.length
            ? sumAccountsEmployeeRows(employeeRows)
            : money(employeeShare);
    const shares = resolveCostShares(amount, companyPaysAll ? amount : companyShare, employeeTotal, warranty);
    const base = money(shares.company) + money(shares.employee);
    const companyPct = base > 0 ? (money(shares.company) / base) * 100 : 0;
    const employeePct = base > 0 ? (money(shares.employee) / base) * 100 : 0;
    const approved = quotes.find((row) => row.key && row.key === chosenKey) || quotes.find((row) => row.url || row.name);
    const namedRows = rows.filter((row) => String(row.employeeId || '').trim() || String(row.employeeName || '').trim() || money(row.paidAmount) > 0);
    const showEmployeeBreakdown = !companyPaysAll && namedRows.length > 1;
    return (
        <div className="space-y-4 text-sm text-slate-800">
            <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <p className="flex items-center gap-1.5 text-xs font-normal text-slate-500">
                        <Building2 size={14} className="text-slate-400" />
                        Company Share
                    </p>
                    <p className="mt-1 text-base font-semibold leading-none text-slate-900">{aedPlain(shares.company)}</p>
                    {companyName ? <p className="mt-1 truncate text-xs font-normal text-slate-500">{companyName}</p> : null}
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <p className="flex items-center gap-1.5 text-xs font-normal text-slate-500">
                        <UserRound size={14} className="text-slate-400" />
                        Employee Share
                    </p>
                    <p className="mt-1 text-base font-semibold leading-none text-slate-900">{aedPlain(shares.employee)}</p>
                    {showEmployeeBreakdown ? (
                        <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                            {namedRows.map((row, index) => (
                                <div key={`${row.employeeId || 'employee'}-${index}`} className="flex items-center justify-between gap-3 text-xs">
                                    <span className="min-w-0 truncate font-normal text-slate-700">{employeeName?.(row) || row.employeeName || 'Employee'}</span>
                                    <span className="shrink-0 font-medium text-slate-900">{aedPlain(row.paidAmount)}</span>
                                </div>
                            ))}
                        </div>
                    ) : null}
                </div>
            </div>

            <div>
                <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="bg-blue-600" style={{ width: `${companyPct}%` }} />
                    <div className="bg-orange-500" style={{ width: `${employeePct}%` }} />
                </div>
                <div className="mt-1.5 flex justify-between text-xs font-normal text-slate-500">
                    <span>Company: {companyPct.toFixed(2)}%</span>
                    <span>Employee: {employeePct.toFixed(2)}%</span>
                </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
                <div>
                    <p className="mb-2 text-sm font-medium text-slate-900">Payment Method {warranty ? '' : <span className="text-red-500">*</span>}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {OIL_PAYMENT_METHOD_OPTIONS.map((option) => {
                            const selected = !warranty && paymentMethod === option.id;
                            return (
                                <label key={option.id} className={`inline-flex items-center gap-2 text-sm font-normal text-slate-800 ${editable && !warranty ? 'cursor-pointer' : ''}`}>
                                    <input
                                        type="radio"
                                        name="accounts-approval-method"
                                        className="sr-only"
                                        disabled={!editable || warranty}
                                        checked={selected}
                                        onChange={() => onMethod(option.id)}
                                    />
                                    <span className={`flex h-4 w-4 items-center justify-center rounded-full border ${selected ? 'border-slate-900' : 'border-slate-300'}`}>
                                        {selected ? <span className="h-2 w-2 rounded-full bg-slate-900" /> : null}
                                    </span>
                                    {option.label}
                                </label>
                            );
                        })}
                    </div>
                    {warranty ? <p className="mt-1 text-xs text-slate-500">Warranty — no payment method</p> : null}
                </div>
                {approved ? (
                    <div>
                        <p className="mb-2 text-sm font-medium text-slate-900">Approved Quotation</p>
                        <AccountsPayFile
                            name={approved.name || approved.label}
                            detail={`Approved quotation · AED ${moneyText(amount)}`}
                            url={approved.url}
                            compact
                        />
                    </div>
                ) : null}
            </div>

            <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-800">Accounts remarks</span>
                <textarea
                    className="min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 disabled:bg-slate-50"
                    disabled={!editable}
                    value={remarks}
                    onChange={(event) => onRemarks(event.target.value)}
                    placeholder="Enter accounts remarks"
                />
            </label>

            {editable ? (
                <div className="grid gap-3 sm:grid-cols-2">
                    <button type="button" className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-red-400 bg-white text-sm font-medium text-red-500 disabled:opacity-60" disabled={busy} onClick={onReject}>
                        <CircleX size={18} />
                        Reject
                    </button>
                    <button type="button" className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-black text-sm font-medium text-white disabled:opacity-60" disabled={busy} onClick={onApprove}>
                        <CircleCheck size={18} />
                        Approve
                    </button>
                </div>
            ) : null}
        </div>
    );
}

function AccountsApprovalPanel({
    amount,
    companyShare,
    employeeShare,
    employeeRows = [],
    employees = [],
    employeeName,
    companyName = '',
    paymentMethod,
    warranty,
    editable,
    quotes,
    chosenKey,
    remarks,
    hrRemarks,
    busy,
    onMethod,
    onRemarks,
    onReject,
    onApprove,
    onCompanyShare,
    onEmployeeShare,
    onEmployeeAmount,
    onEmployeeAmountBlur,
    onEmployeeChange,
    onAddEmployee,
    onRemoveEmployee,
}) {
    const rows = Array.isArray(employeeRows) && employeeRows.length
        ? employeeRows
        : [{ employeeId: '', employeeName: '', paidAmount: employeeShare || '' }];
    const companyPaysAll = companyPaysFullAmount(amount, companyShare);
    const employeeTotal = companyPaysAll
        ? 0
        : Array.isArray(employeeRows) && employeeRows.length
            ? sumAccountsEmployeeRows(employeeRows)
            : money(employeeShare);
    const shares = resolveCostShares(amount, companyPaysAll ? amount : companyShare, employeeTotal, warranty);
    const allocated = money(shares.company) + money(shares.employee);
    const allocatedMatches = Math.abs(allocated - money(amount)) <= 0.02;
    const base = allocated;
    const companyPct = base > 0 ? (money(shares.company) / base) * 100 : 0;
    const employeePct = base > 0 ? (money(shares.employee) / base) * 100 : 0;
    const approved = quotes.find((row) => row.key && row.key === chosenKey) || quotes.find((row) => row.url || row.name);
    const fieldClass = 'h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-blue-400 disabled:bg-slate-50 disabled:text-slate-500';
    return (
        <div className="space-y-4 text-sm text-slate-800">
            <div className="grid gap-2 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                        <Building2 size={14} className="text-blue-500" />
                        Company Share
                    </p>
                    <span className="text-sm font-semibold text-blue-600">AED {moneyText(shares.company)}</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block text-xs font-normal text-slate-600">
                        Company Name
                        <input className={`${fieldClass} mt-1`} value={companyName || ''} readOnly disabled />
                    </label>
                    <label className="block text-xs font-normal text-slate-600">
                        Company Amount (AED)
                        <input
                            className={`${fieldClass} mt-1`}
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={!editable || warranty}
                            value={shareAmountInput(shares.company)}
                            onChange={(event) => onCompanyShare?.(event.target.value)}
                        />
                    </label>
                </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                        <UserRound size={14} className="text-orange-500" />
                        Employee Share
                    </p>
                    <span className="text-sm font-semibold text-orange-500">AED {moneyText(shares.employee)}</span>
                </div>
                <div className="space-y-2">
                    {rows.map((row, index) => (
                        <div key={`${row.employeeId || 'employee'}-${index}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                            <label className="block text-xs font-normal text-slate-600">
                                Employee Name
                                <div className="mt-1">
                                    <SearchableSelect
                                        disabled={!editable || warranty}
                                        value={row.employeeId || ''}
                                        onChange={(nextId) => onEmployeeChange?.(index, nextId)}
                                        placeholder={employeeName?.(row) || row.employeeName || 'Select employee'}
                                        options={employees.map((emp) => ({
                                            value: String(emp._id || emp.id || ''),
                                            label: personName(emp) || emp.employeeId || 'Employee',
                                        }))}
                                    />
                                </div>
                            </label>
                            <label className="block text-xs font-normal text-slate-600">
                                Share Amount (AED)
                                <input
                                    className={`${fieldClass} mt-1`}
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    disabled={!editable || warranty}
                                    value={shareAmountInput(row.paidAmount)}
                                    onChange={(event) => {
                                        if (Array.isArray(employeeRows) && employeeRows.length) onEmployeeAmount?.(index, event.target.value);
                                        else onEmployeeShare?.(event.target.value);
                                    }}
                                    onBlur={(event) => onEmployeeAmountBlur?.(index, event.target.value)}
                                />
                            </label>
                            {editable && !warranty ? (
                                <button
                                    type="button"
                                    className="mb-0.5 inline-flex h-9 w-9 items-center justify-center rounded-full border border-red-200 text-red-500 hover:bg-red-50"
                                    onClick={() => onRemoveEmployee?.(index)}
                                    aria-label="Remove employee"
                                >
                                    <Trash2 size={16} />
                                </button>
                            ) : <span className="h-9 w-9" />}
                        </div>
                    ))}
                </div>
                {editable && !warranty ? (
                    <div className="mt-2 flex justify-end">
                        <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50"
                            onClick={() => onAddEmployee?.()}
                        >
                            <Plus size={14} />
                            Add Employee
                        </button>
                    </div>
                ) : null}
                <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-sm">
                    <span className="text-slate-600">Total Employee Share ({rows.length} Employee{rows.length === 1 ? '' : 's'})</span>
                    <span className="font-semibold text-orange-500">AED {moneyText(shares.employee)}</span>
                </div>
            </div>
            </div>

            <div>
                <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="bg-blue-600" style={{ width: `${companyPct}%` }} />
                    <div className="bg-orange-500" style={{ width: `${employeePct}%` }} />
                </div>
                <div className="mt-1.5 flex justify-between text-xs font-normal text-slate-500">
                    <span>Company: {companyPct.toFixed(2)}%</span>
                    <span>Employees: {employeePct.toFixed(2)}%</span>
                </div>
            </div>

            <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-800">Total Allocated Amount</span>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    AED {moneyText(allocated)}
                    {allocatedMatches ? <Check size={16} className="text-emerald-500" /> : null}
                </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
                <div>
                    <p className="mb-2 text-sm font-medium text-slate-900">Payment Method {warranty ? '' : '*'}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {OIL_PAYMENT_METHOD_OPTIONS.map((option) => {
                            const selected = !warranty && paymentMethod === option.id;
                            return (
                                <label key={option.id} className="inline-flex cursor-pointer items-center gap-2 text-sm font-normal text-slate-800">
                                    <input
                                        type="radio"
                                        name="accounts-approval-method"
                                        className="sr-only"
                                        disabled={!editable || warranty}
                                        checked={selected}
                                        onChange={() => onMethod(option.id)}
                                    />
                                    <span className={`flex h-4 w-4 items-center justify-center rounded-full border ${selected ? 'border-slate-900' : 'border-slate-300'}`}>
                                        {selected ? <span className="h-2 w-2 rounded-full bg-slate-900" /> : null}
                                    </span>
                                    {option.label}
                                </label>
                            );
                        })}
                    </div>
                    {warranty ? <p className="mt-1 text-xs text-slate-500">Warranty — no payment method</p> : null}
                </div>
                {approved ? (
                    <div>
                        <p className="mb-2 text-sm font-medium text-slate-900">Approved Quotation</p>
                        <AccountsPayFile
                            name={approved.name || approved.label}
                            detail={`Approved quotation · AED ${moneyText(amount)}`}
                            url={approved.url}
                            compact
                        />
                    </div>
                ) : null}
            </div>
            {hrRemarks ? <Info label="HR remarks" value={hrRemarks} /> : null}
            <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-800">Accounts Remarks</span>
                <textarea
                    className={`${inputClass} min-h-20`}
                    disabled={!editable}
                    value={remarks}
                    onChange={(event) => onRemarks(event.target.value)}
                    placeholder="Enter accounts remarks..."
                />
            </label>
            {editable ? (
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    <button type="button" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-red-400 bg-white text-sm font-medium text-red-500 disabled:opacity-60" disabled={busy} onClick={onReject}>
                        <X size={16} />
                        Reject
                    </button>
                    <button type="button" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-medium text-white disabled:opacity-60" disabled={busy} onClick={onApprove}>
                        <Check size={16} />
                        Approve and Send to Schedule
                    </button>
                </div>
            ) : null}
        </div>
    );
}

function QuoteList({ rows = [] }) {
    const visible = rows.filter((row) => row.url || row.name);
    if (!visible.length) return null;
    return (
        <div className="sm:col-span-2">
            {visible.map((row) => (
                <FileView key={row.label || row.name} name={row.name || row.label} url={row.url} />
            ))}
        </div>
    );
}

