'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Building2, Calendar, Check, CheckCircle2, ChevronDown, CloudUpload, Download, Droplet, Eye, FileText, Loader2, Lock, Upload, UserRound, XCircle } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { openAttachmentInNewTab } from '@/utils/attachmentPreview';
import { useToast } from '@/hooks/use-toast';
import { useDrivingLicenseHolders } from '@/hooks/useDrivingLicenseHolders';
import ZohoPayAccountSelect from './ZohoPayAccountSelect';
import ZohoVendorSelect from '@/components/ZohoVendorSelect';
import ZohoExpenseSupportSelects from './ZohoExpenseSupportSelects';
import { resolveVehicleServiceFlowStep, serviceRemarkObject, serviceInitiatorName } from '../utils/vehicleServiceFlowStep';
import { formatVehicleServiceReqNo } from '../utils/vehicleServiceReqNo';
import { getVehicleBrandLabel } from '../lib/vehicleProfileCompletion';
import { vehicleHasActiveWarranty } from '../utils/vehicleOilServiceWarranty';
import { normalizeOilPaymentMethod, normalizeOilPaymentType, OIL_PAYMENT_METHOD_OPTIONS } from '../utils/vehicleOilServiceDetailForm';
import GarageLocationField, { googleMapsHref } from './GarageLocationField';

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

function moneyText(value) {
    return money(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function firstFilled(...values) {
    for (const value of values) {
        if (value == null || String(value).trim() === '') continue;
        return value;
    }
    return '';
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
    const list = Array.isArray(files) ? files.filter((file) => file?.url) : [];
    if (!list.length) return null;
    return (
        <div className="mt-2 flex flex-wrap gap-2">
            {list.map((file, index) => (
                <a
                    key={`${file.url}-${index}`}
                    href={file.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-semibold text-blue-600 underline"
                >
                    {file.name || `File ${index + 1}`}
                </a>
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
    'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-500';

function TextInput(props) {
    return <input {...props} className={inputClass} />;
}

function CardShell({ step, title, open, onToggle, state, children, badge, icon, iconClass, hideNumber }) {
    const locked = state === 'future';
    const done = state === 'done';
    const expanded = open;
    return (
        <section className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white">
            <button
                type="button"
                className="flex h-14 w-full items-center gap-3 px-4 text-left"
                onClick={onToggle}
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
                {badge ? <span className="shrink-0 text-sm font-medium text-orange-500">{badge}</span> : null}
                {done && !badge ? <span className="shrink-0 text-sm font-normal text-slate-400">Completed</span> : null}
                {locked && !badge ? <span className="shrink-0 text-sm font-normal text-slate-400">Locked</span> : null}
                <ChevronDown size={16} className={`shrink-0 text-slate-400 transition ${expanded ? 'rotate-180' : ''}`} />
            </button>
            {expanded ? (
                <div className="border-t border-slate-100 px-5 py-5">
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
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl">
                <div className="flex items-center gap-2">
                    {showAlert ? <AlertTriangle size={18} className="shrink-0 text-amber-500" /> : null}
                    <h3 className="text-base font-semibold text-slate-900">{title}</h3>
                </div>
                {subtitle ? <p className="mt-2 text-sm font-normal text-slate-500">{subtitle}</p> : null}
                {warning ? <p className="mt-4 text-sm font-normal leading-6 text-slate-700">{warning}</p> : null}
                <label className="mt-4 block text-sm font-normal text-slate-800">
                    {reasonLabel || (String(title || '').startsWith('Cancel') ? 'Cancellation Reason' : 'Reason')} <span className="text-red-500">*</span>
                    <textarea
                        className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder={reasonPlaceholder || (String(title || '').startsWith('Cancel') ? 'Enter the reason for cancellation...' : 'Enter the reason...')}
                    />
                </label>
                <div className="mt-4 flex justify-end gap-2">
                    <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-normal text-slate-700" onClick={onClose} disabled={busy}>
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
    );
}

export default function VehicleServiceFlowBoard({
    asset,
    service,
    vehicleId,
    serviceId,
    serviceType,
    canAdmin = false,
    canHr = false,
    canAccounts = false,
    onUpdated,
    afterInitiate = false,
    skipApproval = false,
    externalComplete = false,
    reviewForm = null,
}) {
    const { toast } = useToast();
    const resolved = useMemo(() => resolveVehicleServiceFlowStep(asset, service), [asset, service]);
    const remark = resolved.remark || serviceRemarkObject(service);
    const rawFocus = resolved.closed ? 8 : resolved.step <= 2 ? 2 : resolved.step;
    const focusStep = skipApproval && rawFocus >= 3 && rawFocus <= 4 ? 5 : rawFocus;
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
    const garageVendorRequest = useRef(0);

    useEffect(() => {
        setOpenStep(resolved.closed ? 8 : resolved.step <= 2 ? 2 : resolved.step);
        setScheduleEditing(false);
    }, [resolved.closed, resolved.step, serviceId]);

    useEffect(() => {
        const payableAmount =
            remark.invoiceAmount ??
            remark.actualServiceCost ??
            remark.garageBillAmount ??
            remark.estimatedServiceCost ??
            remark.estimatedCost ??
            service?.value;
        const defaultShares = resolveCostShares(
            payableAmount,
            remark.companyShare,
            remark.employeeShare,
            String(remark.amountMode || '').toLowerCase() === 'warranty',
        );
        setForm({
            problem: remark.problemDescription || remark.serviceIssue || service?.description || '',
            drivenById: remark.vehicleDrivenById || remark.carDrivenByEmployeeId || '',
            oilType: remark.oilServiceTypeText || '',
            amountMode: normalizeOilPaymentType(remark.amountMode) || 'amount',
            paymentMethod: normalizeOilPaymentMethod(remark.paymentMethod) || 'cash',
            adminRemarks: remark.adminReviewRemarks || '',
            estimatedCost: remark.estimatedServiceCost ?? remark.estimatedCost ?? service?.value ?? '',
            responsibility: remark.costResponsibility || 'company',
            companyId: remark.companyPayPartyId || remark.companyId || '',
            companyShare: remark.companyShare ?? remark.hrReviewCompanyPay ?? '',
            employeeShare: remark.employeeShare ?? remark.hrReviewEmployeePay ?? '',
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
            completionDate: String(remark.actualCompletionDate || remark.vehicleServiceCompletedAt || '').slice(0, 10),
            returnDate: String(remark.returnDate || '').slice(0, 10),
            handoverDate: String(remark.handOverDate || '').slice(0, 10),
            handedToId: remark.handedOverToId || '',
            actualCost: remark.actualServiceCost ?? remark.totalServiceCharge ?? remark.garageBillAmount ?? '',
            nextOilDate: String(remark.nextServiceDate || '').slice(0, 10),
            nextOilKm: remark.nextChangeKm ?? '',
            serviceKmReading: remark.serviceKmReading ?? '',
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
                remark.estimatedServiceCost,
                remark.estimatedCost,
                service?.value,
            ),
            paymentStatus: remark.paymentStatus || '',
            paymentReference: remark.paymentReference || '',
            companyLiability: remark.finalCompanyLiability != null && remark.finalCompanyLiability !== ''
                ? remark.finalCompanyLiability
                : defaultShares.company,
            employeeLiability: remark.finalEmployeeLiability != null && remark.finalEmployeeLiability !== ''
                ? remark.finalEmployeeLiability
                : defaultShares.employee,
            thirdParty: remark.finalThirdParty != null && remark.finalThirdParty !== ''
                ? remark.finalThirdParty
                : 0,
            paymentRemarks: remark.accountsPaymentRemarks || '',
            expenseAccountId: remark.expenseAccountId || '',
            expenseAccountName: remark.expenseAccountName || '',
            paidThroughAccountId: remark.paidThroughAccountId || '',
            paidThroughAccountName: remark.paidThroughAccountName || '',
            drivenByName: remark.vehicleDrivenByName || '',
        });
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
            return { ...prev, companyLiability, employeeLiability, thirdParty };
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
    const approvedEmployee = money(remark.employeeShare ?? remark.hrReviewEmployeePay);
    const quotesView = [
        { key: 'q1', label: 'Quotation 1', url: service?.attachment, name: remark.attachmentName || remark.quotation1Name },
        { key: 'q2', label: 'Quotation 2', url: service?.quotation2, name: remark.quotation2Name },
        { key: 'q3', label: 'Quotation 3', url: service?.quotation3, name: remark.quotation3Name },
    ].filter((row) => row.url || row.name);
    const initiateAmount = [
        remark.estimatedServiceCost,
        remark.estimatedCost,
        remark.garageBillAmount,
        remark.quotationAmounts?.q1,
        service?.value,
    ].map(money).find((value) => value > 0) || 0;
    const drivenByName = personName(
        employees.find((row) => String(row._id || row.id) === String(remark.carDrivenByEmployeeId || '')),
    ) || remark.vehicleDrivenByName || personName(asset?.assignedTo);
    const responsibilityLabel = remark.costResponsibility === 'shared'
        ? 'Company + Employee'
        : remark.costResponsibility === 'employee'
            ? 'Employee Only'
            : remark.costResponsibility === 'company'
                ? 'Company Only'
                : remark.amountMode
                    ? String(remark.amountMode).replace(/^./, (letter) => letter.toUpperCase())
                    : '';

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
        const cost = money(form.estimatedCost);
        return {
            problemDescription: form.problem,
            serviceIssue: form.problem,
            vehicleDrivenById: form.drivenById,
            carDrivenByEmployeeId: form.drivenById,
            vehicleDrivenByName: driven?.name || '',
            oilServiceTypeText: serviceType === 'Oil Service' ? form.oilType : remark.oilServiceTypeText,
            estimatedServiceCost: cost,
            estimatedCost: cost,
            amountMode: warranty ? 'warranty' : 'amount',
            paymentMethod: warranty ? '' : (form.paymentMethod || 'cash'),
            companyPayPartyId: form.companyId,
            companyId: form.companyId,
            companyName: company,
            companyPayPartyName: company,
            costResponsibility: 'company',
            companyShare: cost,
            employeeShare: 0,
            attachmentName: quotes.q1?.name || remark.attachmentName,
            quotation1Name: quotes.q1?.name || remark.quotation1Name,
            quotation2Name: quotes.q2?.name || remark.quotation2Name,
            quotation3Name: quotes.q3?.name || remark.quotation3Name,
        };
    }

    function adminReviewProblem() {
        if (!form.drivenById) return 'Choose who drove the vehicle.';
        if (serviceType === 'Oil Service' && !String(form.oilType || '').trim()) return 'Choose the oil type.';
        const oilWarranty = serviceType === 'Oil Service' && form.amountMode === 'warranty' && vehicleHasActiveWarranty(asset);
        if (!(money(form.estimatedCost) > 0) && !oilWarranty) return 'Enter the estimated cost.';
        if (serviceType !== 'Oil Service' || form.amountMode !== 'warranty' || !vehicleHasActiveWarranty(asset)) {
            if (!form.paymentMethod) return 'Choose a payment method.';
        }
        if (!form.companyId) return 'Choose the company.';
        if (!String(form.problem || '').trim()) return 'Enter the problem description.';
        return '';
    }

    async function saveAdmin(forward) {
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
            }, money(form.estimatedCost) || undefined);
            if (!forward) {
                finish(saved, 'Draft saved');
                return;
            }
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'approve',
                serviceRecordId: serviceId,
                comment: 'Vehicle Admin Review submitted to HR',
            });
            finish(data, 'Sent to HR');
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
                    toast({
                        variant: 'destructive',
                        title: 'Select a quotation',
                        description: 'Choose one quotation before approving.',
                    });
                    return;
                }
                const approvedQuotationChoice = form.approvedQuotationChoice || quotesView[0]?.key || '';
                await saveWorkflow({
                    hrRemarks: form.hrRemarks,
                    approvedQuotationChoice,
                });
                const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                    action: 'approve',
                    serviceRecordId: serviceId,
                    comment: form.hrRemarks || 'HR approved',
                    serviceUpdates: {
                        remark: JSON.stringify({
                            ...remark,
                            hrRemarks: form.hrRemarks,
                            approvedQuotationChoice,
                        }),
                    },
                });
                finish(data, 'Sent to Accounts');
                return;
            }
            const warrantyPay = String(remark.amountMode || form.amountMode || '').toLowerCase() === 'warranty';
            const chosenMethod = warrantyPay ? '' : (form.paymentMethod || remark.paymentMethod || 'cash');
            const approvedTotal = money(form.estimatedCost);
            const approvedShares = resolveCostShares(
                approvedTotal,
                form.companyShare,
                form.employeeShare,
                warrantyPay,
            );
            await saveWorkflow({
                accountsRemarks: form.accountsRemarks,
                estimatedServiceCost: approvedTotal,
                estimatedCost: approvedTotal,
                companyShare: approvedShares.company,
                employeeShare: approvedShares.employee,
                ...(warrantyPay ? { amountMode: 'warranty' } : { amountMode: 'amount', paymentMethod: chosenMethod }),
            });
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
        };
    }

    function scheduleTimesOk() {
        if (!form.garageName || !form.contactPerson || !form.contactNumber || !form.location || !form.startDate || !form.startTime || !form.endDate || !form.endTime) {
            return 'Fill every required schedule field.';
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
        if (!form.completionDate || !form.returnDate || !form.handoverDate || !form.handedToId || !form.actualCost) {
            toast({ variant: 'destructive', title: 'Complete the service details', description: 'Dates, handover employee, and actual cost are required.' });
            return;
        }
        if (serviceType === 'Oil Service' && (!form.nextOilDate || !form.nextOilKm)) {
            toast({ variant: 'destructive', title: 'Next oil service is required', description: 'Enter the next oil change date and kilometres.' });
            return;
        }
        if (!tireSections) {
            const reading = Number(form.serviceKmReading);
            if (!Number.isFinite(reading) || String(form.serviceKmReading).trim() === '') {
                toast({ variant: 'destructive', title: 'KM reading during service is required', description: 'Enter the KM reading during service.' });
                return;
            }
            if (serviceKmAheadOfVehicle(reading, asset)) {
                toast({ variant: 'destructive', title: 'KM reading is higher than the vehicle', description: SERVICE_KM_GPS_MESSAGE });
                return;
            }
        }
        if (!invoiceFile && !service?.shopInvoice && !remark.shopInvoiceUrl && !remark.garageInvoiceUrl) {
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
                partyName: companyName(form.companyId) || remark.companyName || 'Company',
                payAccountId: form.payAccountId,
                payAccountName: form.payAccountName,
                amount: company,
                description: 'Company liability',
            });
        }
        if (employee > 0) {
            lines.push({
                partyType: 'employee',
                employeeId: remark.vehicleDrivenById || form.drivenById,
                partyName: remark.vehicleDrivenByName || driven?.name || 'Employee',
                payAccountId: form.payAccountId,
                amount: employee,
                description: 'Employee liability',
            });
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
            companyPayPartyId: form.companyId || remark.companyPayPartyId,
            companyName: companyName(form.companyId) || remark.companyName,
            billNumber: form.billNumber,
            billDate: form.billDate,
            payAccountId: form.payAccountId,
            payAccountName: form.payAccountName,
            garagePayAccountId: form.payAccountId,
            garagePayAccountName: form.payAccountName,
            invoiceAmount: money(form.invoiceAmount),
            garageBillAmount: money(form.invoiceAmount),
            billingTotalAmount: money(form.invoiceAmount),
            paymentStatus: form.paymentStatus,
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
                    ? [{
                        employeeId: remark.vehicleDrivenById || form.drivenById,
                        employeeName: remark.vehicleDrivenByName || driven?.name || '',
                        paidAmount: employee,
                    }]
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
        } else if (!form.vendorName || !form.companyId || !form.billNumber || !form.billDate || !form.payAccountId || !form.paymentStatus) {
            return 'Vendor, company, bill number, bill date, chart of accounts, and payment status are required.';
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
            const ids = data?.fineIds || remark.serviceCompletionVehicleDamageFineIds || [];
            toast({
                title: ids.length ? 'Fine submitted' : 'Fine recorded',
                description: data?.message || (ids.length ? `Linked fine ${ids.join(', ')}` : 'The fine enters the existing approval workflow.'),
            });
            if (typeof onUpdated === 'function') onUpdated(data?.asset);
        } catch (error) {
            fail(error, 'Could not submit the fine');
        } finally {
            setBusy(false);
        }
    }

    async function confirmReason() {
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
    const oilFlow = serviceType === 'Oil Service' || tireSections;
    const stepTitle = (index) => {
        if (oilFlow) return STEPS[index].title;
        return [
            'Initiate',
            'Vehicle Admin Review',
            'HR approval',
            'Accounts approval',
            'Schedule service',
            'Complete service',
            'Zoho payment update',
            'Service Completed',
        ][index] || STEPS[index].title;
    };
    const warrantyEnabled = serviceType === 'Oil Service' && vehicleHasActiveWarranty(asset);
    const adminEditable = canAdmin && !resolved.cancelled && !resolved.closed && resolved.step <= 2;
    const withHr = canAdmin && !resolved.cancelled && !resolved.closed && resolved.step === 3;
    const paymentType = warrantyEnabled && form.amountMode === 'warranty' ? 'warranty' : 'amount';
    const quoteSlots = [
        { key: 'q1', label: 'Quotation 1', url: service?.attachment, name: quotes.q1?.name || remark.attachmentName || remark.quotation1Name },
        { key: 'q2', label: 'Quotation 2', url: service?.quotation2, name: quotes.q2?.name || remark.quotation2Name },
        { key: 'q3', label: 'Quotation 3', url: service?.quotation3, name: quotes.q3?.name || remark.quotation3Name },
    ];
    const fieldClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-800 outline-none disabled:bg-slate-50';
    const editable = (step, permission) => !resolved.cancelled && !resolved.closed && resolved.step === step && permission;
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
    const showScheduleForm = schedulePreview || (canEditSchedule && !scheduleSaved);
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

            {reviewForm}

            {afterInitiate || reviewForm ? null : <>
            <CardShell step={2} title={stepTitle(1)} state={cardState(2)} open={openStep === 2} onToggle={() => setOpenStep(openStep === 2 ? 0 : 2)}>
                {remark.awaitingResend && remark.workflowReturnNote ? (
                    <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-normal text-red-800">
                        Rejected by {remark.workflowRejectedBy || 'the previous officer'} on {formatWhen(remark.workflowRejectedAt)}. {remark.workflowReturnNote}
                    </p>
                ) : null}
                <div className={`grid gap-4 ${serviceType === 'Oil Service' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    <label className="block">
                        <QuietLabel required>Vehicle Driven By</QuietLabel>
                        <select className={fieldClass} disabled={!adminEditable} value={form.drivenById || ''} onChange={(event) => set('drivenById', event.target.value)}>
                            <option value="">Select employee with driving license</option>
                            {driverOptions().map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                        </select>
                    </label>
                    {serviceType === 'Oil Service' ? (
                        <label className="block">
                            <QuietLabel required>Oil Type</QuietLabel>
                            <select className={fieldClass} disabled={!adminEditable} value={form.oilType || ''} onChange={(event) => set('oilType', event.target.value)}>
                                <option value="">Select oil type</option>
                                {(form.oilType && !oilTypes.includes(form.oilType) ? [form.oilType, ...oilTypes] : oilTypes).map((type) => <option key={type} value={type}>{type}</option>)}
                            </select>
                        </label>
                    ) : null}
                    <label className="block">
                        <QuietLabel required>Estimated Cost (AED)</QuietLabel>
                        <input className={fieldClass} type="number" min="0" step="0.01" disabled={!adminEditable} value={form.estimatedCost} onChange={(event) => set('estimatedCost', event.target.value)} />
                    </label>
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
                </div>
                <label className="mt-4 block">
                    <QuietLabel required>Company</QuietLabel>
                    <select className={fieldClass} disabled={!adminEditable} value={form.companyId || ''} onChange={(event) => set('companyId', event.target.value)}>
                        <option value="">Select company</option>
                        {companies.map((row) => (
                            <option key={row._id || row.id} value={row._id || row.id}>{row.nickName || row.companyName || row.name}</option>
                        ))}
                    </select>
                </label>
                <label className="mt-4 block">
                    <QuietLabel required>Problem Description</QuietLabel>
                    <GrowingText
                        value={form.problem || ''}
                        disabled={!adminEditable}
                        placeholder="Describe the problem"
                        onChange={(event) => set('problem', event.target.value)}
                    />
                </label>
                <div className="mt-4">
                    <QuietLabel>Service Quotations (Optional)</QuietLabel>
                    <div className="grid gap-3 sm:grid-cols-3">
                        {quoteSlots.map((slot) => (
                            <label key={slot.key} className="flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center">
                                <Upload size={18} className="text-slate-300" />
                                <span className="mt-2 text-sm font-normal text-slate-700">{slot.label}</span>
                                <span className="mt-0.5 max-w-full truncate text-xs font-normal text-slate-400">{slot.name || 'Upload'}</span>
                                <input
                                    type="file"
                                    accept="application/pdf,image/*"
                                    className="hidden"
                                    disabled={!adminEditable}
                                    onChange={async (event) => {
                                        const file = event.target.files?.[0];
                                        event.target.value = '';
                                        if (!file || !adminEditable) return;
                                        const read = await readFile(file);
                                        setQuotes((current) => ({ ...current, [slot.key]: read }));
                                    }}
                                />
                            </label>
                        ))}
                    </div>
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
                    {adminEditable ? (
                        <>
                            <button type="button" className="text-sm font-normal text-red-500" disabled={busy} onClick={() => { setReason(''); setRejectOpen('cancel'); setCancelOpen(true); }}>Cancel Service</button>
                            <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700" disabled={busy} onClick={() => saveAdmin(false)}>Save Draft</button>
                            <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-normal text-white disabled:opacity-60" disabled={busy} onClick={() => saveAdmin(true)}>Send to HR</button>
                        </>
                    ) : withHr ? (
                        <>
                            <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700" disabled={busy} onClick={recallFromHr}>Recall</button>
                            <button type="button" className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-normal text-slate-500" disabled>HR Submitted</button>
                        </>
                    ) : resolved.step > 2 ? (
                        <button type="button" className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-normal text-slate-500" disabled>HR Submitted</button>
                    ) : (
                        <p className="text-sm font-normal text-slate-500">Waiting for the Vehicle Admin Officer.</p>
                    )}
                </div>
            </CardShell>
            </>}

            {skipApproval ? null : <>
            <CardShell step={3} title={stepTitle(2)} state={cardState(3)} open={openStep === 3} onToggle={() => setOpenStep(openStep === 3 ? 0 : 3)}>
                <div className="grid gap-4 sm:grid-cols-2">
                    <Info label="Original Requester" value={requester} />
                    <Info label="Reviewed By" value={remark.adminOfficerAcceptedByName || remark.detailsEnteredByName || remark.submittedByName} />
                    <Info label="Estimated Cost" value={initiateAmount ? `AED ${moneyText(initiateAmount)}` : ''} />
                    <Info label="Cost Responsibility" value={responsibilityLabel} />
                    {money(remark.companyShare) > 0 || money(remark.employeeShare) > 0 ? (
                        <>
                            <Info label="Company Share" value={`AED ${moneyText(remark.companyShare)}`} />
                            <Info label="Employee Share" value={`AED ${moneyText(remark.employeeShare)}`} />
                        </>
                    ) : (
                        <>
                            <Info label="Payment method" value={remark.paymentMethod} />
                            <Info label="Amount" value={initiateAmount ? `AED ${moneyText(initiateAmount)}` : ''} />
                        </>
                    )}
                    {tireSections ? null : <Info label="Oil type" value={remark.oilServiceTypeText} />}
                    {tireSections ? null : (
                        <Info label="Current KM" value={service?.currentKm != null && service.currentKm !== '' ? `${Number(service.currentKm).toLocaleString()} km` : ''} />
                    )}
                    <Info label="Driven by" value={drivenByName} />
                    <div className="sm:col-span-2">
                        <Info label="Description" value={remark.problemDescription || remark.serviceIssue || service?.description} />
                    </div>
                </div>
                {quotesView.length > 1 ? (
                    <div className="mt-4">
                        <QuietLabel>Select one quotation</QuietLabel>
                        <div className="space-y-2">
                            {quotesView.map((quote) => (
                                <label key={quote.key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-700">
                                    <span className="flex min-w-0 items-center gap-2">
                                        <input
                                            type="radio"
                                            name="hr-quotation"
                                            disabled={!editable(3, canHr)}
                                            checked={form.approvedQuotationChoice === quote.key}
                                            onChange={() => set('approvedQuotationChoice', quote.key)}
                                        />
                                        <span className="truncate">{quote.name || quote.label}</span>
                                    </span>
                                    {quote.url ? (
                                        <a href={quote.url} target="_blank" rel="noreferrer" className="text-slate-400" aria-label={`Open ${quote.label}`}>
                                            <Eye size={16} />
                                        </a>
                                    ) : null}
                                </label>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="mt-4"><QuoteList rows={quotesView} /></div>
                )}
                <label className="mt-4 block">
                    <QuietLabel>HR remarks</QuietLabel>
                    <textarea
                        className="min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 disabled:bg-slate-50"
                        disabled={!editable(3, canHr)}
                        placeholder="Enter HR remarks"
                        value={form.hrRemarks || ''}
                        onChange={(event) => set('hrRemarks', event.target.value)}
                    />
                </label>
                {editable(3, canHr) ? (
                    <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
                        <button type="button" className="text-sm font-normal text-red-500" disabled={busy} onClick={() => { setReason(''); setCancelOpen(false); setRejectOpen('hr'); }}>Reject</button>
                        <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-normal text-white disabled:opacity-60" disabled={busy} onClick={() => approveRole('hr')}>Approve & Forward to Accounts</button>
                    </div>
                ) : null}
            </CardShell>

            <CardShell
                step={4}
                title={stepTitle(3)}
                state={cardState(4)}
                open={openStep === 4}
                onToggle={() => setOpenStep(openStep === 4 ? 0 : 4)}
                icon={<FileText size={18} />}
                subtitle="Financial Review & Approval"
                badge={cardState(4) === 'current' ? 'Pending Approval' : ''}
            >
                <AccountsApprovalPanel
                    amount={firstFilled(form.estimatedCost, initiateAmount, remark.estimatedServiceCost, remark.estimatedCost)}
                    companyShare={form.companyShare}
                    employeeShare={form.employeeShare}
                    onAmount={(value) => set('estimatedCost', value)}
                    onCompanyShare={(value) => set('companyShare', value)}
                    onEmployeeShare={(value) => set('employeeShare', value)}
                    companyName={remark.companyPayPartyName || remark.companyName || companyName(form.companyId)}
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
            </CardShell>
            </>}

            <CardShell step={5} title={stepTitle(4)} state={cardState(5)} open={openStep === 5} onToggle={() => setOpenStep(openStep === 5 ? 0 : 5)} subtitle={remark.garageSubmittedByName ? `Scheduled by ${remark.garageSubmittedByName}` : ''}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-3 text-sm text-emerald-700">
                        {resolved.step > 3 ? <span>✓ HR Approved</span> : null}
                        {resolved.step > 4 ? <span>✓ Accounts Approved</span> : null}
                    </div>
                    {canEditSchedule && scheduleSaved && !scheduleEditing ? (
                        <button type="button" className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-800" onClick={() => setScheduleEditing(true)}>
                            Reschedule
                        </button>
                    ) : null}
                </div>
                {showScheduleForm ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="block text-sm">
                            <span className="mb-1 block font-medium text-slate-700">Garage name *</span>
                            <ZohoVendorSelect
                                value={form.garageName || ''}
                                onChange={applyGarageVendor}
                                disabled={schedulePreview || !canEditSchedule}
                                placeholder="Select vendor"
                            />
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
                        <Field label="Service start date *"><CompleteDateInput min={today} disabled={schedulePreview || !canEditSchedule} value={form.startDate || ''} onChange={(event) => set('startDate', event.target.value)} /></Field>
                        <Field label="Service start time *"><TextInput type="time" value={form.startTime || ''} onChange={(event) => set('startTime', event.target.value)} /></Field>
                        <Field label="Expected end date *"><CompleteDateInput min={endDateMin} disabled={schedulePreview || !canEditSchedule} value={form.endDate || ''} onChange={(event) => set('endDate', event.target.value)} /></Field>
                        <Field label="Expected end time *"><TextInput type="time" value={form.endTime || ''} onChange={(event) => set('endTime', event.target.value)} /></Field>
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
                                        <Field label="Service date *"><CompleteDateInput min={today} value={form.startDate || ''} onChange={(event) => set('startDate', event.target.value)} /></Field>
                                        <Field label="Service time *"><TextInput type="time" value={form.startTime || ''} onChange={(event) => set('startTime', event.target.value)} /></Field>
                                        <Field label="Complete service date *"><CompleteDateInput min={endDateMin} value={form.endDate || ''} onChange={(event) => set('endDate', event.target.value)} /></Field>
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

            {externalComplete ? null : <CardShell
                step={6}
                title={stepTitle(5)}
                state={cardState(6)}
                open={openStep === 6}
                onToggle={() => setOpenStep(openStep === 6 ? 0 : 6)}
                icon={<Check size={18} strokeWidth={2.75} />}
                iconClass="bg-emerald-50 text-emerald-600"
                hideNumber
            >
                <p className="mb-4 text-sm font-normal text-slate-500">{serviceNo} | {vehicleName} | {serviceType}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-800">Actual Service Completion Date *</span>
                        <CompleteDateInput min={today} disabled={!editable(6, canAdmin)} value={form.completionDate || ''} onChange={(event) => set('completionDate', event.target.value)} />
                    </label>
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-800">Vehicle Return Date *</span>
                        <CompleteDateInput min={today} disabled={!editable(6, canAdmin)} value={form.returnDate || ''} onChange={(event) => set('returnDate', event.target.value)} />
                    </label>
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-800">Vehicle Handover Date *</span>
                        <CompleteDateInput min={today} disabled={!editable(6, canAdmin)} value={form.handoverDate || ''} onChange={(event) => set('handoverDate', event.target.value)} />
                    </label>
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-800">Handed Over To *</span>
                        <select className={inputClass} disabled={!editable(6, canAdmin)} value={form.handedToId || ''} onChange={(event) => set('handedToId', event.target.value)}>
                            <option value="">Select employee with driving license</option>
                            {driverOptions().map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                        </select>
                    </label>
                    <label className="block text-sm">
                        <span className="mb-1.5 block font-medium text-slate-800">Actual Service Cost (AED) *</span>
                        <TextInput type="number" min="0" step="0.01" placeholder="Enter amount" disabled={!editable(6, canAdmin)} value={form.actualCost} onChange={(event) => set('actualCost', event.target.value)} />
                    </label>
                    {tireSections ? null : (
                        <label className="block text-sm">
                            <span className="mb-1.5 block font-medium text-slate-800">KM reading during service *</span>
                            <TextInput
                                type="number"
                                min="0"
                                step="0.1"
                                placeholder="Enter KM"
                                disabled={!editable(6, canAdmin)}
                                value={form.serviceKmReading}
                                onChange={(event) => set('serviceKmReading', event.target.value)}
                            />
                            {serviceKmAheadOfVehicle(form.serviceKmReading, asset) ? (
                                <span className="mt-1 block text-xs text-red-600">{SERVICE_KM_GPS_MESSAGE}</span>
                            ) : null}
                        </label>
                    )}
                    <CompleteDocPick
                        title="Garage Invoice"
                        hint="Mandatory document"
                        tone="blue"
                        disabled={!editable(6, canAdmin)}
                        onChange={async (event) => { const file = event.target.files?.[0]; if (file) setInvoiceFile(await readFile(file)); }}
                        picked={invoiceFile}
                        savedName={invoiceName}
                        savedUrl={invoiceUrl}
                    />
                    <CompleteDocPick
                        title="Garage Report"
                        hint="Optional document"
                        disabled={!editable(6, canAdmin)}
                        onChange={async (event) => { const file = event.target.files?.[0]; if (file) setReportFile(await readFile(file)); }}
                        picked={reportFile}
                        savedName={reportName}
                        savedUrl={reportUrl}
                    />
                </div>
                {serviceType === 'Oil Service' ? (
                    <div className="mt-4 rounded-xl border border-slate-200 px-4 py-4">
                        <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <Droplet size={16} className="text-blue-500" />
                            Oil Service – Next Service Details
                        </p>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <label className="block text-sm">
                                <span className="mb-1.5 block font-medium text-slate-800">Next Oil Change Date *</span>
                                <CompleteDateInput min={today} disabled={!editable(6, canAdmin)} value={form.nextOilDate || ''} onChange={(event) => set('nextOilDate', event.target.value)} />
                            </label>
                            <label className="block text-sm">
                                <span className="mb-1.5 block font-medium text-slate-800">Next Oil Change KM *</span>
                                <TextInput type="number" min="0" placeholder="Enter KM" disabled={!editable(6, canAdmin)} value={form.nextOilKm} onChange={(event) => set('nextOilKm', event.target.value)} />
                            </label>
                        </div>
                    </div>
                ) : null}
                <label className="mt-4 block text-sm">
                    <span className="mb-1.5 block font-medium text-slate-800">Service Completion Remarks / Short Note</span>
                    <textarea
                        className={`${inputClass} min-h-24`}
                        disabled={!editable(6, canAdmin)}
                        placeholder="Enter the completed service details and additional remarks..."
                        value={form.completionRemarks || ''}
                        onChange={(event) => set('completionRemarks', event.target.value)}
                    />
                </label>
                {editable(6, canAdmin) ? (
                    <div className="mt-4 flex justify-end gap-3">
                        <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800" disabled={busy} onClick={saveCompletionDraft}>Save Draft</button>
                        <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60" disabled={busy} onClick={completeService}>{busy ? <Loader2 className="animate-spin" size={16} /> : 'Complete Service'}</button>
                    </div>
                ) : null}
            </CardShell>}

            {tireSections ? null : <CardShell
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
                    serviceNo={serviceNo}
                    serviceType={serviceType}
                    companies={companies}
                    estimate={estimate}
                    actualInvoice={actualInvoice}
                    variance={variance}
                    approvedEmployee={approvedEmployee}
                    invoiceName={invoiceName}
                    invoiceUrl={invoiceUrl}
                    editable={editable(7, canAccounts)}
                    busy={busy}
                    onLinkFine={linkFine}
                    onSaveDraft={savePaymentDraft}
                    onReturn={() => { setReason(''); setCancelOpen(false); setRejectOpen('payment'); }}
                    onFinalize={finalizePayment}
                    onExpenseAccountChange={(row) => { set('expenseAccountId', row?.id || ''); set('expenseAccountName', row?.name || ''); }}
                    onPaidThroughChange={(row) => { set('paidThroughAccountId', row?.id || ''); set('paidThroughAccountName', row?.name || ''); }}
                    onPayAccountChange={(row) => { set('payAccountId', row?.id || ''); set('payAccountName', row?.name || ''); }}
                />
            </CardShell>}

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
            className={`rounded-lg border px-3 py-2.5 text-left text-sm font-normal disabled:cursor-not-allowed disabled:opacity-50 ${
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
            className="w-full resize-none overflow-hidden rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none disabled:bg-slate-50"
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

function CompleteDateInput({ value, disabled, onChange, min }) {
    const ref = useRef(null);
    function openCalendar() {
        const input = ref.current;
        if (!input || disabled || typeof input.showPicker !== 'function') return;
        try {
            input.showPicker();
        } catch {
            input.focus();
        }
    }
    function changeDate(event) {
        const next = event.target.value;
        if (min && next && next < min) return;
        onChange(event);
    }
    return (
        <div className="relative">
            <input
                ref={ref}
                type="date"
                disabled={disabled}
                min={min || undefined}
                value={value || ''}
                onChange={changeDate}
                onClick={openCalendar}
                className={`${inputClass} pr-10 [&::-webkit-calendar-picker-indicator]:pointer-events-none [&::-webkit-calendar-picker-indicator]:opacity-0`}
            />
            <button
                type="button"
                tabIndex={-1}
                disabled={disabled}
                onClick={openCalendar}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center text-slate-400 disabled:cursor-default"
                aria-label="Open calendar"
            >
                <Calendar size={16} />
            </button>
        </div>
    );
}

function CompleteDocPick({ title, hint, tone, disabled, onChange, picked, savedName, savedUrl }) {
    return (
        <div>
            <label className="flex min-h-[118px] cursor-pointer flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-6 text-center hover:bg-slate-50">
                <FileText size={22} className={tone === 'blue' ? 'text-blue-500' : 'text-slate-400'} />
                <span className="mt-2 text-sm font-semibold text-slate-900">{title}</span>
                <span className="mt-1 text-xs font-normal text-slate-500">{picked?.name || hint}</span>
                <input className="sr-only" type="file" accept="application/pdf,image/*" disabled={disabled} onChange={onChange} />
            </label>
            {picked ? <FileView name={picked.name} url={picked.data} /> : null}
            {!picked && savedUrl ? <FileView name={savedName} url={savedUrl} /> : null}
        </div>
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

function AccountsPayFile({ name, detail, url }) {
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
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-500">
                <FileText size={18} />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-900">{name || 'Document'}</span>
                {detail ? <span className="block truncate text-xs text-slate-500">{detail}</span> : null}
            </span>
            {url ? (
                <span className="flex shrink-0 items-center gap-2 text-slate-400">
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
    return <span className="mb-1.5 block text-sm font-medium text-slate-800">{children}</span>;
}

function AedAmountInput({ value, onChange, disabled, large = false }) {
    const shown = value == null || String(value).trim() === '' ? '' : value;
    const width = Math.min(12, Math.max(String(shown === '' ? '0' : shown).length, 1));
    const size = large ? 'text-[32px]' : 'text-2xl';
    return (
        <label className={`inline-flex items-baseline font-semibold leading-none text-slate-900 ${size}`}>
            <input
                type="number"
                min="0"
                step="0.01"
                disabled={disabled}
                value={shown}
                onChange={onChange}
                style={{ width: `${width + 1}ch` }}
                className={`bg-transparent p-0 text-right font-semibold leading-none text-slate-900 outline-none [appearance:textfield] disabled:cursor-default [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${size}`}
            />
            <span className={`ml-1 font-semibold leading-none text-slate-900 ${large ? 'text-lg' : 'text-sm'}`}>AED</span>
        </label>
    );
}

function AllocationAmount({ label, value, onChange, disabled }) {
    const shown = value == null || String(value).trim() === '' ? 0 : value;
    return (
        <div className="flex items-center justify-between gap-4 py-2.5">
            <span className="text-sm font-normal text-slate-700">{label}</span>
            <AedAmountInput disabled={disabled} value={shown} onChange={onChange} />
        </div>
    );
}

function AccountsPaymentPanel({
    form,
    set,
    remark,
    serviceNo,
    serviceType,
    companies,
    estimate,
    actualInvoice,
    variance,
    approvedEmployee,
    invoiceName,
    invoiceUrl,
    editable,
    busy,
    onLinkFine,
    onSaveDraft,
    onReturn,
    onFinalize,
    onExpenseAccountChange,
    onPaidThroughChange,
    onPayAccountChange,
}) {
    const below = variance >= 0;
    const fineIds = remark.serviceCompletionVehicleDamageFineIds || [];
    const employeeName = remark.vehicleDrivenByName || form.drivenByName || '—';
    return (
        <div className="space-y-5 text-sm text-slate-800">
            <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                <div>
                    <p className="text-sm font-normal text-slate-500">Approved Estimated Cost</p>
                    <p className="mt-1 text-2xl font-semibold leading-none text-slate-900">{moneyText(estimate)} AED</p>
                </div>
                <div>
                    <p className="text-sm font-normal text-slate-500">Actual Invoice Amount</p>
                    <p className="mt-1 text-2xl font-semibold leading-none text-slate-900">{moneyText(actualInvoice)} AED</p>
                </div>
                <div>
                    <p className="text-sm font-normal text-slate-500">Cost Variance</p>
                    <p className={`mt-1 text-sm font-medium ${below ? 'text-emerald-600' : 'text-red-600'}`}>
                        {moneyText(Math.abs(variance))} AED {below ? 'below estimate' : 'above estimate'}
                    </p>
                </div>
                <div>
                    <p className="text-sm font-normal text-slate-500">Service Number</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">{serviceNo || '—'}</p>
                </div>
            </div>

            {serviceType === 'Car Wash' ? (
                <ZohoExpenseSupportSelects
                    disabled={!editable}
                    expenseAccountId={form.expenseAccountId}
                    paidThroughAccountId={form.paidThroughAccountId}
                    onExpenseAccountChange={onExpenseAccountChange}
                    onPaidThroughChange={onPaidThroughChange}
                />
            ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                        <PayLabel>Vendor Name *</PayLabel>
                        <ZohoVendorSelect
                            className="w-full"
                            value={form.vendorName || ''}
                            disabled={!editable}
                            placeholder="Select vendor"
                            onChange={(nextValue) => set('vendorName', nextValue || '')}
                        />
                    </label>
                    <label className="block">
                        <PayLabel>Company *</PayLabel>
                        <select className={inputClass} disabled={!editable} value={form.companyId || ''} onChange={(event) => set('companyId', event.target.value)}>
                            <option value="">Select company</option>
                            {companies.map((row) => <option key={row._id || row.id} value={row._id || row.id}>{row.nickName || row.companyName || row.name}</option>)}
                        </select>
                    </label>
                    <label className="block">
                        <PayLabel>Bill Number *</PayLabel>
                        <TextInput placeholder="Enter invoice number" disabled={!editable} value={form.billNumber || ''} onChange={(event) => set('billNumber', event.target.value)} />
                    </label>
                    <label className="block">
                        <PayLabel>Bill Date *</PayLabel>
                        <CompleteDateInput min={todayInputValue()} disabled={!editable} value={form.billDate || ''} onChange={(event) => set('billDate', event.target.value)} />
                    </label>
                    <label className="block">
                        <PayLabel>Chart of Accounts *</PayLabel>
                        <ZohoPayAccountSelect
                            disabled={!editable}
                            value={form.payAccountId}
                            name={form.payAccountName}
                            onChange={onPayAccountChange}
                        />
                    </label>
                    <label className="block">
                        <PayLabel>Invoice Amount *</PayLabel>
                        <AedAmountInput large disabled={!editable} value={form.invoiceAmount} onChange={(event) => set('invoiceAmount', event.target.value)} />
                    </label>
                    <label className="block">
                        <PayLabel>Payment Status *</PayLabel>
                        <select className={inputClass} disabled={!editable} value={form.paymentStatus || ''} onChange={(event) => set('paymentStatus', event.target.value)}>
                            <option value="">Select status</option>
                            <option>Pending</option>
                            <option>Paid</option>
                            <option>Partially Paid</option>
                        </select>
                    </label>
                    <label className="block">
                        <PayLabel>Payment Reference</PayLabel>
                        <TextInput placeholder="Enter payment reference" disabled={!editable} value={form.paymentReference || ''} onChange={(event) => set('paymentReference', event.target.value)} />
                    </label>
                </div>
            )}

            <div>
                <p className="mb-2 text-sm font-normal text-slate-600">Garage Invoice – Automatically linked from service completion</p>
                {invoiceUrl || invoiceName ? (
                    <AccountsPayFile
                        name={invoiceName || 'Garage invoice'}
                        detail={`Uploaded by ${remark.serviceCompletedByName || 'Vehicle Admin'}`}
                        url={invoiceUrl}
                    />
                ) : (
                    <p className="rounded-xl border border-slate-200 px-3 py-3 text-sm text-slate-400">No garage invoice linked yet</p>
                )}
            </div>

            <div className="border-t border-slate-200 pt-4">
                <p className="text-sm font-semibold text-slate-900">Final Cost Allocation</p>
                <AllocationAmount label="Company Liability" disabled={!editable} value={form.companyLiability} onChange={(event) => set('companyLiability', event.target.value)} />
                <AllocationAmount label="Employee Liability" disabled={!editable} value={form.employeeLiability} onChange={(event) => set('employeeLiability', event.target.value)} />
                <AllocationAmount label="Third-party contribution" disabled={!editable} value={form.thirdParty} onChange={(event) => set('thirdParty', event.target.value)} />
                <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3">
                    <span className="text-sm font-semibold text-slate-900">Total Invoice Value</span>
                    <span className="text-2xl font-semibold leading-none text-slate-900">{moneyText(actualInvoice)} AED</span>
                </div>
            </div>

            <div className="rounded-xl border border-slate-200 px-4 py-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <FileText size={16} className="text-orange-500" />
                    Vehicle Damage Fine
                </p>
                <div className="mt-3 space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-4"><span className="text-slate-500">Employee Name</span><span className="font-medium text-slate-900">{employeeName}</span></div>
                    <div className="flex items-center justify-between gap-4"><span className="text-slate-500">Fine Amount</span><span className="font-medium text-slate-900">{moneyText(form.employeeLiability || approvedEmployee)} AED</span></div>
                    <div className="flex items-center justify-between gap-4"><span className="text-slate-500">Fine Type</span><span className="font-medium text-slate-900">Vehicle Damage</span></div>
                    <div className="flex items-center justify-between gap-4"><span className="text-slate-500">Reference</span><span className="font-medium text-slate-900">{serviceNo || '—'}</span></div>
                    {fineIds.length ? (
                        <div className="flex items-center justify-between gap-4"><span className="text-slate-500">Linked Fine</span><span className="font-medium text-slate-900">{fineIds.join(', ')}</span></div>
                    ) : null}
                </div>
                {editable ? (
                    <button type="button" className="mt-4 w-full rounded-lg border border-slate-200 py-2.5 text-sm font-medium text-blue-600 disabled:opacity-60" disabled={busy} onClick={onLinkFine}>
                        Create / Update Linked Fine
                    </button>
                ) : null}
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
                    <button type="button" className="mr-auto text-sm font-medium text-amber-700" disabled={busy} onClick={onReturn}>Return for Correction</button>
                    <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800" disabled={busy} onClick={onSaveDraft}>Save Draft</button>
                    <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60" disabled={busy} onClick={onFinalize}>Finalize & Close Service</button>
                </div>
            ) : null}
        </div>
    );
}

function AccountsApprovalPanel({
    amount,
    companyShare,
    employeeShare,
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
    onAmount,
    onCompanyShare,
    onEmployeeShare,
}) {
    const shares = resolveCostShares(amount, companyShare, employeeShare, warranty);
    const base = money(shares.company) + money(shares.employee);
    const companyPct = base > 0 ? (money(shares.company) / base) * 100 : 0;
    const employeePct = base > 0 ? (money(shares.employee) / base) * 100 : 0;
    const approved = quotes.find((row) => row.key && row.key === chosenKey) || quotes.find((row) => row.url || row.name);
    return (
        <div className="space-y-4 text-sm text-slate-800">
            <div className="rounded-xl bg-[#f8fafc] px-4 py-6 text-center">
                <p className="text-sm font-normal text-slate-500">Total Estimated Cost</p>
                <div className="mt-1 flex justify-center">
                    <AedAmountInput large disabled={!editable} value={amount} onChange={(event) => onAmount?.(event.target.value)} />
                </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
                    <p className="flex items-center gap-2 text-sm font-normal text-slate-600">
                        <Building2 size={16} className="text-slate-500" />
                        Company Share
                    </p>
                    <div className="mt-2">
                        <AedAmountInput disabled={!editable} value={shares.company} onChange={(event) => onCompanyShare?.(event.target.value)} />
                    </div>
                    {companyName ? <p className="mt-1 truncate text-xs font-normal text-slate-500">{companyName}</p> : null}
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
                    <p className="flex items-center gap-2 text-sm font-normal text-slate-600">
                        <UserRound size={16} className="text-slate-500" />
                        Employee Share
                    </p>
                    <div className="mt-2">
                        <AedAmountInput disabled={!editable} value={shares.employee} onChange={(event) => onEmployeeShare?.(event.target.value)} />
                    </div>
                </div>
            </div>
            <div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="bg-blue-600" style={{ width: `${companyPct}%` }} />
                    <div className="bg-orange-500" style={{ width: `${employeePct}%` }} />
                </div>
                <div className="mt-2 flex justify-between text-xs font-normal text-slate-500">
                    <span>Company: {companyPct.toFixed(2)}%</span>
                    <span>Employee: {employeePct.toFixed(2)}%</span>
                </div>
            </div>
            <div>
                <p className="mb-3 text-sm font-medium text-slate-900">Payment Method {warranty ? '' : '*'}</p>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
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
                    />
                </div>
            ) : null}
            {hrRemarks ? <Info label="HR remarks" value={hrRemarks} /> : null}
            <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-800">Accounts remarks</span>
                <textarea
                    className={`${inputClass} min-h-20`}
                    disabled={!editable}
                    value={remarks}
                    onChange={(event) => onRemarks(event.target.value)}
                    placeholder="Enter accounts remarks"
                />
            </label>
            {editable ? (
                <div className="flex flex-col gap-3 sm:flex-row">
                    <button type="button" className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full border border-red-400 bg-white text-sm font-medium text-red-500 disabled:opacity-60" disabled={busy} onClick={onReject}>
                        <XCircle size={16} />
                        Reject
                    </button>
                    <button type="button" className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-black text-sm font-medium text-white disabled:opacity-60" disabled={busy} onClick={onApprove}>
                        <CheckCircle2 size={16} />
                        Approve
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

