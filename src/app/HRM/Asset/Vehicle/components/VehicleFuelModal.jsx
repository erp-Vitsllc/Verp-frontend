'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Fuel, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { MonthPicker } from '@/components/ui/date-picker';
import { ERP_ATTACHMENT_ACCEPT, ERP_ATTACHMENT_HINT, validateErpUploadFile } from '@/utils/uploadFileTypes';
import axiosInstance from '@/utils/axios';

function currentMonthKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function formatGpsKm(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '0 km';
    return `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
}

function formatGpsDay(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function gpsRangeCaption(gps) {
    const from = formatGpsDay(gps?.rangeStart || gps?.coverageStart);
    const to = formatGpsDay(gps?.rangeEnd || gps?.coverageEnd);
    if (!from || !to) return 'Select a month to load Locator GPS.';
    return `${from} → ${to}`;
}

function vehicleAssignmentLabel(vehicle) {
    const status = String(vehicle?.status || '').trim();
    if (status) return status;
    if (vehicle?.assigned === true) return 'Assigned';
    if (vehicle?.assigned === false) return 'Unassigned';
    return '';
}

function vehicleLabel(vehicle) {
    if (!vehicle) return '';
    const base = [vehicle.plate, vehicle.name].filter(Boolean).join(' — ') || vehicle.assetId || '';
    const assignment = vehicleAssignmentLabel(vehicle);
    return assignment ? `${base} (${assignment})` : base;
}

function positiveLimit(value) {
    const n = Number(String(value ?? '').replace(/[^\d.]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
}

function petrolCardLimit(source) {
    const docs = Array.isArray(source?.documents) ? source.documents : [];
    const petrol = docs.find((d) => String(d.type || '').toLowerCase() === 'petrol');
    if (!petrol?.description) return null;
    try {
        const parsed =
            typeof petrol.description === 'string' ? JSON.parse(petrol.description) : petrol.description;
        return positiveLimit(parsed?.limit);
    } catch {
        return null;
    }
}

function defaultMonthlyLimit(asset, vehicle) {
    const n =
        positiveLimit(vehicle?.fuelMonthlyLimit) ||
        positiveLimit(asset?.fuelMonthlyLimit) ||
        petrolCardLimit(vehicle) ||
        petrolCardLimit(asset);
    return n != null ? String(n) : '';
}

function billPositiveLimit(bill) {
    const n = positiveLimit(bill?.monthlyLimit);
    return n != null ? String(n) : '';
}

function billIdOf(bill) {
    return bill?._id ? String(bill._id) : '';
}

function vehicleIdOf(bill) {
    const raw = bill?.vehicleId;
    if (!raw) return '';
    if (typeof raw === 'object') return String(raw._id || raw.id || '');
    return String(raw);
}

function firstVehicleId(vehicles) {
    const first = vehicles?.[0];
    if (!first) return '';
    return String(first._id || first.id || '');
}

export default function VehicleFuelModal({
    isOpen,
    onClose,
    onSaved,
    asset,
    vehicles = [],
    existingBill = null,
    editingEntry = null,
    knownBills = [],
    canManage = false,
    lockVehicle = false,
    variant = 'modal',
}) {
    const { toast } = useToast();
    const [saving, setSaving] = useState(false);
    const [closing, setClosing] = useState(false);
    const [confirmClose, setConfirmClose] = useState(false);
    const [vehicleId, setVehicleId] = useState('');
    const [monthKey, setMonthKey] = useState(currentMonthKey());
    const [amount, setAmount] = useState('');
    const [monthlyLimit, setMonthlyLimit] = useState('');
    const [fileName, setFileName] = useState('');
    const [attachment, setAttachment] = useState(null);
    const [matchedBill, setMatchedBill] = useState(null);
    const [gpsStats, setGpsStats] = useState(null);
    const [errors, setErrors] = useState({});
    const [monthLimitVehicles, setMonthLimitVehicles] = useState([]);

    const activeBill = existingBill || matchedBill;
    const isUpdate = Boolean(billIdOf(activeBill));
    const isEditEntry = Boolean(editingEntry?._id);
    const monthClosed = activeBill?.status === 'closed';
    const canSave = canManage && !saving && (!monthClosed || isEditEntry);
    const vehicleLocked = Boolean(lockVehicle || asset?._id || asset?.id);
    const dropdownVehicles = vehicleLocked ? vehicles : monthLimitVehicles;
    const selectedVehicle = useMemo(
        () => dropdownVehicles.find((v) => String(v._id) === String(vehicleId)) || null,
        [dropdownVehicles, vehicleId],
    );
    const lockedVehicleId = useMemo(
        () => String(asset?._id || asset?.id || vehicleIdOf(existingBill) || ''),
        [asset, existingBill],
    );
    const lockedVehicleName = useMemo(() => {
        if (!vehicleLocked) return '';
        const plate = [asset?.plateEmirate, asset?.plateNumber].filter(Boolean).join(' ').trim();
        if (plate && asset?.name) return `${plate} — ${asset.name}`;
        if (plate || asset?.name || asset?.assetId) return plate || asset?.name || asset?.assetId;
        if (selectedVehicle) return vehicleLabel(selectedVehicle);
        return '';
    }, [vehicleLocked, selectedVehicle, asset]);
    const lockedOwnerName = useMemo(() => {
        if (asset?.assignedToType === 'Company') return asset?.assignedCompany?.name || 'Company';
        const name = `${asset?.assignedTo?.firstName || ''} ${asset?.assignedTo?.lastName || ''}`.trim();
        if (name) return name;
        if (selectedVehicle?.owner) return selectedVehicle.owner;
        return '';
    }, [selectedVehicle, asset]);

    const formSession = useRef(0);

    useEffect(() => {
        if (!isOpen) return;
        formSession.current += 1;
        const defaultVehicleId = vehicleLocked
            ? lockedVehicleId
            : vehicleIdOf(existingBill) || lockedVehicleId || firstVehicleId(vehicles);
        setVehicleId(defaultVehicleId);
        setMonthKey(existingBill?.monthKey || currentMonthKey());
        setAmount(
            editingEntry?.amount != null
                ? String(editingEntry.amount)
                : existingBill?.amountUsed != null
                    ? String(existingBill.amountUsed)
                    : '',
        );
        setMonthlyLimit(billPositiveLimit(existingBill) || '');
        setFileName(
            editingEntry
                ? editingEntry.attachmentName || ''
                : existingBill?.entries?.find((e) => e.hasAttachment)?.attachmentName || '',
        );
        setAttachment(null);
        setMatchedBill(existingBill?._id ? existingBill : null);
        setGpsStats(
            existingBill?.kmRun != null || existingBill?.idleTimeLabel
                ? {
                    kmRun: Number(existingBill.kmRun) || 0,
                    idleTimeMinutes: Number(existingBill.idleTimeMinutes) || 0,
                    idleTimeLabel: existingBill.idleTimeLabel || '0 min',
                }
                : null,
        );
        setErrors({});
        setConfirmClose(false);
    }, [isOpen, existingBill, editingEntry, vehicleLocked, lockedVehicleId]);

    useEffect(() => {
        if (!isOpen || vehicleLocked) {
            setMonthLimitVehicles([]);
            return undefined;
        }
        let cancelled = false;
        axiosInstance
            .get('/VehicleFuel/access-list', { params: { monthKey }, skipToast: true })
            .then((res) => {
                if (cancelled) return;
                const source = Array.isArray(res.data?.limitVehicles) ? res.data.limitVehicles : [];
                const limited = source
                    .filter((row) => row?.limited || Number(row?.monthLimit) > 0)
                    .map((row) => ({
                        _id: row._id || row.vehicleId,
                        name: row.name || row.vehicleName,
                        plate: row.plate || row.plateNo || row.vehicleNumber,
                        owner: row.owner || row.vehicleOwner || '',
                        status: 'Assigned',
                        fuelMonthlyLimit: Number(row.monthLimit ?? row.fuelMonthlyLimit) || 0,
                    }))
                    .filter((row) => row._id && Number(row.fuelMonthlyLimit) > 0);
                setMonthLimitVehicles(limited);
                setVehicleId((current) => {
                    const lockedId = vehicleIdOf(existingBill);
                    if (lockedId && limited.some((row) => String(row._id) === lockedId)) return lockedId;
                    if (limited.some((row) => String(row._id) === String(current))) return String(current);
                    return firstVehicleId(limited);
                });
            })
            .catch(() => {
                if (!cancelled) setMonthLimitVehicles([]);
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen, vehicleLocked, monthKey, existingBill]);

    useEffect(() => {
        if (!isOpen || !vehicleLocked || !lockedVehicleId) return;
        if (String(vehicleId) !== lockedVehicleId) setVehicleId(lockedVehicleId);
    }, [isOpen, vehicleLocked, lockedVehicleId, vehicleId]);

    useEffect(() => {
        if (!isOpen || existingBill?._id) return;
        const next = defaultMonthlyLimit(asset, selectedVehicle);
        if (next) setMonthlyLimit(next);
    }, [isOpen, existingBill, selectedVehicle, asset]);

    useEffect(() => {
        if (!isOpen || !vehicleId || !monthKey) return;
        const session = formSession.current;
        const local = (knownBills || []).find(
            (bill) =>
                Boolean(bill?._id) &&
                !bill?.noFuel &&
                vehicleIdOf(bill) === String(vehicleId) &&
                String(bill.monthKey) === String(monthKey),
        );
        const vehicleDefault = defaultMonthlyLimit(asset, selectedVehicle);

        let cancelled = false;
        axiosInstance
            .get('/VehicleFuel/lookup', { params: { vehicleId, monthKey }, skipToast: true })
            .then((res) => {
                if (cancelled || session !== formSession.current) return;
                const bill = res.data?.data || local || null;
                const gps = res.data?.gps || (bill
                    ? {
                        kmRun: Number(bill.kmRun) || 0,
                        idleTimeMinutes: Number(bill.idleTimeMinutes) || 0,
                        idleTimeLabel: bill.idleTimeLabel || '0 min',
                    }
                    : null);
                setGpsStats(gps);
                if (existingBill?._id || editingEntry?._id) return;
                setMatchedBill(bill);
                if (bill) {
                    setAmount(bill.amountUsed != null ? String(bill.amountUsed) : '');
                    setMonthlyLimit(billPositiveLimit(bill) || vehicleDefault);
                    setFileName(bill.entries?.find((e) => e.hasAttachment)?.attachmentName || '');
                    return;
                }
                setMatchedBill(null);
                if (vehicleDefault) setMonthlyLimit(vehicleDefault);
            })
            .catch(() => {
                if (cancelled || session !== formSession.current) return;
                if (local) {
                    setGpsStats({
                        kmRun: Number(local.kmRun) || 0,
                        idleTimeMinutes: Number(local.idleTimeMinutes) || 0,
                        idleTimeLabel: local.idleTimeLabel || '0 min',
                    });
                    if (!existingBill?._id && !editingEntry?._id) {
                        setMatchedBill(local);
                        setAmount(local.amountUsed != null ? String(local.amountUsed) : '');
                        setMonthlyLimit(billPositiveLimit(local) || vehicleDefault);
                    }
                    return;
                }
                setGpsStats(null);
                if (!existingBill?._id && vehicleDefault) {
                    setMatchedBill(null);
                    setMonthlyLimit(vehicleDefault);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen, existingBill, editingEntry, vehicleId, monthKey, knownBills, asset, selectedVehicle]);

    if (!isOpen) return null;

    const validate = () => {
        const next = {};
        if (!(vehicleLocked ? lockedVehicleId || vehicleId : vehicleId)) next.vehicleId = 'Select a vehicle.';
        if (!monthKey) next.monthKey = 'Select a month.';
        const n = Number(amount);
        if (!Number.isFinite(n) || n <= 0) next.amount = 'Enter a valid amount.';
        const vehicleLimit = Number(defaultMonthlyLimit(asset, selectedVehicle));
        const existingLimit = Number(billPositiveLimit(activeBill));
        if (
            !isUpdate &&
            (!Number.isFinite(vehicleLimit) || vehicleLimit <= 0)
        ) {
            next.monthlyLimit = 'Create a monthly limit first.';
        } else if (isUpdate && (!Number.isFinite(existingLimit) || existingLimit <= 0) && (!Number.isFinite(vehicleLimit) || vehicleLimit <= 0)) {
            next.monthlyLimit = 'Create a monthly limit first.';
        }
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const handleFile = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const check = validateErpUploadFile(file);
        if (!check.ok) {
            toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
            e.target.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
            const data = String(reader.result || '').split(',')[1] || '';
            setAttachment({
                name: file.name,
                mimeType: file.type || (check.kind === 'jpeg' ? 'image/jpeg' : 'application/pdf'),
                data,
            });
            setFileName(file.name);
        };
        reader.readAsDataURL(file);
    };

    const handleSave = async () => {
        if (!canSave || !validate()) return;
        setSaving(true);
        try {
            const payload = {
                vehicleId: vehicleLocked ? lockedVehicleId || vehicleId : vehicleId,
                monthKey,
                amount: Number(amount),
                ...(attachment ? { attachment } : {}),
            };
            const billId = billIdOf(activeBill);
            const res = isEditEntry
                ? await axiosInstance.put(`/VehicleFuel/${billId}/entries/${editingEntry._id}`, payload)
                : isUpdate
                    ? await axiosInstance.put(`/VehicleFuel/${billId}`, payload)
                    : await axiosInstance.post('/VehicleFuel', payload);
            toast({
                title: isEditEntry ? 'Saved' : isUpdate ? 'Updated' : 'Created',
                description:
                    res.data?.message ||
                    (isEditEntry ? 'Fuel entry updated.' : isUpdate ? 'Fuel bill updated.' : 'Fuel bill created.'),
            });
            onSaved?.(res.data?.data || null);
            onClose?.();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not save',
                description: error.response?.data?.message || 'Failed to save fuel.',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleCloseBill = async () => {
        if (!canManage || !isUpdate) return;
        setClosing(true);
        try {
            const res = await axiosInstance.post(`/VehicleFuel/${billIdOf(activeBill)}/close`);
            toast({ title: 'Bill closed', description: res.data?.message || 'This month’s fuel bill is closed.' });
            setConfirmClose(false);
            onSaved?.(res.data?.data || null);
            onClose?.();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not close',
                description: error.response?.data?.message || 'Failed to close the fuel bill.',
            });
        } finally {
            setClosing(false);
        }
    };

    const isInline = variant === 'inline';

    return (
        <div
            className={
                isInline
                    ? ''
                    : 'fixed inset-0 z-[190] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm'
            }
        >
            <div
                className={
                    isInline
                        ? 'px-4 sm:px-6 py-4 bg-slate-50/70 border-b border-slate-100'
                        : 'bg-white rounded-[28px] shadow-2xl w-full max-w-lg overflow-hidden border border-slate-100'
                }
            >
                {isInline ? null : (
                    <div className="flex items-center justify-between px-6 py-5 border-b border-slate-50 bg-slate-50/40">
                        <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                                <Fuel size={20} />
                            </div>
                            <div>
                                <h2 className="text-lg font-black text-slate-900 uppercase tracking-widest">
                                    {isEditEntry ? 'Edit Fuel' : isUpdate ? 'Update Fuel' : 'Add Fuel'}
                                </h2>
                                <p className="text-[calc(10px*var(--erp-ui))] font-bold text-slate-400 uppercase tracking-widest">
                                    {isEditEntry
                                        ? 'Change this fuel entry without adding a new one'
                                        : isUpdate
                                            ? 'Existing month — monthly limit locked'
                                            : 'Create this month’s petrol bill'}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-white"
                        >
                            <X size={20} />
                        </button>
                    </div>
                )}

                <div className={isInline ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' : 'px-6 py-5 space-y-4'}>
                    <div>
                        <label className="block text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                            Vehicle
                        </label>
                        {vehicleLocked ? (
                            <>
                                <div className="w-full min-h-11 px-4 py-3 rounded-xl border border-slate-200 bg-slate-100 text-slate-800 font-semibold">
                                    {lockedVehicleName || '—'}
                                </div>
                                {lockedOwnerName ? (
                                    <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 mt-1">Owner: {lockedOwnerName}</p>
                                ) : null}
                            </>
                        ) : (
                            <>
                                <select
                                    value={vehicleId}
                                    onChange={(e) => setVehicleId(e.target.value)}
                                    disabled={Boolean(existingBill?._id)}
                                    className={`w-full h-11 px-4 rounded-xl border bg-slate-50 text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500/20 ${errors.vehicleId ? 'border-red-400' : 'border-slate-200'}`}
                                >
                                    <option value="">Select vehicle</option>
                                    {dropdownVehicles.map((v) => (
                                        <option key={v._id} value={v._id}>
                                            {vehicleLabel(v)}
                                        </option>
                                    ))}
                                </select>
                                {selectedVehicle?.owner ? (
                                    <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 mt-1">Owner: {selectedVehicle.owner}</p>
                                ) : null}
                                {!dropdownVehicles.length ? (
                                    <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 mt-1">
                                        No vehicles have a monthly limit for this month.
                                    </p>
                                ) : null}
                                {errors.vehicleId && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.vehicleId}</p>}
                            </>
                        )}
                    </div>

                    <div>
                        <label className="block text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                            Select the month
                        </label>
                        <MonthPicker
                            value={monthKey}
                            onChange={setMonthKey}
                            disabled={Boolean(existingBill?._id)}
                            className={errors.monthKey ? 'border-red-400' : ''}
                        />
                        {errors.monthKey && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.monthKey}</p>}
                    </div>

                    <div>
                        <label className="block text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                            GPS running KM
                        </label>
                        <div className="w-full min-h-11 px-4 py-3 rounded-xl border border-slate-200 bg-slate-100 text-slate-800 font-semibold tabular-nums">
                            {formatGpsKm(gpsStats?.kmRun)}
                        </div>
                        <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 mt-1">{gpsRangeCaption(gpsStats)}</p>
                    </div>

                    <div>
                        <label className="block text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                            GPS idle time
                        </label>
                        <div className="w-full min-h-11 px-4 py-3 rounded-xl border border-slate-200 bg-slate-100 text-slate-800 font-semibold tabular-nums">
                            {gpsStats?.idleTimeLabel || '00:00:00 Hrs'}
                        </div>
                        <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 mt-1">{gpsRangeCaption(gpsStats)}</p>
                    </div>

                    <div>
                        <label className="block text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                            Monthly limit
                        </label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={monthlyLimit}
                            readOnly
                            disabled
                            placeholder="0.00"
                            className={`w-full h-11 px-4 rounded-xl border bg-slate-100 text-slate-800 outline-none disabled:text-slate-500 disabled:cursor-not-allowed ${errors.monthlyLimit ? 'border-red-400' : 'border-slate-200'}`}
                        />
                        <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 mt-1">
                            Monthly limit is set from Monthly Limit and cannot be changed here.
                        </p>
                        {errors.monthlyLimit && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.monthlyLimit}</p>}
                    </div>

                    <div>
                        <label className="block text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                            Enter the amount
                        </label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            disabled={monthClosed && !isEditEntry}
                            placeholder="0.00"
                            className={`w-full h-11 px-4 rounded-xl border bg-slate-50 text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:text-slate-400 disabled:cursor-not-allowed ${errors.amount ? 'border-red-400' : 'border-slate-200'}`}
                        />
                        {errors.amount && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.amount}</p>}
                    </div>

                    <div>
                        <label className="block text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                            Attachment <span className="text-slate-300 normal-case tracking-normal">(optional)</span>
                        </label>
                        <label className="flex items-center justify-between w-full h-11 px-4 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                            <span className="text-sm text-slate-600 truncate">{fileName || ERP_ATTACHMENT_HINT}</span>
                            <span className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-emerald-700">Browse</span>
                            <input type="file" accept={ERP_ATTACHMENT_ACCEPT} className="hidden" onChange={handleFile} />
                        </label>
                    </div>
                </div>

                <div
                    className={
                        isInline
                            ? 'mt-3 flex items-center justify-end gap-2'
                            : 'px-6 py-4 border-t border-slate-50 flex items-center justify-end gap-3 bg-slate-50/30'
                    }
                >
                    {isInline ? (
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2.5 rounded-xl border border-slate-200 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-600 hover:bg-white"
                        >
                            Cancel
                        </button>
                    ) : null}
                    <button
                        type="button"
                        disabled={!canSave}
                        onClick={handleSave}
                        className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest disabled:opacity-50"
                    >
                        {saving ? 'Saving…' : isEditEntry ? 'Save' : isUpdate ? 'Update' : 'Create'}
                    </button>
                </div>
            </div>

            {confirmClose && !isInline && (
                <div className="absolute inset-0 z-[10] flex items-center justify-center bg-black/40 p-4">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
                        <h3 className="text-base font-black text-slate-800 uppercase tracking-widest">Close bill?</h3>
                        <p className="text-sm text-slate-500 mt-2">
                            Do you want to close this month’s fuel bill? Once closed, fuel cannot be added again for the selected month.
                        </p>
                        <div className="mt-5 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setConfirmClose(false)}
                                className="px-4 py-2 rounded-xl text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={closing}
                                onClick={handleCloseBill}
                                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest"
                            >
                                {closing ? 'Closing…' : 'Confirm'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
