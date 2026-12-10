'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Plus, RotateCcw, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { DatePicker, MonthPicker } from '@/components/ui/date-picker';

const WEEKDAY_INDEX = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
};

function currentMonthKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function todayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function monthKeyOrEmpty(value) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || '').trim())
        ? String(value).trim()
        : '';
}

function kmText(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '0.00';
    return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dateHeading(dateKey) {
    const [year, month, day] = String(dateKey || '').split('-');
    if (!year || !month || !day) return dateKey || '—';
    return `${day}/${month}/${year}`;
}

function weekdayIndex(dateKey) {
    const [year, month, day] = String(dateKey || '').split('-').map(Number);
    if (!year || !month || !day) return -1;
    return new Date(year, month - 1, day).getDay();
}

function savedLimit(row) {
    const value = Number(row?.dailyLimit);
    return Number.isFinite(value) && value > 0 ? value : null;
}

function excessOf(value, limit) {
    const km = Number(value) || 0;
    if (!(Number(limit) > 0) || km <= limit) return 0;
    return km - limit;
}

function cellTone(value, limit) {
    const km = Number(value) || 0;
    if (!(Number(limit) > 0) || km <= limit) return 'text-slate-700';
    return 'bg-yellow-200 text-yellow-950';
}

function offDaysFromWorkingTime(data) {
    const doc = data?.workingTime || data || {};
    const week = doc.office && typeof doc.office === 'object' ? doc.office : null;
    if (!week) return new Set([0, 6]);
    return new Set(
        Object.entries(WEEKDAY_INDEX)
            .filter(([key]) => Boolean(week[key]?.isOffDay))
            .map(([, index]) => index),
    );
}

function offDayStatus(use) {
    if (use?.useType === 'company') return 'Company use';
    if (use?.personalKind === 'uninformed') return 'Fine drafted';
    if (use?.personalKind === 'informed') return 'Personal use';
    return 'Classify';
}

function DaySheet({ month, dayNotes, reviews, offDayUses, onDayClick }) {
    const dates = month?.dates || [];
    const rows = month?.rows || [];
    const totals = month?.totals || {};
    const grand = rows.reduce((sum, row) => sum + (Number(row.kmUsed) || 0), 0);

    return (
        <div className="overflow-x-auto border-t border-slate-200">
            <table className="min-w-max w-full border-collapse text-[11px] sm:text-xs">
                <thead>
                    <tr className="bg-slate-50 text-slate-600">
                        <th className="sticky left-0 z-20 bg-slate-50 px-2 py-2 text-left font-bold border-b border-r border-slate-200 min-w-[3.25rem]">Sl no</th>
                        <th className="sticky left-[3.25rem] z-20 bg-slate-50 px-2 py-2 text-left font-bold border-b border-r border-slate-200 min-w-[6.5rem]">Vehicle no</th>
                        <th className="sticky left-[9.75rem] z-20 bg-slate-50 px-2 py-2 text-left font-bold border-b border-r border-slate-200 min-w-[11rem]">Driver</th>
                        {dates.map((date) => (
                            <th key={date} className="px-2 py-2 text-right font-bold border-b border-slate-200 whitespace-nowrap min-w-[5.5rem]">
                                <div>{dateHeading(date)}</div>
                                {dayNotes.get(date) ? (
                                    <div className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-teal-700">{dayNotes.get(date)}</div>
                                ) : null}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.length ? rows.map((row, index) => (
                        <tr key={row.vehicleId || `${row.plate}-${index}`} className="border-b border-slate-100">
                            <td className="sticky left-0 z-10 bg-white px-2 py-1.5 border-r border-slate-200 text-slate-500">{index + 1}</td>
                            <td className="sticky left-[3.25rem] z-10 bg-white px-2 py-1.5 border-r border-slate-200 font-semibold text-slate-800 whitespace-nowrap">{row.plate || '—'}</td>
                            <td className="sticky left-[9.75rem] z-10 bg-white px-2 py-1.5 border-r border-slate-200 text-slate-700 whitespace-nowrap">{row.driver || 'UNASSIGNED'}</td>
                            {dates.map((date) => {
                                const cap = savedLimit(row);
                                const km = Number(row.days?.[date]) || 0;
                                const over = excessOf(km, cap);
                                const review = reviews?.[`${row.vehicleId}|${date}`];
                                const note = dayNotes.get(date);
                                const offDay = km > 0 && (note === 'Holiday' || note === 'Weekend');
                                const use = offDayUses?.[`${row.vehicleId}|${date}`];
                                const settled = review?.status === 'Pending' || review?.status === 'Approved';
                                const blink = over > 0 && !settled;
                                const tone = offDay && over <= 0 ? 'bg-yellow-200 text-yellow-950' : cellTone(km, cap);
                                return (
                                    <td
                                        key={date}
                                        className={`px-2 py-1.5 text-right tabular-nums border-l border-slate-100 ${tone} ${blink ? 'excess-km-blink' : ''} ${(over > 0 || offDay) ? 'cursor-pointer' : ''}`}
                                        onClick={(over > 0 || offDay) ? () => onDayClick?.({
                                            vehicleId: row.vehicleId,
                                            plate: row.plate,
                                            driver: row.driver,
                                            date,
                                            km,
                                            excess: over,
                                            limit: cap,
                                            review,
                                            offDay,
                                            kind: note || '',
                                            use,
                                        }) : undefined}
                                    >
                                        <div>{kmText(km)}</div>
                                        {over > 0 ? (
                                            <div className="mt-0.5 text-[9px] font-bold uppercase leading-tight">
                                                Excess fuel limit
                                                <div className="tabular-nums">{kmText(over)}</div>
                                                <div>{review?.status === 'Pending' ? 'With HR' : review?.status === 'Approved' ? 'Approved' : review?.status === 'Rejected' ? 'Rejected' : 'Add reason'}</div>
                                            </div>
                                        ) : null}
                                        {offDay ? (
                                            <div className="mt-0.5 text-[9px] font-bold uppercase leading-tight">
                                                {note === 'Holiday' ? 'Holiday' : 'Weekend'}
                                                <div>{offDayStatus(use)}</div>
                                            </div>
                                        ) : null}
                                    </td>
                                );
                            })}
                        </tr>
                    )) : (
                        <tr>
                            <td colSpan={3 + dates.length} className="px-4 py-6 text-center text-slate-500">No vehicles match this filter.</td>
                        </tr>
                    )}
                    {rows.length ? (
                        <tr className="bg-slate-100 font-bold text-slate-900">
                            <td className="sticky left-0 z-10 bg-slate-100 px-2 py-2 border-r border-slate-200 tabular-nums">{kmText(grand)}</td>
                            <td className="sticky left-[3.25rem] z-10 bg-slate-100 px-2 py-2 border-r border-slate-200" />
                            <td className="sticky left-[9.75rem] z-10 bg-slate-100 px-2 py-2 border-r border-slate-200">Total</td>
                            {dates.map((date) => (
                                <td key={date} className="px-2 py-2 text-right tabular-nums">
                                    {kmText(totals[date])}
                                </td>
                            ))}
                        </tr>
                    ) : null}
                </tbody>
            </table>
        </div>
    );
}

function AddDailyKmLimitModal({ vehicles, projectCoordinatorSet, onClose, onSaved }) {
    const { toast } = useToast();
    const [vehicleId, setVehicleId] = useState('');
    const [employeeId, setEmployeeId] = useState('');
    const [limitValue, setLimitValue] = useState('');
    const [saving, setSaving] = useState(false);

    const employees = useMemo(() => {
        const seen = new Map();
        vehicles.forEach((vehicle) => {
            const id = String(vehicle.employeeId || '').trim();
            if (!id || seen.has(id)) return;
            seen.set(id, String(vehicle.employeeName || id).trim());
        });
        return [...seen.entries()]
            .map(([id, name]) => ({ id, name }))
            .sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }));
    }, [vehicles]);

    const applyVehicle = (nextId) => {
        const vehicle = vehicles.find((item) => item.vehicleId === nextId);
        setVehicleId(nextId);
        setEmployeeId(vehicle?.employeeId || '');
        setLimitValue(vehicle?.limitValue ? String(vehicle.limitValue) : '');
    };

    const applyEmployee = (nextId) => {
        setEmployeeId(nextId);
        if (!nextId) return;
        const matches = vehicles.filter((item) => item.employeeId === nextId);
        if (!matches.length) return;
        const vehicle = matches[0];
        setVehicleId(vehicle.vehicleId);
        setLimitValue(vehicle.limitValue ? String(vehicle.limitValue) : '');
    };

    const save = async () => {
        const amount = Number(limitValue);
        if (!vehicleId) {
            toast({ variant: 'destructive', title: 'Daily limit', description: 'Choose a vehicle.' });
            return;
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            toast({ variant: 'destructive', title: 'Daily limit', description: 'Enter a limit greater than zero.' });
            return;
        }
        setSaving(true);
        try {
            const saved = await axiosInstance.post('/VehicleFuel/daily-km-limits', {
                vehicleId,
                limitValue: amount,
            });
            const coordinatorSet = saved.data?.projectCoordinatorSet !== false;
            toast({
                title: 'Daily limit saved',
                description: coordinatorSet
                    ? 'Days above this limit are checked and sent to the project coordinator.'
                    : 'Only the limit is saved. Add a project coordinator on the flowchart to send the excess check.',
            });
            onSaved();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Daily limit',
                description: error?.response?.data?.message || 'Could not save the limit.',
            });
        } finally {
            setSaving(false);
        }
    };

    const selected = vehicles.find((item) => item.vehicleId === vehicleId);
    const employeeVehicles = employeeId
        ? vehicles.filter((item) => item.employeeId === employeeId)
        : vehicles;

    return createPortal(
        <div className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
            <div
                role="dialog"
                aria-labelledby="daily-km-limit-title"
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-100"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-teal-50/50">
                    <div>
                        <h2 id="daily-km-limit-title" className="text-sm font-black uppercase tracking-widest text-teal-800">
                            Add limit
                        </h2>
                        <p className="text-xs text-slate-500 mt-1">Daily kilometers allowed before a day counts as excess.</p>
                    </div>
                    <button type="button" onClick={onClose} className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-white" title="Close">
                        <X size={18} />
                    </button>
                </div>
                <div className="p-5 space-y-4">
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Vehicle no
                        <select
                            value={vehicleId}
                            onChange={(event) => applyVehicle(event.target.value)}
                            className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold normal-case tracking-normal text-slate-800"
                        >
                            <option value="">Select vehicle</option>
                            {vehicles.map((vehicle) => (
                                <option key={vehicle.vehicleId} value={vehicle.vehicleId}>{vehicle.plate || '—'}</option>
                            ))}
                        </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Employee name
                        <select
                            value={employeeId}
                            onChange={(event) => applyEmployee(event.target.value)}
                            className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold normal-case tracking-normal text-slate-800"
                        >
                            <option value="">{selected && !selected.employeeId ? 'Unassigned' : 'Select employee'}</option>
                            {employees.map((employee) => (
                                <option key={employee.id} value={employee.id}>{employee.name}</option>
                            ))}
                        </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Limit value
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            value={limitValue}
                            onChange={(event) => setLimitValue(event.target.value)}
                            placeholder="Kilometers per day"
                            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold normal-case tracking-normal text-slate-800"
                        />
                    </label>
                    {employeeVehicles.length > 1 && employeeId ? (
                        <p className="text-xs text-slate-500">This employee has more than one vehicle. The first plate is filled in; change the vehicle if you need another.</p>
                    ) : null}
                    {projectCoordinatorSet === false ? (
                        <p className="text-xs text-slate-500">No project coordinator is on the flowchart. Saving stores the limit only. Excess email, notification, bell, and task stay off until a coordinator is added.</p>
                    ) : null}
                </div>
                <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-100 bg-slate-50/70">
                    <button type="button" onClick={onClose} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-600">
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={save}
                        disabled={saving}
                        className="h-9 px-4 rounded-lg bg-teal-700 text-sm font-semibold text-white disabled:opacity-50"
                    >
                        {saving ? 'Saving…' : 'Save'}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

function ExcessReasonModal({ cell, onClose, onSaved }) {
    const { toast } = useToast();
    const [reason, setReason] = useState(cell?.review?.status === 'Rejected' ? '' : (cell?.review?.reason || ''));
    const [saving, setSaving] = useState(false);
    const locked = cell?.review?.status === 'Pending' || cell?.review?.status === 'Approved';

    const submit = async () => {
        const text = reason.trim();
        if (!text) {
            toast({ variant: 'destructive', title: 'Reason', description: 'Enter a reason.' });
            return;
        }
        setSaving(true);
        try {
            await axiosInstance.post('/VehicleFuel/excess-reasons', {
                vehicleId: cell.vehicleId,
                date: cell.date,
                reason: text,
            });
            toast({ title: 'Reason sent', description: 'HR can approve or reject it from the task.' });
            onSaved();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Reason',
                description: error?.response?.data?.message || 'Could not send the reason.',
            });
        } finally {
            setSaving(false);
        }
    };

    return createPortal(
        <div className="fixed inset-0 z-[190] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
            <div
                role="dialog"
                aria-labelledby="excess-reason-title"
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-100"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-yellow-50">
                    <div>
                        <h2 id="excess-reason-title" className="text-sm font-black uppercase tracking-widest text-yellow-900">
                            Excess fuel limit
                        </h2>
                        <p className="text-xs text-slate-600 mt-1">{cell.plate} · {dateHeading(cell.date)} · excess {kmText(cell.excess)} km</p>
                    </div>
                    <button type="button" onClick={onClose} className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-white" title="Close">
                        <X size={18} />
                    </button>
                </div>
                <div className="p-5 space-y-3">
                    <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Reason
                        <textarea
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            readOnly={locked}
                            rows={4}
                            placeholder="Why this day went over the limit"
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium normal-case tracking-normal text-slate-800"
                        />
                    </label>
                    {cell.review?.status === 'Pending' ? <p className="text-xs text-slate-500">This reason is with HR for approval.</p> : null}
                    {cell.review?.status === 'Approved' ? <p className="text-xs text-emerald-700">HR approved this reason.</p> : null}
                    {cell.review?.status === 'Rejected' ? <p className="text-xs text-rose-700">HR rejected the last reason. Enter a new one and submit.</p> : null}
                </div>
                <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-100 bg-slate-50/70">
                    <button type="button" onClick={onClose} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-600">
                        Close
                    </button>
                    {locked ? null : (
                        <button type="button" onClick={submit} disabled={saving} className="h-9 px-4 rounded-lg bg-yellow-500 text-sm font-semibold text-yellow-950 disabled:opacity-50">
                            {saving ? 'Submitting…' : 'Submit'}
                        </button>
                    )}
                </div>
            </div>
        </div>,
        document.body,
    );
}

const MAX_PETROL_BILL_BYTES = 5 * 1024 * 1024;

function OffDayUseModal({ cell, onClose, onSaved }) {
    const { toast } = useToast();
    const saved = cell?.use || null;
    const [useType, setUseType] = useState(saved?.useType || 'company');
    const [personalKind, setPersonalKind] = useState(saved?.personalKind || 'informed');
    const [siteName, setSiteName] = useState(saved?.siteName || '');
    const [reason, setReason] = useState(saved?.reason || '');
    const [bill, setBill] = useState(null);
    const [fineConfirmed, setFineConfirmed] = useState(Boolean(saved?.fineConfirmed));
    const [saving, setSaving] = useState(false);
    const locked = Boolean(saved?.useType);
    const uninformed = useType === 'personal' && personalKind === 'uninformed';

    const readBill = (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
            toast({ variant: 'destructive', title: 'Petrol bill', description: 'The petrol bill must be a PDF.' });
            return;
        }
        if (file.size > MAX_PETROL_BILL_BYTES) {
            toast({ variant: 'destructive', title: 'Petrol bill', description: 'The petrol bill must be 5 MB or smaller.' });
            return;
        }
        const reader = new FileReader();
        reader.onload = () => setBill({ name: file.name, mimeType: 'application/pdf', data: String(reader.result || '') });
        reader.readAsDataURL(file);
    };

    const submit = async () => {
        if (useType === 'company' && !siteName.trim()) {
            toast({ variant: 'destructive', title: 'Site name', description: 'Enter the site name.' });
            return;
        }
        if (!uninformed && !reason.trim()) {
            toast({ variant: 'destructive', title: 'Reason', description: 'Enter a reason.' });
            return;
        }
        if (useType === 'personal' && personalKind === 'informed' && !bill?.data) {
            toast({ variant: 'destructive', title: 'Petrol bill', description: 'Add the petrol bill PDF.' });
            return;
        }
        if (uninformed && !fineConfirmed) {
            toast({ variant: 'destructive', title: 'Fine', description: 'Confirm that the fine is added.' });
            return;
        }
        setSaving(true);
        try {
            const res = await axiosInstance.post('/VehicleFuel/off-day-uses', {
                vehicleId: cell.vehicleId,
                date: cell.date,
                useType,
                personalKind: useType === 'personal' ? personalKind : '',
                siteName: siteName.trim(),
                reason: reason.trim(),
                fineConfirmed: uninformed ? fineConfirmed : false,
                bill: useType === 'personal' && personalKind === 'informed' ? bill : null,
            });
            toast({
                title: uninformed ? 'Fine drafted' : 'Day saved',
                description: uninformed
                    ? `Other Fines draft ${res.data?.fineNumber || ''} is in the fine list and task manager.`
                    : 'The project coordinator classification is saved.',
            });
            onSaved();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Weekend or holiday',
                description: error?.response?.data?.message || 'Could not save this day.',
            });
        } finally {
            setSaving(false);
        }
    };

    const choiceClass = (active) => `h-9 rounded-lg border text-sm font-semibold ${active ? 'border-yellow-500 bg-yellow-100 text-yellow-950' : 'border-slate-200 bg-white text-slate-600'}`;

    return createPortal(
        <div className="fixed inset-0 z-[190] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
            <div
                role="dialog"
                aria-labelledby="off-day-use-title"
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-100"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-yellow-50">
                    <div>
                        <h2 id="off-day-use-title" className="text-sm font-black uppercase tracking-widest text-yellow-900">
                            {cell.kind === 'Holiday' ? 'Holiday use' : 'Weekend use'}
                        </h2>
                        <p className="text-xs text-slate-600 mt-1">{cell.plate} · {dateHeading(cell.date)} · {kmText(cell.km)} km</p>
                    </div>
                    <button type="button" onClick={onClose} className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-white" title="Close">
                        <X size={18} />
                    </button>
                </div>
                <div className="p-5 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                        <button type="button" disabled={locked} onClick={() => setUseType('company')} className={choiceClass(useType === 'company')}>Company use</button>
                        <button type="button" disabled={locked} onClick={() => setUseType('personal')} className={choiceClass(useType === 'personal')}>Personal use</button>
                    </div>
                    {useType === 'company' ? (
                        <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Site name
                            <input value={siteName} readOnly={locked} onChange={(event) => setSiteName(event.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium normal-case tracking-normal text-slate-800" />
                        </label>
                    ) : (
                        <div className="grid grid-cols-2 gap-2">
                            <button type="button" disabled={locked} onClick={() => setPersonalKind('informed')} className={choiceClass(personalKind !== 'uninformed')}>Informed</button>
                            <button type="button" disabled={locked} onClick={() => setPersonalKind('uninformed')} className={choiceClass(personalKind === 'uninformed')}>Uninformed</button>
                        </div>
                    )}
                    {uninformed ? (
                        <p className="text-xs text-slate-600">The vehicle ran on a weekend or holiday without being informed. Submit and add fine drafts an Other Fines row for you.</p>
                    ) : (
                        <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Reason
                            <textarea value={reason} readOnly={locked} onChange={(event) => setReason(event.target.value)} rows={3} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium normal-case tracking-normal text-slate-800" />
                        </label>
                    )}
                    {useType === 'personal' && personalKind === 'informed' ? (
                        <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Petrol bill PDF, max 5 MB
                            {locked ? <span className="text-sm font-medium normal-case tracking-normal text-slate-700">Bill saved</span> : (
                                <input type="file" accept="application/pdf,.pdf" onChange={readBill} className="text-sm font-medium normal-case tracking-normal text-slate-700" />
                            )}
                            {bill?.name ? <span className="text-xs font-medium normal-case tracking-normal text-slate-500">{bill.name}</span> : null}
                        </label>
                    ) : null}
                    {uninformed ? (
                        <button
                            type="button"
                            role="switch"
                            aria-checked={fineConfirmed}
                            disabled={locked}
                            onClick={() => setFineConfirmed((value) => !value)}
                            className="flex items-center gap-3 text-sm font-semibold text-slate-800"
                        >
                            <span className={`relative h-6 w-11 rounded-full ${fineConfirmed ? 'bg-yellow-400' : 'bg-slate-300'}`}>
                                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow ${fineConfirmed ? 'left-5' : 'left-0.5'}`} />
                            </span>
                            The fine is added
                        </button>
                    ) : null}
                    {saved?.fineNumber ? <p className="text-xs text-slate-500">Draft fine {saved.fineNumber}</p> : null}
                </div>
                <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-100 bg-slate-50/70">
                    <button type="button" onClick={onClose} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-600">
                        Close
                    </button>
                    {locked ? null : (
                        <button type="button" onClick={submit} disabled={saving || (uninformed && !fineConfirmed)} className="h-9 px-4 rounded-lg bg-yellow-500 text-sm font-semibold text-yellow-950 disabled:opacity-50">
                            {saving ? 'Submitting…' : uninformed ? 'Submit and add fine' : 'Submit'}
                        </button>
                    )}
                </div>
            </div>
        </div>,
        document.body,
    );
}

export default function VehicleKilometersUpdatesPanel({ initialMonthKey = '', onClose }) {
    const { toast } = useToast();
    const [months, setMonths] = useState([]);
    const [vehicles, setVehicles] = useState([]);
    const [projectCoordinatorSet, setProjectCoordinatorSet] = useState(true);
    const [viewerIsAdminOfficer, setViewerIsAdminOfficer] = useState(false);
    const [viewerIsProjectCoordinator, setViewerIsProjectCoordinator] = useState(false);
    const [excessReviews, setExcessReviews] = useState({});
    const [offDayUses, setOffDayUses] = useState({});
    const [reasonCell, setReasonCell] = useState(null);
    const [offDayCell, setOffDayCell] = useState(null);
    const [limitOpen, setLimitOpen] = useState(false);
    const [loading, setLoading] = useState(true);
    const [openKey, setOpenKey] = useState(() => monthKeyOrEmpty(initialMonthKey) || currentMonthKey());
    const [dateMode, setDateMode] = useState('month');
    const [usageMode, setUsageMode] = useState('all');
    const [monthKey, setMonthKey] = useState(() => monthKeyOrEmpty(initialMonthKey) || currentMonthKey());
    const [customFrom, setCustomFrom] = useState(() => `${currentMonthKey()}-01`);
    const [customTo, setCustomTo] = useState(todayKey);
    const [holidayDates, setHolidayDates] = useState(() => new Set());
    const [weekendDays, setWeekendDays] = useState(() => new Set([0, 6]));
    const openedMonth = useRef('');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await axiosInstance.get('/VehicleFuel/kilometer-updates');
            const list = Array.isArray(res.data?.months) ? res.data.months : [];
            setMonths(list);
            setVehicles(Array.isArray(res.data?.vehicles) ? res.data.vehicles : []);
            setProjectCoordinatorSet(res.data?.projectCoordinatorSet !== false);
            setViewerIsAdminOfficer(Boolean(res.data?.viewerIsAdminOfficer));
            setViewerIsProjectCoordinator(Boolean(res.data?.viewerIsProjectCoordinator));
            const reviewMap = {};
            (Array.isArray(res.data?.excessReviews) ? res.data.excessReviews : []).forEach((row) => {
                if (row?.vehicleId && row?.date) reviewMap[`${row.vehicleId}|${row.date}`] = row;
            });
            setExcessReviews(reviewMap);
            const useMap = {};
            (Array.isArray(res.data?.offDayUses) ? res.data.offDayUses : []).forEach((row) => {
                if (row?.vehicleId && row?.date) useMap[`${row.vehicleId}|${row.date}`] = row;
            });
            setOffDayUses(useMap);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Kilometers updates',
                description: error?.response?.data?.message || 'Could not load kilometer updates.',
            });
            setMonths([]);
            setVehicles([]);
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        let cancelled = false;
        const years = [...new Set(months.map((month) => String(month.monthKey || '').slice(0, 4)).filter((year) => /^\d{4}$/.test(year)))];
        if (!years.length) years.push(String(new Date().getFullYear()));
        (async () => {
            try {
                const [timeRes, ...holidayRes] = await Promise.allSettled([
                    axiosInstance.get('/WorkingTime', { skipToast: true }),
                    ...years.map((year) => axiosInstance.get('/Holiday', { params: { year }, skipToast: true })),
                ]);
                const dates = holidayRes.flatMap((result) => {
                    const rows = result.status === 'fulfilled' && Array.isArray(result.value.data?.holidays)
                        ? result.value.data.holidays
                        : [];
                    return rows.map((row) => String(row?.date || '').trim()).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date));
                });
                if (cancelled) return;
                setHolidayDates(new Set(dates));
                if (timeRes.status === 'fulfilled') setWeekendDays(offDaysFromWorkingTime(timeRes.value.data));
            } catch {
                if (!cancelled) setWeekendDays(new Set([0, 6]));
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [months]);

    const dayNotes = useMemo(() => {
        const notes = new Map();
        months.forEach((month) => {
            (month.dates || []).forEach((date) => {
                if (holidayDates.has(date)) notes.set(date, 'Holiday');
                else if (weekendDays.has(weekdayIndex(date))) notes.set(date, 'Weekend');
            });
        });
        return notes;
    }, [holidayDates, months, weekendDays]);

    const visibleMonths = useMemo(() => {
        const from = customFrom && customTo && customFrom > customTo ? customTo : customFrom;
        const to = customFrom && customTo && customFrom > customTo ? customFrom : customTo;
        return months.map((month) => {
            let dates = (month.dates || []).filter((date) => {
                if (dateMode === 'month') return date.startsWith(monthKey);
                if (dateMode === 'off') return weekendDays.has(weekdayIndex(date)) || holidayDates.has(date);
                if (dateMode === 'custom') return Boolean(from && to) && date >= from && date <= to;
                return true;
            });
            if (usageMode === 'weekends') {
                dates = dates.filter((date) => weekendDays.has(weekdayIndex(date)));
            }
            if (usageMode === 'excess') {
                dates = dates.filter((date) => (month.rows || []).some((row) => excessOf(row.days?.[date], savedLimit(row)) > 0));
            }
            const sourceRows = usageMode === 'excess'
                ? (month.rows || []).filter((row) => dates.some((date) => excessOf(row.days?.[date], savedLimit(row)) > 0))
                : (month.rows || []);
            const rows = sourceRows.map((row) => {
                const cap = savedLimit(row);
                let kmUsed = 0;
                let excessUsed = 0;
                dates.forEach((date) => {
                    const km = Number(row.days?.[date]) || 0;
                    kmUsed += km;
                    excessUsed += excessOf(km, cap);
                });
                return {
                    ...row,
                    kmUsed: Number(kmUsed.toFixed(2)),
                    excessUsed: Number(excessUsed.toFixed(2)),
                };
            });
            const totals = {};
            dates.forEach((date) => {
                const sum = rows.reduce((total, row) => total + (Number(row.days?.[date]) || 0), 0);
                totals[date] = Number(sum.toFixed(2));
            });
            return {
                ...month,
                dates,
                rows,
                totals,
                kmUsed: Number(rows.reduce((total, row) => total + row.kmUsed, 0).toFixed(2)),
                excessUsed: Number(rows.reduce((total, row) => total + row.excessUsed, 0).toFixed(2)),
            };
        }).filter((month) => month.dates.length > 0);
    }, [customFrom, customTo, dateMode, holidayDates, monthKey, months, usageMode, weekendDays]);

    useEffect(() => {
        if (dateMode !== 'month') {
            openedMonth.current = '';
            return;
        }
        const key = visibleMonths[0]?.monthKey || '';
        if (!key || openedMonth.current === `${dateMode}:${key}`) return;
        openedMonth.current = `${dateMode}:${key}`;
        setOpenKey(key);
    }, [dateMode, visibleMonths]);

    return (
        <div className="bg-white rounded-2xl border border-teal-200 shadow-sm mb-4 sm:mb-6 overflow-hidden">
            <style>{'@keyframes excessKmBlink { 0%, 49% { background-color: #fef9c3; } 50%, 100% { background-color: #facc15; } } .excess-km-blink { animation: excessKmBlink 1s step-end infinite; }'}</style>
            <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-100 bg-teal-50/40">
                <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-black uppercase tracking-widest text-teal-800">
                        Kilometers Updates
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                        Filter the days, then open a month. Excess is the kilometers above a saved daily limit. A vehicle with no limit is unlimited and has no excess.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={load}
                        disabled={loading}
                        className="p-2 text-slate-500 hover:text-teal-700 hover:bg-white rounded-lg border border-slate-200 bg-white disabled:opacity-50"
                        title="Refresh"
                    >
                        <RotateCcw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 text-slate-500 hover:text-slate-800 hover:bg-white rounded-lg border border-slate-200 bg-white"
                        title="Close"
                    >
                        <X size={16} />
                    </button>
                </div>
            </div>

            <div className="px-4 sm:px-6 py-3 border-b border-slate-100 bg-white flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Date
                    <select
                        value={dateMode}
                        onChange={(event) => setDateMode(event.target.value)}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold normal-case tracking-normal text-slate-800"
                    >
                        <option value="month">Month</option>
                        <option value="all">All</option>
                        <option value="off">Weekends and holidays</option>
                        <option value="custom">Custom</option>
                    </select>
                </label>
                {dateMode === 'month' ? (
                    <div className="min-w-[11rem]">
                        <MonthPicker value={monthKey} onChange={setMonthKey} placeholder="Select month" />
                    </div>
                ) : null}
                {dateMode === 'custom' ? (
                    <div className="flex flex-wrap items-end gap-2">
                        <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Start
                            <DatePicker value={customFrom} onChange={setCustomFrom} placeholder="Start date" className="w-[10.5rem]" />
                        </label>
                        <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            End
                            <DatePicker value={customTo} onChange={setCustomTo} placeholder="End date" className="w-[10.5rem]" />
                        </label>
                    </div>
                ) : null}
                <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Show
                    <select
                        value={usageMode}
                        onChange={(event) => setUsageMode(event.target.value)}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold normal-case tracking-normal text-slate-800"
                    >
                        <option value="all">All</option>
                        <option value="weekends">Weekends</option>
                        <option value="excess">Excess usage</option>
                    </select>
                </label>
                <button
                    type="button"
                    onClick={() => setLimitOpen(true)}
                    className="ml-auto self-end inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-sm font-semibold text-white"
                >
                    <Plus size={15} />
                    Add limit
                </button>
            </div>
            {limitOpen ? (
                <AddDailyKmLimitModal
                    vehicles={vehicles}
                    projectCoordinatorSet={projectCoordinatorSet}
                    onClose={() => setLimitOpen(false)}
                    onSaved={() => {
                        setLimitOpen(false);
                        load();
                    }}
                />
            ) : null}
            {reasonCell ? (
                <ExcessReasonModal
                    cell={reasonCell}
                    onClose={() => setReasonCell(null)}
                    onSaved={() => {
                        setReasonCell(null);
                        load();
                    }}
                />
            ) : null}
            {offDayCell ? (
                <OffDayUseModal
                    cell={offDayCell}
                    onClose={() => setOffDayCell(null)}
                    onSaved={() => {
                        setOffDayCell(null);
                        load();
                    }}
                />
            ) : null}

            <div className="p-3 sm:p-4 space-y-3 bg-slate-50/70">
                {loading && !months.length ? (
                    <p className="px-2 py-8 text-center text-sm text-slate-500">Loading kilometer updates…</p>
                ) : null}
                {!loading && !visibleMonths.length ? (
                    <p className="px-2 py-8 text-center text-sm text-slate-500">No days match these filters.</p>
                ) : null}
                {visibleMonths.map((month) => {
                    const open = openKey === month.monthKey;
                    return (
                        <section key={month.monthKey} className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                            <button
                                type="button"
                                onClick={() => setOpenKey(open ? '' : month.monthKey)}
                                className="w-full text-left"
                                aria-expanded={open}
                            >
                                <div className="grid grid-cols-[1.4fr_1fr_1fr_auto] items-center">
                                    <div className="px-4 py-3 border-r border-slate-100">
                                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Month</p>
                                        <p className="mt-0.5 text-sm font-semibold text-slate-900">{month.monthLabel || month.monthKey}</p>
                                        <p className="text-[10px] text-slate-400">{month.dates.length} day{month.dates.length === 1 ? '' : 's'}</p>
                                    </div>
                                    <div className="px-4 py-3 border-r border-slate-100">
                                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">KM used</p>
                                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{kmText(month.kmUsed)}</p>
                                    </div>
                                    <div className="px-4 py-3">
                                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Excess used</p>
                                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{kmText(month.excessUsed)}</p>
                                    </div>
                                    <ChevronDown size={18} className={`mr-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                                </div>
                            </button>
                            {open ? (
                                <DaySheet
                                    month={month}
                                    dayNotes={dayNotes}
                                    reviews={excessReviews}
                                    offDayUses={offDayUses}
                                    onDayClick={(cell) => {
                                        if (cell.offDay && viewerIsProjectCoordinator) {
                                            setOffDayCell(cell);
                                            return;
                                        }
                                        if (cell.excess > 0) {
                                            if (!viewerIsAdminOfficer) {
                                                toast({
                                                    title: 'Admin officer',
                                                    description: 'Only the flowchart admin officer can enter the reason for this day.',
                                                });
                                                return;
                                            }
                                            setReasonCell(cell);
                                            return;
                                        }
                                        toast({
                                            title: 'Project coordinator',
                                            description: 'Only the project coordinator can classify this weekend or holiday.',
                                        });
                                    }}
                                />
                            ) : null}
                        </section>
                    );
                })}
            </div>
        </div>
    );
}
