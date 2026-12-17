'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Eye, Loader2, Lock } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { openAttachmentInNewTab } from '@/utils/attachmentPreview';
import { useToast } from '@/hooks/use-toast';
import ZohoPayAccountSelect from './ZohoPayAccountSelect';
import ZohoExpenseSupportSelects from './ZohoExpenseSupportSelects';
import { resolveVehicleServiceFlowStep, serviceRemarkObject, vehicleServiceFlowStatusLabel, serviceInitiatorName, serviceStartLines } from '../utils/vehicleServiceFlowStep';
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
    return money(value).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function personName(emp) {
    if (!emp) return '';
    if (typeof emp === 'string') return emp;
    return [emp.firstName, emp.lastName].filter(Boolean).join(' ').trim() || emp.employeeId || emp.name || '';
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

function gpsReading(asset) {
    const status = String(asset?.locatorGpsStatus || '').toLowerCase();
    const updated = asset?.locatorLastUpdate || asset?.locatorSyncedAt;
    const km = asset?.currentKilometer;
    const offline = !status || ['offline', 'inactive', 'unknown', 'error', 'disconnected'].includes(status);
    if (offline && !updated) return { available: false, text: 'GPS reading unavailable' };
    if (km == null || String(km).trim() === '') return { available: false, text: 'GPS reading unavailable' };
    const n = Number(km);
    if (!Number.isFinite(n)) return { available: false, text: 'GPS reading unavailable' };
    return { available: true, text: `${n.toLocaleString()} km` };
}

function formatWhen(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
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

function CardShell({ step, title, open, onToggle, state, children, subtitle }) {
    const locked = state === 'future';
    const done = state === 'done';
    const expanded = open;
    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <button
                type="button"
                className="flex w-full items-center gap-3 px-4 py-4 text-left"
                onClick={onToggle}
            >
                <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        done ? 'bg-emerald-100 text-emerald-700' : state === 'current' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                >
                    {String(step).padStart(2, '0')}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900">{title}</span>
                    {subtitle ? <span className="block text-xs text-slate-500">{subtitle}</span> : null}
                </span>
                {locked ? <Lock size={16} className="shrink-0 text-slate-300" /> : null}
                <ChevronDown size={18} className={`shrink-0 text-slate-400 transition ${expanded ? 'rotate-180' : ''}`} />
            </button>
            {expanded ? (
                <div className="border-t border-slate-100 px-4 py-4">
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

function Modal({ title, subtitle, warning, reason, setReason, busy, onClose, onConfirm, confirmLabel, confirmClass }) {
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
                <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
                {subtitle ? <p className="mt-1 text-sm text-slate-500">{subtitle}</p> : null}
                {warning ? <p className="mt-3 text-sm text-slate-600">{warning}</p> : null}
                <label className="mt-4 block text-sm font-medium text-slate-700">
                    {title.startsWith('Cancel') ? 'Cancellation Reason *' : 'Reason *'}
                    <textarea
                        className={`${inputClass} mt-1 min-h-24`}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder={title.startsWith('Cancel') ? 'Enter the reason for cancellation...' : 'Enter the reason...'}
                    />
                </label>
                <div className="mt-4 flex justify-end gap-2">
                    <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700" onClick={onClose}>
                        Go Back
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${confirmClass}`}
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
    initiation = null,
}) {
    const { toast } = useToast();
    const resolved = useMemo(() => resolveVehicleServiceFlowStep(asset, service), [asset, service]);
    const remark = resolved.remark || serviceRemarkObject(service);
    const focusStep = resolved.closed ? 8 : resolved.step === 2 ? 1 : resolved.step;
    const [openStep, setOpenStep] = useState(focusStep);
    useEffect(() => {
        setOpenStep(focusStep);
    }, [focusStep]);
    const [busy, setBusy] = useState(false);
    const [employees, setEmployees] = useState([]);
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

    useEffect(() => {
        setOpenStep(resolved.closed ? 8 : resolved.step === 2 ? 1 : resolved.step);
        setScheduleEditing(false);
    }, [resolved.closed, resolved.step, serviceId]);

    useEffect(() => {
        setForm({
            problem: remark.problemDescription || remark.serviceIssue || service?.description || '',
            drivenById: remark.vehicleDrivenById || '',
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
            completionRemarks: remark.returnDescription || remark.completionRemarks || '',
            vendorName: remark.vendorName || remark.garageName || '',
            billNumber: remark.billNumber || '',
            billDate: String(remark.billDate || '').slice(0, 10),
            payAccountId: remark.payAccountId || remark.garagePayAccountId || '',
            payAccountName: remark.payAccountName || '',
            invoiceAmount: remark.invoiceAmount ?? remark.garageBillAmount ?? remark.actualServiceCost ?? '',
            paymentStatus: remark.paymentStatus || '',
            paymentReference: remark.paymentReference || '',
            companyLiability: remark.finalCompanyLiability ?? remark.companyShare ?? '',
            employeeLiability: remark.finalEmployeeLiability ?? remark.employeeShare ?? '',
            thirdParty: remark.finalThirdParty ?? '',
            paymentRemarks: remark.accountsPaymentRemarks || '',
            expenseAccountId: remark.expenseAccountId || '',
            expenseAccountName: remark.expenseAccountName || '',
            paidThroughAccountId: remark.paidThroughAccountId || '',
            paidThroughAccountName: remark.paidThroughAccountName || '',
            drivenByName: remark.vehicleDrivenByName || '',
        });
    }, [service?.remark, service?.updatedAt, serviceId]);

    useEffect(() => {
        let active = true;
        Promise.all([axiosInstance.get('/employee'), axiosInstance.get('/Company')])
            .then(([empRes, companyRes]) => {
                if (!active) return;
                const list = Array.isArray(empRes.data) ? empRes.data : empRes.data?.employees || empRes.data?.data || [];
                setEmployees(Array.isArray(list) ? list : []);
                const companyList = companyRes.data?.companies || companyRes.data || [];
                setCompanies(Array.isArray(companyList) ? companyList : []);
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
    const plate = [asset?.plateEmirate, asset?.plateNumber].filter(Boolean).join(' ').trim();
    const serviceNo = service?.serviceReqNo || service?.serviceNumber || '';
    const requester = serviceInitiatorName(remark, service);
    const statusLabel = vehicleServiceFlowStatusLabel(resolved);
    const gps = gpsReading(asset);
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

    function employeeOptions() {
        return employees.map((row) => ({
            id: String(row._id || row.id || ''),
            name: personName(row) || row.employeeId || 'Employee',
        }));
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
        const driven = employeeOptions().find((row) => row.id === String(form.drivenById));
        const company = companyName(form.companyId);
        const mode = form.responsibility === 'employee' ? 'person' : form.responsibility === 'shared' ? 'split' : 'company';
        const employeeShare = form.responsibility === 'company' ? 0 : money(form.employeeShare);
        const companyShare = form.responsibility === 'employee' ? 0 : money(form.companyShare);
        return {
            problemDescription: form.problem,
            serviceIssue: form.problem,
            vehicleDrivenById: form.drivenById,
            vehicleDrivenByName: driven?.name || '',
            adminReviewRemarks: form.adminRemarks,
            estimatedServiceCost: estimate,
            estimatedCost: estimate,
            costResponsibility: form.responsibility,
            paymentByMode: mode,
            companyPayPartyId: form.companyId,
            companyId: form.companyId,
            companyName: company,
            companyPayPartyName: company,
            companyShare,
            employeeShare,
            hrReviewCompanyPay: companyShare,
            hrReviewEmployeePay: employeeShare,
            companyPayAmount: companyShare,
            employeePayAmount: employeeShare,
            approvedEmployeeShare: employeeShare,
            employeeLiabilityRows:
                employeeShare > 0 && form.drivenById
                    ? [{ employeeId: form.drivenById, employeeName: driven?.name || '', paidAmount: employeeShare }]
                    : [],
            attachmentName: quotes.q1?.name || remark.attachmentName,
            quotation1Name: quotes.q1?.name || remark.quotation1Name,
            quotation2Name: quotes.q2?.name || remark.quotation2Name,
            quotation3Name: quotes.q3?.name || remark.quotation3Name,
        };
    }

    async function saveAdmin(forward) {
        if (!allocationOk()) {
            toast({
                variant: 'destructive',
                title: 'Check the cost split',
                description: 'Company and employee shares must add up to the estimated service cost.',
            });
            return;
        }
        if (!form.drivenById || !String(form.problem || '').trim()) {
            toast({ variant: 'destructive', title: 'Missing review details', description: 'Choose who drove the vehicle and enter the problem.' });
            return;
        }
        setBusy(true);
        try {
            const saved = await saveWorkflow(adminPatch(), {
                attachment: quotes.q1,
                quotation2: quotes.q2,
                quotation3: quotes.q3,
            }, estimate);
            if (!forward) {
                finish(saved, 'Draft saved');
                return;
            }
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'approve',
                serviceRecordId: serviceId,
                comment: form.adminRemarks || 'Vehicle Admin Review submitted',
            });
            finish(data, 'Sent to HR');
        } catch (error) {
            fail(error, 'Could not save the review');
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
                await saveWorkflow({
                    hrRemarks: form.hrRemarks,
                    approvedQuotationChoice: form.approvedQuotationChoice || quotesView[0]?.key || '',
                });
                const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                    action: 'approve',
                    serviceRecordId: serviceId,
                    comment: form.hrRemarks || 'HR approved',
                });
                finish(data, 'Sent to Accounts');
                return;
            }
            await saveWorkflow({ accountsRemarks: form.accountsRemarks });
            if (serviceType === 'Oil Service') {
                const { data } = await axiosInstance.put(
                    `/AssetItem/${vehicleId}/service/${serviceId}/oil-accounts-quote-approve`,
                    {
                        amountMode: String(remark.amountMode || '').toLowerCase() === 'warranty' ? 'warranty' : 'amount',
                        paymentMethod: 'cash',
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
            setScheduleEditing(false);
            finish(data, 'Service scheduled');
        } catch (error) {
            fail(error, 'Could not save the schedule');
        } finally {
            setBusy(false);
        }
    }

    function completionPatch() {
        const handed = employeeOptions().find((row) => row.id === String(form.handedToId));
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
            currentKm: gps.available ? asset.currentKilometer : remark.currentKm,
            gpsKmAvailable: gps.available,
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
        const driven = employeeOptions().find((row) => row.id === String(remark.vehicleDrivenById || form.drivenById));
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

    const editable = (step, permission) => !resolved.cancelled && !resolved.closed && resolved.step === step && permission;
    const cardState = (step) => {
        if (resolved.closed) return 'done';
        if (resolved.step === 2 && step === 1) return 'current';
        if (step < resolved.step) return 'done';
        if (step === resolved.step) return 'current';
        return 'future';
    };

    const assigneeLabel = {
        2: 'Vehicle Admin Officer',
        3: 'HR Officer',
        4: 'Accounts Officer',
        5: 'Vehicle Admin Officer',
        6: 'Vehicle Admin Officer',
        7: 'Accounts Officer',
    }[resolved.step];

    const startLines = serviceStartLines({ ...remark, initiatedByName: requester, requestedByName: requester || remark.requestedByName }, service);
    const calendar = calendarParts(form.startDate);
    const scheduleSaved = vehicleServiceScheduleSaved(remark);
    const canEditSchedule = canAdmin && !resolved.cancelled && !resolved.closed && resolved.step <= 6;
    const schedulePreview = cardState(5) === 'future';
    const showScheduleForm = schedulePreview || (canEditSchedule && (!scheduleSaved || scheduleEditing));
    const scheduleDocumentUrl = remark.garageAttachmentUrl || remark.garageBillAttachmentUrl || '';
    const scheduleDocumentName = remark.garageAttachmentName || 'Service document';
    const invoiceUrl = service?.shopInvoice || remark.garageInvoiceUrl || remark.shopInvoiceUrl || '';
    const invoiceName = remark.garageInvoiceName || remark.shopInvoiceName || 'Garage invoice';
    const reportUrl = service?.serviceCompletionReport || remark.garageReportUrl || '';
    const reportName = remark.garageReportName || 'Garage report';

    return (
        <div className="flex w-full flex-col gap-3">
            <div className={`rounded-xl px-4 py-3 text-sm ${resolved.cancelled ? 'bg-red-50 text-red-800' : resolved.closed ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-700'}`}>
                <span className="font-semibold">{statusLabel}</span>
                {assigneeLabel && !resolved.closed && !resolved.cancelled ? <span> · Assigned to {assigneeLabel}</span> : null}
                {requester ? <span> · Requested by {requester}</span> : null}
            </div>

            <CardShell step={1} title={STEPS[0].title} state={cardState(1)} open={openStep === 1} onToggle={() => setOpenStep(openStep === 1 ? 0 : 1)} subtitle={resolved.step === 1 ? '' : startLines.join(' · ')}>
                {initiation && resolved.step === 1 ? initiation : null}
                {resolved.step === 2 ? (
                    <div>
                        {remark.awaitingResend && remark.workflowReturnNote ? (
                            <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                                Rejected by {remark.workflowRejectedBy || 'the previous officer'} on {formatWhen(remark.workflowRejectedAt)}. {remark.workflowReturnNote}
                            </p>
                        ) : null}
                        {initiation ? (
                            initiation
                        ) : (
                            <>
                                {startLines.map((line) => (
                                    <p key={line} className="text-sm text-slate-700">{line}</p>
                                ))}
                                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                    <Field label="Vehicle driven by *">
                                        <select className={inputClass} disabled={!canAdmin} value={form.drivenById || ''} onChange={(event) => set('drivenById', event.target.value)}>
                                            <option value="">Select employee</option>
                                            {employeeOptions().map((row) => (
                                                <option key={row.id} value={row.id}>{row.name}</option>
                                            ))}
                                        </select>
                                    </Field>
                                    <Field label="Estimated service cost (AED) *">
                                        <TextInput disabled={!canAdmin} type="number" min="0" step="0.01" value={form.estimatedCost} onChange={(event) => set('estimatedCost', event.target.value)} />
                                    </Field>
                                    <Field label="Cost responsibility *">
                                        <select className={inputClass} disabled={!canAdmin} value={form.responsibility || 'company'} onChange={(event) => set('responsibility', event.target.value)}>
                                            <option value="company">Company Only</option>
                                            <option value="shared">Company + Employee</option>
                                            <option value="employee">Employee Only</option>
                                        </select>
                                    </Field>
                                    {form.responsibility !== 'employee' ? (
                                        <Field label="Company *">
                                            <select className={inputClass} disabled={!canAdmin} value={form.companyId || ''} onChange={(event) => set('companyId', event.target.value)}>
                                                <option value="">Select company</option>
                                                {companies.map((row) => (
                                                    <option key={row._id || row.id} value={row._id || row.id}>{row.nickName || row.companyName || row.name}</option>
                                                ))}
                                            </select>
                                        </Field>
                                    ) : null}
                                    {form.responsibility !== 'employee' ? (
                                        <Field label="Company share (AED)">
                                            <TextInput disabled={!canAdmin} type="number" min="0" step="0.01" value={form.companyShare} onChange={(event) => set('companyShare', event.target.value)} />
                                        </Field>
                                    ) : null}
                                    {form.responsibility !== 'company' ? (
                                        <Field label="Employee share (AED)">
                                            <TextInput disabled={!canAdmin} type="number" min="0" step="0.01" value={form.employeeShare} onChange={(event) => set('employeeShare', event.target.value)} />
                                        </Field>
                                    ) : null}
                                </div>
                                <Field label="Problem description *">
                                    <textarea className={`${inputClass} mt-1 min-h-20`} disabled={!canAdmin} value={form.problem || ''} onChange={(event) => set('problem', event.target.value)} />
                                    <SupportingFileLinks files={remark.supportingFiles} />
                                </Field>
                                <Field label="Admin review remarks">
                                    <textarea className={`${inputClass} mt-1 min-h-20`} disabled={!canAdmin} value={form.adminRemarks || ''} onChange={(event) => set('adminRemarks', event.target.value)} />
                                </Field>
                                {canAdmin ? (
                                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                                        {['q1', 'q2', 'q3'].map((key, index) => (
                                            <Field key={key} label={`Quotation ${index + 1}`}>
                                                <input type="file" accept="application/pdf,image/*" onChange={async (event) => {
                                                    const file = event.target.files?.[0];
                                                    if (!file) return;
                                                    const uploaded = await readFile(file);
                                                    setQuotes((prev) => ({ ...prev, [key]: uploaded }));
                                                }} />
                                            </Field>
                                        ))}
                                    </div>
                                ) : null}
                                <QuoteList rows={quotesView} />
                            </>
                        )}
                        {canAdmin ? (
                            <div className="mt-4 flex flex-wrap justify-end gap-2">
                                {initiation ? null : (
                                    <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold" disabled={busy} onClick={() => saveAdmin(false)}>Save Draft</button>
                                )}
                                <button type="button" className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-600" disabled={busy} onClick={() => { setReason(''); setRejectOpen('cancel'); setCancelOpen(true); }}>Cancel</button>
                                <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white" disabled={busy} onClick={initiation ? approveFromInitiate : () => saveAdmin(true)}>Approve</button>
                            </div>
                        ) : (
                            <p className="mt-2 text-sm text-slate-500">Waiting for the Vehicle Admin Officer to approve or cancel.</p>
                        )}
                    </div>
                ) : resolved.step > 2 ? (
                    <div>
                        {startLines.map((line) => (
                            <p key={line} className="text-sm text-slate-700">{line}</p>
                        ))}
                        {initiation || (
                            <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                <Info label="Service number" value={serviceNo} />
                                <Info label="Vehicle" value={vehicleName} />
                                <Info label="Vehicle number" value={plate} />
                                <Info label="Service type" value={serviceType} />
                                <Info label="Oil type" value={remark.oilServiceTypeText} />
                                <Info label="Current KM" value={service?.currentKm != null && service.currentKm !== '' ? `${Number(service.currentKm).toLocaleString()} km` : ''} />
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
                        )}
                    </div>
                ) : null}
            </CardShell>

            <CardShell step={3} title={STEPS[2].title} state={cardState(3)} open={openStep === 3} onToggle={() => setOpenStep(openStep === 3 ? 0 : 3)} subtitle={resolved.step === 3 ? 'Pending Approval' : remark.hrApprovedByName ? `Approved by ${remark.hrApprovedByName}` : ''}>
                <p className="mb-4 text-sm text-slate-500">{[serviceNo, vehicleName, serviceType].filter(Boolean).join(' · ')}</p>
                <div className="grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
                    <Info label="Original Requester" value={requester} />
                    <Info label="Reviewed By" value={remark.adminOfficerAcceptedByName || remark.detailsEnteredByName || remark.submittedByName} />
                    <div>
                        <p className="text-xs text-slate-500">Estimated Cost</p>
                        <p className="text-base font-bold text-slate-900">AED {moneyText(initiateAmount)}</p>
                    </div>
                    <Info label="Cost Responsibility" value={responsibilityLabel} />
                    {money(remark.companyShare) > 0 || money(remark.employeeShare) > 0 ? (
                        <>
                            <p className="text-sm font-bold text-blue-700">Company Share<br />AED {moneyText(remark.companyShare)}</p>
                            <p className="text-sm font-bold text-orange-600">Employee Share<br />AED {moneyText(remark.employeeShare)}</p>
                        </>
                    ) : (
                        <>
                            <Info label="Payment method" value={remark.paymentMethod} />
                            <Info label="Amount" value={`AED ${moneyText(initiateAmount)}`} />
                        </>
                    )}
                    <Info label="Oil type" value={remark.oilServiceTypeText} />
                    <Info label="Current KM" value={service?.currentKm != null && service.currentKm !== '' ? `${Number(service.currentKm).toLocaleString()} km` : ''} />
                    <Info label="Driven by" value={drivenByName} />
                    <Info label="Description" value={remark.scheduleDescription || remark.serviceIssue || service?.description} />
                </div>
                {quotesView.length > 1 ? (
                    <div className="mt-4 space-y-2">
                        <p className="text-sm font-medium text-slate-700">Select one quotation</p>
                        {quotesView.map((quote) => (
                            <label key={quote.key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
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
                ) : (
                    <QuoteList rows={quotesView} />
                )}
                <Field label="HR remarks / rejection reason">
                    <textarea className={`${inputClass} mt-1 min-h-20`} disabled={!editable(3, canHr)} placeholder="Enter remarks..." value={form.hrRemarks || ''} onChange={(event) => set('hrRemarks', event.target.value)} />
                </Field>
                {editable(3, canHr) ? (
                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                        <button type="button" className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-600" disabled={busy} onClick={() => { setReason(''); setCancelOpen(false); setRejectOpen('hr'); }}>Reject Request</button>
                        <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white" disabled={busy} onClick={() => approveRole('hr')}>Approve & Forward to Accounts</button>
                    </div>
                ) : null}
            </CardShell>

            <CardShell step={4} title={STEPS[3].title} state={cardState(4)} open={openStep === 4} onToggle={() => setOpenStep(openStep === 4 ? 0 : 4)} subtitle={remark.accountsQuoteApprovedByName || remark.accountsApprovedByName || ''}>
                <ApprovalSummary remark={remark} requester={requester} vehicleName={vehicleName} plate={plate} serviceNo={serviceNo} serviceType={serviceType} quotes={quotesView} amount={initiateAmount} />
                {remark.hrRemarks ? <Info label="HR remarks" value={remark.hrRemarks} /> : null}
                <Field label="Accounts remarks / rejection reason">
                    <textarea className={`${inputClass} mt-1 min-h-20`} disabled={!editable(4, canAccounts)} value={form.accountsRemarks || ''} onChange={(event) => set('accountsRemarks', event.target.value)} />
                </Field>
                {editable(4, canAccounts) ? (
                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                        <button type="button" className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-600" disabled={busy} onClick={() => { setReason(''); setCancelOpen(false); setRejectOpen('accounts'); }}>Reject Request</button>
                        <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white" disabled={busy} onClick={() => approveRole('accounts')}>Approve & Forward for Service Schedule</button>
                    </div>
                ) : null}
            </CardShell>

            <CardShell step={5} title={STEPS[4].title} state={cardState(5)} open={openStep === 5} onToggle={() => setOpenStep(openStep === 5 ? 0 : 5)} subtitle={remark.garageSubmittedByName ? `Scheduled by ${remark.garageSubmittedByName}` : ''}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-3 text-sm text-emerald-700">
                        {resolved.step > 3 ? <span>✓ HR Approved</span> : null}
                        {resolved.step > 4 ? <span>✓ Accounts Approved</span> : null}
                    </div>
                    {canEditSchedule && scheduleSaved && !showScheduleForm ? (
                        <button type="button" className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-800" onClick={() => setScheduleEditing(true)}>
                            Edit
                        </button>
                    ) : null}
                </div>
                {showScheduleForm ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Garage name *"><TextInput value={form.garageName || ''} onChange={(event) => set('garageName', event.target.value)} /></Field>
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
                        <Field label="Service start date *"><TextInput type="date" value={form.startDate || ''} onChange={(event) => set('startDate', event.target.value)} /></Field>
                        <Field label="Service start time *"><TextInput type="time" value={form.startTime || ''} onChange={(event) => set('startTime', event.target.value)} /></Field>
                        <Field label="Expected end date *"><TextInput type="date" value={form.endDate || ''} onChange={(event) => set('endDate', event.target.value)} /></Field>
                        <Field label="Expected end time *"><TextInput type="time" value={form.endTime || ''} onChange={(event) => set('endTime', event.target.value)} /></Field>
                        <div className="sm:col-span-2">
                            <Field label="Service instructions">
                                <textarea className={`${inputClass} min-h-20`} value={form.instructions || ''} onChange={(event) => set('instructions', event.target.value)} />
                            </Field>
                            <Field label="Service documents">
                                <input className="mt-1 block text-sm" type="file" accept="application/pdf,image/*" onChange={async (event) => {
                                    const file = event.target.files?.[0];
                                    if (file) setScheduleFile(await readFile(file));
                                }} />
                                {scheduleFile ? <FileView name={scheduleFile.name} url={scheduleFile.data} /> : null}
                                {scheduleDocumentUrl ? <FileView name={scheduleDocumentName} url={scheduleDocumentUrl} /> : null}
                            </Field>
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
                                <Info label="Start" value={[dayLabel(form.startDate), form.startTime].filter(Boolean).join(' · ')} />
                                <Info label="Expected end" value={[dayLabel(form.endDate), form.endTime].filter(Boolean).join(' · ')} />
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
                        </div>
                    </div>
                )}
            </CardShell>

            <CardShell step={6} title={STEPS[5].title} state={cardState(6)} open={openStep === 6} onToggle={() => setOpenStep(openStep === 6 ? 0 : 6)} subtitle={remark.serviceCompletedByName || ''}>
                <p className="mb-3 text-sm text-slate-500">{serviceNo} | {vehicleName} | {serviceType}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Actual service completion date *"><TextInput type="date" disabled={!editable(6, canAdmin)} value={form.completionDate || ''} onChange={(event) => set('completionDate', event.target.value)} /></Field>
                    <Field label="Vehicle return date *"><TextInput type="date" disabled={!editable(6, canAdmin)} value={form.returnDate || ''} onChange={(event) => set('returnDate', event.target.value)} /></Field>
                    <Field label="Vehicle handover date *"><TextInput type="date" disabled={!editable(6, canAdmin)} value={form.handoverDate || ''} onChange={(event) => set('handoverDate', event.target.value)} /></Field>
                    <Field label="Handed over to *">
                        <select className={inputClass} disabled={!editable(6, canAdmin)} value={form.handedToId || ''} onChange={(event) => set('handedToId', event.target.value)}>
                            <option value="">Select employee</option>
                            {employeeOptions().map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                        </select>
                    </Field>
                    <Field label="Actual service cost (AED) *"><TextInput type="number" min="0" step="0.01" disabled={!editable(6, canAdmin)} value={form.actualCost} onChange={(event) => set('actualCost', event.target.value)} /></Field>
                    <Info label="Current KM – GPS" value={gps.text} />
                    {serviceType === 'Oil Service' ? (
                        <>
                            <Field label="Next oil change date *"><TextInput type="date" disabled={!editable(6, canAdmin)} value={form.nextOilDate || ''} onChange={(event) => set('nextOilDate', event.target.value)} /></Field>
                            <Field label="Next oil change KM *"><TextInput type="number" min="0" disabled={!editable(6, canAdmin)} value={form.nextOilKm} onChange={(event) => set('nextOilKm', event.target.value)} /></Field>
                        </>
                    ) : null}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                        {editable(6, canAdmin) || cardState(6) === 'future' ? (
                            <Field label="Garage invoice *">
                                <input className="block text-sm" type="file" accept="application/pdf,image/*" disabled={!editable(6, canAdmin)} onChange={async (event) => { const file = event.target.files?.[0]; if (file) setInvoiceFile(await readFile(file)); }} />
                            </Field>
                        ) : null}
                        {invoiceFile ? <FileView name={invoiceFile.name} url={invoiceFile.data} /> : null}
                        {invoiceUrl ? <FileView name={invoiceName} url={invoiceUrl} /> : null}
                    </div>
                    <div>
                        {editable(6, canAdmin) || cardState(6) === 'future' ? (
                            <Field label="Garage report">
                                <input className="block text-sm" type="file" accept="application/pdf,image/*" disabled={!editable(6, canAdmin)} onChange={async (event) => { const file = event.target.files?.[0]; if (file) setReportFile(await readFile(file)); }} />
                            </Field>
                        ) : null}
                        {reportFile ? <FileView name={reportFile.name} url={reportFile.data} /> : null}
                        {reportUrl ? <FileView name={reportName} url={reportUrl} /> : null}
                    </div>
                </div>
                <Field label="Service completion remarks">
                    <textarea className={`${inputClass} mt-1 min-h-20`} disabled={!editable(6, canAdmin)} value={form.completionRemarks || ''} onChange={(event) => set('completionRemarks', event.target.value)} />
                </Field>
                {editable(6, canAdmin) ? (
                    <div className="mt-4 flex justify-end gap-2">
                        <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold" disabled={busy} onClick={saveCompletionDraft}>Save Draft</button>
                        <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white" disabled={busy} onClick={completeService}>{busy ? <Loader2 className="animate-spin" size={16} /> : 'Complete Service'}</button>
                    </div>
                ) : null}
            </CardShell>

            <CardShell step={7} title={STEPS[6].title} state={cardState(7)} open={openStep === 7} onToggle={() => setOpenStep(openStep === 7 ? 0 : 7)} subtitle={resolved.step === 7 ? 'Payment pending with Accounts' : ''}>
                <div className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
                    <Info label="Approved estimated cost" value={`AED ${moneyText(estimate || remark.estimatedServiceCost)}`} />
                    <Info label="Actual invoice amount" value={`AED ${moneyText(actualInvoice)}`} />
                    <p className={variance >= 0 ? 'text-emerald-700' : 'text-red-600'}>
                        Cost variance: AED {moneyText(Math.abs(variance))} {variance >= 0 ? 'below estimate' : 'above estimate'}
                    </p>
                    <Info label="Service number" value={serviceNo} />
                </div>
                {serviceType === 'Car Wash' ? (
                    <ZohoExpenseSupportSelects
                        disabled={!editable(7, canAccounts)}
                        expenseAccountId={form.expenseAccountId}
                        paidThroughAccountId={form.paidThroughAccountId}
                        onExpenseAccountChange={(row) => { set('expenseAccountId', row?.id || ''); set('expenseAccountName', row?.name || ''); }}
                        onPaidThroughChange={(row) => { set('paidThroughAccountId', row?.id || ''); set('paidThroughAccountName', row?.name || ''); }}
                    />
                ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Vendor name *"><TextInput disabled={!editable(7, canAccounts)} value={form.vendorName || ''} onChange={(event) => set('vendorName', event.target.value)} /></Field>
                        <Field label="Company *">
                            <select className={inputClass} disabled={!editable(7, canAccounts)} value={form.companyId || ''} onChange={(event) => set('companyId', event.target.value)}>
                                <option value="">Select company</option>
                                {companies.map((row) => <option key={row._id || row.id} value={row._id || row.id}>{row.nickName || row.companyName || row.name}</option>)}
                            </select>
                        </Field>
                        <Field label="Bill number *"><TextInput disabled={!editable(7, canAccounts)} value={form.billNumber || ''} onChange={(event) => set('billNumber', event.target.value)} /></Field>
                        <Field label="Bill date *"><TextInput type="date" disabled={!editable(7, canAccounts)} value={form.billDate || ''} onChange={(event) => set('billDate', event.target.value)} /></Field>
                        <div className="sm:col-span-2">
                            <Field label="Chart of accounts *">
                                <ZohoPayAccountSelect
                                    disabled={!editable(7, canAccounts)}
                                    value={form.payAccountId}
                                    name={form.payAccountName}
                                    onChange={(row) => { set('payAccountId', row?.id || ''); set('payAccountName', row?.name || ''); }}
                                />
                            </Field>
                        </div>
                        <Field label="Invoice amount (AED) *"><TextInput type="number" min="0" step="0.01" disabled={!editable(7, canAccounts)} value={form.invoiceAmount} onChange={(event) => set('invoiceAmount', event.target.value)} /></Field>
                        <Field label="Payment status *">
                            <select className={inputClass} disabled={!editable(7, canAccounts)} value={form.paymentStatus || ''} onChange={(event) => set('paymentStatus', event.target.value)}>
                                <option value="">Select status</option>
                                <option value="Pending">Pending</option>
                                <option value="Paid">Paid</option>
                                <option value="Partially Paid">Partially Paid</option>
                            </select>
                        </Field>
                        <Field label="Payment reference"><TextInput disabled={!editable(7, canAccounts)} value={form.paymentReference || ''} onChange={(event) => set('paymentReference', event.target.value)} /></Field>
                    </div>
                )}
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <Field label="Company liability"><TextInput type="number" min="0" step="0.01" disabled={!editable(7, canAccounts)} value={form.companyLiability} onChange={(event) => set('companyLiability', event.target.value)} /></Field>
                    <Field label="Employee liability"><TextInput type="number" min="0" step="0.01" disabled={!editable(7, canAccounts)} value={form.employeeLiability} onChange={(event) => set('employeeLiability', event.target.value)} /></Field>
                    <Field label="Third-party contribution"><TextInput type="number" min="0" step="0.01" disabled={!editable(7, canAccounts)} value={form.thirdParty} onChange={(event) => set('thirdParty', event.target.value)} /></Field>
                </div>
                <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-3 text-sm">
                    <p className="font-semibold text-slate-800">Vehicle Damage Fine</p>
                    <p>Employee: {remark.vehicleDrivenByName || '—'}</p>
                    <p>Fine amount: AED {moneyText(form.employeeLiability || approvedEmployee)}</p>
                    <p>Fine type: Vehicle Damage</p>
                    <p>Reference: {serviceNo || '—'}</p>
                    <p>Linked fine: {(remark.serviceCompletionVehicleDamageFineIds || []).join(', ') || 'Not submitted yet'}</p>
                    {editable(7, canAccounts) ? (
                        <button type="button" className="mt-2 text-sm font-semibold text-blue-700" disabled={busy} onClick={linkFine}>Create / Update Linked Fine</button>
                    ) : null}
                </div>
                <QuoteList rows={[{ label: 'Garage invoice', url: service?.shopInvoice, name: remark.garageInvoiceName }].filter((row) => row.url || row.name)} />
                <Field label="Accounts remarks">
                    <textarea className={`${inputClass} mt-1 min-h-16`} disabled={!editable(7, canAccounts)} value={form.paymentRemarks || ''} onChange={(event) => set('paymentRemarks', event.target.value)} />
                </Field>
                {editable(7, canAccounts) ? (
                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                        <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold" disabled={busy} onClick={savePaymentDraft}>Save Draft</button>
                        <button type="button" className="rounded-lg border border-amber-300 px-4 py-2 text-sm font-semibold text-amber-800" disabled={busy} onClick={() => { setReason(''); setCancelOpen(false); setRejectOpen('payment'); }}>Return for Correction</button>
                        <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white" disabled={busy} onClick={finalizePayment}>Finalize & Close Service</button>
                    </div>
                ) : null}
            </CardShell>

            {resolved.closed ? (
                <CardShell step={8} title={STEPS[7].title} state="done" open={openStep === 8} onToggle={() => setOpenStep(openStep === 8 ? 0 : 8)} subtitle="Closed after Accounts finalization">
                    <p className="text-sm text-emerald-700">This service is closed. The task stays closed and the original requester is unchanged.</p>
                    <Info label="Closed by" value={remark.accountsBillingApprovedByName || ''} />
                    <Info label="Closed on" value={formatWhen(remark.accountsBillingApprovedAt)} />
                </CardShell>
            ) : null}

            {cancelOpen ? (
                <Modal
                    title="Cancel Vehicle Service"
                    subtitle={`${serviceNo || 'Service'} | ${vehicleName} | ${serviceType}`}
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
            {rejectOpen && rejectOpen !== 'cancel' ? (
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

function Info({ label, value }) {
    return (
        <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
            <p className="text-sm font-semibold text-slate-800">{value || '—'}</p>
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

function ApprovalSummary({ remark, requester, vehicleName, plate, serviceNo, serviceType, quotes, amount }) {
    const cost = amount > 0 ? amount : money(remark.estimatedServiceCost || remark.estimatedCost);
    return (
        <div className="mb-3 grid gap-3 text-sm sm:grid-cols-2">
            <Info label="Service" value={`${serviceNo} · ${vehicleName} · ${serviceType}`} />
            <Info label="Vehicle number" value={plate} />
            <Info label="Original requester" value={requester} />
            <Info label="Reviewed by" value={remark.adminOfficerAcceptedByName || remark.detailsEnteredByName} />
            <Info label="Vehicle driven by" value={remark.vehicleDrivenByName} />
            <Info label="Estimated cost" value={`AED ${moneyText(cost)}`} />
            <Info label="Payment" value={[remark.amountMode, remark.paymentMethod].filter(Boolean).join(' · ')} />
            <Info label="Description" value={remark.scheduleDescription || remark.serviceIssue} />
            <Info label="Cost responsibility" value={remark.costResponsibility} />
            <p className="text-blue-700">Company share: AED {moneyText(remark.companyShare)}</p>
            <p className="text-orange-600">Employee share: AED {moneyText(remark.employeeShare)}</p>
            <Info label="Admin remarks" value={remark.adminReviewRemarks} />
            <QuoteList rows={quotes} />
        </div>
    );
}
