'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
    ArrowDown,
    ArrowUp,
    Ban,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    Box,
    Calendar,
    Clock,
    Package,
    PackagePlus,
    ShoppingCart,
    Truck,
    Users,
    Warehouse,
    X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import RechartsBox from '@/components/charts/RechartsBox';
import axiosInstance from '@/utils/axios';
import { apiMessage, getInventoryDashboard } from './item-master/itemMasterApi';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MODES = [
    { id: 'all', label: 'All' },
    { id: 'year', label: 'Year' },
    { id: 'month', label: 'Month' },
    { id: 'custom', label: 'Custom' },
];
const STOCK_COLORS = {
    'Stock In': '#22C55E',
    'Out of Stock': '#EF4444',
};
const BILL_COLORS = {
    Draft: '#94A3B8',
    Pending: '#F59E0B',
    Approved: '#22C55E',
};
const AGE_DOTS = [
    { id: 'normal', color: '#22C55E', range: '0–28 Days', label: 'Normal Stock' },
    { id: 'nonMoving', color: '#EAB308', range: '29–56 Days', label: 'Non-Moving Stock' },
    { id: 'slow', color: '#F97316', range: '57–84 Days', label: 'Slow-Moving Alert' },
    { id: 'critical', color: '#EF4444', range: 'Over 84 Days', label: 'Critical Non-Moving Stock' },
];
const IDLE_CLASS = {
    nonMoving: 'text-amber-500',
    slow: 'text-orange-500',
    critical: 'text-red-500',
};
const STAT_LISTING = {
    totalItems: { kind: 'items', sort: 'name' },
    inventoryValue: { kind: 'items', sort: 'value' },
    purchasedValue: { kind: 'bills' },
    deliveredValue: { kind: 'deliveries' },
    lowStock: { kind: 'lowStock' },
    deadStock: { kind: 'deadStock' },
    activeVendors: { kind: 'vendors' },
    itemsAdded: { kind: 'added' },
};
const ITEM_COLUMNS = [
    { key: 'model', label: 'Model No.' },
    { key: 'item', label: 'Item', type: 'item', linkId: 'id' },
    { key: 'category', label: 'Category' },
    { key: 'quantity', label: 'Qty', type: 'count' },
    { key: 'uom', label: 'UOM' },
    { key: 'value', label: 'Value', type: 'money', align: 'right' },
];
const AGING_COLUMNS = [
    { key: 'model', label: 'Model No.' },
    { key: 'item', label: 'Item', type: 'item', linkId: 'id' },
    { key: 'category', label: 'Category' },
    { key: 'billed', label: 'Billed', type: 'count' },
    { key: 'delivered', label: 'Delivered', type: 'count' },
    { key: 'quantity', label: 'Remaining', type: 'count' },
    { key: 'uom', label: 'UOM' },
    { key: 'value', label: 'Value', type: 'money', align: 'right' },
];
const STATUS_CLASS = {
    'Low Stock': 'bg-orange-50 text-orange-600',
    'Out of Stock': 'bg-red-50 text-red-600',
    Approved: 'bg-emerald-50 text-emerald-600',
    Pending: 'bg-amber-50 text-amber-600',
    Draft: 'bg-slate-100 text-slate-600',
};

const STATS = [
    {
        key: 'totalItems',
        icon: Package,
        tint: 'bg-blue-50 text-blue-600',
        label: 'Total Items',
        sub: 'Catalog at period end',
        hint: 'Items that existed by the end of the selected period.',
    },
    {
        key: 'inventoryValue',
        icon: Warehouse,
        tint: 'bg-emerald-50 text-emerald-600',
        label: 'Inventory Value',
        money: true,
        sub: 'On hand at period end',
        hint: 'On-hand quantity at the period end, priced from the last purchase on or before that date.',
    },
    {
        key: 'purchasedValue',
        icon: ShoppingCart,
        tint: 'bg-sky-50 text-sky-600',
        label: 'Total Purchased Value',
        money: true,
        sub: 'Posted bills in this period',
        hint: 'Total of approved purchase bills in the selected period.',
    },
    {
        key: 'deliveredValue',
        icon: Truck,
        tint: 'bg-rose-50 text-rose-500',
        label: 'Total Delivered Value',
        money: true,
        sub: 'Confirmed deliveries',
        hint: 'Value of items on confirmed deliveries in the selected period.',
    },
    {
        key: 'lowStock',
        icon: Box,
        tint: 'bg-red-50 text-red-500',
        label: 'Out of Stock',
        sub: 'Quantity is 0 or less',
        hint: 'Items whose own quantity is 0 or less at the period end.',
        worseWhenUp: true,
    },
    {
        key: 'deadStock',
        icon: Ban,
        tint: 'bg-red-50 text-red-500',
        label: 'Dead Stock',
        sub: 'No add, bill, or delivery',
        hint: 'Items that already existed and were not created, billed, or delivered in the selected period.',
        worseWhenUp: true,
    },
    {
        key: 'activeVendors',
        icon: Users,
        tint: 'bg-violet-50 text-violet-600',
        label: 'Active Vendors',
        sub: 'With a purchase in this period',
        hint: 'Vendors with an approved purchase bill in the selected period.',
    },
    {
        key: 'itemsAdded',
        icon: PackagePlus,
        tint: 'bg-teal-50 text-teal-600',
        label: 'Items Added',
        sub: 'Created in this period',
        hint: 'Item records created in the selected period.',
    },
];

function dubaiToday() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}

function firstName(value) {
    const text = String(value || '').trim();
    return text ? text.split(/\s+/)[0] : '';
}

function formatCount(value) {
    return Math.round(Number(value) || 0).toLocaleString('en-US');
}

function formatPrice(value) {
    const amount = Number(value) || 0;
    const hasFils = Math.round(amount * 100) % 100 !== 0;
    return amount.toLocaleString('en-US', {
        minimumFractionDigits: hasFils ? 2 : 0,
        maximumFractionDigits: 2,
    });
}

function formatMoney(value) {
    const amount = Number(value) || 0;
    const hasFils = Math.round(amount * 100) % 100 !== 0;
    return `AED ${amount.toLocaleString('en-US', {
        minimumFractionDigits: hasFils ? 2 : 0,
        maximumFractionDigits: hasFils ? 2 : 0,
    })}`;
}

function formatDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return '—';
    return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

function percentChange(current, previous) {
    const next = Number(current) || 0;
    const prev = Number(previous) || 0;
    if (!prev) return '';
    const pct = Math.round(((next - prev) / prev) * 100);
    if (!pct) return '';
    return pct > 0 ? `+${pct}%` : `${pct}%`;
}

function changeClass(stat, change) {
    if (!change) return 'text-slate-300';
    const up = change.startsWith('+');
    const good = stat.worseWhenUp ? !up : up;
    return good ? 'text-emerald-500' : 'text-red-500';
}

function shortName(value) {
    const text = String(value || '');
    return text.length > 14 ? `${text.slice(0, 13)}…` : text;
}

function countSlices(rows, colors) {
    return (rows || []).map((row) => ({
        name: row.name,
        value: row.value,
        label: formatCount(row.value),
        color: colors[row.name] || '#94A3B8',
    }));
}

function Card({ title, action, children, className = '' }) {
    return (
        <section className={`min-w-0 rounded-xl border border-[#E6EDF5] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>
            {title ? (
                <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-[calc(13px*var(--erp-ui))] font-semibold text-slate-800">{title}</h3>
                    {action || null}
                </div>
            ) : null}
            {children}
        </section>
    );
}

function ViewAll({ href }) {
    return <Link href={href} className="text-[calc(12px*var(--erp-ui))] font-medium text-blue-600 hover:underline">View All</Link>;
}

function StatusPill({ status }) {
    return (
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[calc(10px*var(--erp-ui))] font-semibold ${STATUS_CLASS[status] || 'bg-slate-100 text-slate-600'}`}>
            {status}
        </span>
    );
}

function EmptyNote({ children }) {
    return <p className="flex h-[168px] items-center justify-center text-center text-[calc(12px*var(--erp-ui))] text-slate-400">{children}</p>;
}

function Donut({ data, center, caption, empty }) {
    if (!data.length) return <EmptyNote>{empty}</EmptyNote>;
    return (
        <div className="flex min-w-0 items-center gap-2">
            <div className="relative h-[168px] w-[168px] shrink-0">
                <RechartsBox height={168} minHeight={168}>
                    <PieChart>
                        <Pie data={data} dataKey="value" nameKey="name" innerRadius={52} outerRadius={74} paddingAngle={1.4} stroke="#fff" strokeWidth={2}>
                            {data.map((entry) => (
                                <Cell key={entry.name} fill={entry.color} />
                            ))}
                        </Pie>
                    </PieChart>
                </RechartsBox>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-center text-[calc(13px*var(--erp-ui))] font-bold leading-tight text-slate-800">{center}</span>
                    {caption ? <span className="text-[calc(10px*var(--erp-ui))] text-slate-400">{caption}</span> : null}
                </div>
            </div>
            <ul className="min-w-0 flex-1 space-y-1.5">
                {data.map((item) => (
                    <li key={item.name} className="flex items-center gap-2 text-[calc(11px*var(--erp-ui))] text-slate-600">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        <span className="shrink-0 font-medium text-slate-700">{item.label}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function QuantityGraph({ icon: Icon, iconClass, title, subtitle, rows, totalLabel, accent, onOpen }) {
    const list = Array.isArray(rows) ? rows : [];
    const max = list.reduce((peak, row) => Math.max(peak, Number(row.value) || 0), 0);
    const total = list.reduce((sum, row) => sum + (Number(row.value) || 0), 0);
    return (
        <section className="flex min-w-0 flex-col rounded-xl border border-[#E6EDF5] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-5 flex items-center gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
                    <Icon size={18} />
                </span>
                <div className="min-w-0">
                    <h3 className="text-[calc(14px*var(--erp-ui))] font-semibold text-slate-800">{title}</h3>
                    <p className="text-[calc(12px*var(--erp-ui))] text-slate-400">{subtitle}</p>
                </div>
            </div>
            {list.length ? (
                <ul className="space-y-1.5">
                    {list.map((row) => {
                        const amount = Number(row.value) || 0;
                        const width = max > 0 && amount > 0 ? (amount / max) * 100 : 0;
                        return (
                            <li key={row.name}>
                                <button
                                    type="button"
                                    onClick={() => onOpen(row.name)}
                                    className="grid w-full cursor-pointer grid-cols-[minmax(0,7.2rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-1 py-1 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                                    aria-label={`Open ${row.name} listing`}
                                >
                                    <span className="truncate text-[calc(13px*var(--erp-ui))] font-normal text-slate-600" title={row.name}>{row.name}</span>
                                    <span className="h-[18px] overflow-hidden rounded-[4px] bg-[#F1F5F9]">
                                        <span
                                            className="block h-full rounded-[4px]"
                                            style={{ width: `${width}%`, backgroundColor: accent }}
                                        />
                                    </span>
                                    <span className="min-w-[4.75rem] text-right text-[calc(13px*var(--erp-ui))] font-normal tabular-nums text-slate-500">{formatMoney(amount)}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p className="flex min-h-[140px] flex-1 items-center justify-center text-center text-[calc(12px*var(--erp-ui))] text-slate-400">No categories yet.</p>
            )}
            <button
                type="button"
                onClick={() => onOpen('')}
                className="mt-4 flex w-full cursor-pointer items-center justify-between gap-3 border-t border-slate-100 pt-3 text-left hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                aria-label={`Open ${title} listing`}
            >
                <span className="text-[calc(13px*var(--erp-ui))] font-semibold text-slate-800">{totalLabel}</span>
                <span className="text-[calc(18px*var(--erp-ui))] font-bold tabular-nums" style={{ color: accent }}>{formatMoney(total)}</span>
            </button>
        </section>
    );
}

function AgeDots() {
    return (
        <div className="mt-4 flex items-center gap-1">
            {AGE_DOTS.map((dot, index) => (
                <span key={dot.id} className="group relative">
                    <button
                        type="button"
                        className="flex h-6 w-6 items-center justify-center rounded-full"
                        aria-label={`${dot.range}. ${dot.label}`}
                    >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dot.color }} />
                    </button>
                    <span className={`pointer-events-none absolute bottom-full z-30 mb-1 hidden items-center gap-4 whitespace-nowrap rounded-lg border border-[#E6EDF5] bg-white px-3 py-2 text-[calc(12px*var(--erp-ui))] shadow-md group-hover:flex group-focus-within:flex ${index < 2 ? 'left-0' : 'right-0'}`}>
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dot.color }} />
                            {dot.range}
                        </span>
                        <span className="text-slate-400">{dot.label}</span>
                    </span>
                </span>
            ))}
        </div>
    );
}

function NonMovingPanel({ report, onOpen, onOpenAll }) {
    const categories = Array.isArray(report?.categories) ? report.categories : [];
    const max = categories.reduce((peak, row) => Math.max(peak, Number(row.value) || 0), 0);
    return (
        <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                    type="button"
                    onClick={() => onOpenAll('Non-Moving Quantity')}
                    className="cursor-pointer rounded-xl border border-[#E6EDF5] bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-red-200 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                    aria-label="Open non-moving quantity listing"
                >
                    <p className="text-[calc(13px*var(--erp-ui))] text-slate-500">Non-Moving Quantity</p>
                    <p className="mt-1 text-[calc(22px*var(--erp-ui))] font-bold leading-tight text-red-500">{formatCount(report?.quantity)} Units</p>
                </button>
                <button
                    type="button"
                    onClick={() => onOpenAll('Non-Moving Stock Value')}
                    className="cursor-pointer rounded-xl border border-[#E6EDF5] bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-red-200 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                    aria-label="Open non-moving stock value listing"
                >
                    <p className="text-[calc(13px*var(--erp-ui))] text-slate-500">Non-Moving Stock Value</p>
                    <p className="mt-1 text-[calc(22px*var(--erp-ui))] font-bold leading-tight text-red-500">{formatMoney(report?.value)}</p>
                </button>
            </div>
            <section className="rounded-xl border border-[#E6EDF5] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                {categories.length ? (
                    <ul className="space-y-2">
                        {categories.map((row) => (
                            <li key={row.name}>
                                <button
                                    type="button"
                                    onClick={() => onOpen(row.name)}
                                    className="grid w-full grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_3.2rem] items-center gap-3 rounded-lg px-1 py-1 text-left hover:bg-slate-50"
                                    aria-label={`Open non-moving items in ${row.name}`}
                                >
                                    <span className="truncate text-[calc(13px*var(--erp-ui))] text-slate-700" title={row.name}>{row.name}</span>
                                    <span className="h-3 overflow-hidden rounded-full bg-slate-100">
                                        <span
                                            className="block h-full rounded-full bg-red-500"
                                            style={{ width: `${max ? Math.max((Number(row.value) / max) * 100, 3) : 0}%` }}
                                        />
                                    </span>
                                    <span className="text-right text-[calc(13px*var(--erp-ui))] font-semibold tabular-nums text-red-500">{formatCount(row.value)}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="py-8 text-center text-[calc(12px*var(--erp-ui))] text-slate-400">No stock has been idle for more than 28 days.</p>
                )}
                <AgeDots />
            </section>
        </div>
    );
}

function shiftDate(value, days) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return '';
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function roundMoney(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
}

function undeliveredBought(movements, today, days) {
    const count = Number(days);
    const end = /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) ? today : '';
    const start = end && Number.isInteger(count) && count >= 0 ? shiftDate(end, -count) : '';
    const rows = [];
    if (!start) return { days: count, start, end, rows };
    const inWindow = (day) => day >= start && day <= end;
    const totals = new Map();
    (movements?.bought || []).forEach((line) => {
        if (!inWindow(line.date)) return;
        const current = totals.get(line.itemId) || {
            id: line.itemId,
            model: line.model || '',
            item: line.item || 'Item',
            category: line.category || 'Uncategorized',
            uom: line.uom || '',
            billed: 0,
            delivered: 0,
            billedValue: 0,
        };
        current.billed += Number(line.quantity) || 0;
        current.billedValue = roundMoney(current.billedValue + (Number(line.amount) || 0));
        totals.set(line.itemId, current);
    });
    (movements?.delivered || []).forEach((line) => {
        if (!inWindow(line.date)) return;
        const current = totals.get(line.itemId);
        if (!current) return;
        current.delivered += Number(line.quantity) || 0;
    });
    totals.forEach((row) => {
        const quantity = row.billed - row.delivered;
        if (quantity <= 0) return;
        rows.push({
            id: row.id,
            model: row.model,
            item: row.item,
            category: row.category,
            uom: row.uom,
            billed: row.billed,
            delivered: row.delivered,
            quantity,
            value: row.billed > 0 ? roundMoney(row.billedValue * quantity / row.billed) : 0,
        });
    });
    rows.sort((left, right) => right.quantity - left.quantity || left.item.localeCompare(right.item) || String(left.id).localeCompare(String(right.id)));
    return { days: count, start, end, rows };
}

function vendorsBilled(movements, today, days) {
    const count = Number(days);
    const end = /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) ? today : '';
    const start = end && Number.isInteger(count) && count >= 0 ? shiftDate(end, -count) : '';
    const rows = [];
    if (!start) return { days: count, start, end, rows };
    const totals = new Map();
    (movements?.bills || []).forEach((bill) => {
        if (!bill.id || bill.date < start || bill.date > end) return;
        const current = totals.get(bill.id) || { id: bill.id, name: bill.name || 'Vendor', value: 0 };
        current.value = roundMoney(current.value + (Number(bill.amount) || 0));
        totals.set(bill.id, current);
    });
    totals.forEach((row) => rows.push(row));
    rows.sort((left, right) => right.value - left.value || left.name.localeCompare(right.name) || String(left.id).localeCompare(String(right.id)));
    return { days: count, start, end, rows };
}

function sumOf(rows, key) {
    return rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
}

function inCategory(rows, category) {
    const list = Array.isArray(rows) ? rows : [];
    if (!category) return list;
    return list.filter((row) => row.category === category);
}

function buildListing(listing, data) {
    const lists = data?.lists || {};
    const category = listing?.category || '';
    if (listing?.kind === 'items' || listing?.kind === 'deadStock' || listing?.kind === 'added') {
        const source = listing.kind === 'deadStock' ? lists.deadStock : (listing.kind === 'added' ? lists.added : lists.items);
        let rows = inCategory(source, category);
        if (listing.kind === 'items') {
            rows = rows.filter((row) => (Number(row.value) || 0) > 0);
        }
        if (listing.sort === 'name') {
            rows = [...rows].sort((left, right) => left.item.localeCompare(right.item) || left.model.localeCompare(right.model));
        }
        const columns = listing.kind === 'added'
            ? [
                { key: 'model', label: 'Model No.' },
                { key: 'item', label: 'Item', type: 'item', linkId: 'id' },
                { key: 'category', label: 'Category' },
                { key: 'createdOn', label: 'Created', type: 'date' },
                { key: 'quantity', label: 'Qty', type: 'count' },
                { key: 'value', label: 'Value', type: 'money', align: 'right' },
            ]
            : ITEM_COLUMNS;
        return {
            columns,
            rows,
            empty: 'No items in this list.',
            summary: `${formatCount(rows.length)} items · ${formatMoney(sumOf(rows, 'value'))}`,
        };
    }
    if (listing?.kind === 'bills') {
        const rows = lists.bills || [];
        return {
            columns: [
                { key: 'billNo', label: 'Bill No' },
                { key: 'vendor', label: 'Vendor', type: 'vendor', linkId: 'vendorId' },
                { key: 'amount', label: 'Amount', type: 'money', align: 'right' },
                { key: 'date', label: 'Date', type: 'date' },
                { key: 'status', label: 'Status', type: 'status' },
            ],
            rows,
            empty: 'No approved bills in this period.',
            summary: `${formatCount(rows.length)} bills · ${formatMoney(sumOf(rows, 'amount'))}`,
        };
    }
    if (listing?.kind === 'purchaseLines') {
        const rows = inCategory(lists.purchaseLines, category);
        return {
            columns: [
                { key: 'billNo', label: 'Bill No' },
                { key: 'vendor', label: 'Vendor', type: 'vendor', linkId: 'vendorId' },
                { key: 'item', label: 'Item', type: 'item', linkId: 'itemId' },
                { key: 'category', label: 'Category' },
                { key: 'quantity', label: 'Qty', type: 'count' },
                { key: 'amount', label: 'Amount', type: 'money', align: 'right' },
                { key: 'date', label: 'Date', type: 'date' },
            ],
            rows,
            empty: 'No purchases in this list.',
            summary: `${formatCount(rows.length)} lines · ${formatMoney(sumOf(rows, 'amount'))}`,
        };
    }
    if (listing?.kind === 'deliveries') {
        const rows = lists.deliveries || [];
        return {
            columns: [
                { key: 'deliveryNo', label: 'Delivery No' },
                { key: 'customer', label: 'Customer Name', type: 'customer', linkId: 'customerId' },
                { key: 'date', label: 'Date', type: 'date' },
                { key: 'quantity', label: 'Qty', type: 'count' },
                { key: 'value', label: 'Value', type: 'money', align: 'right' },
            ],
            rows,
            empty: 'No confirmed deliveries in this period.',
            summary: `${formatCount(rows.length)} deliveries · ${formatMoney(sumOf(rows, 'value'))}`,
        };
    }
    if (listing?.kind === 'deliveryLines') {
        const rows = inCategory(lists.deliveryLines, category);
        return {
            columns: [
                { key: 'deliveryNo', label: 'Delivery No' },
                { key: 'item', label: 'Item', type: 'item', linkId: 'itemId' },
                { key: 'category', label: 'Category' },
                { key: 'quantity', label: 'Qty', type: 'count' },
                { key: 'value', label: 'Value', type: 'money', align: 'right' },
                { key: 'date', label: 'Date', type: 'date' },
            ],
            rows,
            empty: 'No deliveries in this list.',
            summary: `${formatCount(rows.length)} lines · ${formatMoney(sumOf(rows, 'value'))}`,
        };
    }
    if (listing?.kind === 'lowStock') {
        const rows = (lists.lowStock || []).filter((row) => row.status === 'Out of Stock');
        return {
            columns: [
                { key: 'item', label: 'Item', type: 'item', linkId: 'id' },
                { key: 'available', label: 'Available', type: 'count' },
                { key: 'uom', label: 'UOM' },
                { key: 'status', label: 'Status', type: 'status' },
            ],
            rows,
            empty: 'No out-of-stock items.',
            summary: `${formatCount(rows.length)} items`,
        };
    }
    if (listing?.kind === 'vendors') {
        const rows = lists.vendors || [];
        return {
            columns: [
                { key: 'name', label: 'Vendor', type: 'vendor', linkId: 'id' },
                { key: 'value', label: 'Purchased Value', type: 'money', align: 'right' },
            ],
            rows,
            empty: 'No vendors with a purchase in this period.',
            summary: `${formatCount(rows.length)} vendors · ${formatMoney(sumOf(rows, 'value'))}`,
        };
    }
    const rows = inCategory(data?.nonMoving?.items, category);
    return {
        columns: [
            { key: 'model', label: 'Model No.', type: 'item', linkId: 'id' },
            { key: 'category', label: 'Category' },
            { key: 'quantity', label: 'Stock Qty.', type: 'count' },
            { key: 'lastDelivery', label: 'Last Delivery', type: 'date' },
            { key: 'idleDays', label: 'Idle Days', type: 'idle' },
            { key: 'value', label: 'Value', type: 'money', align: 'right' },
        ],
        rows,
        empty: 'No non-moving items in this list.',
        summary: `${formatCount(sumOf(rows, 'quantity'))} units · ${formatMoney(sumOf(rows, 'value'))}`,
    };
}

function listingSortValue(row, column) {
    const raw = row[column.key];
    if (column.type === 'money' || column.type === 'count' || column.type === 'idle') {
        const number = Number(raw);
        return Number.isFinite(number) ? number : null;
    }
    const text = String(raw ?? '').trim();
    return text || null;
}

function compareListingValues(left, right) {
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' });
}

function sortListingRows(rows, column, direction) {
    if (!column || (direction !== 'asc' && direction !== 'desc')) return rows;
    const sign = direction === 'asc' ? 1 : -1;
    return [...rows].sort((left, right) => {
        const leftValue = listingSortValue(left, column);
        const rightValue = listingSortValue(right, column);
        if (leftValue == null && rightValue == null) return String(left.id || '').localeCompare(String(right.id || ''));
        if (leftValue == null) return 1;
        if (rightValue == null) return -1;
        const gap = compareListingValues(leftValue, rightValue);
        if (gap) return gap * sign;
        return String(left.id || '').localeCompare(String(right.id || ''));
    });
}

function ListingSortArrows({ label, columnKey, sortKey, sortDirection, onSort }) {
    const upOn = sortKey === columnKey && sortDirection === 'asc';
    const downOn = sortKey === columnKey && sortDirection === 'desc';
    const buttonClass = (on) => `flex h-3.5 w-3.5 items-center justify-center rounded-sm leading-none ${on ? 'text-blue-600' : 'text-slate-300 hover:text-slate-500'}`;
    return (
        <span className="inline-flex shrink-0 flex-col">
            <button type="button" className={buttonClass(upOn)} aria-label={`Sort ${label} ascending`} aria-pressed={upOn} title={`Sort ${label} ascending`} onClick={() => onSort(columnKey, 'asc')}>
                <ChevronUp size={12} strokeWidth={2.75} />
            </button>
            <button type="button" className={buttonClass(downOn)} aria-label={`Sort ${label} descending`} aria-pressed={downOn} title={`Sort ${label} descending`} onClick={() => onSort(columnKey, 'desc')}>
                <ChevronDown size={12} strokeWidth={2.75} />
            </button>
        </span>
    );
}

function ListingCell({ column, row }) {
    const value = row[column.key];
    if (column.type === 'money') return formatMoney(value);
    if (column.type === 'count') return formatCount(value);
    if (column.type === 'date') return formatDate(value);
    if (column.type === 'status') return <StatusPill status={value || '—'} />;
    if (column.type === 'idle') {
        return <span className={`font-semibold ${IDLE_CLASS[row.band] || 'text-slate-700'}`}>{formatCount(value)}</span>;
    }
    if (column.type === 'item') {
        const id = row[column.linkId || 'id'];
        const text = value || '—';
        if (!id) return text;
        return <Link href={`/inventory/item-master/${id}`} className="font-medium text-slate-800 hover:text-blue-600 hover:underline">{text}</Link>;
    }
    if (column.type === 'vendor') {
        const id = row[column.linkId || 'vendorId'];
        const text = value || '—';
        if (!id) return text;
        return <Link href={`/inventory/vendor-management/${id}`} className="hover:text-blue-600 hover:underline">{text}</Link>;
    }
    if (column.type === 'customer') {
        const id = row[column.linkId || 'customerId'];
        const text = value || '—';
        if (!id) return text;
        return <Link href={`/CRM/Customer/${id}`} className="hover:text-blue-600 hover:underline">{text}</Link>;
    }
    return value || '—';
}

function ListingModal({ listing, data, onClose }) {
    const baseView = buildListing(listing, data);
    const [sort, setSort] = useState({ key: '', direction: 'asc' });
    const [agingInput, setAgingInput] = useState('');
    const [agingDays, setAgingDays] = useState(null);
    const today = data?.today || dubaiToday();
    const agingKind = listing?.kind === 'deadStock' || listing?.kind === 'vendors';
    const aging = agingKind && agingDays != null
        ? (listing.kind === 'vendors'
            ? vendorsBilled(data?.movements, today, agingDays)
            : undeliveredBought(data?.movements, today, agingDays))
        : null;
    const view = !aging
        ? baseView
        : listing.kind === 'vendors'
            ? {
                columns: [
                    { key: 'name', label: 'Vendor', type: 'vendor', linkId: 'id' },
                    { key: 'value', label: 'Purchased Value', type: 'money', align: 'right' },
                ],
                rows: aging.rows,
                empty: 'No vendor was billed in these days.',
                summary: `${formatCount(aging.days)} days back from today · ${formatDate(aging.start)} – ${formatDate(aging.end)} · ${formatCount(aging.rows.length)} vendors · ${formatMoney(sumOf(aging.rows, 'value'))}`,
            }
            : {
                columns: AGING_COLUMNS,
                rows: aging.rows,
                empty: 'No stock was bought and left undelivered in these days.',
                summary: `${formatCount(aging.days)} days back from today · ${formatDate(aging.start)} – ${formatDate(aging.end)} · ${formatCount(aging.rows.length)} items · ${formatCount(sumOf(aging.rows, 'quantity'))} remaining`,
            };
    const sortColumn = view.columns.find((column) => column.key === sort.key);
    const rows = sortListingRows(view.rows, sortColumn, sort.direction);
    function applyAging() {
        if (String(agingInput).trim() === '') return;
        const days = Number(agingInput);
        if (!Number.isInteger(days) || days < 0 || days > 3650) return;
        setAgingDays(days);
        setSort({ key: '', direction: 'asc' });
    }
    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="listing-title"
                className="flex max-h-[80dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                    <div className="min-w-0">
                        <h3 id="listing-title" className="text-[calc(16px*var(--erp-ui))] font-semibold text-slate-900">{listing.title}</h3>
                        {aging || listing.subtitle ? (
                            <p className="mt-0.5 text-[calc(12px*var(--erp-ui))] text-slate-400">
                                {aging
                                    ? (listing.kind === 'vendors'
                                        ? `Billed from ${formatDate(aging.start)} to today.`
                                        : `Bought from ${formatDate(aging.start)} to today and not delivered.`)
                                    : listing.subtitle}
                            </p>
                        ) : null}
                    </div>
                    <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
                        <X size={16} />
                    </button>
                </div>
                {agingKind ? (
                    <form
                        className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3"
                        onSubmit={(event) => {
                            event.preventDefault();
                            applyAging();
                        }}
                    >
                        <label htmlFor="dead-stock-aging" className="text-[calc(12px*var(--erp-ui))] font-medium text-slate-600">Aging</label>
                        <input
                            id="dead-stock-aging"
                            type="number"
                            min="0"
                            max="3650"
                            step="1"
                            inputMode="numeric"
                            value={agingInput}
                            onChange={(event) => setAgingInput(event.target.value)}
                            placeholder="Days"
                            aria-label="Days back from today"
                            className="h-8 w-20 rounded-md border border-[#E6EDF5] px-2 text-[calc(12px*var(--erp-ui))] text-slate-700"
                        />
                        <span className="text-[calc(12px*var(--erp-ui))] text-slate-400">days back from today</span>
                        <button type="submit" className="h-8 rounded-md bg-blue-600 px-3 text-[calc(12px*var(--erp-ui))] font-semibold text-white hover:bg-blue-700">
                            Aging
                        </button>
                        {agingDays != null ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setAgingDays(null);
                                    setAgingInput('');
                                    setSort({ key: '', direction: 'asc' });
                                }}
                                className="h-8 rounded-md border border-slate-200 bg-white px-3 text-[calc(12px*var(--erp-ui))] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                                Clear
                            </button>
                        ) : null}
                    </form>
                ) : null}
                <div className="overflow-auto px-5 py-2">
                    <table className="w-full text-left">
                        <thead className="sticky top-0 bg-white">
                            <tr className="text-[calc(12px*var(--erp-ui))] text-slate-400">
                                {view.columns.map((column) => {
                                    const active = sort.key === column.key;
                                    return (
                                        <th
                                            key={column.key}
                                            aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                                            className={`py-2 pr-3 font-medium whitespace-nowrap ${column.align === 'right' ? 'text-right' : ''}`}
                                        >
                                            <span className={`inline-flex items-center gap-0.5 ${column.align === 'right' ? 'justify-end' : ''}`}>
                                                <span>{column.label}</span>
                                                <ListingSortArrows
                                                    label={column.label}
                                                    columnKey={column.key}
                                                    sortKey={sort.key}
                                                    sortDirection={sort.direction}
                                                    onSort={(key, direction) => setSort({ key, direction })}
                                                />
                                            </span>
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={row.id} className="border-t border-slate-100 text-[calc(13px*var(--erp-ui))] text-slate-700">
                                    {view.columns.map((column) => (
                                        <td key={column.key} className={`py-3 pr-3 ${column.align === 'right' ? 'text-right' : ''} ${column.type === 'count' || column.type === 'money' || column.type === 'idle' ? 'tabular-nums' : ''}`}>
                                            <ListingCell column={column} row={row} />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                            {!rows.length ? (
                                <tr>
                                    <td colSpan={view.columns.length} className="py-8 text-center text-[calc(12px*var(--erp-ui))] text-slate-400">{view.empty}</td>
                                </tr>
                            ) : null}
                        </tbody>
                    </table>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
                    <p className="text-[calc(12px*var(--erp-ui))] text-slate-500">{view.summary}</p>
                    <button type="button" onClick={onClose} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[calc(12px*var(--erp-ui))] font-semibold text-slate-700 hover:bg-slate-50">
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}

function ChartTooltip({ active, payload, label, money = false }) {
    if (!active || !payload?.length) return null;
    const value = payload[0]?.value;
    return (
        <div className="rounded-lg border border-[#E6EDF5] bg-white px-2.5 py-1.5 text-[calc(12px*var(--erp-ui))] shadow-sm">
            <p className="text-slate-500">{label}</p>
            <p className="font-semibold text-slate-800">{money ? formatMoney(value) : formatCount(value)}</p>
        </div>
    );
}

function useViewerName() {
    const [name, setName] = useState('');
    useEffect(() => {
        try {
            const raw = localStorage.getItem('employeeUser') || localStorage.getItem('user');
            const user = raw ? JSON.parse(raw) : null;
            const saved = firstName(user?.name || user?.username);
            if (saved) setName(saved);
        } catch {
            /* The stored profile is optional. */
        }
        let active = true;
        axiosInstance.get('/Employee/me', { skipToast: true })
            .then((response) => {
                if (!active) return;
                const employee = response.data || {};
                const next = firstName([employee.firstName, employee.lastName].filter(Boolean).join(' '));
                if (next) setName(next);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);
    return name;
}

function useDubaiClock() {
    const [now, setNow] = useState(null);
    useEffect(() => {
        const tick = () => setNow(new Date());
        tick();
        const timer = setInterval(tick, 30000);
        return () => clearInterval(timer);
    }, []);
    if (!now) return { day: '', time: '' };
    return {
        day: new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Dubai',
            weekday: 'long',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        }).format(now),
        time: new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Dubai',
            hour: 'numeric',
            minute: '2-digit',
        }).format(now),
    };
}

function MonthCalendar({ year, years, month, onYear, onMonth }) {
    const first = years[0];
    const last = years[years.length - 1];
    return (
        <div className="w-[220px] rounded-lg border border-[#E6EDF5] bg-white p-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-2 flex items-center justify-between">
                <button
                    type="button"
                    aria-label="Previous year"
                    disabled={year <= first}
                    onClick={() => onYear(year - 1)}
                    className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent"
                >
                    <ChevronLeft size={14} />
                </button>
                <span className="text-[calc(13px*var(--erp-ui))] font-semibold text-slate-800">{year}</span>
                <button
                    type="button"
                    aria-label="Next year"
                    disabled={year >= last}
                    onClick={() => onYear(year + 1)}
                    className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent"
                >
                    <ChevronRight size={14} />
                </button>
            </div>
            <div className="grid grid-cols-4 gap-1">
                {MONTHS.map((label, index) => {
                    const value = index + 1;
                    const selected = month === value;
                    return (
                        <button
                            key={label}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onMonth(value)}
                            className={`rounded-md px-1 py-1.5 text-[calc(11px*var(--erp-ui))] font-semibold ${selected ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                        >
                            {label}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export default function InventoryDashboard() {
    const today = dubaiToday();
    const name = useViewerName();
    const clock = useDubaiClock();
    const [mode, setMode] = useState('all');
    const [year, setYear] = useState(Number(today.slice(0, 4)));
    const [month, setMonth] = useState(Number(today.slice(5, 7)));
    const [start, setStart] = useState(`${today.slice(0, 4)}-01-01`);
    const [end, setEnd] = useState(today);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [listing, setListing] = useState(null);
    const rangeIncomplete = mode === 'custom' && (!start || !end);
    const rangeError = mode === 'custom' && start && end && start > end ? 'The start date must be on or before the end date.' : '';

    useEffect(() => {
        if (rangeError || rangeIncomplete) return undefined;
        let active = true;
        const params = { mode: mode === 'month' ? 'months' : mode };
        if (mode === 'custom') {
            params.start = start;
            params.end = end;
        } else if (mode === 'year' || mode === 'month') {
            params.year = year;
            if (mode === 'month') params.months = String(month);
        }
        setLoading(true);
        getInventoryDashboard(params)
            .then((payload) => {
                if (active) {
                    setData(payload);
                    setError('');
                }
            })
            .catch((err) => {
                if (active) setError(apiMessage(err, 'Could not load the inventory dashboard.'));
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [mode, year, month, start, end, rangeError, rangeIncomplete]);

    function resetFilter() {
        const current = dubaiToday();
        setMode('all');
        setYear(Number(current.slice(0, 4)));
        setMonth(Number(current.slice(5, 7)));
        setStart(`${current.slice(0, 4)}-01-01`);
        setEnd(current);
    }

    const yearOptions = useMemo(() => {
        const years = new Set(data?.years || []);
        years.add(year);
        return [...years].sort((left, right) => left - right);
    }, [data, year]);

    const stats = data?.stats || {};
    const previous = data?.previous || {};
    const stockStatus = countSlices(data?.stockStatus, STOCK_COLORS);
    const billStatus = countSlices(data?.billStatus, BILL_COLORS);
    const stockTotal = stockStatus.reduce((sum, row) => sum + row.value, 0);
    const billTotal = billStatus.reduce((sum, row) => sum + row.value, 0);

    return (
        <>
            <main className="flex-1 space-y-4 bg-[#F4F7FB] p-4 text-slate-800 lg:p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                        <h2 className="text-[calc(22px*var(--erp-ui))] font-bold tracking-tight text-slate-900">
                            Welcome back{name ? `, ${name}` : ''}!
                        </h2>
                        <p className="text-[calc(13px*var(--erp-ui))] text-slate-500">Here&apos;s what&apos;s happening with your inventory.</p>
                    </div>
                    <div className="flex flex-col items-stretch gap-2 sm:items-end">
                        <div className="flex items-center gap-4 self-start rounded-xl border border-[#E6EDF5] bg-white px-4 py-2.5 text-[calc(12px*var(--erp-ui))] text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:self-end">
                            <span className="inline-flex items-center gap-2">
                                <Calendar size={14} className="text-blue-500" />
                                {clock.day || '—'}
                            </span>
                            <span className="inline-flex items-center gap-2">
                                <Clock size={14} className="text-blue-500" />
                                {clock.time || '—'}
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                                {MODES.map((option) => (
                                    <button
                                        key={option.id}
                                        type="button"
                                        onClick={() => setMode(option.id)}
                                        className={`rounded-md px-3 py-1.5 text-[calc(12px*var(--erp-ui))] font-semibold ${mode === option.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={resetFilter}
                                disabled={mode === 'all'}
                                className="h-8 rounded-md border border-[#E6EDF5] bg-white px-3 text-[calc(12px*var(--erp-ui))] font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-white"
                            >
                                Reset
                            </button>
                            {mode === 'year' ? (
                                <select aria-label="Year" value={year} onChange={(event) => setYear(Number(event.target.value))} className="h-8 rounded-md border border-[#E6EDF5] bg-white px-2 text-[calc(12px*var(--erp-ui))] text-slate-700">
                                    {yearOptions.map((option) => (
                                        <option key={option} value={option}>{option}</option>
                                    ))}
                                </select>
                            ) : null}
                            {mode === 'custom' ? (
                                <div className="flex flex-wrap items-center gap-2">
                                    <input aria-label="Start date" type="date" value={start} onChange={(event) => setStart(event.target.value)} className="h-8 rounded-md border border-[#E6EDF5] bg-white px-2 text-[calc(12px*var(--erp-ui))] text-slate-700" />
                                    <span className="text-[calc(12px*var(--erp-ui))] text-slate-400">to</span>
                                    <input aria-label="End date" type="date" value={end} onChange={(event) => setEnd(event.target.value)} className="h-8 rounded-md border border-[#E6EDF5] bg-white px-2 text-[calc(12px*var(--erp-ui))] text-slate-700" />
                                </div>
                            ) : null}
                            {loading && data ? <span className="text-[calc(11px*var(--erp-ui))] text-slate-400">Updating…</span> : null}
                        </div>
                        {mode === 'month' ? (
                            <MonthCalendar
                                year={year}
                                years={yearOptions}
                                month={month}
                                onYear={setYear}
                                onMonth={setMonth}
                            />
                        ) : null}
                    </div>
                </div>

                {rangeError ? <p className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-[calc(12px*var(--erp-ui))] text-amber-700">{rangeError}</p> : null}
                {error ? <p className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[calc(12px*var(--erp-ui))] text-red-600">{error}</p> : null}
                {!data && loading ? <p className="text-[calc(13px*var(--erp-ui))] text-slate-500">Loading inventory…</p> : null}

                {data ? (
                <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
                    {STATS.map((stat) => {
                        const Icon = stat.icon;
                        const change = data ? percentChange(stats[stat.key], previous[stat.key]) : '';
                        const value = !data ? '—' : (stat.money ? formatMoney(stats[stat.key]) : formatCount(stats[stat.key]));
                        return (
                            <button
                                key={stat.key}
                                type="button"
                                title={stat.hint}
                                onClick={() => setListing({
                                    ...STAT_LISTING[stat.key],
                                    title: stat.label,
                                    subtitle: stat.hint,
                                })}
                                className="block h-full w-full cursor-pointer rounded-xl border border-[#E6EDF5] bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-blue-200 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                            >
                                <div className="mb-2 flex items-start justify-between gap-2">
                                    <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${stat.tint}`}>
                                        <Icon size={16} />
                                    </span>
                                    {change ? <span className={`text-[calc(11px*var(--erp-ui))] font-semibold ${changeClass(stat, change)}`}>{change}</span> : <span />}
                                </div>
                                <p className="break-words text-[calc(15px*var(--erp-ui))] font-bold leading-tight tracking-tight text-slate-900">{value}</p>
                                <p className="mt-0.5 text-[calc(11px*var(--erp-ui))] font-medium leading-tight text-slate-600">{stat.label}</p>
                                <p className="mt-0.5 min-h-[28px] text-[calc(10px*var(--erp-ui))] leading-snug text-slate-400">{stat.sub}</p>
                            </button>
                        );
                    })}
                </div>

                <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3">
                    <QuantityGraph
                        icon={Warehouse}
                        iconClass="bg-blue-50 text-blue-600"
                        title="Graph 1: Stock"
                        subtitle="Amount of quantity on hand"
                        rows={data?.stockGraph}
                        totalLabel="Total Stock Amount"
                        accent="#3B82F6"
                        onOpen={(category) => setListing({
                            kind: 'items',
                            sort: 'value',
                            title: category ? `Stock · ${category}` : 'Stock',
                            subtitle: category ? 'On hand in this category' : 'Amount of quantity on hand',
                            category,
                        })}
                    />
                    <QuantityGraph
                        icon={ShoppingCart}
                        iconClass="bg-orange-50 text-orange-500"
                        title="Graph 2: Purchase"
                        subtitle="Amount of quantity purchased"
                        rows={data?.purchaseGraph}
                        totalLabel="Total Purchase Amount"
                        accent="#F59E0B"
                        onOpen={(category) => setListing({
                            kind: 'purchaseLines',
                            title: category ? `Purchases · ${category}` : 'Purchases',
                            subtitle: category ? 'Approved purchase lines in this category' : 'Approved purchase lines in this period',
                            category,
                        })}
                    />
                    <QuantityGraph
                        icon={Truck}
                        iconClass="bg-emerald-50 text-emerald-600"
                        title="Graph 3: Delivery"
                        subtitle="Amount of quantity delivered"
                        rows={data?.deliveryGraph}
                        totalLabel="Total Delivery Amount"
                        accent="#22C55E"
                        onOpen={(category) => setListing({
                            kind: 'deliveryLines',
                            title: category ? `Deliveries · ${category}` : 'Deliveries',
                            subtitle: category ? 'Confirmed deliveries in this category' : 'Confirmed deliveries in this period',
                            category,
                        })}
                    />
                </div>

                <NonMovingPanel
                    report={data?.nonMoving}
                    onOpen={(category) => setListing({
                        kind: 'nonMoving',
                        title: 'Non-Moving Material List',
                        subtitle: `${category} category · Over 28 days`,
                        category,
                    })}
                    onOpenAll={(title) => setListing({
                        kind: 'nonMoving',
                        title,
                        subtitle: 'Idle for more than 28 days',
                    })}
                />

                <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                    <Card title="Out of Stock" action={<ViewAll href="/inventory/item-master?status=Out%20of%20Stock" />}>
                        <table className="w-full text-left">
                            <thead>
                                <tr className="text-[calc(10px*var(--erp-ui))] uppercase tracking-wide text-slate-400">
                                    <th className="pb-2 font-medium">#</th>
                                    <th className="pb-2 font-medium">Item</th>
                                    <th className="pb-2 font-medium">Available</th>
                                    <th className="pb-2 font-medium">Reorder</th>
                                    <th className="pb-2 font-medium">UOM</th>
                                    <th className="pb-2 font-medium">Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(data?.lowStock || []).map((row, index) => (
                                    <tr key={row.id} className="border-t border-slate-100 text-[calc(11px*var(--erp-ui))] text-slate-700">
                                        <td className="py-2 text-slate-400">{index + 1}</td>
                                        <td className="py-2 pr-2 font-medium">
                                            <Link href={`/inventory/item-master/${row.id}`} className="hover:text-blue-600 hover:underline">{row.item}</Link>
                                        </td>
                                        <td className={`py-2 font-semibold ${row.available === 0 ? 'text-red-500' : 'text-orange-500'}`}>{row.available}</td>
                                        <td className="py-2 text-slate-500">{row.reorder == null ? '—' : row.reorder}</td>
                                        <td className="py-2 text-slate-500">{row.uom || '—'}</td>
                                        <td className="py-2"><StatusPill status={row.status} /></td>
                                    </tr>
                                ))}
                                {data && !data.lowStock?.length ? (
                                    <tr>
                                        <td colSpan={6} className="py-6 text-center text-[calc(12px*var(--erp-ui))] text-slate-400">No out-of-stock items.</td>
                                    </tr>
                                ) : null}
                            </tbody>
                        </table>
                    </Card>
                    <Card title="Recent Purchases" action={<ViewAll href="/inventory/bills" />}>
                        <table className="w-full text-left">
                            <thead>
                                <tr className="text-[calc(10px*var(--erp-ui))] uppercase tracking-wide text-slate-400">
                                    <th className="pb-2 font-medium">Bill No</th>
                                    <th className="pb-2 font-medium">Vendor</th>
                                    <th className="pb-2 font-medium">Amount</th>
                                    <th className="pb-2 font-medium">Date</th>
                                    <th className="pb-2 font-medium">Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(data?.purchases || []).map((row) => (
                                    <tr key={row.id} className="border-t border-slate-100 text-[calc(11px*var(--erp-ui))] text-slate-700">
                                        <td className="py-2 font-medium text-slate-800">
                                            <Link href="/inventory/bills" className="hover:text-blue-600 hover:underline">{row.billNo}</Link>
                                        </td>
                                        <td className="py-2 pr-2">
                                            {row.vendorId ? (
                                                <Link href={`/inventory/vendor-management/${row.vendorId}`} className="hover:text-blue-600 hover:underline">{row.vendor}</Link>
                                            ) : row.vendor}
                                        </td>
                                        <td className="py-2">{formatMoney(row.amount)}</td>
                                        <td className="py-2 text-slate-500">{formatDate(row.date)}</td>
                                        <td className="py-2"><StatusPill status={row.status} /></td>
                                    </tr>
                                ))}
                                {data && !data.purchases?.length ? (
                                    <tr>
                                        <td colSpan={5} className="py-6 text-center text-[calc(12px*var(--erp-ui))] text-slate-400">No purchases in this period.</td>
                                    </tr>
                                ) : null}
                            </tbody>
                        </table>
                    </Card>
                    <Card title="Recent Price Changes" action={<ViewAll href="/inventory/bills" />}>
                        <table className="w-full text-left">
                            <thead>
                                <tr className="text-[calc(10px*var(--erp-ui))] uppercase tracking-wide text-slate-400">
                                    <th className="pb-2 font-medium">Product</th>
                                    <th className="pb-2 font-medium">Vendor</th>
                                    <th className="pb-2 font-medium">Old Price</th>
                                    <th className="pb-2 font-medium">New Price</th>
                                    <th className="pb-2 font-medium">Date</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(data?.priceChanges || []).map((row) => (
                                    <tr key={`${row.itemId}-${row.date}`} className="border-t border-slate-100 text-[calc(11px*var(--erp-ui))] text-slate-700">
                                        <td className="py-2 pr-2 font-medium">
                                            <Link href={`/inventory/item-master/${row.itemId}`} className="hover:text-blue-600 hover:underline">{row.product}</Link>
                                        </td>
                                        <td className="py-2 pr-2">{row.vendor}</td>
                                        <td className="py-2 text-slate-500">{formatPrice(row.oldPrice)}</td>
                                        <td className={`py-2 font-semibold ${row.up ? 'text-emerald-600' : 'text-red-500'}`}>
                                            <span className="inline-flex items-center gap-0.5">
                                                {formatPrice(row.newPrice)}
                                                {row.up ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
                                            </span>
                                        </td>
                                        <td className="py-2 text-slate-500">{formatDate(row.date)}</td>
                                    </tr>
                                ))}
                                {data && !data.priceChanges?.length ? (
                                    <tr>
                                        <td colSpan={5} className="py-6 text-center text-[calc(12px*var(--erp-ui))] text-slate-400">No price changes in this period.</td>
                                    </tr>
                                ) : null}
                            </tbody>
                        </table>
                    </Card>
                </div>

                <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                    <Card title="Stock by Category">
                        {(data?.stockByCategory || []).length ? (
                            <RechartsBox height={220} minHeight={220}>
                                <BarChart data={data.stockByCategory} barSize={28} margin={{ top: 16, right: 8, left: -8, bottom: 4 }}>
                                    <CartesianGrid vertical={false} stroke="#EEF2F7" />
                                    <XAxis dataKey="name" interval={0} angle={-28} textAnchor="end" height={64} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} tickFormatter={shortName} />
                                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} width={32} />
                                    <Tooltip content={(props) => <ChartTooltip {...props} />} />
                                    <Bar dataKey="value" fill="#3B82F6" radius={[4, 4, 0, 0]}>
                                        <LabelList dataKey="value" position="top" style={{ fontSize: 11, fill: '#334155', fontWeight: 600 }} />
                                    </Bar>
                                </BarChart>
                            </RechartsBox>
                        ) : (
                            <EmptyNote>No stock on hand at the period end.</EmptyNote>
                        )}
                    </Card>
                    <Card title="Stock Status Overview">
                        <Donut data={stockStatus} center={formatCount(stockTotal)} caption="Items" empty="No items at the period end." />
                    </Card>
                    <Card title="Bill Status">
                        <Donut data={billStatus} center={formatCount(billTotal)} caption="Bills" empty="No bills in this period." />
                    </Card>
                </div>
                {listing ? (
                    <ListingModal
                        key={`${listing.kind}-${listing.category || ''}-${listing.title || ''}`}
                        listing={listing}
                        data={data}
                        onClose={() => setListing(null)}
                    />
                ) : null}
                </>
                ) : null}
            </main>

            <footer className="flex flex-col gap-1 border-t border-[#E6EDF5] bg-white px-5 py-3 text-[calc(11px*var(--erp-ui))] text-slate-400 sm:flex-row sm:items-center sm:justify-between">
                <p>
                    <span className="font-semibold text-blue-700">VEGA</span>
                    {' '}DIGITAL IT SOLUTIONS LLC
                    <span className="mx-2 text-slate-300">|</span>
                    Inventory & Vendor Management System v1.0
                </p>
                <p>Small Business, Big Vision <span className="mx-1 text-slate-300">|</span> Tech Mind, Creative Soul</p>
            </footer>
        </>
    );
}
