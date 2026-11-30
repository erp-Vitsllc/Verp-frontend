'use client';

import { useState } from 'react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { dubaiDateKey, formatWorkOrderDate } from './workOrderNumber';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6fed]/40';
const cell = 'break-words border border-slate-200 bg-slate-50 px-2 py-2 align-top text-[12px] text-slate-600';
const head = 'break-words border border-slate-200 bg-[#f4f7fb] px-2 py-1.5 align-bottom text-[10px] font-semibold uppercase tracking-wide text-slate-500';

function momRows(order) {
    if (!order?.momReady) return [];
    return (Array.isArray(order?.mom) ? order.mom : []).map((row, index) => {
        if (String(row?.kind || '') === 'header') {
            return { id: String(row?.id || `header-${index}`), kind: 'header', title: String(row?.title || '') };
        }
        return {
            id: String(row?.id || `row-${index}`),
            taskName: String(row?.taskName || ''),
            assigneeName: String(row?.assigneeName || ''),
            completionDate: String(row?.completionDate || ''),
            taskStatus: String(row?.taskStatus || ''),
            pendingWithName: String(row?.pendingWithName || ''),
            rejectReason: String(row?.rejectReason || ''),
        };
    });
}

function momDate(value) {
    const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return '—';
    return `${match[3]}/${match[2]}/${match[1]}`;
}

function momStatusLabel(status) {
    if (status === 'pending') return 'Pending';
    if (status === 'completed') return 'Completed';
    if (status === 'rejected') return 'Rejected';
    return 'Open';
}

function momAging(completionDate, today = dubaiDateKey()) {
    const date = String(completionDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= today) return 0;
    const start = Date.parse(`${date}T00:00:00Z`);
    const end = Date.parse(`${today}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
    return Math.max(0, Math.round((end - start) / 86400000));
}

export default function WorkOrderWorkflowPanel({ order, onSaved }) {
    const { toast } = useToast();
    const [busy, setBusy] = useState(false);
    const kick = order?.salesKickOff || {};
    const momApproved = Boolean(kick.momApproved) || order?.momStatus === 'approved';
    const pending = kick.status === 'pending';
    const rows = momRows(order);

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
            <ol className="space-y-3">
                <li className="rounded-xl border border-[#e6eef6] px-4 py-3">
                    <p className="text-sm font-semibold text-slate-800">Work order create</p>
                    <p className="mt-1 text-sm text-slate-600">By {order?.createdByName || '—'}</p>
                    <p className="text-sm text-slate-600">Date {formatWorkOrderDate(order?.createdOn)}</p>
                </li>
                <li className="rounded-xl border border-[#e6eef6] px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <p className="text-sm font-semibold text-slate-800">Sales kick off</p>
                            {kick.status === 'completed' ? (
                                <p className="mt-1 text-sm text-emerald-700">
                                    Completed{kick.completedAt ? ` ${formatWorkOrderDate(kick.completedAt)}` : ''}
                                </p>
                            ) : kick.status === 'unassigned' ? (
                                <p className="mt-1 text-sm text-slate-500">Not assigned. No active Project Coordinator is set on the flowchart.</p>
                            ) : (
                                <>
                                    <p className="mt-1 text-sm text-amber-800">Pending</p>
                                    <p className="text-sm text-slate-600">Pending with {kick.pendingWith || '—'}</p>
                                </>
                            )}
                        </div>
                        {pending ? (
                            <button
                                type="button"
                                disabled={busy || !momApproved}
                                title={momApproved ? 'Complete sales kick off' : 'Complete is available after the project manager approves the MOM'}
                                onClick={complete}
                                className={`inline-flex h-10 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:cursor-not-allowed disabled:bg-slate-300 ${FOCUS}`}
                            >
                                {busy ? 'Saving…' : 'Complete'}
                            </button>
                        ) : null}
                    </div>
                    {pending && !momApproved ? (
                        <p className="mt-2 text-sm text-slate-500">
                            Complete is available after the MOM is submitted and the project manager approves it.
                        </p>
                    ) : null}
                </li>
            </ol>
            <div className="mt-5">
                <h3 className="mb-2 text-sm font-semibold text-slate-800">MOM</h3>
                <div className="max-w-full overflow-auto">
                    <table className="w-full min-w-[760px] table-fixed border-collapse text-left">
                        <thead>
                            <tr>
                                <th className={head}>Name</th>
                                <th className={head}>Assignee</th>
                                <th className={head}>Completion date</th>
                                <th className={head}>Task status</th>
                                <th className={head}>Aging</th>
                                <th className={head}>Pending with</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.length ? rows.map((row) => (
                                row.kind === 'header' ? (
                                    <tr key={row.id}>
                                        <td colSpan={6} className={`${cell} bg-[#f8fafc] text-[13px] font-semibold text-slate-800`}>{row.title || '—'}</td>
                                    </tr>
                                ) : (
                                    <tr key={row.id}>
                                        <td className={cell}>{row.taskName || '—'}</td>
                                        <td className={cell}>{row.assigneeName || '—'}</td>
                                        <td className={cell}>{momDate(row.completionDate)}</td>
                                        <td className={cell}>
                                            <p className={row.taskStatus === 'rejected' ? 'text-rose-700' : row.taskStatus === 'completed' ? 'text-emerald-700' : row.taskStatus === 'pending' ? 'text-amber-800' : ''}>
                                                {momStatusLabel(row.taskStatus)}
                                            </p>
                                            {row.taskStatus === 'rejected' && row.rejectReason ? (
                                                <p className="mt-1 text-[11px] leading-4 text-rose-700">{row.rejectReason}</p>
                                            ) : null}
                                        </td>
                                        <td className={`${cell} text-right tabular-nums`}>{momAging(row.completionDate)}</td>
                                        <td className={cell}>{row.pendingWithName || '—'}</td>
                                    </tr>
                                )
                            )) : (
                                <tr>
                                    <td colSpan={6} className={`${cell} text-slate-500`}>No MOM tasks saved yet.</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </section>
    );
}
