'use client';

import { useEffect, useMemo, useState } from 'react';
import { Lock, Paperclip, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { getVehicleBrandLabel } from '../lib/vehicleProfileCompletion';
import {
    buildFleetListServicePendingRequestBody,
    buildVehicleAccessServiceRowsFromAsset,
    canAddNextSameTypeVehicleService,
    sameTypeVehicleServiceRequestBlockMessage,
    VEHICLE_SERVICE_TAB_REQUEST_TYPES,
} from './vehicleServiceUtils';

const SERVICE_TYPES = ['Oil Service', ...VEHICLE_SERVICE_TAB_REQUEST_TYPES];

function storedUserName() {
    if (typeof window === 'undefined') return 'Logged-in employee';
    try {
        const raw = localStorage.getItem('user') || localStorage.getItem('employeeUser') || '{}';
        const user = JSON.parse(raw);
        const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
        return name || user.name || user.employeeName || 'Logged-in employee';
    } catch {
        return 'Logged-in employee';
    }
}

function vehicleName(vehicle) {
    const brand = getVehicleBrandLabel(vehicle);
    const name = String(vehicle?.assetName || vehicle?.name || '').trim();
    if (brand && name && !name.toLowerCase().includes(brand.toLowerCase())) return `${brand} ${name}`;
    return name || brand || vehicle?.assetId || 'Vehicle';
}

function vehicleLabel(vehicle) {
    const plate = [vehicle?.plateEmirate, vehicle?.plateNumber].filter(Boolean).join(' ').trim();
    const name = vehicleName(vehicle);
    return plate ? `${name} · ${plate}` : name;
}

function plateText(vehicle) {
    return [vehicle?.plateEmirate, vehicle?.plateNumber].filter(Boolean).join(' ').trim();
}

function kmText(vehicle) {
    const km = vehicle?.locator?.currentKilometer ?? vehicle?.currentKilometer;
    if (km == null || String(km).trim() === '' || !Number.isFinite(Number(km))) return '';
    return `${Number(km).toLocaleString()} km`;
}

function readFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
            resolve({
                name: file.name,
                data: String(reader.result || ''),
                mime: file.type || 'application/octet-stream',
            });
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

function LockedField({ label, value, placeholder }) {
    return (
        <label className="block">
            <span className="text-sm text-slate-600">{label}</span>
            <span className="mt-1 flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-500">
                <span className="min-w-0 flex-1 truncate">{value || placeholder}</span>
                <Lock size={14} className="ml-2 shrink-0 text-slate-400" />
            </span>
        </label>
    );
}

export default function VehicleInitiateServiceModal({
    isOpen,
    vehicles = [],
    rows = [],
    onClose,
    onSuccess,
    presetVehicleId = '',
    presetServiceType = '',
    lockVehicle = false,
    lockServiceType = false,
    requestSource = 'vehicle_fleet_dashboard',
}) {
    const { toast } = useToast();
    const [vehicleId, setVehicleId] = useState('');
    const [serviceType, setServiceType] = useState('');
    const [problem, setProblem] = useState('');
    const [files, setFiles] = useState([]);
    const [saving, setSaving] = useState(false);
    const [requestedAt, setRequestedAt] = useState(() => new Date());

    const fleet = useMemo(
        () =>
            (Array.isArray(vehicles) ? vehicles : [])
                .filter((vehicle) => vehicle?._id && (vehicle.plateNumber || vehicle.assetId))
                .slice()
                .sort((a, b) => vehicleLabel(a).localeCompare(vehicleLabel(b))),
        [vehicles],
    );
    const activeVehicleId = vehicleId || (presetVehicleId ? String(presetVehicleId) : '');
    const activeServiceType = serviceType || presetServiceType || '';
    const vehicle = fleet.find((item) => String(item._id) === String(activeVehicleId)) || null;

    useEffect(() => {
        if (!isOpen) return;
        setRequestedAt(new Date());
        setVehicleId(presetVehicleId ? String(presetVehicleId) : '');
        setServiceType(presetServiceType || '');
        setProblem('');
        setFiles([]);
        setSaving(false);
    }, [isOpen, presetVehicleId, presetServiceType]);

    if (!isOpen) return null;

    const requestedDate = requestedAt.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });

    async function onPickFiles(event) {
        const picked = Array.from(event.target.files || []);
        event.target.value = '';
        if (!picked.length) return;
        try {
            const read = await Promise.all(picked.map(readFile));
            setFiles((current) => [...current, ...read]);
        } catch {
            toast({ variant: 'destructive', title: 'Could not read the file', description: 'Choose the file again.' });
        }
    }

    async function submit(event) {
        event.preventDefault();
        if (!vehicle) {
            toast({ variant: 'destructive', title: 'Choose a vehicle', description: 'Select the vehicle that needs service.' });
            return;
        }
        if (!activeServiceType) {
            toast({ variant: 'destructive', title: 'Choose a service type', description: 'Select oil, tyre, mechanical, body, or accident repair.' });
            return;
        }
        if (!problem.trim()) {
            toast({ variant: 'destructive', title: 'Describe the problem', description: 'Enter what needs to be done.' });
            return;
        }
        const listedOpen = (Array.isArray(rows) ? rows : []).some(
            (row) =>
                String(row.vehicleId) === String(vehicle._id) &&
                row.serviceType === activeServiceType &&
                !row.isNotYet &&
                String(row.status || '').toLowerCase() !== 'completed',
        );
        const assetOpen =
            Array.isArray(vehicle.services) &&
            !canAddNextSameTypeVehicleService(buildVehicleAccessServiceRowsFromAsset(vehicle, activeServiceType));
        if (listedOpen || assetOpen) {
            toast({
                variant: 'destructive',
                title: 'Service already open',
                description: sameTypeVehicleServiceRequestBlockMessage(activeServiceType),
            });
            return;
        }

        setSaving(true);
        try {
            const payload = buildFleetListServicePendingRequestBody(vehicle, activeServiceType, { source: requestSource });
            const remark = JSON.parse(payload.remark || '{}');
            const gpsKm = Number(vehicle?.locator?.currentKilometer ?? vehicle?.currentKilometer);
            if (Number.isFinite(gpsKm)) {
                payload.currentKm = gpsKm;
                remark.currentKm = gpsKm;
            }
            remark.problemDescription = problem.trim();
            remark.serviceIssue = problem.trim();
            payload.description = problem.trim();
            payload.remark = JSON.stringify(remark);
            if (files.length) payload.supportingFiles = files;
            await axiosInstance.post(`/AssetItem/${vehicle._id}/service`, payload);
            toast({
                title: 'Service initiated',
                description: 'The request is with the Vehicle Admin Officer. The same initiate and approval flow continues from here.',
            });
            onSuccess?.();
            onClose?.();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not initiate the service',
                description: error?.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:items-center">
            <form onSubmit={submit} className="my-6 w-full max-w-3xl rounded-2xl bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                    <h2 className="text-lg font-semibold text-slate-900">Initiate Vehicle Service</h2>
                    <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
                        <X size={18} />
                    </button>
                </div>
                <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
                    {lockVehicle ? (
                        <LockedField label="Vehicle Name *" value={vehicle ? vehicleName(vehicle) : ''} placeholder="Auto populated" />
                    ) : (
                        <label className="block">
                            <span className="text-sm text-slate-600">Vehicle Name <span className="text-red-500">*</span></span>
                            <select
                                value={activeVehicleId}
                                onChange={(event) => setVehicleId(event.target.value)}
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800"
                            >
                                <option value="">Select vehicle</option>
                                {fleet.map((item) => (
                                    <option key={item._id} value={item._id}>
                                        {vehicleLabel(item)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                    <LockedField label="Vehicle Plate Number" value={plateText(vehicle)} placeholder="Auto populated" />
                    <LockedField label="Asset Number" value={vehicle?.assetId || ''} placeholder="Auto populated" />
                    <LockedField label="Service Number" value="" placeholder="Auto generated" />
                    <LockedField label="Requested By" value={storedUserName()} placeholder="Logged-in employee" />
                    <LockedField label="Requested Date" value={requestedDate} placeholder="Automatic date & time" />
                    {lockServiceType ? (
                        <LockedField
                            label="Service Type *"
                            value={activeServiceType === 'Tire Change' ? 'Tyre Change' : activeServiceType}
                            placeholder="Select service type"
                        />
                    ) : (
                        <label className="block">
                            <span className="text-sm text-slate-600">Service Type <span className="text-red-500">*</span></span>
                            <select
                                value={activeServiceType}
                                onChange={(event) => setServiceType(event.target.value)}
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800"
                            >
                                <option value="">Select service type</option>
                                {SERVICE_TYPES.map((type) => (
                                    <option key={type} value={type}>
                                        {type === 'Tire Change' ? 'Tyre Change' : type}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                    <LockedField label="Current KM" value={kmText(vehicle)} placeholder="From GPS" />
                    <label className="block sm:col-span-2">
                        <span className="text-sm text-slate-600">Problem Description <span className="text-red-500">*</span></span>
                        <textarea
                            value={problem}
                            onChange={(event) => setProblem(event.target.value)}
                            placeholder="Describe the problem or service requirement..."
                            className="mt-1 min-h-28 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-800"
                        />
                    </label>
                    <div className="sm:col-span-2">
                        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600 hover:bg-slate-50">
                            <Paperclip size={16} className="mb-2 text-slate-400" />
                            Attach supporting photos or documents (Optional)
                            <input type="file" accept="image/*,.pdf,.doc,.docx" multiple className="hidden" onChange={onPickFiles} />
                        </label>
                        {files.length ? (
                            <ul className="mt-2 space-y-1">
                                {files.map((file, index) => (
                                    <li key={`${file.name}-${index}`} className="flex items-center justify-between text-sm text-slate-600">
                                        <span className="truncate">{file.name}</span>
                                        <button
                                            type="button"
                                            className="ml-3 text-slate-400 hover:text-red-500"
                                            onClick={() => setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                                        >
                                            Remove
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                    </div>
                </div>
                <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
                    <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700" disabled={saving}>
                        Cancel
                    </button>
                    <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60" disabled={saving}>
                        {saving ? 'Initiating...' : 'Initiate Service'}
                    </button>
                </div>
            </form>
        </div>
    );
}
