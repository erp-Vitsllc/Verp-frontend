'use client';

import { Car, CircleDot, Droplets, ShieldAlert, Wrench } from 'lucide-react';

const CATEGORIES = [
    { type: 'Oil Service', label: 'Oil Service', icon: Droplets, bar: 'bg-blue-600', iconClass: 'text-blue-600' },
    { type: 'Tire Change', label: 'Tyre Change', icon: CircleDot, bar: 'bg-cyan-600', iconClass: 'text-cyan-600' },
    { type: 'Mechanical Work', label: 'Mechanical Work', icon: Wrench, bar: 'bg-purple-600', iconClass: 'text-purple-600' },
    { type: 'Body Work', label: 'Body Work', icon: Car, bar: 'bg-amber-600', iconClass: 'text-amber-600' },
    { type: 'Accident Repair', label: 'Accident Repair', icon: ShieldAlert, bar: 'bg-red-500', iconClass: 'text-red-500' },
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

function StatCard({ label, value, hint, color }) {
    return (
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
            <p className="text-sm text-slate-500">{label}</p>
            <p className={`mt-1 text-3xl font-semibold tabular-nums ${color}`}>{padCount(value)}</p>
            <p className="mt-1 text-sm text-slate-400">{hint}</p>
        </div>
    );
}

export default function VehicleServiceAccessSummary({ rows = [], onInitiate }) {
    const list = serviceRows(rows);
    const buckets = { approval: 0, scheduled: 0, under: 0, completed: 0, payment: 0 };
    const byType = Object.fromEntries(CATEGORIES.map((item) => [item.type, 0]));
    list.forEach((row) => {
        const bucket = accessBucket(row);
        if (buckets[bucket] != null) buckets[bucket] += 1;
        if (byType[row.serviceType] != null) byType[row.serviceType] += 1;
    });
    const maxCategory = Math.max(1, ...Object.values(byType));

    return (
        <div className="mb-4 space-y-4">
            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={onInitiate}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                    Initiate Service
                </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <StatCard label="Total Services" value={list.length} hint="All service requests" color="text-blue-600" />
                <StatCard label="Pending Approval" value={buckets.approval} hint="HR & Accounts" color="text-orange-500" />
                <StatCard label="Scheduled" value={buckets.scheduled} hint="Upcoming services" color="text-cyan-600" />
                <StatCard label="Under Service" value={buckets.under} hint="Vehicles in garage" color="text-purple-600" />
                <StatCard label="Completed" value={buckets.completed} hint="Service completed" color="text-green-600" />
                <StatCard label="Payment Pending" value={buckets.payment} hint="Accounts action required" color="text-red-500" />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
                <h2 className="text-base font-semibold text-slate-900">Service categories</h2>
                <div className="mt-4 space-y-3">
                    {CATEGORIES.map((item) => {
                        const count = byType[item.type] || 0;
                        const width = `${Math.round((count / maxCategory) * 100)}%`;
                        const Icon = item.icon;
                        return (
                            <div key={item.type} className="flex items-center gap-3">
                                <div className="flex w-36 shrink-0 items-center gap-2 text-sm text-slate-700 sm:w-40">
                                    <Icon size={16} className={`shrink-0 ${item.iconClass}`} />
                                    <span className="truncate">{item.label}</span>
                                </div>
                                <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100">
                                    <div className={`h-full rounded-full ${item.bar}`} style={{ width }} />
                                </div>
                                <span className="w-8 text-right text-sm font-medium tabular-nums text-slate-700">{count}</span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
