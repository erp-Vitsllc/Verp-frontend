'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Plus, Printer } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from '@/components/ui/date-picker';
import { dubaiDateKey } from './workOrderNumber';
import { DEFAULT_MOM_TASKS } from './momTasks';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6fed]/40';
const cell = 'relative break-words border border-slate-200 px-1 py-1 align-top font-normal';
const head = 'relative break-words border border-slate-200 px-1 py-1 align-bottom font-semibold';

function rowKey() {
    return `mom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function blankRow(taskName = '') {
    return {
        id: rowKey(),
        taskName,
        assigneeId: '',
        assigneeName: '',
        completionDate: '',
    };
}

function savedRows(order) {
    return (Array.isArray(order?.mom) ? order.mom : []).map((row) => {
        const id = String(row?.id || rowKey());
        if (String(row?.kind || '') === 'header') {
            return {
                id,
                kind: 'header',
                title: String(row?.title || ''),
            };
        }
        return {
            id,
            taskName: String(row?.taskName || ''),
            assigneeId: String(row?.assigneeId || ''),
            assigneeName: String(row?.assigneeName || ''),
            completionDate: String(row?.completionDate || ''),
            taskStatus: String(row?.taskStatus || ''),
            pendingWithId: String(row?.pendingWithId || ''),
            pendingWithName: String(row?.pendingWithName || ''),
            rejectReason: String(row?.rejectReason || ''),
        };
    });
}

function rowsFromOrder(order) {
    if (order?.momReady) return savedRows(order);
    return DEFAULT_MOM_TASKS.map((taskName) => blankRow(taskName));
}

function momPrintDate(value) {
    const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return '';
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

function momWasSubmitted(status) {
    return status === 'pending' || status === 'approved' || status === 'rejected';
}

function momSignature(rows) {
    return JSON.stringify((rows || []).map((row) => (
        row.kind === 'header'
            ? { id: row.id, kind: 'header', title: row.title || '' }
            : {
                id: row.id,
                taskName: row.taskName || '',
                assigneeId: row.assigneeId || '',
                assigneeName: row.assigneeName || '',
                completionDate: row.completionDate || '',
                pendingWithId: row.pendingWithId || '',
                pendingWithName: row.pendingWithName || '',
            }
    )));
}

function momCompletionDue(completionDate, today = dubaiDateKey()) {
    const date = String(completionDate || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;
}

async function downloadMomPdf(order, rows) {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 12;
    const usable = pageW - margin * 2;
    const headers = ['Name', 'Assignee', 'Completion date', 'Task status', 'Aging', 'Pending with'];
    const weights = [24, 18, 16, 14, 10, 18];
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    const colW = weights.map((weight) => (usable * weight) / weightTotal);
    let y = 16;

    const drawHeaderRow = () => {
        if (y + 8 > pageH - 12) {
            pdf.addPage();
            y = 16;
        }
        pdf.setFillColor(244, 247, 251);
        pdf.setDrawColor(226, 232, 240);
        pdf.rect(margin, y, usable, 8, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(100, 116, 139);
        let x = margin;
        headers.forEach((label, index) => {
            pdf.text(label.toUpperCase(), x + 2, y + 5.2);
            if (index > 0) pdf.line(x, y, x, y + 8);
            x += colW[index];
        });
        y += 8;
    };

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(15, 23, 42);
    pdf.text('MOM', margin, y);
    y += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(71, 85, 105);
    const titleBits = [order?.workOrderNo, order?.customer].map((part) => String(part || '').trim()).filter(Boolean);
    if (titleBits.length) {
        pdf.text(titleBits.join('  ·  '), margin, y);
        y += 6;
    }
    y += 2;
    drawHeaderRow();

    (Array.isArray(rows) ? rows : []).forEach((row) => {
        if (row?.kind === 'header') {
            const section = String(row.title || '').trim();
            if (!section) return;
            const lines = pdf.splitTextToSize(section, usable - 4);
            const rowH = Math.max(8, lines.length * 4 + 3);
            if (y + rowH > pageH - 12) {
                pdf.addPage();
                y = 16;
                drawHeaderRow();
            }
            pdf.setFillColor(248, 250, 252);
            pdf.setDrawColor(226, 232, 240);
            pdf.rect(margin, y, usable, rowH, 'FD');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(10);
            pdf.setTextColor(15, 23, 42);
            pdf.text(lines, margin + 2, y + 5.2);
            y += rowH;
            return;
        }
        const cells = [
            String(row?.taskName || '').trim(),
            String(row?.assigneeName || '').trim(),
            momPrintDate(row?.completionDate),
            momStatusLabel(row?.taskStatus),
            String(momAging(row?.completionDate)),
            String(row?.pendingWithName || '').trim(),
        ];
        if (!cells[0] && !cells[1] && !cells[2] && !cells[5]) return;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        const lines = cells.map((cell, index) => pdf.splitTextToSize(cell || ' ', Math.max(colW[index] - 4, 8)));
        const rowH = Math.max(8, Math.max(...lines.map((line) => line.length)) * 4 + 3);
        if (y + rowH > pageH - 12) {
            pdf.addPage();
            y = 16;
            drawHeaderRow();
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(9);
        }
        pdf.setDrawColor(226, 232, 240);
        pdf.rect(margin, y, usable, rowH);
        pdf.setTextColor(15, 23, 42);
        let x = margin;
        lines.forEach((line, index) => {
            if (index > 0) pdf.line(x, y, x, y + rowH);
            pdf.text(line, x + 2, y + 5.2);
            x += colW[index];
        });
        y += rowH;
    });

    const fileName = String(order?.workOrderNo || 'mom').replace(/[^\w.-]+/g, '-');
    pdf.save(`${fileName}-mom.pdf`);
}

export default function WorkOrderMomPanel({ order, onSaved }) {
    const { toast } = useToast();
    const dragFrom = useRef(null);
    const dropAtRef = useRef(null);
    const rowsRef = useRef([]);
    const [rows, setRows] = useState(() => rowsFromOrder(order));
    const [baseline, setBaseline] = useState(() => momSignature(rowsFromOrder(order)));
    rowsRef.current = rows;
    const [people, setPeople] = useState([]);
    const [portalPeople, setPortalPeople] = useState([]);
    const [rowRejectId, setRowRejectId] = useState('');
    const [rowReason, setRowReason] = useState('');
    const [dropAt, setDropAt] = useState(null);
    const [menu, setMenu] = useState(null);
    const [headerAsk, setHeaderAsk] = useState(null);
    const [busy, setBusy] = useState(false);
    const [printing, setPrinting] = useState(false);
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState('');

    useEffect(() => {
        const next = rowsFromOrder(order);
        rowsRef.current = next;
        setRows(next);
        setBaseline(momSignature(next));
    }, [order?._id, order?.momReady]);

    useEffect(() => {
        let ignore = false;
        axiosInstance.get('/Employee/task-manager/assignees', { skipToast: true })
            .then((response) => {
                if (ignore) return;
                const list = Array.isArray(response?.data?.employees) ? response.data.employees : [];
                setPeople(list.map((person) => ({
                    id: String(person.id || ''),
                    name: String(person.name || person.employeeId || '').trim(),
                })).filter((person) => person.id && person.name));
            })
            .catch(() => {
                if (!ignore) setPeople([]);
            });
        return () => {
            ignore = true;
        };
    }, []);

    useEffect(() => {
        let ignore = false;
        axiosInstance.get('/Employee/task-manager/assignees', { params: { web: '1' }, skipToast: true })
            .then((response) => {
                if (ignore) return;
                const list = Array.isArray(response?.data?.employees) ? response.data.employees : [];
                setPortalPeople(list.map((person) => ({
                    id: String(person.id || ''),
                    name: String(person.name || person.employeeId || '').trim(),
                })).filter((person) => person.id && person.name));
            })
            .catch(() => {
                if (!ignore) setPortalPeople([]);
            });
        return () => {
            ignore = true;
        };
    }, []);

    useEffect(() => {
        if (!menu) return undefined;
        const close = (event) => {
            const target = event.target;
            if (target?.closest?.('[data-mom-menu]') || target?.closest?.('[data-mom-plus]')) return;
            setMenu(null);
        };
        const dismiss = () => setMenu(null);
        const onKey = (event) => {
            if (event.key === 'Escape') setMenu(null);
        };
        window.addEventListener('mousedown', close);
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', dismiss);
        window.addEventListener('scroll', dismiss, true);
        return () => {
            window.removeEventListener('mousedown', close);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', dismiss);
            window.removeEventListener('scroll', dismiss, true);
        };
    }, [menu]);

    const adopt = (workOrder) => {
        if (!workOrder) return;
        onSaved?.(workOrder);
        const next = rowsFromOrder(workOrder);
        rowsRef.current = next;
        setRows(next);
        setBaseline(momSignature(next));
    };

    const commit = (next) => {
        rowsRef.current = next;
        setRows(next);
    };

    const save = async () => {
        setBusy(true);
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${order._id}`, {
                saveMom: true,
                mom: rowsRef.current,
            }, { skipToast: true });
            adopt(response.data?.workOrder);
            toast({
                title: 'MOM saved',
                description: 'Saved on this MOM. It stays off the workflow until you submit.',
            });
        } catch (error) {
            toast({
                title: 'Could not save MOM',
                description: error?.response?.data?.message || 'Try again.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };

    const patchRow = (id, patch) => {
        commit(rowsRef.current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    };

    const openMenu = (event, rowIndex) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const id = `row:${rowIndex}`;
        const width = 156;
        const height = 152;
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
        const below = rect.bottom + 4;
        const top = below + height > window.innerHeight ? Math.max(8, rect.top - height - 4) : below;
        setMenu((current) => (current?.id === id ? null : { id, rowIndex, top, left }));
    };

    const insertAt = (index, row) => {
        const next = rowsRef.current.slice();
        next.splice(index + 1, 0, row);
        commit(next);
        setMenu(null);
    };

    const addUnder = (index) => insertAt(index, blankRow(''));

    const cloneRow = (index) => {
        const source = rowsRef.current[index];
        if (!source) return;
        const copy = { ...source, id: rowKey(), taskStatus: '', rejectReason: '' };
        if (source.taskStatus === 'completed') {
            copy.pendingWithId = '';
            copy.pendingWithName = '';
        }
        insertAt(index, copy);
    };

    const removeRow = (index) => {
        const next = rowsRef.current.filter((_, itemIndex) => itemIndex !== index);
        if (!next.some((row) => row.kind !== 'header')) next.push(blankRow(''));
        commit(next.length ? next : [blankRow('')]);
        setMenu(null);
    };

    const confirmHeader = () => {
        const name = String(headerAsk?.name || '').trim();
        const index = headerAsk?.rowIndex;
        if (!name || index == null) return;
        insertAt(index, { id: rowKey(), kind: 'header', title: name });
        setHeaderAsk(null);
    };

    const moveRow = (from, to) => {
        if (from == null || to == null || from < 0 || from >= rowsRef.current.length) return;
        if (from === to || from + 1 === to) return;
        const next = rowsRef.current.slice();
        const [row] = next.splice(from, 1);
        const target = from < to ? to - 1 : to;
        next.splice(target, 0, row);
        commit(next);
    };

    const onDragStart = (event, rowIndex) => {
        dragFrom.current = rowIndex;
        dropAtRef.current = null;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(rowIndex));
    };

    const onDragOver = (event, rowIndex) => {
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        const next = event.clientY > rect.top + rect.height / 2 ? rowIndex + 1 : rowIndex;
        dropAtRef.current = next;
        setDropAt(next);
    };

    const onDrop = (event) => {
        event.preventDefault();
        if (dragFrom.current != null) moveRow(dragFrom.current, dropAtRef.current);
        dragFrom.current = null;
        dropAtRef.current = null;
        setDropAt(null);
    };

    const onDragEnd = () => {
        dragFrom.current = null;
        dropAtRef.current = null;
        setDropAt(null);
    };

    const submit = async () => {
        setBusy(true);
        try {
            const response = await axiosInstance.patch(
                `/WorkOrder/${order._id}`,
                { submitMom: true, mom: rowsRef.current },
                { skipToast: true },
            );
            adopt(response.data?.workOrder);
            setRejecting(false);
            setReason('');
            toast({
                title: response.data?.workOrder?.momStatus === 'approved' ? 'MOM approved' : 'MOM submitted',
                description: response.data?.emailMessage || 'The project manager has this MOM.',
            });
        } catch (error) {
            toast({
                title: 'Could not submit MOM',
                description: error?.response?.data?.message || 'Try again.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };

    const decide = async (decision) => {
        if (decision === 'reject' && !reason.trim()) {
            toast({ title: 'A reason is required', description: 'Write why this MOM is rejected.', variant: 'destructive' });
            return;
        }
        setBusy(true);
        try {
            const response = await axiosInstance.patch(
                `/WorkOrder/${order._id}`,
                {
                    decideMom: decision,
                    mom: rowsRef.current,
                    ...(decision === 'reject' ? { rejectReason: reason.trim() } : {}),
                },
                { skipToast: true },
            );
            adopt(response.data?.workOrder);
            setRejecting(false);
            setReason('');
            toast({
                title: decision === 'approve' ? 'MOM approved' : 'MOM rejected',
                description: decision === 'approve' ? 'You can still edit this MOM.' : 'Edit the MOM and submit it again.',
            });
        } catch (error) {
            toast({
                title: 'Could not update MOM',
                description: error?.response?.data?.message || 'Try again.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };

    const applySaved = (workOrder) => {
        adopt(workOrder);
    };

    const completeRow = async (id) => {
        setBusy(true);
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${order._id}`, {
                completeMomRow: id,
                mom: rowsRef.current,
            }, { skipToast: true });
            applySaved(response.data?.workOrder);
            setRowRejectId('');
            setRowReason('');
            toast({
                title: 'Completion sent',
                description: response.data?.emailMessage || 'The project manager has this task.',
            });
        } catch (error) {
            toast({
                title: 'Could not complete this task',
                description: error?.response?.data?.message || 'Try again.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };

    const decideRow = async (id, decision) => {
        if (decision === 'reject' && !rowReason.trim()) {
            toast({ title: 'A reason is required', description: 'Write why this task is rejected.', variant: 'destructive' });
            return;
        }
        setBusy(true);
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${order._id}`, {
                decideMomRow: decision,
                momRowId: id,
                mom: rowsRef.current,
                ...(decision === 'reject' ? { rejectReason: rowReason.trim() } : {}),
            }, { skipToast: true });
            applySaved(response.data?.workOrder);
            setRowRejectId('');
            setRowReason('');
            toast({
                title: decision === 'approve' ? 'Task completed' : 'Task rejected',
                description: decision === 'approve' ? 'Pending with is Completed.' : 'Edit the task and complete it again.',
            });
        } catch (error) {
            toast({
                title: 'Could not update this task',
                description: error?.response?.data?.message || 'Try again.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };

    const printPdf = async () => {
        if (printing) return;
        setPrinting(true);
        try {
            await downloadMomPdf(order, rowsRef.current);
        } finally {
            setPrinting(false);
        }
    };

    const status = String(order?.momStatus || '');
    const momSubmitted = momWasSubmitted(status);
    const dirty = momSignature(rows) !== baseline;
    const managerName = String(order?.projectManagerName || 'the project manager').trim();
    const canDecide = Boolean(order?.viewerCanApproveMom) && status === 'pending';
    const canCompleteRow = momSubmitted && (Boolean(order?.viewerIsProjectCoordinator) || Boolean(order?.viewerIsProjectManager));
    const canDecideRow = Boolean(order?.viewerCanApproveMom);

    return (
        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-[15px] font-semibold text-slate-800">MOM</h2>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={printPdf}
                        disabled={printing}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e5edf6] bg-white px-3 text-[13px] font-semibold text-[#2f6fed] hover:bg-[#f4f7fb] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
                    >
                        <Printer size={14} />
                        {printing ? 'Preparing…' : 'Print'}
                    </button>
                    <button
                        type="button"
                        onClick={() => addUnder(rows.length - 1)}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#2f6fed] px-3 text-sm font-semibold text-white hover:bg-[#245fe0] ${FOCUS}`}
                    >
                        <Plus size={14} />
                        Add
                    </button>
                </div>
            </div>
            <div className="max-w-full overflow-auto">
                <table className="w-full min-w-[1100px] table-fixed border-collapse text-left text-[12px] leading-snug text-slate-700">
                    <colgroup>
                        <col className="w-9" />
                        <col />
                        <col className="w-[16%]" />
                        <col className="w-[14%]" />
                        <col className="w-[12%]" />
                        <col className="w-[8%]" />
                        <col className="w-[16%]" />
                        <col className="w-[148px]" />
                    </colgroup>
                    <thead>
                        <tr className="bg-[#f4f7fb] text-[10px] uppercase tracking-wide text-slate-500">
                            <th className={head} aria-label="Drag row" />
                            <th className={head}>Name</th>
                            <th className={head}>Assignee</th>
                            <th className={head}>Completion date</th>
                            <th className={head}>Task status</th>
                            <th className={head}>Aging</th>
                            <th className={head}>Pending with</th>
                            <th className={head} aria-label="Row actions" />
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row, index) => {
                            const marker = dropAt === index
                                ? 'shadow-[inset_0_2px_0_0_#2f6fed]'
                                : dropAt === index + 1 && index === rows.length - 1
                                    ? 'shadow-[inset_0_-2px_0_0_#2f6fed]'
                                    : '';
                            const dragHandle = (
                                <div
                                    draggable
                                    aria-label="Drag row"
                                    title="Drag row"
                                    onDragStart={(event) => onDragStart(event, index)}
                                    onDragEnd={onDragEnd}
                                    className="mx-auto flex h-7 w-6 cursor-grab items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
                                >
                                    <GripVertical size={16} />
                                </div>
                            );
                            const plusButton = (
                                <button
                                    type="button"
                                    data-mom-plus=""
                                    aria-label="Row actions"
                                    aria-expanded={menu?.id === `row:${index}`}
                                    onClick={(event) => openMenu(event, index)}
                                    className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#2f6fed] bg-white text-[12px] font-bold leading-none text-[#2f6fed] hover:bg-[#e8f1ff]"
                                >
                                    +
                                </button>
                            );
                            if (row.kind === 'header') {
                                return (
                                    <tr
                                        key={row.id}
                                        className={`bg-[#f8fafc] ${marker}`}
                                        onDragOver={(event) => onDragOver(event, index)}
                                        onDrop={onDrop}
                                    >
                                        <td className={`${cell} px-0.5 text-center`}>{dragHandle}</td>
                                        <td colSpan={7} className={`${cell} px-2 py-2`}>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    value={row.title || ''}
                                                    onChange={(event) => {
                                                        const title = event.target.value;
                                                        setRows((current) => {
                                                            const next = current.map((item) => (
                                                                item.id === row.id ? { ...item, title } : item
                                                            ));
                                                            rowsRef.current = next;
                                                            return next;
                                                        });
                                                    }}
                                                    className="min-w-0 flex-1 bg-transparent text-[13px] font-semibold text-slate-800 outline-none"
                                                    aria-label="Header name"
                                                />
                                                {plusButton}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            }
                            const known = people.some((person) => person.id === row.assigneeId);
                            const pendingLocked = row.taskStatus === 'pending' || row.taskStatus === 'completed';
                            const due = momCompletionDue(row.completionDate);
                            const portalKnown = portalPeople.some((person) => person.id === row.pendingWithId);
                            return (
                                <Fragment key={row.id}>
                                <tr
                                    className={marker}
                                    onDragOver={(event) => onDragOver(event, index)}
                                    onDrop={onDrop}
                                >
                                    <td className={`${cell} px-0.5 text-center`}>{dragHandle}</td>
                                    <td className={cell}>
                                        <input
                                            value={row.taskName}
                                            aria-label="Name"
                                            onChange={(event) => {
                                                const taskName = event.target.value;
                                                setRows((current) => {
                                                    const next = current.map((item) => (
                                                        item.id === row.id ? { ...item, taskName } : item
                                                    ));
                                                    rowsRef.current = next;
                                                    return next;
                                                });
                                            }}
                                            className="w-full bg-transparent px-0.5 py-1 text-[12px] text-slate-800 outline-none"
                                        />
                                    </td>
                                    <td className={cell}>
                                        <select
                                            value={row.assigneeId}
                                            aria-label="Assignee"
                                            onChange={(event) => {
                                                const assigneeId = event.target.value;
                                                const person = people.find((item) => item.id === assigneeId);
                                                patchRow(row.id, {
                                                    assigneeId,
                                                    assigneeName: person?.name || '',
                                                });
                                            }}
                                            className="w-full cursor-pointer bg-transparent px-0.5 py-1 text-[12px] text-slate-800 outline-none"
                                        >
                                            <option value="">Select</option>
                                            {row.assigneeId && !known ? (
                                                <option value={row.assigneeId}>{row.assigneeName || 'Saved assignee'}</option>
                                            ) : null}
                                            {people.map((person) => (
                                                <option key={person.id} value={person.id}>{person.name}</option>
                                            ))}
                                        </select>
                                    </td>
                                    <td className={cell}>
                                        <DatePicker
                                            value={row.completionDate}
                                            onChange={(completionDate) => patchRow(row.id, { completionDate: completionDate || '' })}
                                            placeholder="dd/MM/yyyy"
                                            className="h-8 w-full justify-start rounded-none border-0 bg-transparent px-0.5 text-[12px] font-normal shadow-none hover:bg-transparent"
                                        />
                                    </td>
                                    <td className={cell}>
                                        <p className={`px-0.5 py-1 text-[12px] font-medium ${row.taskStatus === 'rejected' ? 'text-rose-700' : row.taskStatus === 'completed' ? 'text-emerald-700' : row.taskStatus === 'pending' ? 'text-amber-800' : 'text-slate-700'}`}>
                                            {momStatusLabel(row.taskStatus)}
                                        </p>
                                        {row.taskStatus === 'rejected' && row.rejectReason ? (
                                            <p className="px-0.5 text-[11px] leading-4 text-rose-700">{row.rejectReason}</p>
                                        ) : null}
                                    </td>
                                    <td className={cell}>
                                        <p className="px-0.5 py-1 text-right text-[12px] tabular-nums text-slate-800">{momAging(row.completionDate)}</p>
                                    </td>
                                    <td className={cell}>
                                        {pendingLocked ? (
                                            <p className="px-0.5 py-1 text-[12px] text-slate-800">{row.pendingWithName || '—'}</p>
                                        ) : (
                                            <select
                                                value={row.pendingWithId || ''}
                                                aria-label="Pending with"
                                                onChange={(event) => {
                                                    const pendingWithId = event.target.value;
                                                    const person = portalPeople.find((item) => item.id === pendingWithId);
                                                    patchRow(row.id, {
                                                        pendingWithId,
                                                        pendingWithName: person?.name || '',
                                                    });
                                                }}
                                                className="w-full cursor-pointer bg-transparent px-0.5 py-1 text-[12px] text-slate-800 outline-none"
                                            >
                                                <option value="">Select</option>
                                                {row.pendingWithId && !portalKnown ? (
                                                    <option value={row.pendingWithId}>{row.pendingWithName || 'Saved employee'}</option>
                                                ) : null}
                                                {portalPeople.map((person) => (
                                                    <option key={person.id} value={person.id}>{person.name}</option>
                                                ))}
                                            </select>
                                        )}
                                    </td>
                                    <td className={`${cell} text-center`}>
                                        <div className="flex items-center justify-center gap-1">
                                            {plusButton}
                                            {canCompleteRow ? (
                                                <button
                                                    type="button"
                                                    disabled={busy || !due || row.taskStatus === 'pending' || row.taskStatus === 'completed'}
                                                    title={row.taskStatus === 'completed' ? 'This task is completed' : row.taskStatus === 'pending' ? 'Waiting for the project manager' : due ? (order?.viewerIsProjectManager ? 'Mark this task completed' : 'Send this task to the project manager') : 'Available on the completion date'}
                                                    onClick={() => completeRow(row.id)}
                                                    className={`inline-flex h-6 items-center rounded border border-[#2f6fed] bg-white px-1.5 text-[11px] font-semibold text-[#2f6fed] hover:bg-[#e8f1ff] disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 ${FOCUS}`}
                                                >
                                                    Complete
                                                </button>
                                            ) : null}
                                        </div>
                                    </td>
                                </tr>
                                {row.taskStatus === 'pending' && canDecideRow ? (
                                    <tr className="bg-[#f8fafc]">
                                        <td colSpan={8} className={`${cell} px-3 py-2`}>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <p className="text-[12px] text-slate-600">Approve this task, or reject it with a reason.</p>
                                                {rowRejectId === row.id ? (
                                                    <input
                                                        value={rowReason}
                                                        onChange={(event) => setRowReason(event.target.value)}
                                                        placeholder="Reason for rejection"
                                                        className="h-8 min-w-[220px] flex-1 rounded-lg border border-[#e5edf6] px-2 text-[12px] outline-none"
                                                    />
                                                ) : null}
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    onClick={() => decideRow(row.id, 'approve')}
                                                    className={`inline-flex h-8 items-center rounded-lg bg-emerald-600 px-3 text-[12px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 ${FOCUS}`}
                                                >
                                                    Approve
                                                </button>
                                                {rowRejectId === row.id ? (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => decideRow(row.id, 'reject')}
                                                        className={`inline-flex h-8 items-center rounded-lg border border-rose-200 px-3 text-[12px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}
                                                    >
                                                        Confirm reject
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => {
                                                            setRowRejectId(row.id);
                                                            setRowReason('');
                                                        }}
                                                        className={`inline-flex h-8 items-center rounded-lg border border-rose-200 px-3 text-[12px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}
                                                    >
                                                        Reject
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ) : null}
                                </Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <div className="mt-4 flex flex-col gap-3 border-t border-[#e6eef6] pt-4">
                {status === 'pending' ? (
                    <p className="text-sm text-amber-800">Waiting for {managerName}. Approve it, or reject it with a description.</p>
                ) : null}
                {status === 'approved' ? (
                    <p className="text-sm text-emerald-700">
                        Approved{order?.momDecidedByName ? ` by ${order.momDecidedByName}` : ''}. You can still edit this MOM.
                    </p>
                ) : null}
                {status === 'rejected' ? (
                    <p className="text-sm text-rose-700">
                        Rejected{order?.momReason ? `: ${order.momReason}` : ''}. Edit the MOM and submit it again.
                    </p>
                ) : null}
                {status !== 'pending' && status !== 'approved' && status !== 'rejected' ? (
                    <p className="text-sm text-slate-500">
                        {order?.viewerIsProjectManager
                            ? 'Submit approves this MOM, because you are the project manager.'
                            : `Submit sends this MOM to ${managerName} for approval.`}
                    </p>
                ) : null}
                {canDecide && rejecting ? (
                    <textarea
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder="Reason for rejection"
                        className={`min-h-[80px] w-full rounded-lg border border-[#e5edf6] px-3 py-2 text-sm outline-none ${FOCUS}`}
                    />
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={submit}
                        className={`inline-flex h-10 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                    >
                        {busy ? 'Saving…' : status === 'approved' ? 'Submit again' : 'Submit'}
                    </button>
                    {dirty ? (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={save}
                            className={`inline-flex h-10 items-center rounded-xl border border-[#2f6fed] bg-white px-4 text-sm font-semibold text-[#2f6fed] hover:bg-[#e8f1ff] disabled:opacity-60 ${FOCUS}`}
                        >
                            {busy ? 'Saving…' : 'Save'}
                        </button>
                    ) : null}
                    {canDecide ? (
                        <>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => decide('approve')}
                                className={`inline-flex h-10 items-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 ${FOCUS}`}
                            >
                                Approve
                            </button>
                            {rejecting ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => decide('reject')}
                                    className={`inline-flex h-10 items-center rounded-xl border border-rose-200 px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}
                                >
                                    Confirm reject
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setRejecting(true)}
                                    className={`inline-flex h-10 items-center rounded-xl border border-rose-200 px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}
                                >
                                    Reject
                                </button>
                            )}
                        </>
                    ) : null}
                </div>
            </div>
            {menu && typeof document !== 'undefined' ? createPortal(
                <div
                    data-mom-menu=""
                    className="fixed z-[70] w-[156px] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-left text-[12px] text-slate-700 shadow-lg"
                    style={{ top: menu.top, left: menu.left }}
                >
                    <button type="button" onClick={() => addUnder(menu.rowIndex)} className="block w-full px-3 py-1.5 text-left hover:bg-[#f4f7fb]">Add row</button>
                    <button type="button" onClick={() => cloneRow(menu.rowIndex)} className="block w-full px-3 py-1.5 text-left hover:bg-[#f4f7fb]">Clone row</button>
                    <button
                        type="button"
                        onClick={() => {
                            setMenu(null);
                            setHeaderAsk({ rowIndex: menu.rowIndex, name: '' });
                        }}
                        className="block w-full px-3 py-1.5 text-left hover:bg-[#f4f7fb]"
                    >
                        Insert header
                    </button>
                    <button type="button" onClick={() => removeRow(menu.rowIndex)} className="block w-full px-3 py-1.5 text-left text-rose-600 hover:bg-rose-50">Delete</button>
                </div>,
                document.body,
            ) : null}
            {headerAsk ? (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            confirmHeader();
                        }}
                        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
                    >
                        <h3 className="text-base font-semibold text-slate-900">Header name</h3>
                        <input
                            autoFocus
                            value={headerAsk.name}
                            onChange={(event) => setHeaderAsk((current) => ({ ...current, name: event.target.value }))}
                            placeholder="Enter the header name"
                            className="mt-3 h-10 w-full rounded-xl border border-[#e5edf6] px-3 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-[#2f6fed]/30"
                        />
                        <div className="mt-4 flex justify-end gap-2">
                            <button type="button" onClick={() => setHeaderAsk(null)} className={`inline-flex h-9 items-center rounded-xl border border-[#e5edf6] px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS}`}>Cancel</button>
                            <button type="submit" disabled={!headerAsk.name.trim()} className={`inline-flex h-9 items-center rounded-xl bg-[#2f6fed] px-3 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}>OK</button>
                        </div>
                    </form>
                </div>
            ) : null}
        </section>
    );
}
