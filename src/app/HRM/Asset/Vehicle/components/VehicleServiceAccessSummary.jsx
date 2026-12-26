'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Car, ChevronDown, CircleDot, Droplets, ShieldAlert, Wrench, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { navigateFromList } from '@/utils/listReturnNavigation';
import {
    buildVehicleAccessServiceRowsFromAsset,
    normalizeMongoId,
    parseVehicleServiceRemark,
    vehicleServiceDetailPath,
    vehicleServiceTypeKey,
} from './vehicleServiceUtils';

const CATEGORIES = [
    { type: 'Oil Service', label: 'Oil Service', icon: Droplets, bar: 'bg-blue-600', iconClass: 'text-blue-600' },
    { type: 'Tire Change', label: 'Tyre Change', icon: CircleDot, bar: 'bg-cyan-600', iconClass: 'text-cyan-600' },
    { type: 'Mechanical Work', label: 'Mechanical Work', icon: Wrench, bar: 'bg-purple-600', iconClass: 'text-purple-600' },
    { type: 'Body Work', label: 'Body Work', icon: Car, bar: 'bg-amber-600', iconClass: 'text-amber-600' },
    { type: 'Accident Repair', label: 'Accident Repair', icon: ShieldAlert, bar: 'bg-red-500', iconClass: 'text-red-500' },
];

const OIL_FILTERS = [
    { key: 'all', label: 'All vehicles' },
    { key: 'due_soon', label: 'Due soon' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'no_schedule', label: 'No schedule' },
];

function padCount(value) {
    const n = Number(value) || 0;
    return n < 10 ? String(n).padStart(2, '0') : String(n);
}

function serviceRows(rows) {
    return (Array.isArray(rows) ? rows : []).filter(
        (row) => row && !row.isNotYet && String(row.serviceType || '').trim() && row.serviceType !== 'Car Wash',
    );
}

function accessBucket(row) {
    const stage = String(row?.workflowStage || '').toLowerCase();
    const label = String(row?.serviceStatus || '').toLowerCase();
    const tone = String(row?.serviceStatusTone || '').toLowerCase();
    if (stage === 'rejected' || label === 'rejected' || tone === 'rejected') return 'other';
    if (stage === 'pending_billing' || label.includes('awaiting payment')) return 'payment';
    if (
        stage === 'billed' ||
        stage === 'complete' ||
        tone === 'complete' ||
        label === 'billed' ||
        label === 'complete' ||
        label === 'completed'
    ) {
        return 'completed';
    }
    if (label === 'on service' || tone === 'working' || stage === 'pending_admin_return') return 'under';
    if (stage === 'scheduled_service' || label.includes('ready to service') || tone === 'scheduled') return 'scheduled';
    if (
        stage === 'pending_hr' ||
        stage === 'pending_accounts' ||
        stage === 'pending_admin_officer' ||
        stage === 'pending_admin' ||
        label.includes('awaiting hr') ||
        label.includes('awaiting accounts') ||
        label.includes('request initiated') ||
        label === 'pending' ||
        label === 'draft'
    ) {
        return 'approval';
    }
    return 'other';
}

const SUMMARY_TYPES = CATEGORIES.map((item) => item.type);

function StatCard({ label, value, hint, color, className = '' }) {
    return (
        <div className={`rounded-xl border border-slate-200 bg-white px-2.5 py-3 ${className}`}>
            <p className="text-xs leading-snug text-slate-500 sm:text-sm">{label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums sm:text-3xl ${color}`}>{padCount(value)}</p>
            <p className="mt-1 text-xs leading-snug text-slate-400 sm:text-sm">{hint}</p>
        </div>
    );
}

function AccordionSection({ title, open, onToggle, extra = null, className = '', children }) {
    return (
        <section className={`flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white ${className}`}>
            <div className="flex items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4">
                <button
                    type="button"
                    onClick={onToggle}
                    className="flex min-w-0 flex-1 items-center text-left"
                    aria-expanded={open}
                >
                    <h2 className="truncate text-base font-semibold text-slate-900">{title}</h2>
                </button>
                {extra}
                <button
                    type="button"
                    onClick={onToggle}
                    className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                    aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
                    aria-expanded={open}
                >
                    <ChevronDown size={18} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
            </div>
            {open ? <div className="min-h-0 flex-1 border-t border-slate-100 px-3 py-3 sm:px-4 sm:py-4">{children}</div> : null}
        </section>
    );
}

function toKmNumber(value) {
    if (value == null || value === '') return null;
    const n = Number(String(value).replace(/,/g, '').trim());
    return Number.isFinite(n) ? n : null;
}

function formatKm(value) {
    const n = toKmNumber(value);
    if (n == null) return '—';
    return `${n.toLocaleString('en-US')} km`;
}

function formatKmPlain(value) {
    const n = toKmNumber(value);
    if (n == null) return '—';
    return n.toLocaleString('en-US');
}

function vehiclePlateLabel(vehicle) {
    const emirate = String(vehicle?.plateEmirate || '').trim();
    const number = String(vehicle?.plateNumber || '').trim();
    if (emirate && number) return `${emirate} ${number}`;
    return emirate || number || vehicle?.assetId || '—';
}

function isSoldOrTotalLoss(vehicle) {
    const status = String(vehicle?.vehicleDispositionStatus || '').trim().toLowerCase();
    return status === 'sold' || status === 'total loss';
}

function oilServiceSortTime(service) {
    const remark = parseVehicleServiceRemark(service) || {};
    const raw =
        service?.date ||
        remark.serviceEndDate ||
        remark.oilServiceEndedAt ||
        remark.actualCompletionDate ||
        remark.serviceStartDate ||
        service?.updatedAt ||
        service?.createdAt ||
        0;
    const time = new Date(raw).getTime();
    return Number.isFinite(time) ? time : 0;
}

function isCompletedOilService(service) {
    const remark = parseVehicleServiceRemark(service) || {};
    const requestStatus = String(remark.requestStatus || '').toLowerCase();
    if (requestStatus === 'draft' || requestStatus === 'pending') return false;
    if (String(remark.vehicleServiceCompleted || '').toLowerCase() === 'live') return true;
    const stage = String(service?.workflowSnapshot?.stage || remark.workflowStage || '')
        .toLowerCase()
        .trim();
    return stage === 'complete' || stage === 'billed' || stage === 'pending_billing' || stage === 'pending_accounts';
}

function latestCompletedOilService(vehicle) {
    const services = Array.isArray(vehicle?.services) ? vehicle.services : [];
    return (
        services
            .filter((service) => vehicleServiceTypeKey(service) === 'Oil Service')
            .filter((service) => isCompletedOilService(service))
            .sort((a, b) => oilServiceSortTime(b) - oilServiceSortTime(a))[0] || null
    );
}

function buildOilIntervalRow(vehicle) {
    const latest = latestCompletedOilService(vehicle);
    const remark = latest ? parseVehicleServiceRemark(latest) || {} : {};
    const prevKm = toKmNumber(remark.currentKm ?? latest?.currentKm ?? remark.previousChangeKm ?? remark.lastChangeKm);
    const nextKmRaw = toKmNumber(remark.nextChangeKm);
    const nextKm = nextKmRaw != null && nextKmRaw > 0 ? nextKmRaw : null;
    const currentKm = toKmNumber(vehicle?.currentKilometer);
    const hasPrev = prevKm != null;
    const hasSchedule = hasPrev && nextKm != null && nextKm >= prevKm;
    const intervalKm = hasSchedule ? Math.max(0, nextKm - prevKm) : null;
    const travelledKm =
        hasPrev && currentKm != null ? Math.max(0, currentKm - prevKm) : hasPrev ? 0 : null;
    const remainingKm = nextKm != null && currentKm != null ? nextKm - currentKm : null;
    const progress =
        hasSchedule && intervalKm > 0 && travelledKm != null
            ? Math.min(100, Math.max(0, (travelledKm / intervalKm) * 100))
            : hasSchedule && remainingKm != null && remainingKm <= 0
              ? 100
              : 0;
    const overdue = remainingKm != null && remainingKm <= 0;
    const dueSoon = remainingKm != null && remainingKm > 0 && remainingKm <= 1000;
    const vehicleId = normalizeMongoId(vehicle?._id);
    const latestServiceId = latest ? normalizeMongoId(latest._id || latest.id) : '';
    const detailHref = vehicleServiceDetailPath(vehicleId, latestServiceId, 'Oil Service') || '';

    return {
        id: String(vehicle?._id || vehicle?.assetId || vehiclePlateLabel(vehicle)),
        vehicleId,
        latestServiceId,
        detailHref,
        plate: vehiclePlateLabel(vehicle),
        assetId: String(vehicle?.assetId || '').trim() || '—',
        name: String(vehicle?.name || '').trim(),
        prevKm,
        nextKm,
        currentKm,
        intervalKm,
        travelledKm,
        remainingKm,
        progress,
        overdue,
        dueSoon,
        hasPrev,
        hasSchedule,
    };
}

function oilFilterMatch(row, filterKey) {
    if (filterKey === 'overdue') return row.overdue;
    if (filterKey === 'due_soon') return row.dueSoon;
    if (filterKey === 'no_schedule') return !row.hasSchedule;
    return true;
}

function OilIntervalCompactRow({ row, onOpen }) {
    const barClass = row.overdue ? 'bg-red-500' : row.dueSoon ? 'bg-amber-500' : 'bg-blue-600';
    const canOpen = Boolean(row.detailHref && onOpen);
    const content = (
        <>
            <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-semibold text-slate-900">{row.plate}</p>
                <p className="shrink-0 text-xs tabular-nums text-slate-600">{formatKm(row.currentKm)}</p>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
                <div
                    className={`h-full rounded-full ${barClass}`}
                    style={{ width: `${row.hasSchedule ? row.progress : 0}%` }}
                />
            </div>
        </>
    );
    if (!canOpen) return <div className="min-w-0">{content}</div>;
    return (
        <button
            type="button"
            onClick={() => onOpen(row)}
            className="min-w-0 w-full rounded-lg px-1 py-1 text-left hover:bg-slate-50"
            aria-label={`Open latest oil service for ${row.plate}`}
        >
            {content}
        </button>
    );
}

function OilIntervalRow({ row, onOpen }) {
    const barClass = row.overdue ? 'bg-red-500' : row.dueSoon ? 'bg-amber-500' : 'bg-blue-600';
    const canOpen = Boolean(row.detailHref && onOpen);
    const cardClass = `rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-3 ${
        canOpen ? 'w-full text-left hover:border-slate-300 hover:bg-white' : ''
    }`;
    const body = (
        <>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{row.plate}</p>
                    <p className="truncate text-xs text-slate-500">
                        {row.assetId}
                        {row.name ? ` · ${row.name}` : ''}
                    </p>
                </div>
                <div className="text-right text-xs text-slate-500">
                    <p>
                        Prev oil service <span className="font-medium text-slate-800">{formatKm(row.prevKm)}</span>
                    </p>
                    <p>
                        Next change <span className="font-medium text-slate-800">{formatKm(row.nextKm)}</span>
                    </p>
                </div>
            </div>
            {row.hasSchedule ? (
                <div className="mt-3">
                    <div className="flex items-center justify-between gap-3 text-sm text-slate-700">
                        <span>Distance travelled since service</span>
                        <span className="tabular-nums font-medium text-slate-900">
                            {row.intervalKm > 0
                                ? `${formatKmPlain(row.travelledKm)} / ${formatKmPlain(row.intervalKm)} km`
                                : formatKm(row.nextKm)}
                        </span>
                    </div>
                    <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200">
                        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${row.progress}%` }} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-3 text-sm text-slate-700">
                        <span>Remaining distance</span>
                        <span className={`tabular-nums font-medium ${row.overdue ? 'text-red-600' : 'text-slate-900'}`}>
                            {row.overdue ? 'Overdue' : formatKm(row.remainingKm)}
                        </span>
                    </div>
                </div>
            ) : row.hasPrev ? (
                <p className="mt-3 text-sm text-slate-500">
                    Current km {formatKm(row.currentKm)}. Next change km is not set yet.
                </p>
            ) : (
                <p className="mt-3 text-sm text-slate-400">No previous oil service to next change km yet.</p>
            )}
        </>
    );
    if (!canOpen) return <div className={cardClass}>{body}</div>;
    return (
        <button
            type="button"
            onClick={() => onOpen(row)}
            className={cardClass}
            aria-label={`Open latest oil service for ${row.plate}`}
        >
            {body}
        </button>
    );
}

export default function VehicleServiceAccessSummary({ rows = [], vehicles = [], reloadToken = 0 }) {
    const router = useRouter();
    const [loadedRows, setLoadedRows] = useState([]);
    const [oilVehicles, setOilVehicles] = useState([]);
    const [oilLoading, setOilLoading] = useState(true);
    const [summaryOpen, setSummaryOpen] = useState(true);
    const [categoriesOpen, setCategoriesOpen] = useState(true);
    const [oilOpen, setOilOpen] = useState(true);
    const [oilFilter, setOilFilter] = useState('all');
    const [oilDetailsOpen, setOilDetailsOpen] = useState(false);

    const openLatestOilService = (row) => {
        if (!row?.detailHref) return;
        setOilDetailsOpen(false);
        navigateFromList(router, row.detailHref);
    };

    useEffect(() => {
        if (!oilDetailsOpen) return undefined;
        const onKey = (event) => {
            if (event.key === 'Escape') setOilDetailsOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [oilDetailsOpen]);

    useEffect(() => {
        let cancel = false;
        setOilLoading(true);
        (async () => {
            try {
                const summaryResults = await Promise.all(
                    SUMMARY_TYPES.map(async (type) => {
                        const res = await axiosInstance.get('/AssetItem/vehicle-access-services', {
                            params: { type },
                            skipToast: true,
                        });
                        const items = Array.isArray(res.data?.items) ? res.data.items : [];
                        return {
                            type,
                            items,
                            rows: items.flatMap((asset) => buildVehicleAccessServiceRowsFromAsset(asset, type)),
                        };
                    }),
                );
                if (!cancel) {
                    setLoadedRows(summaryResults.flatMap((result) => result.rows));
                    const oilResult = summaryResults.find((result) => result.type === 'Oil Service');
                    setOilVehicles(Array.isArray(oilResult?.items) ? oilResult.items : []);
                }
            } catch {
                if (!cancel) {
                    setLoadedRows([]);
                    setOilVehicles([]);
                }
            } finally {
                if (!cancel) setOilLoading(false);
            }
        })();
        return () => {
            cancel = true;
        };
    }, [reloadToken]);

    const list = serviceRows(loadedRows.length ? loadedRows : rows);
    const buckets = { approval: 0, scheduled: 0, under: 0, completed: 0, payment: 0 };
    const byType = Object.fromEntries(CATEGORIES.map((item) => [item.type, 0]));
    list.forEach((row) => {
        const bucket = accessBucket(row);
        if (buckets[bucket] != null) buckets[bucket] += 1;
        if (byType[row.serviceType] != null) byType[row.serviceType] += 1;
    });
    const maxCategory = Math.max(1, ...Object.values(byType));

    const oilRows = useMemo(() => {
        const oilById = new Map(
            (Array.isArray(oilVehicles) ? oilVehicles : []).map((vehicle) => [String(vehicle?._id || ''), vehicle]),
        );
        const fleet = (Array.isArray(vehicles) ? vehicles : []).filter((vehicle) => !isSoldOrTotalLoss(vehicle));
        const fleetHasServices = fleet.some((vehicle) => Array.isArray(vehicle?.services) && vehicle.services.length);
        const source = fleetHasServices || !oilVehicles.length ? (fleet.length ? fleet : oilVehicles) : oilVehicles;
        return source
            .map((vehicle) => {
                const oilVehicle = oilById.get(String(vehicle?._id || ''));
                return buildOilIntervalRow(
                    oilVehicle
                        ? {
                              ...vehicle,
                              ...oilVehicle,
                              currentKilometer: vehicle.currentKilometer ?? oilVehicle.currentKilometer,
                              services: oilVehicle.services || vehicle.services,
                          }
                        : vehicle,
                );
            })
            .sort((a, b) => {
                if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
                if (a.hasSchedule !== b.hasSchedule) return a.hasSchedule ? -1 : 1;
                const remainA = a.remainingKm == null ? Number.POSITIVE_INFINITY : a.remainingKm;
                const remainB = b.remainingKm == null ? Number.POSITIVE_INFINITY : b.remainingKm;
                if (remainA !== remainB) return remainA - remainB;
                return String(a.plate).localeCompare(String(b.plate));
            });
    }, [vehicles, oilVehicles]);

    const visibleOilRows = oilRows.filter((row) => oilFilterMatch(row, oilFilter));

    return (
        <div className="mb-4 grid grid-cols-1 items-stretch gap-3 xl:grid-cols-3">
            <AccordionSection title="Service summary" open={summaryOpen} onToggle={() => setSummaryOpen((value) => !value)}>
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <StatCard label="Total Services" value={list.length} hint="All service requests" color="text-blue-600" />
                    <StatCard label="Pending Approval" value={buckets.approval} hint="HR & Accounts" color="text-orange-500" />
                    <StatCard label="Scheduled" value={buckets.scheduled} hint="Upcoming services" color="text-cyan-600" />
                    <StatCard label="Under Service" value={buckets.under} hint="Vehicles in garage" color="text-purple-600" />
                    <StatCard label="Completed" value={buckets.completed} hint="Service completed" color="text-green-600" />
                    <StatCard label="Payment Pending" value={buckets.payment} hint="Accounts action required" color="text-red-500" />
                </div>
            </AccordionSection>

            <AccordionSection
                title="Service categories"
                open={categoriesOpen}
                onToggle={() => setCategoriesOpen((value) => !value)}
            >
                <div className="flex h-full flex-col justify-center gap-3">
                    {CATEGORIES.map((item) => {
                        const count = byType[item.type] || 0;
                        const width = `${Math.round((count / maxCategory) * 100)}%`;
                        const Icon = item.icon;
                        return (
                            <div key={item.type} className="flex items-center gap-2">
                                <div className="flex w-36 shrink-0 items-center gap-1.5 text-sm text-slate-700">
                                    <Icon size={16} className={`shrink-0 ${item.iconClass}`} />
                                    <span>{item.label}</span>
                                </div>
                                <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100">
                                    <div className={`h-full rounded-full ${item.bar}`} style={{ width }} />
                                </div>
                                <span className="w-6 text-right text-sm font-medium tabular-nums text-slate-700">{count}</span>
                            </div>
                        );
                    })}
                </div>
            </AccordionSection>

            <AccordionSection
                title="Oil change interval"
                open={oilOpen}
                onToggle={() => setOilOpen((value) => !value)}
                className="xl:h-0 xl:min-h-full"
                extra={
                    <select
                        value={oilFilter}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => setOilFilter(event.target.value)}
                        className="h-8 max-w-[7.5rem] shrink-0 rounded-lg border border-slate-200 bg-white px-1.5 text-xs text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:h-9 sm:max-w-none sm:px-2 sm:text-sm"
                        aria-label="Filter oil change interval list"
                    >
                        {OIL_FILTERS.map((item) => (
                            <option key={item.key} value={item.key}>
                                {item.label}
                            </option>
                        ))}
                    </select>
                }
            >
                <div className="flex h-full min-h-0 flex-col">
                    <div className="max-h-[16rem] min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 xl:max-h-none">
                        {oilLoading && !oilRows.some((row) => row.hasPrev || row.hasSchedule) ? (
                            <p className="py-6 text-center text-sm text-slate-400">Loading vehicle oil intervals…</p>
                        ) : visibleOilRows.length ? (
                            visibleOilRows.map((row) => (
                                <OilIntervalCompactRow key={row.id} row={row} onOpen={openLatestOilService} />
                            ))
                        ) : (
                            <p className="py-6 text-center text-sm text-slate-400">No vehicles match this filter.</p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() => setOilDetailsOpen(true)}
                        className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        View more
                    </button>
                </div>
            </AccordionSection>

            {oilDetailsOpen && typeof document !== 'undefined'
                ? createPortal(
                      <div
                          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/40 p-4"
                          onClick={() => setOilDetailsOpen(false)}
                      >
                          <div
                              role="dialog"
                              aria-label="Oil change interval"
                              className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
                              onClick={(event) => event.stopPropagation()}
                          >
                              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                                  <h3 className="text-base font-semibold text-slate-900">Oil change interval</h3>
                                  <button
                                      type="button"
                                      onClick={() => setOilDetailsOpen(false)}
                                      className="rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                                      aria-label="Close oil change interval"
                                  >
                                      <X size={18} />
                                  </button>
                              </div>
                              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
                                  {visibleOilRows.length ? (
                                      visibleOilRows.map((row) => (
                                          <OilIntervalRow key={row.id} row={row} onOpen={openLatestOilService} />
                                      ))
                                  ) : (
                                      <p className="py-6 text-center text-sm text-slate-400">No vehicles match this filter.</p>
                                  )}
                              </div>
                          </div>
                      </div>,
                      document.body,
                  )
                : null}
        </div>
    );
}
