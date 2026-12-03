'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { formatWorkOrderDate } from './workOrderNumber';
import { workflowPoints } from './workflowPoints';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6fed]/40';

function shown(value) {
    const text = String(value || '').trim();
    return text || '—';
}

function daysTakenLabel(days) {
    if (days == null) return '— days taken';
    if (days === 1) return '1 day taken';
    return `${days} days taken`;
}

export default function WorkOrderWorkflowPanel({ order, onSaved }) {
    const { toast } = useToast();
    const [busy, setBusy] = useState(false);
    const kick = order?.salesKickOff || {};
    const momApproved = Boolean(kick.momApproved) || order?.momStatus === 'approved';
    const pending = kick.status === 'pending';
    const points = workflowPoints(order);

    const complete = async () => {
        setBusy(true);
        try {
            const response = await axiosInstance.patch(
                `/WorkOrder/${order._id}`,
                { completeSalesKickOff: true },
                { skipToast: true },
            );
            if (response.data?.workOrder) onSaved?.(response.data.workOrder);
            toast({
                title: 'Sales kick off completed',
                description: response.data?.emailMessage || 'Sales kick off is complete.',
            });
        } catch (error) {
            toast({
                title: 'Could not complete sales kick off',
                description: error?.response?.data?.message || 'Try again.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
            <h2 className="mb-5 text-[15px] font-semibold text-slate-800">Workflow</h2>
            <ol className="m-0 list-none p-0">
                {points.map((point, index) => {
                    const last = index === points.length - 1;
                    const done = point.kind !== 'header' && point.completed === true;
                    return (
                        <li key={point.id} className={`relative pl-10 ${last ? '' : 'pb-5'}`}>
                            {last ? null : (
                                <span
                                    className="absolute bottom-0 left-[11px] top-6 w-0.5 bg-emerald-500"
                                    aria-hidden="true"
                                />
                            )}
                            {point.kind === 'header' ? (
                                <span
                                    className="absolute left-[7px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-emerald-500 bg-white"
                                    aria-hidden="true"
                                />
                            ) : (
                                <span
                                    className={`absolute left-0 top-0 flex h-6 w-6 items-center justify-center rounded-full border-2 border-emerald-500 ${
                                        done ? 'bg-emerald-500 text-white' : 'bg-white text-transparent'
                                    }`}
                                    aria-hidden="true"
                                >
                                    {done ? <Check size={14} strokeWidth={3} /> : null}
                                </span>
                            )}
                            {point.kind === 'header' ? (
                                <p className="pt-0.5 text-[13px] font-semibold text-slate-800">{point.taskName || '—'}</p>
                            ) : (
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                                        <p className="min-w-[9.5rem] text-sm font-semibold text-slate-800">
                                            {point.taskName || '—'}
                                        </p>
                                        <p className="text-[13px] text-slate-600">
                                            Completed on:{' '}
                                            <span className="font-medium text-slate-800">
                                                {formatWorkOrderDate(point.completion)}
                                            </span>
                                        </p>
                                        <p className="text-[13px] text-slate-600">
                                            Completed by:{' '}
                                            <span className="font-medium text-slate-800">{shown(point.assigned)}</span>
                                        </p>
                                        <p className="text-[13px] font-medium tabular-nums text-slate-800">
                                            {daysTakenLabel(point.daysTaken)}
                                        </p>
                                        <p className={`text-[13px] font-semibold ${done ? 'text-emerald-700' : 'text-amber-700'}`}>
                                            Status: {point.statusLabel || 'Pending'}
                                        </p>
                                        {point.id === 'sales' && pending ? (
                                            <button
                                                type="button"
                                                disabled={busy || !momApproved}
                                                title={momApproved ? 'Complete sales kick off' : 'Complete is available after the project manager approves the MOM'}
                                                onClick={complete}
                                                className={`inline-flex h-8 items-center rounded-lg bg-[#2f6fed] px-3 text-[12px] font-semibold text-white hover:bg-[#245fe0] disabled:cursor-not-allowed disabled:bg-slate-300 ${FOCUS}`}
                                            >
                                                {busy ? 'Saving…' : 'Complete'}
                                            </button>
                                        ) : null}
                                    </div>
                                    {point.id === 'sales' && kick.status === 'unassigned' ? (
                                        <p className="mt-1 text-[11px] leading-4 text-slate-500">
                                            Not assigned. No active Project Coordinator is set on the flowchart.
                                        </p>
                                    ) : null}
                                    {point.id === 'sales' && pending && !momApproved ? (
                                        <p className="mt-1 text-[11px] leading-4 text-slate-500">
                                            Complete is available after the MOM is submitted and the project manager approves it.
                                        </p>
                                    ) : null}
                                </div>
                            )}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
