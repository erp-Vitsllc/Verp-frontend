'use client';

import { useState } from 'react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { formatWorkOrderDate } from './workOrderNumber';
import { workflowPoints } from './workflowPoints';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6fed]/40';
const cell = 'break-words border border-slate-200 bg-slate-50 px-2 py-2 align-top text-[12px] text-slate-600';
const head = 'break-words border border-slate-200 bg-[#f4f7fb] px-2 py-1.5 align-bottom text-[10px] font-semibold uppercase tracking-wide text-slate-500';

function shown(value) {
    const text = String(value || '').trim();
    return text || '—';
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
            <h2 className="mb-4 text-[15px] font-semibold text-slate-800">Workflow</h2>
            <div className="max-w-full overflow-auto">
                <table className="w-full min-w-[640px] table-fixed border-collapse text-left">
                    <thead>
                        <tr>
                            <th className={head}>Task name</th>
                            <th className={head}>Completion date</th>
                            <th className={head}>Assigned</th>
                            <th className={head} title="Days from the previous point's completion to this completion">Days taken</th>
                        </tr>
                    </thead>
                    <tbody>
                        {points.map((point) => (
                            point.kind === 'header' ? (
                                <tr key={point.id}>
                                    <td colSpan={4} className={`${cell} bg-[#f8fafc] text-[13px] font-semibold text-slate-800`}>{point.taskName || '—'}</td>
                                </tr>
                            ) : (
                                <tr key={point.id}>
                                    <td className={cell}>
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <p className="font-medium text-slate-800">{point.taskName || '—'}</p>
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
                                            <p className="mt-1 text-[11px] leading-4 text-slate-500">Not assigned. No active Project Coordinator is set on the flowchart.</p>
                                        ) : null}
                                        {point.id === 'sales' && pending && !momApproved ? (
                                            <p className="mt-1 text-[11px] leading-4 text-slate-500">Complete is available after the MOM is submitted and the project manager approves it.</p>
                                        ) : null}
                                    </td>
                                    <td className={cell}>{formatWorkOrderDate(point.completion)}</td>
                                    <td className={cell}>{shown(point.assigned)}</td>
                                    <td className={`${cell} text-right tabular-nums`}>{point.daysTaken == null ? '—' : point.daysTaken}</td>
                                </tr>
                            )
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
