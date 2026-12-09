'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, X } from 'lucide-react';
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

function excessOf(value, limit) {
    const km = Number(value) || 0;
    if (km <= limit) return 0;
    return km - limit;
}

function cellTone(value, limit) {
    const km = Number(value) || 0;
    if (km <= 0) return 'bg-white text-slate-400';
    if (km <= limit) return 'bg-emerald-100 text-emerald-900';
    if (km < 100) return 'bg-orange-200 text-orange-950';
    return 'bg-red-200 text-red-950';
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

function DaySheet({ month, limit, dayNotes }) {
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
                            {dates.map((date) => (
                                <td key={date} className={`px-2 py-1.5 text-right tabular-nums border-l border-white/60 ${cellTone(row.days?.[date], limit)}`}>
                                    {kmText(row.days?.[date])}
                                </td>
                            ))}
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

export default function VehicleKilometersUpdatesPanel({ initialMonthKey = '', onClose }) {
    const { toast } = useToast();
    const [months, setMonths] = useState([]);
    const [dailyExcessKm, setDailyExcessKm] = useState(50);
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
            setDailyExcessKm(Number(res.data?.dailyExcessKm) || 50);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Kilometers updates',
                description: error?.response?.data?.message || 'Could not load kilometer updates.',
            });
            setMonths([]);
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
                dates = dates.filter((date) => (month.rows || []).some((row) => excessOf(row.days?.[date], dailyExcessKm) > 0));
            }
            const sourceRows = usageMode === 'excess'
                ? (month.rows || []).filter((row) => dates.some((date) => excessOf(row.days?.[date], dailyExcessKm) > 0))
                : (month.rows || []);
            const rows = sourceRows.map((row) => {
                let kmUsed = 0;
                let excessUsed = 0;
                dates.forEach((date) => {
                    const km = Number(row.days?.[date]) || 0;
                    kmUsed += km;
                    excessUsed += excessOf(km, dailyExcessKm);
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
    }, [customFrom, customTo, dailyExcessKm, dateMode, holidayDates, monthKey, months, usageMode, weekendDays]);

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
            <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-100 bg-teal-50/40">
                <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-black uppercase tracking-widest text-teal-800">
                        Kilometers Updates
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                        Filter the days, then open a month. Excess used is the kilometers above {dailyExcessKm} on a day.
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
            </div>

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
                            {open ? <DaySheet month={month} limit={dailyExcessKm} dayNotes={dayNotes} /> : null}
                        </section>
                    );
                })}
            </div>
        </div>
    );
}
