'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Calendar as CalendarIcon } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

function parseYmd(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return undefined;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatYmd(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function rangeFromValues(startValue, endValue) {
    const from = parseYmd(startValue);
    const to = parseYmd(endValue);
    if (!from && !to) return undefined;
    return { from, to };
}

function formatRangeLabel(from, to) {
    if (from && to) return `${format(from, 'MMM d, yyyy')} – ${format(to, 'MMM d, yyyy')}`;
    if (from) return `${format(from, 'MMM d, yyyy')} – …`;
    if (to) return `… – ${format(to, 'MMM d, yyyy')}`;
    return 'Select dates';
}

export default function TaskDueDateRangePicker({
    startValue = '',
    endValue = '',
    open,
    onOpenChange,
    onApply,
}) {
    const [draftRange, setDraftRange] = useState(undefined);
    const [displayMonth, setDisplayMonth] = useState(() => new Date());
    const committedFrom = parseYmd(startValue);
    const committedTo = parseYmd(endValue);

    useEffect(() => {
        if (!open) return;
        const nextRange = rangeFromValues(startValue, endValue);
        setDraftRange(nextRange);
        setDisplayMonth(nextRange?.from || nextRange?.to || new Date());
    }, [open, startValue, endValue]);

    const applyRange = () => {
        onApply?.(
            draftRange?.from ? formatYmd(draftRange.from) : '',
            draftRange?.to ? formatYmd(draftRange.to) : (draftRange?.from ? formatYmd(draftRange.from) : ''),
        );
        onOpenChange?.(false);
    };

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label="Custom due date range"
                    className="inline-flex h-10 max-w-[240px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700"
                >
                    <CalendarIcon size={15} className="shrink-0 text-slate-400" />
                    <span className="truncate">{formatRangeLabel(committedFrom, committedTo)}</span>
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                side="bottom"
                sideOffset={6}
                className="z-[1200] w-auto min-w-[min(100vw-1.5rem,34rem)] max-w-[min(100vw-1.5rem,44rem)] overflow-x-auto border-slate-200 p-0 shadow-lg"
            >
                <div className="[&_[data-range-start=true]]:bg-[#2563EB] [&_[data-range-start=true]]:text-white [&_[data-range-end=true]]:bg-[#2563EB] [&_[data-range-end=true]]:text-white [&_[data-range-middle=true]]:bg-blue-100 [&_[data-range-middle=true]]:text-blue-900 [&_[data-selected-single=true]]:bg-[#2563EB] [&_[data-selected-single=true]]:text-white">
                    <Calendar
                        mode="range"
                        numberOfMonths={2}
                        selected={draftRange}
                        onSelect={setDraftRange}
                        month={displayMonth}
                        onMonthChange={setDisplayMonth}
                        captionLayout="label"
                        showOutsideDays
                    />
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-2">
                    <p className="text-xs text-slate-500">
                        {draftRange?.from ? format(draftRange.from, 'MMM d, yyyy') : 'From'}
                        {' – '}
                        {draftRange?.to ? format(draftRange.to, 'MMM d, yyyy') : 'To'}
                    </p>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setDraftRange(undefined)}
                            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                        >
                            Clear
                        </button>
                        <button
                            type="button"
                            onClick={applyRange}
                            className="rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                        >
                            OK
                        </button>
                    </div>
                </div>
            </PopoverContent>
        </Popover>
    );
}
