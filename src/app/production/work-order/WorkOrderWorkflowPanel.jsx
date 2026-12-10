'use client';

import { useState } from 'react';
import { BadgeCheck, Calendar, Check, CheckCircle2, Clock, Share2, UserRound } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { formatWorkOrderDate } from './workOrderNumber';
import { workflowPoints } from './workflowPoints';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6fed]/40';
const COLS = 'grid grid-cols-[minmax(13rem,1.5fr)_minmax(8rem,1fr)_minmax(9rem,1.2fr)_minmax(5.5rem,0.72fr)_minmax(8.75rem,0.95fr)] gap-x-4';
const GREEN = '#22c55e';

function daysTakenText(days) {
    if (days == null) return '';
    if (days === 1) return '1 day';
    return `${days} days`;
}

function Value({ value }) {
    const text = String(value || '').trim();
    if (!text || text === '—') {
        return <span className="text-[calc(13.5px*var(--erp-ui))] text-slate-400">—</span>;
    }
    return <span className="text-[calc(13.5px*var(--erp-ui))] font-medium text-slate-800">{text}</span>;
}

function StatusBadge({ done, label }) {
    const text = label || (done ? 'Completed' : 'Pending');
    if (done) {
        return (
            <span className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-[#e8f8ee] px-2.5 py-1 text-[calc(12.5px*var(--erp-ui))] font-semibold leading-none text-[#1b9b56]">
                <CheckCircle2 size={14} strokeWidth={2.25} className="text-[#22c55e]" />
                {text}
            </span>
        );
    }
    return (
            <span className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-[#fff4e5] px-2.5 py-1 text-[calc(12.5px*var(--erp-ui))] font-semibold leading-none text-[#e3941a]">
            <Clock size={13} strokeWidth={2.25} />
            {text}
        </span>
    );
}

function ColumnLabel({ icon: Icon, children }) {
    return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Icon size={14} strokeWidth={2} className="shrink-0 text-slate-400" aria-hidden="true" />
            {children}
        </span>
    );
}

export default function WorkOrderWorkflowPanel({ order, onSaved }) {
    const { toast } = useToast();
    const [busy, setBusy] = useState(false);
    const kick = order?.salesKickOff || {};
    const points = workflowPoints(order);

    const send = async (body, successTitle) => {
        setBusy(true);
        try {
            const response = await axiosInstance.patch(
                `/WorkOrder/${order._id}`,
                body,
                { skipToast: true },
            );
            if (response.data?.workOrder) onSaved?.(response.data.workOrder);
            toast({
                title: successTitle,
                description: response.data?.emailMessage || successTitle,
            });
        } catch (error) {
            toast({
                title: 'Could not update sales kick off',
                description: error?.response?.data?.message || 'Try again.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                <Share2 size={16} className="text-[#2f6fed]" aria-hidden="true" />
                Workflow
            </h2>
            <div className="overflow-x-auto">
                <div className="min-w-[740px]">
                    <div className={`${COLS} items-center rounded-xl bg-[#f4f7fb] px-3 py-3 text-[calc(13px*var(--erp-ui))] font-medium text-slate-400`}>
                        <span className="pl-[34px]">Step</span>
                        <ColumnLabel icon={Calendar}>Completed on</ColumnLabel>
                        <ColumnLabel icon={UserRound}>Completed by</ColumnLabel>
                        <ColumnLabel icon={Clock}>Days taken</ColumnLabel>
                        <ColumnLabel icon={BadgeCheck}>Status</ColumnLabel>
                    </div>
                    <ol className="m-0 list-none px-3">
                        {points.map((point, index) => {
                            const last = index === points.length - 1;
                            const header = point.kind === 'header';
                            const done = !header && point.completed === true;
                            return (
                                <li key={point.id} className={`${COLS} relative items-center border-b border-[#eef3f8] py-3.5 last:border-b-0`}>
                                    {index > 0 ? (
                                        <span className="absolute left-[10px] top-0 h-[calc(50%+1px)] w-0.5 bg-[#22c55e]" aria-hidden="true" />
                                    ) : null}
                                    {last ? null : (
                                        <span className="absolute bottom-0 left-[10px] h-[calc(50%+1px)] w-0.5 bg-[#22c55e]" aria-hidden="true" />
                                    )}
                                    <div className="flex min-w-0 items-center gap-3">
                                        <span className="relative z-10 flex h-[22px] w-[22px] shrink-0 items-center justify-center" aria-hidden="true">
                                            {header ? (
                                                <span className="h-2.5 w-2.5 rounded-full border-2 border-[#22c55e] bg-white" />
                                            ) : (
                                                <span
                                                    className="flex h-[22px] w-[22px] items-center justify-center rounded-full"
                                                    style={done
                                                        ? { backgroundColor: GREEN, color: '#fff' }
                                                        : { backgroundColor: '#fff', border: `2px solid ${GREEN}` }}
                                                >
                                                    {done ? <Check size={13} strokeWidth={3} /> : null}
                                                </span>
                                            )}
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-[calc(14px*var(--erp-ui))] font-semibold leading-5 text-slate-800">{point.taskName || '—'}</p>
                                            {point.id === 'sales' && kick.viewerCanComplete ? (
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    title="Send sales kick off to the project manager for approval"
                                                    onClick={() => send({ completeSalesKickOff: true }, 'Sent for approval')}
                                                    className={`mt-2 inline-flex h-8 w-fit items-center rounded-lg bg-[#2f6fed] px-3 text-[calc(12px*var(--erp-ui))] font-semibold text-white hover:bg-[#245fe0] disabled:cursor-not-allowed disabled:bg-slate-300 ${FOCUS}`}
                                                >
                                                    {busy ? 'Saving…' : 'Complete'}
                                                </button>
                                            ) : null}
                                            {point.id === 'sales' && kick.viewerCanApprove ? (
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    title="Approve sales kick off"
                                                    onClick={() => send({ decideSalesKickOff: 'approve' }, 'Sales kick off completed')}
                                                    className={`mt-2 inline-flex h-8 w-fit items-center rounded-lg bg-[#2f6fed] px-3 text-[calc(12px*var(--erp-ui))] font-semibold text-white hover:bg-[#245fe0] disabled:cursor-not-allowed disabled:bg-slate-300 ${FOCUS}`}
                                                >
                                                    {busy ? 'Saving…' : 'Approve'}
                                                </button>
                                            ) : null}
                                            {point.id === 'sales' && kick.status === 'unassigned' ? (
                                                <p className="mt-1 text-[calc(11px*var(--erp-ui))] leading-4 text-slate-500">
                                                    Not assigned. No active Project Coordinator is set on the flowchart.
                                                </p>
                                            ) : null}
                                            {point.id === 'sales' && kick.awaitingApproval && !kick.viewerCanApprove ? (
                                                <p className="mt-1 text-[calc(11px*var(--erp-ui))] leading-4 text-slate-500">
                                                    Waiting for {kick.pendingWith || 'the project manager'} to approve.
                                                </p>
                                            ) : null}
                                        </div>
                                    </div>
                                    <div className="flex items-center">
                                        <Value value={header ? '' : formatWorkOrderDate(point.completion)} />
                                    </div>
                                    <div className="flex items-center">
                                        <Value value={header ? '' : point.assigned} />
                                    </div>
                                    <div className="flex items-center">
                                        <Value value={header ? '' : daysTakenText(point.daysTaken)} />
                                    </div>
                                    <div className="flex items-center">
                                        {header ? <Value value="" /> : <StatusBadge done={done} label={point.statusLabel} />}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                </div>
            </div>
        </section>
    );
}
