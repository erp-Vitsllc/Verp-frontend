'use client';

import Link from 'next/link';
import { Car, Check } from 'lucide-react';
import StorageImage from '@/components/StorageImage';
import { resolveAssetPrimaryPhoto } from '@/app/HRM/Asset/utils/resolveAssetPrimaryPhoto';
import { buildVehicleDetailPath } from '@/utils/assetNotificationRouting';
import { getVehicleBrandLabel } from '../lib/vehicleProfileCompletion';
import { normalizeMongoId, parseVehicleServiceRemark, vehicleServiceTypeKey } from './vehicleServiceUtils';
import { formatVehicleServiceReqNo } from '../utils/vehicleServiceReqNo';
import { formatEmployeeName } from '../utils/vehicleHandoverAssignWorkflow';
import { resolveVehicleServiceFlowStep, serviceInitiatorName } from '../utils/vehicleServiceFlowStep';
import { isVehicleDocumentOld } from '../utils/vehicleDocumentLifecycle';
import { resolveOilServiceWorkflowStage } from '../utils/vehicleOilServiceAccess';
import { isCompletedShopServiceHistoryRecord } from '../utils/vehicleShopWorkStatus';

const STEPS = [
    { n: 1, label: 'Initiate' },
    { n: 2, label: 'Admin' },
    { n: 3, label: 'HR' },
    { n: 4, label: 'Accounts' },
    { n: 5, label: 'Schedule' },
    { n: 6, label: 'Complete' },
    { n: 7, label: 'Payment' },
];

function titleWord(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    if (text !== text.toUpperCase()) return text;
    return text.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function vehicleTitle(vehicle) {
    const brand = titleWord(getVehicleBrandLabel(vehicle));
    const name = String(vehicle?.name || '').trim();
    if (brand && name && !name.toLowerCase().includes(brand.toLowerCase())) return `${brand} ${name}`;
    return name || brand || '—';
}

function formatPlate(vehicle) {
    const emirate = String(vehicle?.plateEmirate || '').trim();
    const number = String(vehicle?.plateNumber || '').trim();
    if (emirate && number) return `${emirate} – ${number}`;
    return emirate || number || '—';
}

function formatRequestedDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function personLabel(value) {
    const name = formatEmployeeName(value);
    return name || '';
}

function warrantyStatus(vehicle) {
    const docs = Array.isArray(vehicle?.documents) ? vehicle.documents : [];
    const live = docs.filter((doc) => {
        const type = String(doc?.type || doc?.documentType || '').toLowerCase();
        return type === 'warranty' && !isVehicleDocumentOld(doc);
    });
    const warrantyDoc = live.sort((a, b) => {
        const ta = new Date(a.issueDate || a.expiryDate || a.createdAt || 0).getTime();
        const tb = new Date(b.issueDate || b.expiryDate || b.createdAt || 0).getTime();
        return tb - ta;
    })[0];
    const expiry = warrantyDoc?.expiryDate || vehicle?.warrantyExpiryDate || vehicle?.warrantyEndDate || null;
    const added = Boolean(warrantyDoc) || Boolean(expiry);
    if (!added) return { label: 'Not added', tone: 'text-slate-400' };
    if (!expiry) return { label: 'Not added', tone: 'text-slate-400' };
    const end = new Date(expiry);
    if (Number.isNaN(end.getTime())) return { label: 'Not added', tone: 'text-slate-400' };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);
    if (end < today) return { label: 'Expired', tone: 'text-rose-600' };
    return { label: formatRequestedDate(expiry), tone: 'text-slate-900' };
}

function serviceChangeKm(service) {
    const remark = parseVehicleServiceRemark(service) || {};
    const raw = remark.currentKm ?? service?.currentKm ?? remark.previousChangeKm ?? remark.lastChangeKm;
    if (raw == null || String(raw).trim() === '') return '';
    const number = Number(raw);
    if (!Number.isFinite(number)) return String(raw);
    return `${number.toLocaleString('en-US')} km`;
}

function isPastServiceChange(service, vehicle) {
    const remark = parseVehicleServiceRemark(service) || {};
    const requestStatus = String(remark.requestStatus || '').toLowerCase();
    if (requestStatus === 'draft' || requestStatus === 'pending') return false;
    if (String(remark.vehicleServiceCompleted || '').toLowerCase() === 'live') return true;
    if (vehicleServiceTypeKey(service) === 'Oil Service') {
        const stage = resolveOilServiceWorkflowStage(service, vehicle);
        return stage === 'complete' || stage === 'billed';
    }
    return isCompletedShopServiceHistoryRecord(service, vehicle);
}

function lastServiceChangeKm(vehicle, service) {
    const type = vehicleServiceTypeKey(service);
    const currentId = normalizeMongoId(service?._id);
    const services = Array.isArray(vehicle?.services) ? vehicle.services : [];
    const previous = services
        .filter((row) => vehicleServiceTypeKey(row) === type)
        .filter((row) => normalizeMongoId(row?._id) !== currentId)
        .filter((row) => isPastServiceChange(row, vehicle))
        .sort((a, b) => {
            const remarkA = parseVehicleServiceRemark(a) || {};
            const remarkB = parseVehicleServiceRemark(b) || {};
            const dateA = new Date(a.date || remarkA.serviceEndDate || remarkA.actualCompletionDate || a.createdAt || 0).getTime();
            const dateB = new Date(b.date || remarkB.serviceEndDate || remarkB.actualCompletionDate || b.createdAt || 0).getTime();
            return dateB - dateA;
        })[0];
    return serviceChangeKm(previous) || '—';
}

function gpsReading(asset) {
    const status = String(asset?.locatorGpsStatus || '').toLowerCase();
    const updated = asset?.locatorLastUpdate || asset?.locatorSyncedAt;
    const km = asset?.currentKilometer;
    const offline = !status || ['offline', 'inactive', 'unknown', 'error', 'disconnected'].includes(status);
    if (offline && !updated) return 'GPS reading unavailable';
    if (km == null || String(km).trim() === '') return 'GPS reading unavailable';
    const number = Number(km);
    if (!Number.isFinite(number)) return 'GPS reading unavailable';
    return `${number.toLocaleString('en-US')} km`;
}

function StepTrack({ current, closed }) {
    return (
        <div className="mt-5 flex items-start">
            {STEPS.map((step, index) => {
                const done = closed || current > step.n;
                const active = !closed && current === step.n;
                return (
                    <div key={step.n} className={`flex min-w-0 items-center ${index < STEPS.length - 1 ? 'flex-1' : ''}`}>
                        <div className="flex w-12 shrink-0 flex-col items-center">
                            <span
                                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                                    done
                                        ? 'bg-emerald-500 text-white'
                                        : active
                                          ? 'bg-blue-600 text-white'
                                          : 'bg-slate-200 text-slate-500'
                                }`}
                            >
                                {done ? <Check size={14} strokeWidth={3} /> : step.n}
                            </span>
                            <span className={`mt-1 text-center text-[11px] font-medium ${active ? 'text-blue-600' : 'text-slate-500'}`}>
                                {step.label}
                            </span>
                        </div>
                        {index < STEPS.length - 1 ? <span className="mb-5 h-px min-w-2 flex-1 bg-slate-200" /> : null}
                    </div>
                );
            })}
        </div>
    );
}

export default function VehicleOilServiceDetailHeaderCards({
    vehicle,
    service,
    isDraft = false,
    canRequest = false,
    canEditAssignment = false,
    requesting = false,
    onRequested,
}) {
    if (!vehicle || !service) return null;

    const remark = parseVehicleServiceRemark(service) || {};
    const serviceNo = formatVehicleServiceReqNo(service, vehicle);
    const photo = resolveAssetPrimaryPhoto(vehicle);
    const vehicleId = vehicle?._id || vehicle?.id || '';
    const vehicleDetailHref = vehicleId ? buildVehicleDetailPath(vehicleId) : '';
    const assignedEmployee = personLabel(vehicle?.assignedTo) || '—';
    const requestedBy = serviceInitiatorName(remark, service) || assignedEmployee;
    const requestedDate = formatRequestedDate(
        remark.oilServiceInitiatedAt || remark.assignmentSubmittedAt || remark.initiatedAt || service?.createdAt || service?.date,
    );
    const flow = resolveVehicleServiceFlowStep(vehicle, service);
    const currentStep = flow.closed ? 8 : flow.step;
    const warranty = warrantyStatus(vehicle);
    const serviceType = vehicleServiceTypeKey(service) || 'Service';
    const previousChangeKm = lastServiceChangeKm(vehicle, service);

    return (
        <div className="mb-8 grid w-full grid-cols-1 items-stretch gap-6 print:hidden lg:grid-cols-2">
            <div className="min-w-0 rounded-lg bg-white p-5 shadow-sm">
                <p className="mb-4 text-xs text-slate-400">
                    Vehicle Management / Service / <span className="text-slate-500">{serviceNo}</span>
                </p>
                <div className="flex gap-4">
                    <div className="flex h-[88px] w-[120px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                        {photo ? (
                            <StorageImage
                                src={photo}
                                alt={vehicleTitle(vehicle)}
                                className="h-full w-full object-cover"
                                placeholderClassName="flex h-full w-full items-center justify-center text-slate-300"
                            />
                        ) : (
                            <Car size={28} className="text-slate-300" />
                        )}
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-xl font-bold leading-tight text-slate-900">{vehicleTitle(vehicle)}</h2>
                        <p className="mt-0.5 text-sm text-slate-600">{formatPlate(vehicle)}</p>
                        <p className="mt-3 text-sm text-slate-500">
                            Asset No:{' '}
                            {vehicleDetailHref && vehicle?.assetId ? (
                                <Link href={vehicleDetailHref} className="font-medium text-slate-700 hover:underline">
                                    {vehicle.assetId}
                                </Link>
                            ) : (
                                <span className="font-medium text-slate-700">{vehicle?.assetId || '—'}</span>
                            )}
                        </p>
                        <p className="text-sm text-slate-500">
                            Assigned Employee: <span className="font-medium text-slate-700">{assignedEmployee}</span>
                        </p>
                        <p className="text-sm text-slate-500">
                            Service Type:{' '}
                            <span className="font-medium text-slate-700">
                                {vehicleServiceTypeKey(service) || 'Oil Service'}
                            </span>
                        </p>
                    </div>
                </div>
            </div>

            <div id="service-focus-record" className="relative min-w-0 rounded-lg bg-white p-5 shadow-sm">
                {isDraft && canEditAssignment ? (
                    <button
                        type="button"
                        onClick={() => {
                            if (typeof onRequested === 'function') onRequested();
                        }}
                        disabled={!canRequest || requesting}
                        className="absolute right-4 top-4 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        {requesting ? 'Sending...' : 'Send'}
                    </button>
                ) : null}
                <div className={`grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 ${isDraft && canEditAssignment ? 'pr-16' : ''}`}>
                    <div>
                        <p className="text-xs text-slate-500">Current Odometer – GPS</p>
                        <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{gpsReading(vehicle)}</p>
                    </div>
                    <div>
                        <p className="text-xs text-slate-500">Service Number</p>
                        <p className="mt-1 text-lg font-bold text-slate-900">{serviceNo}</p>
                    </div>
                    <div>
                        <p className="text-xs text-slate-500">Warranty</p>
                        <p className={`mt-1 text-lg font-bold ${warranty.tone}`}>{warranty.label}</p>
                    </div>
                    <div>
                        <p className="text-xs text-slate-500">Requested By</p>
                        <p className="mt-1 text-base font-semibold text-slate-900">{requestedBy}</p>
                    </div>
                    <div>
                        <p className="text-xs text-slate-500">Requested Date</p>
                        <p className="mt-1 text-base font-semibold text-slate-900">{requestedDate}</p>
                    </div>
                    <div>
                        <p className="text-xs text-slate-500">Last {serviceType} Change KM</p>
                        <p className="mt-1 text-base font-semibold text-slate-900">{previousChangeKm}</p>
                    </div>
                </div>
                <StepTrack current={currentStep} closed={Boolean(flow.closed)} />
            </div>
        </div>
    );
}
