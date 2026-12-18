'use client';

import { Check, History, X } from 'lucide-react';
import { format } from 'date-fns';

function historyWhen(value) {
    if (!value) return '';
    const raw = value instanceof Date ? value.toISOString() : String(value).trim();
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return '';
    const midnightUtc = date.getUTCHours() === 0
        && date.getUTCMinutes() === 0
        && date.getUTCSeconds() === 0
        && date.getUTCMilliseconds() === 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw) || midnightUtc) {
        return format(date, 'd MMM yyyy');
    }
    return format(date, 'd MMM yyyy · hh:mm a');
}

function presentEvent(event) {
    const detail = String(event?.detail || '').trim();
    const by = detail.match(/^By\s+(.+)$/i);
    const pending = event?.badgeVariant === 'pending';
    const rejected = event?.badgeVariant === 'rejected';
    return {
        title: event?.label || 'Update',
        person: by ? by[1] : event?.actor || '',
        note: by ? '' : detail,
        emphasis: Boolean(event?.titleEmphasis),
        when: pending ? '' : historyWhen(event?.date),
        pending,
        rejected,
        done: !pending && !rejected,
        status: event?.badge || (rejected ? 'Rejected' : pending ? 'Pending' : 'Completed'),
    };
}

export default function VehicleServiceHistoryList({
    serviceNo = '',
    events = [],
    emptyMessage = 'No workflow activity recorded yet.',
}) {
    return (
        <div className="flex w-full flex-col">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex min-w-0 items-center gap-2">
                    <History size={18} className="shrink-0 text-slate-500" />
                    <h4 className="truncate text-base font-semibold text-slate-900">Workflow History</h4>
                </div>
                {serviceNo ? <span className="shrink-0 text-sm text-slate-400">{serviceNo}</span> : null}
            </div>
            {!events.length ? (
                <p className="py-6 text-center text-sm text-slate-500">{emptyMessage}</p>
            ) : (
                <ol>
                    {events.map((event, index) => {
                        const row = presentEvent(event);
                        const last = index === events.length - 1;
                        return (
                            <li key={event.id || index} className="relative grid grid-cols-[28px_minmax(0,1fr)_auto] gap-3 pb-5">
                                {last ? null : <span className="absolute bottom-0 left-[13px] top-6 w-px bg-slate-200" aria-hidden />}
                                <span className={`relative z-10 text-sm font-semibold ${row.pending ? 'text-slate-400' : 'text-slate-700'}`}>
                                    {index + 1}
                                </span>
                                <div className="min-w-0">
                                    <p className={`${row.emphasis ? 'text-base font-bold' : 'text-sm font-semibold'} ${row.rejected ? 'text-red-600' : row.pending ? 'text-slate-500' : 'text-slate-900'}`}>
                                        {row.title}
                                    </p>
                                    {row.person ? <p className="mt-0.5 text-sm text-slate-500">{row.person}</p> : null}
                                    {row.when ? <p className="mt-0.5 text-xs text-slate-400">{row.when}</p> : null}
                                    {row.note ? <p className="mt-1 text-sm text-slate-500">{row.note}</p> : null}
                                </div>
                                <span className="flex items-center justify-end gap-2 pt-0.5">
                                    <span className={`text-xs font-semibold ${row.rejected ? 'text-red-600' : row.pending ? 'text-amber-600' : 'text-emerald-600'}`}>
                                        {row.status}
                                    </span>
                                    {row.rejected ? (
                                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white">
                                            <X size={12} strokeWidth={3} />
                                        </span>
                                    ) : row.done ? (
                                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                                            <Check size={12} strokeWidth={3} />
                                        </span>
                                    ) : null}
                                </span>
                            </li>
                        );
                    })}
                </ol>
            )}
        </div>
    );
}
