'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
    Bell,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    ClipboardList,
    FileText,
    FolderOpen,
    History,
    Home,
    Info,
    Link2,
    Paperclip,
    RefreshCw,
    UserRound,
    Wallet,
    Zap,
} from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { useRegisterErpBackHandler } from '@/contexts/ErpBackHandlerContext';
import { useListReturnBack } from '@/hooks/useListReturnBack';
import { isSystemSuperUser } from '@/utils/permissions';
import {
    getBrowserPathWithSearch,
    hrefsEquivalent,
    replaceNavigationUrl,
} from '@/utils/listReturnNavigation';
import { DatePicker } from '@/components/ui/date-picker';
import { dubaiDateKey, dubaiDayEnd, formatAed, formatWorkOrderDate } from './workOrderNumber';
import { workStatusLabel } from './workStatus';
import { QUOTATION_VIEWS, WORK_ORDER_TAB_SLUGS, workOrderDetailsHref, workOrderTabSlug } from './workOrderPaths';
import WorkOrderBudgetPanel from './WorkOrderBudgetPanel';
import WorkOrderQuotationModal from './WorkOrderQuotationModal';
import WorkOrderQuotationPanel from './WorkOrderQuotationPanel';
import WorkOrderMomPanel from './WorkOrderMomPanel';
import WorkOrderWorkflowPanel from './WorkOrderWorkflowPanel';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6fed]/40';
const PANEL = 'flex h-full min-w-0 flex-col rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5';

const LPO_MODES = [
    { id: 'required', label: 'Required' },
    { id: 'not_required', label: 'Not required' },
    { id: 'received', label: 'LPO received' },
];

function keepOrderFields(current, next) {
    if (!next) return current;
    if (!next.lpoAssigneeName && current?.lpoAssigneeName) next.lpoAssigneeName = current.lpoAssigneeName;
    if (!Array.isArray(next.pendingTasks) && Array.isArray(current?.pendingTasks)) {
        next.pendingTasks = current.pendingTasks;
    }
    return next;
}

function Skyline() {
    return (
        <svg aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-[120px] w-[min(560px,58%)]" viewBox="0 0 620 150" fill="none">
            <ellipse cx="470" cy="40" rx="180" ry="48" fill="#e7f2fc" />
            <g fill="#c9ddf4">
                <rect x="230" y="84" width="26" height="66" />
                <rect x="260" y="72" width="16" height="78" />
                <path d="M318 150V58h5.5l3.2-24 3.3 24H336V150h-18z" />
                <rect x="344" y="80" width="18" height="70" />
                <rect x="366" y="62" width="11" height="88" />
                <rect x="409" y="74" width="15" height="76" />
                <rect x="454" y="86" width="13" height="64" />
                <rect x="503" y="90" width="12" height="60" />
            </g>
        </svg>
    );
}

function FieldLabel({ children, required }) {
    return (
        <span className="mb-1.5 block text-[calc(12px*var(--erp-ui))] font-medium text-slate-500">
            {children}
            {required ? <span className="text-rose-500"> *</span> : null}
        </span>
    );
}

function formatBytes(bytes) {
    const size = Number(bytes) || 0;
    if (size <= 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

const LPO_PDF_MAX_BYTES = 5 * 1024 * 1024;

function lpoPdfError(file, label = 'Attachment') {
    if (!file) return '';
    const mime = String(file.type || '').toLowerCase();
    const pdfName = /\.pdf$/i.test(String(file.name || ''));
    const mimeOk = !mime || mime === 'application/pdf' || mime === 'application/x-pdf' || mime === 'application/octet-stream';
    if (!pdfName || !mimeOk) return `${label} must be a PDF.`;
    if (file.size > LPO_PDF_MAX_BYTES) return `${label} must be 5 MB or smaller.`;
    return '';
}

function readFile(file, { pdfOnly = false, label = 'Attachment' } = {}) {
    return new Promise((resolve, reject) => {
        if (!file) {
            resolve(null);
            return;
        }
        if (pdfOnly) {
            const message = lpoPdfError(file, label);
            if (message) {
                reject(new Error(message));
                return;
            }
        } else if (file.size > 4 * 1024 * 1024) {
            reject(new Error('Attachment must be 4 MB or smaller'));
            return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve({
            name: file.name,
            mime: pdfOnly ? 'application/pdf' : (file.type || 'application/octet-stream'),
            data: String(reader.result || ''),
        });
        reader.onerror = () => reject(new Error('Could not read the attachment'));
        reader.readAsDataURL(file);
    });
}

function downloadAttachment(name, mime, data) {
    if (!data) return;
    const link = document.createElement('a');
    link.href = `data:${mime || 'application/octet-stream'};base64,${data}`;
    link.download = name || 'attachment';
    link.click();
}

function AttachmentLink({ name, mime, data }) {
    if (!name) return '—';
    return (
        <button
            type="button"
            disabled={!data}
            onClick={() => downloadAttachment(name, mime, data)}
            className={`inline-flex max-w-full items-center gap-1 text-left text-[#2f6fed] hover:underline disabled:cursor-default disabled:text-slate-700 disabled:no-underline ${FOCUS}`}
        >
            <Paperclip size={14} className="shrink-0" />
            <span className="truncate">{name}</span>
        </button>
    );
}

function NotRequiredFields({ workOrderNo, note, onNote, noteId, fileId, fileKey, onFile, onInvalid, existingName, existingMime, existingData }) {
    return (
        <div className="grid grid-cols-1 gap-3">
            <InfoItem label="WO no" value={workOrderNo || '—'} />
            <label htmlFor={noteId} className="block">
                <FieldLabel required>Reason</FieldLabel>
                <textarea
                    id={noteId}
                    value={note}
                    onChange={(event) => onNote(event.target.value)}
                    rows={3}
                    className={`w-full resize-y rounded-xl border border-[#e5edf6] bg-white px-3 py-2 text-sm outline-none ${FOCUS}`}
                />
            </label>
            <label htmlFor={fileId} className="block">
                <FieldLabel required>Supporting document</FieldLabel>
                <input
                    id={fileId}
                    key={fileKey}
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(event) => {
                        const file = event.target.files?.[0] || null;
                        const message = lpoPdfError(file, 'Supporting document');
                        if (message) {
                            event.target.value = '';
                            onFile(null);
                            onInvalid?.(message);
                            return;
                        }
                        onInvalid?.('');
                        onFile(file);
                    }}
                    className={`block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-700 ${FOCUS}`}
                />
                <span className="mt-1 block text-[calc(12px*var(--erp-ui))] text-slate-500">PDF only, maximum 5 MB</span>
            </label>
            {existingName ? <AttachmentLink name={existingName} mime={existingMime} data={existingData} /> : null}
        </div>
    );
}

function LpoDraftActions({ saving, onDraft, onSubmit, direct = false }) {
    const confirm = direct ? 'OK' : 'Submit';
    return (
        <div className="mt-3 flex flex-wrap gap-2">
            <button
                type="button"
                disabled={saving}
                onClick={onDraft}
                className={`inline-flex h-11 items-center rounded-xl border border-[#e5edf6] bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 ${FOCUS}`}
            >
                {saving ? 'Saving…' : 'Save as Draft'}
            </button>
            <button
                type="button"
                disabled={saving}
                onClick={onSubmit}
                className={`inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
            >
                {saving ? 'Saving…' : confirm}
            </button>
        </div>
    );
}

function NotRequiredSummary({ workOrderNo, reason, name, mime, data }) {
    return (
        <dl className="mt-4 space-y-4">
            <InfoItem label="WO no" value={workOrderNo || '—'} />
            <InfoItem label="Reason" value={reason || '—'} />
            <InfoItem label="Supporting document" value={<AttachmentLink name={name} mime={mime} data={data} />} />
        </dl>
    );
}

function briefChange(value) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return text.length > 90 ? `${text.slice(0, 87)}…` : text;
}

function lpoRows(order) {
    return Array.isArray(order?.lpos) ? order.lpos : [];
}

function historyTime(value) {
    const text = String(value || '').trim();
    if (!text) return 0;
    const time = Date.parse(text.length === 10 ? `${text}T00:00:00` : text);
    return Number.isFinite(time) ? time : 0;
}

function historyActivity(action, name, date, id) {
    const when = formatWorkOrderDate(date);
    const shownDate = when === '—' ? '' : when;
    const who = String(name || '').trim();
    let text = action;
    if (who) text += ` by ${who}`;
    if (shownDate) text += ` on ${shownDate}`;
    return { id, text: `${text}.`, at: historyTime(date) };
}

function historyEvents(order) {
    const events = [];
    events.push(historyActivity(
        'Work order created',
        order?.createdByName,
        order?.createdOn || order?.createdAt,
        'created',
    ));
    if (order?.confirmationDate) {
        events.push(historyActivity('Sales kick off confirmed', order?.salespersonName, order.confirmationDate, 'sales'));
    }
    if (order?.lpoAlert?.sentAt || order?.lpoAlert?.message) {
        events.push(historyActivity(
            order.lpoAlert.message || 'LPO follow-up sent',
            order.lpoAlert.sentByName,
            order.lpoAlert.sentAt,
            'lpo-alert',
        ));
    }
    lpoRows(order).forEach((row, index) => {
        events.push(historyActivity(
            `LPO ${row.lpoNo || 'received'} saved`,
            '',
            row.lpoDate,
            `lpo-${row.lpoNo || index}`,
        ));
    });
    if (order?.lpoApproval?.requestedAt) {
        events.push(historyActivity('LPO sent for approval', order.lpoApproval.requestedByName, order.lpoApproval.requestedAt, 'lpo-approval'));
    }
    if (order?.actualBoq?.requestedAt) {
        events.push(historyActivity(
            order.actualBoq.status === 'draft' ? 'Actual BOQ saved as draft' : 'Actual BOQ submitted',
            order.actualBoq.requestedByName,
            order.actualBoq.requestedAt,
            'boq-request',
        ));
    }
    if (order?.actualBoq?.decidedAt) {
        const decision = order.actualBoq.status === 'rejected' ? 'Actual BOQ rejected' : 'Actual BOQ approved';
        events.push(historyActivity(decision, order.actualBoq.decidedByName, order.actualBoq.decidedAt, 'boq-decision'));
    }
    for (const [index, update] of (order?.actualBoq?.updates || []).entries()) {
        if (update?.requestedAt) {
            events.push(historyActivity(
                `${update.title || 'Actual BOQ update'} submitted`,
                update.requestedByName,
                update.requestedAt,
                `boq-update-${index}`,
            ));
        }
        if (update?.decidedAt) {
            events.push(historyActivity(
                update.status === 'rejected' ? `${update.title || 'Actual BOQ update'} rejected` : `${update.title || 'Actual BOQ update'} approved`,
                update.decidedByName,
                update.decidedAt,
                `boq-update-decision-${index}`,
            ));
        }
    }
    const material = order?.materialRequest;
    if (material?.requestedAt || material?.createdAt) {
        events.push(historyActivity('Material request created', material.requestedByName, material.requestedAt || material.createdAt, 'mr'));
    }
    if (material?.decidedAt) {
        events.push(historyActivity(
            material.status === 'rejected' ? 'Material request rejected' : 'Material request approved',
            material.decidedByName,
            material.decidedAt,
            'mr-decision',
        ));
    }
    for (const [index, batch] of (material?.batches || []).entries()) {
        if (batch?.requestedAt) {
            events.push(historyActivity(`${batch.title || `MR ${index + 1}`} submitted`, batch.requestedByName, batch.requestedAt, `mr-batch-${index}`));
        }
        if (batch?.decidedAt) {
            events.push(historyActivity(
                batch.status === 'rejected' ? `${batch.title || `MR ${index + 1}`} rejected` : `${batch.title || `MR ${index + 1}`} approved`,
                batch.decidedByName,
                batch.decidedAt,
                `mr-batch-decision-${index}`,
            ));
        }
    }
    for (const [index, row] of (Array.isArray(order?.budgets) ? order.budgets : []).entries()) {
        const action = row.action === 'rebudget' ? 'Budget re-budgeted' : row.action === 'resync' ? 'Budget re-synced from Zoho' : 'Budget converted';
        events.push(historyActivity(action, row.savedByName, row.savedAt, `budget-${index}`));
    }
    for (const [index, row] of (Array.isArray(order?.invoices) ? order.invoices : []).entries()) {
        events.push(historyActivity(`Invoice ${row.invoiceNo || 'added'} saved`, '', row.invoiceDate, `invoice-${row.invoiceNo || index}`));
    }
    for (const [index, document] of workOrderDocuments(order).entries()) {
        events.push(historyActivity(
            `${document.kind || 'Document'} ${document.name || 'file'} replaced`,
            document.replacedByName,
            document.replacedAt,
            `document-${index}`,
        ));
    }
    if (order?.status === 'Completed') {
        events.push(historyActivity('Work order completed', '', order.updatedAt, 'completed'));
    }
    return events
        .filter((event) => event.text && event.text !== 'Work order created.')
        .sort((left, right) => (left.at || Number.MAX_SAFE_INTEGER) - (right.at || Number.MAX_SAFE_INTEGER));
}

function lpoStatusLabel(mode) {
    if (mode === 'received') return 'Received';
    if (mode === 'not_required') return 'Not required';
    if (mode === 'required') return 'Required';
    return '—';
}

function lpoOverviewCopy(order, coordinatorName, mode = order?.lpoMode || 'required') {
    const status = lpoStatusLabel(mode);
    const salesperson = order?.salespersonName || 'the salesperson';
    const coordinator = coordinatorName || order?.lpoAssigneeName || (order?.lpoFollowUp === 'accounts' ? 'Accounts' : 'the project coordinator');
    const note = mode === 'not_required' && (order?.lpoMode || 'required') === 'not_required'
        ? String(order?.supportingNote || '').trim()
        : '';
    if (mode === 'received') {
        return { status, description: 'LPO is received.' };
    }
    if (mode === 'not_required') {
        return {
            status,
            description: note || `LPO is not required. Anyone with permission can add the reason and document. ${salesperson} approves it next, then the project manager.`,
        };
    }
    return {
        status,
        description: `LPO is required. Anyone with permission can upload the LPO. ${coordinator} approves it next, then the project manager.`,
    };
}

function workOrderDocuments(order) {
    const rows = Array.isArray(order?.oldDocuments) ? order.oldDocuments : [];
    return [...rows].sort((left, right) => String(right.replacedAt || '').localeCompare(String(left.replacedAt || '')));
}

function materialMoney(value) {
    const amount = Number(value);
    const safe = Number.isFinite(amount) ? amount : 0;
    return safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function materialLineAmount(row) {
    const qty = Number(row?.quantity);
    const price = Number(row?.unitPrice);
    if (Number.isFinite(qty) && Number.isFinite(price)) {
        return Math.round(qty * price * 100) / 100;
    }
    const stored = Number(row?.total);
    return Number.isFinite(stored) ? stored : null;
}

function materialLineName(row) {
    const written = String(row?.description || '').trim();
    if (written) return written;
    const parts = [row?.item, row?.brand, row?.modelNo].map((part) => String(part || '').trim()).filter(Boolean);
    return parts.join(' ') || 'Material';
}

function approvedMaterialLines(order) {
    const batches = Array.isArray(order?.materialRequest?.batches) ? order.materialRequest.batches : [];
    const rows = [];
    batches.forEach((batch) => {
        if (batch?.status !== 'approved') return;
        (Array.isArray(batch.rows) ? batch.rows : []).forEach((row) => {
            if (row?.kind === 'header') return;
            rows.push(row);
        });
    });
    if (!rows.length && !batches.length && order?.materialRequest?.built && order?.materialRequest?.status === 'approved') {
        (Array.isArray(order.materialRequest.tables) ? order.materialRequest.tables : []).forEach((table) => {
            (Array.isArray(table?.rows) ? table.rows : []).forEach((row) => {
                if (row?.kind === 'header') return;
                rows.push(row);
            });
        });
    }
    return rows;
}

function materialSheetDate(value) {
    const key = String(value || '').trim().slice(0, 10);
    const iso = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return key;
}

function deliveredMaterialLines(order) {
    const source = Array.isArray(order?.deliveredMaterials) ? order.deliveredMaterials : [];
    return source.filter((row) => row && row.kind !== 'header').map((row) => {
        const quantity = row.quantity ?? row.qty ?? '';
        const unitPrice = row.unitPrice ?? row.unit ?? '';
        return {
            date: materialSheetDate(row.doDate || row.date || ''),
            billNo: String(row.billNo || row.billNumber || '').trim(),
            quantity,
            unitPrice,
            amount: materialLineAmount({ quantity, unitPrice, total: row.total }),
        };
    });
}

function MaterialSheet({ title, icon, columns, rows, empty }) {
    const subTotal = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    return (
        <section className="min-w-0 rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                {icon} {title}
            </h2>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[520px] border-collapse text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                            {columns.map((column) => (
                                <th
                                    key={column.key}
                                    className={`border-b border-slate-200 px-3 py-3 ${column.align === 'right' ? 'text-right' : 'text-left'} ${column.className || ''}`}
                                >
                                    {column.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.length ? rows.map((row) => (
                            <tr key={row.key} className="border-b border-slate-100 align-middle">
                                {columns.map((column) => (
                                    <td
                                        key={column.key}
                                        className={`px-3 py-3 ${column.align === 'right' ? 'text-right tabular-nums' : ''} ${column.key === 'description' ? 'text-slate-800' : 'text-slate-700'}`}
                                    >
                                        {row.cells[column.key]}
                                    </td>
                                ))}
                            </tr>
                        )) : (
                            <tr>
                                <td colSpan={columns.length} className="px-3 py-6 text-center text-sm text-slate-500">{empty}</td>
                            </tr>
                        )}
                    </tbody>
                    <tfoot>
                        <tr className="bg-slate-50">
                            <td colSpan={columns.length - 1} className="border-t border-slate-200 px-3 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Sub total
                            </td>
                            <td className="border-t border-slate-200 px-3 py-3 text-right text-base font-bold tabular-nums text-slate-900">
                                {materialMoney(subTotal)}
                            </td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </section>
    );
}

const ACTUAL_BOQ_COLUMNS = [
    { key: 'si', label: 'SI', className: 'w-12' },
    { key: 'description', label: 'Description' },
    { key: 'qty', label: 'QTY', align: 'right' },
    { key: 'unit', label: 'Unit', align: 'right' },
    { key: 'total', label: 'Total', align: 'right' },
];

const DELIVERED_COLUMNS = [
    { key: 'date', label: 'DO date' },
    { key: 'bill', label: 'Bill no' },
    { key: 'qty', label: 'QTY', align: 'right' },
    { key: 'unit', label: 'Unit', align: 'right' },
    { key: 'total', label: 'Total', align: 'right' },
];

function ActualMaterialBoqSections({ order }) {
    const boqRows = approvedMaterialLines(order).map((row, index) => {
        const amount = materialLineAmount(row);
        return {
            key: `${row.sourceKey || row.description || 'material'}-${index}`,
            amount,
            cells: {
                si: index + 1,
                description: materialLineName(row),
                qty: row.quantity ?? '',
                unit: materialMoney(row.unitPrice),
                total: amount == null ? '' : materialMoney(amount),
            },
        };
    });
    const deliveredRows = deliveredMaterialLines(order).map((row, index) => ({
        key: `${row.billNo || row.date || 'delivery'}-${index}`,
        amount: row.amount,
        cells: {
            date: row.date || '—',
            bill: row.billNo || '—',
            qty: row.quantity ?? '',
            unit: row.unitPrice === '' || row.unitPrice == null ? '' : materialMoney(row.unitPrice),
            total: row.amount == null ? '' : materialMoney(row.amount),
        },
    }));
    return (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <MaterialSheet
                title="Actual material BOQ"
                icon={<FileText size={16} className="text-[#2f6fed]" />}
                columns={ACTUAL_BOQ_COLUMNS}
                rows={boqRows}
                empty="No approved materials yet."
            />
            <MaterialSheet
                title="Delivered material"
                icon={<ClipboardList size={16} className="text-[#2f6fed]" />}
                columns={DELIVERED_COLUMNS}
                rows={deliveredRows}
                empty="No delivered material yet."
            />
        </div>
    );
}

function approvedMaterialRequest(order) {
    const batches = Array.isArray(order?.materialRequest?.batches) ? order.materialRequest.batches : [];
    if (batches.some((batch) => batch?.status === 'approved')) return true;
    return !batches.length && Boolean(order?.materialRequest?.built) && order?.materialRequest?.status === 'approved';
}

function MaterialBudgetProcessing() {
    const fields = [
        ['Order value', 'On processing'],
        ['Material value', 'On processing'],
        ['Other cost', 'On processing'],
        ['Total cost', 'On processing'],
        ['Profit', 'On processing'],
        ['GP', 'On processing'],
        ['Net profit', 'On processing'],
    ];
    return (
        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">Material budget</h2>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[calc(11px*var(--erp-ui))] font-semibold text-amber-700">On processing</span>
            </div>
            <p className="mt-2 text-sm text-slate-500">
                Management approval is on processing. The email, project task, and bell notification will be added with it.
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {fields.map(([label, value]) => (
                    <div key={label}>
                        <dt className="text-[calc(11px*var(--erp-ui))] uppercase tracking-wide text-slate-400">{label}</dt>
                        <dd className="mt-1 font-semibold text-slate-800">{value}</dd>
                    </div>
                ))}
            </dl>
            <p className="mt-3 text-xs text-slate-500">GP is profit × 100 / order value.</p>
            <button type="button" disabled className="mt-4 inline-flex h-11 cursor-not-allowed items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white opacity-60">
                Submit for approval
            </button>
        </section>
    );
}

export default function WorkOrderDetails({ id, tabSlug = '', viewSlug = '' }) {
    const { toast } = useToast();
    const router = useRouter();
    const pathname = usePathname();
    const resolvedSlug = tabSlug === 'check-list' ? 'mom' : tabSlug === 'activity' ? 'workflow' : tabSlug === 'boq' ? 'bills' : tabSlug;
    const tab = WORK_ORDER_TAB_SLUGS[resolvedSlug] || 'Overview';
    const quotationView = QUOTATION_VIEWS.includes(viewSlug) ? viewSlug : 'proposed';
    const leaveDetails = useCallback(() => router.push('/production/work-order'), [router]);
    const handleBack = useListReturnBack(leaveDetails);
    useRegisterErpBackHandler(handleBack);
    const selectTab = useCallback((label, view = '') => {
        const slug = workOrderTabSlug(label);
        const nextView = slug === 'quotation' ? (view || 'proposed') : '';
        const href = workOrderDetailsHref(id, slug, nextView);
        const fromHref = getBrowserPathWithSearch() || pathname;
        if (hrefsEquivalent(fromHref, href)) return;
        router.push(href, { scroll: false });
    }, [id, pathname, router]);
    const [order, setOrder] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [lpoNo, setLpoNo] = useState('');
    const [lpoDate, setLpoDate] = useState('');
    const [lpoValue, setLpoValue] = useState('');
    const [invoiceNo, setInvoiceNo] = useState('');
    const [invoiceDate, setInvoiceDate] = useState('');
    const [invoiceAmount, setInvoiceAmount] = useState('');
    const [lpoFile, setLpoFile] = useState(null);
    const [noticeFile, setNoticeFile] = useState(null);
    const [followMode, setFollowMode] = useState('required');
    const [supportingNote, setSupportingNote] = useState('');
    const [supportFile, setSupportFile] = useState(null);
    const [fileKey, setFileKey] = useState(0);
    const [formError, setFormError] = useState('');
    const [quoteOpen, setQuoteOpen] = useState(false);
    const [quoteSync, setQuoteSync] = useState(null);
    const [updatingQuote, setUpdatingQuote] = useState(false);
    const [budgetSaving, setBudgetSaving] = useState('');
    const [openingReceived, setOpeningReceived] = useState(false);
    const [choice, setChoice] = useState('required');
    const [bellOpen, setBellOpen] = useState(false);
    const bellRef = useRef(null);
    const [rejectReason, setRejectReason] = useState('');
    const [editingLpo, setEditingLpo] = useState(false);
    const [uploadingLpo, setUploadingLpo] = useState(false);
    const [scrollToReceived, setScrollToReceived] = useState(false);
    const openedOnLpo = useRef(tab === 'LPO');
    const openedLpoApproval = useRef('');
    const canResyncBudget = isSystemSuperUser();

    useEffect(() => {
        if (!id) return;
        const slug = WORK_ORDER_TAB_SLUGS[resolvedSlug] ? resolvedSlug : 'overview';
        const canonical = workOrderDetailsHref(id, slug, slug === 'quotation' ? viewSlug : '');
        if (hrefsEquivalent(pathname, canonical)) return;
        replaceNavigationUrl(canonical);
        router.replace(canonical, { scroll: false });
    }, [id, pathname, router, resolvedSlug, viewSlug]);

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const response = await axiosInstance.get(`/WorkOrder/${id}`);
            const next = response.data?.workOrder || null;
            setOrder(next);
            const approval = next?.lpoApproval;
            const draftMode = ['draft', 'pending', 'rejected'].includes(approval?.status) ? approval.mode : '';
            setChoice(draftMode || next?.lpoMode || 'required');
            const accountsAddsLpo = next?.lpoFollowUp === 'accounts'
                && next?.viewerCanCompleteLpo
                && (next?.lpoMode || 'required') === 'required'
                && !(Array.isArray(next?.lpos) && next.lpos.length);
            setFollowMode(accountsAddsLpo ? 'received' : (draftMode || next?.lpoMode || 'required'));
            setSupportingNote(approval?.note || next?.supportingNote || '');
            setLpoNo(approval?.lpoNo || '');
            setLpoDate(approval?.lpoDate || '');
            setLpoValue(approval?.lpoValue ? String(approval.lpoValue) : '');
        } catch (err) {
            setError(err?.response?.data?.message || 'Could not load this work order');
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        if (!bellOpen) return undefined;
        const close = (event) => {
            if (!bellRef.current?.contains(event.target)) setBellOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [bellOpen]);

    const loadQuoteSync = useCallback(async () => {
        if (!id) return;
        try {
            const response = await axiosInstance.get(`/WorkOrder/${id}/quotation-changes`, { skipToast: true, timeout: 30000 });
            setQuoteSync(response.data || null);
        } catch {
            setQuoteSync(null);
        }
    }, [id]);

    useEffect(() => {
        if (!order?.quotationRef) {
            setQuoteSync(null);
            return;
        }
        loadQuoteSync();
    }, [order?.quotationRef, loadQuoteSync]);

    const saveBudget = async (action) => {
        setBudgetSaving(action);
        try {
            const response = await axiosInstance.post(`/WorkOrder/${id}/budget`, { action }, { skipToast: true, timeout: 30000 });
            if (response.data?.workOrder) setOrder((current) => keepOrderFields(current, response.data.workOrder));
            selectTab('Budget');
            toast({
                title: action === 'convert' ? 'Converted to budget' : action === 'rebudget' ? 'Re budget saved' : 'Budget resynced',
                description: action === 'resync'
                    ? 'The latest budget quotation was updated.'
                    : 'The latest quotation was added to the budget list.',
            });
        } catch (err) {
            toast({
                title: 'Could not update the budget',
                description: err?.response?.data?.message || 'Could not save this budget quotation.',
                variant: 'destructive',
            });
        } finally {
            setBudgetSaving('');
        }
    };

    const updateQuotation = async () => {
        setUpdatingQuote(true);
        try {
            const response = await axiosInstance.post(`/WorkOrder/${id}/quotation-changes`, {}, { skipToast: true, timeout: 30000 });
            if (response.data?.workOrder) setOrder((current) => keepOrderFields(current, response.data.workOrder));
            setQuoteSync({ canUpdate: true, changed: false, changes: [] });
            toast({
                title: 'Quotation updated',
                description: response.data?.lpoAdjusted
                    ? 'Zoho changes were saved. The LPO value now matches the quotation total.'
                    : 'Zoho changes were saved on this work order.',
            });
        } catch (err) {
            toast({
                title: 'Could not update',
                description: err?.response?.data?.message || 'Could not update this quotation from Zoho.',
                variant: 'destructive',
            });
        } finally {
            setUpdatingQuote(false);
        }
    };

    useEffect(() => {
        if (!openedOnLpo.current || !order) return undefined;
        openedOnLpo.current = false;
        const timer = window.setTimeout(() => {
            document.getElementById('lpo-details')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
        return () => window.clearTimeout(timer);
    }, [order]);

    useEffect(() => {
        if ((order?.lpoMode || 'required') === 'required') return;
        setOpeningReceived(false);
    }, [order?.lpoMode]);

    useEffect(() => {
        if (!scrollToReceived || tab !== 'LPO') return undefined;
        const timer = window.setTimeout(() => {
            const target = document.getElementById('lpo-received') || document.getElementById('lpo-details');
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            setScrollToReceived(false);
        }, 60);
        return () => window.clearTimeout(timer);
    }, [scrollToReceived, tab, openingReceived, followMode]);

    useEffect(() => {
        const total = Number(order?.value) || 0;
        if (total > 0) setLpoValue((current) => current || total.toFixed(2));
    }, [order]);

    const patch = async (body) => {
        setSaving(true);
        setFormError('');
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${id}`, body);
            const next = response.data?.workOrder || null;
            setOrder((current) => keepOrderFields(current, next));
            return response.data;
        } catch (err) {
            const message = err?.response?.data?.message || 'Could not update the work order';
            setFormError(message);
            toast({ title: 'Could not update', description: message, variant: 'destructive' });
            return null;
        } finally {
            setSaving(false);
        }
    };

    const startLpoEdit = (nextMode = order?.lpoMode || 'required') => {
        const approval = order?.lpoApproval?.status === 'pending' ? order.lpoApproval : null;
        const row = lpoRows(order)[0];
        const receivedFromApproval = approval?.mode === 'received' ? approval : null;
        setFormError('');
        setChoice(nextMode);
        setFollowMode(nextMode);
        if (nextMode === 'received') {
            const value = receivedFromApproval?.lpoValue || row?.lpoValue;
            setLpoNo(receivedFromApproval?.lpoNo || row?.lpoNo || '');
            setLpoDate(receivedFromApproval?.lpoDate || row?.lpoDate || '');
            setLpoValue(value ? String(value) : '');
        }
        if (nextMode === 'not_required') {
            setSupportingNote(String(approval?.note || order?.supportingNote || '').trim());
        }
        setEditingLpo(true);
    };

    useEffect(() => {
        if (!order?.viewerIsProjectManager || order?.lpoFollowUp) return;
        if (order?.lpoApproval?.status !== 'pending') return;
        const key = `${order._id || id}:${order.lpoApproval.requestedAt || order.lpoApproval.mode || 'pending'}`;
        if (openedLpoApproval.current === key) return;
        openedLpoApproval.current = key;
        startLpoEdit(order.lpoApproval.mode || order.lpoMode || 'received');
    }, [order?._id, order?.viewerIsProjectManager, order?.lpoFollowUp, order?.lpoApproval?.status, order?.lpoApproval?.requestedAt, order?.lpoApproval?.mode, order?.lpoMode, id]);

    const openUploadLpo = () => {
        if (!order) return;
        const savedMode = order.lpoMode || 'required';
        const fromNotRequired = savedMode === 'not_required';
        if (!fromNotRequired && (savedMode !== 'required' || lpoRows(order).length > 0)) return;
        setFormError('');
        if (!fromNotRequired && order.lpoLocked && !order.viewerIsProjectManager) return;
        if (order.lpoApproval?.status === 'pending') return;
        setChoice('received');
        setFollowMode('received');
        setEditingLpo(false);
        setUploadingLpo(fromNotRequired);
        setOpeningReceived(true);
        setScrollToReceived(true);
        selectTab('LPO');
    };

    const addLpo = async () => {
        const amount = Number(lpoValue);
        const total = Number(order?.value) || 0;
        if (!lpoNo.trim() || !lpoDate || !(amount > 0) || !lpoFile) {
            setFormError('LPO number, date, value and attachment are required.');
            return;
        }
        if (lpoDate > dubaiDateKey()) {
            setFormError('LPO date cannot be after today.');
            return;
        }
        if (total > 0 && Math.abs(amount - total) > 0.009) {
            setFormError('LPO value must match the quotation total.');
            return;
        }
        let attachment = null;
        try {
            attachment = await readFile(lpoFile, { pdfOnly: true });
        } catch (err) {
            setFormError(err.message);
            return;
        }
        const saved = await patch({
            lpoMode: 'received',
            lpo: {
                lpoNo: lpoNo.trim(),
                lpoDate,
                lpoValue: Number(lpoValue),
                attachment,
            },
        });
        if (saved) {
            setLpoNo('');
            setLpoDate('');
            setLpoValue('');
            setLpoFile(null);
            setOpeningReceived(false);
            setFileKey((key) => key + 1);
            toast({ title: 'LPO received', description: lpoNo.trim() });
        }
    };

    const createInvoice = async () => {
        const amount = Number(invoiceAmount);
        const orderValue = Number(order?.value) || 0;
        const already = (Array.isArray(order?.invoices) ? order.invoices : [])
            .reduce((sum, row) => sum + (Number(row.value) || 0), 0);
        if (!invoiceDate || !invoiceNo.trim() || !(amount > 0)) {
            setFormError('Invoice date, invoice number and value are required.');
            return;
        }
        if (orderValue > 0 && already + amount - orderValue > 0.009) {
            setFormError('Invoice total cannot exceed the work order value.');
            return;
        }
        const saved = await patch({
            invoice: {
                invoiceNo: invoiceNo.trim(),
                invoiceDate,
                value: amount,
            },
        });
        if (saved) {
            setInvoiceNo('');
            setInvoiceDate('');
            setInvoiceAmount('');
            toast({ title: 'Invoice created', description: invoiceNo.trim() });
        }
    };

    const lpoBody = async (mode, { draft = false } = {}) => {
        const body = { lpoMode: mode };
        if (mode === 'not_required') {
            if (!draft && !supportingNote.trim()) {
                setFormError('Reason is required.');
                return null;
            }
            const file = noticeFile || supportFile;
            if (!draft && !file && !order?.lpoApproval?.attachmentData && !order?.lpoApproval?.attachmentName && !order?.supportingDocument?.name) {
                setFormError('Supporting document is required.');
                return null;
            }
            body.supportingNote = supportingNote.trim();
            if (file) {
                try {
                    body.attachment = await readFile(file, { pdfOnly: true, label: 'Supporting document' });
                } catch (err) {
                    setFormError(err.message);
                    return null;
                }
            }
            return body;
        }
        if (mode !== 'received') return body;
        const amount = Number(lpoValue);
        const total = Number(order?.value) || 0;
        const savedRow = (Array.isArray(order?.lpos) ? order.lpos : [])[0];
        const savedAttachment = Boolean(
            order?.lpoApproval?.attachmentData
            || order?.lpoApproval?.attachmentName
            || savedRow?.attachmentData
            || savedRow?.attachmentName
        );
        if (!draft && (!lpoNo.trim() || !lpoDate || !(amount > 0) || (!lpoFile && !savedAttachment))) {
            setFormError('LPO number, date, value and attachment are required.');
            return null;
        }
        if (lpoDate && lpoDate > dubaiDateKey()) {
            setFormError('LPO date cannot be after today.');
            return null;
        }
        if (total > 0 && amount > 0 && Math.abs(amount - total) > 0.009) {
            setFormError('LPO value must match the quotation total.');
            return null;
        }
        body.lpo = {
            lpoNo: lpoNo.trim(),
            lpoDate,
            lpoValue: amount || '',
        };
        if (lpoFile) {
            try {
                body.lpo.attachment = await readFile(lpoFile, { pdfOnly: true });
            } catch (err) {
                setFormError(err.message);
                return null;
            }
        }
        return body;
    };

    const saveLpoDraft = async (mode) => {
        const fields = await lpoBody(mode, { draft: true });
        if (!fields) return;
        const updatingPending = order?.lpoApproval?.status === 'pending' && order?.viewerIsProjectManager;
        const saved = await patch({ saveLpoDraft: true, ...fields });
        if (!saved) return;
        setNoticeFile(null);
        setSupportFile(null);
        setLpoFile(null);
        setFileKey((key) => key + 1);
        toast({
            title: 'LPO draft saved',
            description: updatingPending
                ? 'The approval request is updated. Approve applies it, or OK applies it now.'
                : order?.viewerIsProjectManager
                    ? 'The draft is updated. OK saves the LPO.'
                    : 'The status stays the same until Submit.',
        });
    };

    const submitLpoUpdate = async (mode) => {
        const fields = await lpoBody(mode);
        if (!fields) return;
        const saved = await patch({ submitLpoUpdate: true, ...fields });
        if (!saved) return;
        setNoticeFile(null);
        setSupportFile(null);
        setLpoFile(null);
        setFileKey((key) => key + 1);
        setOpeningReceived(false);
        setEditingLpo(false);
        setUploadingLpo(false);
        if (saved.approvalSent) {
            toast({
                title: 'Sent for approval',
                description: saved.emailMessage || 'The status stays unchanged until it is approved.',
            });
            return;
        }
        toast({
            title: 'LPO updated',
            description: `Status is now ${lpoStatusLabel(mode)}.`,
        });
    };

    const decideLpo = async (decision) => {
        if (decision === 'reject' && !rejectReason.trim()) {
            setFormError('A reason is required to reject the LPO.');
            return;
        }
        const saved = await patch({
            decideLpoApproval: true,
            decision,
            reason: rejectReason.trim(),
        });
        if (!saved) return;
        setRejectReason('');
        setEditingLpo(false);
        toast({
            title: saved.forwarded ? 'Sent to the project manager' : (decision === 'approve' ? 'LPO approved' : 'LPO rejected'),
            description: saved.forwarded
                ? (saved.emailMessage || 'The project manager approves it next.')
                : (decision === 'approve' ? 'The status is updated.' : 'The status stays the same.'),
        });
    };

    const updateAttachment = async () => {
        if (!noticeFile) {
            setFormError('Attachment is required.');
            return;
        }
        let attachment = null;
        try {
            attachment = await readFile(noticeFile);
        } catch (err) {
            setFormError(err.message);
            return;
        }
        const saved = await patch({
            uploadPendingAttachment: true,
            attachment,
        });
        if (saved) {
            setNoticeFile(null);
            setFileKey((key) => key + 1);
            toast({ title: 'Work order updated', description: order?.workOrderNo || 'Attachment saved.' });
        }
    };

    const completeFollowUp = async () => {
        const body = { completeLpoFollowUp: true, lpoMode: followMode };
        if (followMode === 'not_required') {
            if (!supportingNote.trim()) {
                setFormError('Note is required.');
                return;
            }
            if (!supportFile && !order?.supportingDocument?.name) {
                setFormError('Supporting document is required.');
                return;
            }
            body.supportingNote = supportingNote.trim();
            if (supportFile) {
                try {
                    body.attachment = await readFile(supportFile, { pdfOnly: true, label: 'Supporting document' });
                } catch (err) {
                    setFormError(err.message);
                    return;
                }
            }
        } else if (followMode === 'received') {
            const amount = Number(lpoValue);
            const quoteTotal = Number(order?.value) || 0;
            if (!lpoNo.trim() || !lpoDate || !(amount > 0) || !lpoFile) {
                setFormError('LPO number, date, value and attachment are required.');
                return;
            }
            if (lpoDate > dubaiDateKey()) {
                setFormError('LPO date cannot be after today.');
                return;
            }
            if (quoteTotal > 0 && Math.abs(amount - quoteTotal) > 0.009) {
                setFormError('LPO value must match the quotation total.');
                return;
            }
            try {
                body.lpo = {
                    lpoNo: lpoNo.trim(),
                    lpoDate,
                    lpoValue: amount,
                    attachment: await readFile(lpoFile, { pdfOnly: true }),
                };
            } catch (err) {
                setFormError(err.message);
                return;
            }
        }
        const saved = await patch(body);
        if (!saved) return;
        setSupportFile(null);
        setLpoFile(null);
        setFileKey((key) => key + 1);
        const nextStatus = saved.workOrder?.status || '';
        toast({
            title: followMode === 'not_required'
                ? 'Work order completed'
                : followMode === 'received'
                    ? 'LPO received'
                    : 'Work order created',
            description: followMode === 'received'
                ? 'The LPO number, date, value and attachment were saved.'
                : (nextStatus || order?.workOrderNo || ''),
        });
    };

    const sendNotRequired = async () => {
        if (!supportingNote.trim()) {
            setFormError('Description is required when LPO is not required.');
            return;
        }
        if (!noticeFile) {
            setFormError('Attachment is required when LPO is not required.');
            return;
        }
        let attachment = null;
        try {
            attachment = await readFile(noticeFile, { pdfOnly: true, label: 'Supporting document' });
        } catch (err) {
            setFormError(err.message);
            return;
        }
        const saved = await patch({
            lpoMode: 'not_required',
            sendNotRequired: true,
            supportingNote: supportingNote.trim(),
            attachment,
        });
        if (saved) {
            setNoticeFile(null);
            setFileKey((key) => key + 1);
            toast({
                title: 'Sent to salesperson',
                description: saved.emailMessage || `${order?.salespersonName || 'The salesperson'} was notified that the LPO was not filled.`,
            });
        }
    };

    if (loading) {
        return <p className="px-2 py-10 text-sm text-slate-500">Loading work order…</p>;
    }

    if (!order) {
        return (
            <div className="rounded-2xl border border-[#e6eef6] bg-white p-6">
                <p className="text-sm text-slate-600">{error || 'Work order was not found.'}</p>
                <button type="button" onClick={handleBack} className={`mt-4 inline-flex h-10 items-center gap-2 rounded-xl border border-[#e5edf6] px-4 text-sm font-semibold text-slate-600 ${FOCUS}`}>
                    <ChevronLeft size={16} /> Back
                </button>
            </div>
        );
    }

    const savedLpoMode = order.lpoMode || 'required';
    const coordinatorName = order.lpoAssigneeName || (order.lpoFollowUp === 'accounts' ? 'Accounts' : 'the project coordinator');
    const lpoCopy = lpoOverviewCopy(order, coordinatorName);
    const approvalPending = order.lpoApproval?.status === 'pending';
    const approvalStage = order.lpoApproval?.stage || 'manager';
    const approvalRejected = order.lpoApproval?.status === 'rejected';
    const viewerIsProjectManager = Boolean(order.viewerIsProjectManager);
    const viewerCanDecideLpo = approvalPending && (
        viewerIsProjectManager
        || (approvalStage === 'accounts' && order.viewerIsAccounts)
        || (approvalStage === 'salesperson' && order.viewerCanCompleteLpo)
    );
    const waitingApprover = approvalStage === 'accounts'
        ? (order.lpoAssigneeName || 'Accounts')
        : approvalStage === 'salesperson'
            ? (order.salespersonName || 'the salesperson')
            : (order.projectManagerName || 'the project manager');
    const nextApproval = order.lpoFollowUp === 'accounts' && !order.viewerIsAccounts
        ? `${order.lpoAssigneeName || 'Accounts'}, then ${order.projectManagerName || 'the project manager'}`
        : order.lpoFollowUp === 'salesperson' && !order.viewerCanCompleteLpo
            ? `${order.salespersonName || 'the salesperson'}, then ${order.projectManagerName || 'the project manager'}`
            : (order.projectManagerName || 'the project manager');
    const canEditLpo = viewerIsProjectManager || (!order.lpoLocked && !approvalPending);
    const canSubmitLpo = canEditLpo;
    const mode = order.lpoFollowUp ? followMode : (choice || savedLpoMode);
    const pmCanRevise = viewerIsProjectManager && !order.lpoFollowUp && (Boolean(order.lpoLocked) || approvalPending);
    const lpoConfirm = viewerIsProjectManager ? 'OK' : 'Submit';
    const displayMode = editingLpo ? mode : (savedLpoMode === 'received' ? 'received' : mode);
    const lpoModeOptions = viewerIsProjectManager || savedLpoMode !== 'received'
        ? LPO_MODES
        : LPO_MODES.filter((item) => item.id === 'received');
    const showLpo = tab === 'LPO';
    const showInvoice = tab === 'Invoices';
    const stacked = tab === 'Overview';
    const invoiceError = /invoice/i.test(formError);
    const rows = lpoRows(order);
    const canUploadLpo = !approvalPending && (
        (savedLpoMode === 'required' && rows.length === 0)
        || savedLpoMode === 'not_required'
    );
    const supportName = savedLpoMode === 'not_required'
        ? (order.supportingDocument?.name || order.lpoAlert?.attachmentName || '')
        : '';
    const supportNote = savedLpoMode === 'not_required' ? String(order.supportingNote || '').trim() : '';
    const missingLpoFill = savedLpoMode === 'not_required'
        ? [!supportNote ? 'Reason' : '', !supportName ? 'Supporting document' : ''].filter(Boolean)
        : [];
    const projectTask = order.projectTask || null;
    const pendingTasks = [...(Array.isArray(order.pendingTasks) ? order.pendingTasks : [])]
        .filter((task) => String(task?.line || '').trim())
        .sort((left, right) => (Date.parse(left.at) || 0) - (Date.parse(right.at) || 0));
    const openPendingTask = (task) => {
        if (!task?.actionId) return;
        const query = task.taskNumber ? `?no=${encodeURIComponent(task.taskNumber)}` : '';
        router.push(`/task-manager/${encodeURIComponent(task.actionId)}${query}`);
    };
    const bellTasks = pendingTasks.filter((task) => !projectTask || task.actionId !== projectTask.actionId);
    const bellCount = (projectTask ? 1 : 0) + bellTasks.length + (missingLpoFill.length ? 1 : 0);
    const supportMime = order.supportingDocument?.name
        ? (order.supportingDocument.mime || '')
        : (order.lpoAlert?.attachmentMime || '');
    const supportData = order.supportingDocument?.name
        ? (order.supportingDocument.data || '')
        : (order.lpoAlert?.attachmentData || '');
    const invoiceRows = Array.isArray(order.invoices) ? order.invoices : [];
    const invoiced = invoiceRows.length
        ? invoiceRows.reduce((sum, row) => sum + (Number(row.value) || 0), 0)
        : (Number(order.invoicedAmount) || 0);
    const total = Number(order.value) || 0;
    const balance = Math.max(0, total - invoiced);
    const quotationRefValue = order.quotationRef ? (
        <button
            type="button"
            onClick={() => setQuoteOpen(true)}
            className={`font-semibold text-[#2f6fed] hover:underline ${FOCUS}`}
        >
            {order.quotationRef}
        </button>
    ) : '—';

    return (
        <div className="relative text-slate-800">
            <header className="relative mb-4">
                <Skyline />
                <div className="relative pr-14">
                    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[calc(13px*var(--erp-ui))] font-medium text-[#3b82f6]">
                        <Home size={14} />
                        <ChevronRight size={14} className="text-[#93c5fd]" />
                        <button type="button" onClick={leaveDetails} className={`hover:underline ${FOCUS}`}>Work Orders</button>
                        <span className="text-[#93c5fd]">/</span>
                        <span>{order.workOrderNo}</span>
                    </nav>
                    <div className="mt-3 flex items-center gap-3">
                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2f6fed] text-white shadow-[0_10px_18px_-10px_rgba(47,111,237,0.9)]">
                            <ClipboardList size={22} />
                        </span>
                        <div>
                            <h1 className="text-[calc(24px*var(--erp-ui))] font-bold tracking-tight text-slate-900 sm:text-[calc(28px*var(--erp-ui))]">Work Order Details</h1>
                            <p className="text-[calc(13px*var(--erp-ui))] text-slate-500">Quotation, LPO, invoices and project linkage</p>
                        </div>
                    </div>
                    <div ref={bellRef} className="absolute right-0 top-0 z-20">
                        <button
                            type="button"
                            aria-label="Work order notifications"
                            aria-expanded={bellOpen}
                            onClick={() => setBellOpen((open) => !open)}
                            className={`relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#E6EDF5] bg-white text-slate-600 shadow-sm hover:bg-slate-50 ${FOCUS}`}
                        >
                            <Bell size={18} />
                            {bellCount ? (
                                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[calc(10px*var(--erp-ui))] font-bold text-white">
                                    {bellCount}
                                </span>
                            ) : null}
                        </button>
                        {bellOpen ? (
                            <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-xl border border-[#E6EDF5] bg-white shadow-xl">
                                <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Notifications</p>
                                {projectTask ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setBellOpen(false);
                                            const query = projectTask.taskNumber ? `?no=${encodeURIComponent(projectTask.taskNumber)}` : '';
                                            router.push(`/task-manager/${encodeURIComponent(projectTask.actionId)}${query}`);
                                        }}
                                        className={`block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${FOCUS}`}
                                    >
                                        <p className="text-sm font-semibold text-slate-800">{projectTask.taskName || 'New work order created'}</p>
                                        <p className="mt-1 text-[calc(13px*var(--erp-ui))] text-slate-500">
                                            {projectTask.taskNumber || order.workOrderNo} · {projectTask.status || 'Pending'} · Project Task
                                        </p>
                                        <p className="mt-1 text-[calc(13px*var(--erp-ui))] text-slate-500">
                                            Assigned to {projectTask.assignedTo || 'the project coordinator'}
                                        </p>
                                    </button>
                                ) : null}
                                {bellTasks.map((task) => (
                                    <button
                                        key={task.id || task.line}
                                        type="button"
                                        onClick={() => {
                                            setBellOpen(false);
                                            openPendingTask(task);
                                        }}
                                        className={`block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${FOCUS}`}
                                    >
                                        <p className="text-sm font-semibold text-slate-800">{task.line}</p>
                                        <p className="mt-1 text-[calc(13px*var(--erp-ui))] text-slate-500">
                                            {task.taskNumber || order.workOrderNo} · Pending · Project Task
                                        </p>
                                    </button>
                                ))}
                                {missingLpoFill.length ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setBellOpen(false);
                                            selectTab('LPO');
                                        }}
                                        className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${FOCUS}`}
                                    >
                                        <p className="text-sm font-semibold text-slate-800">{order.workOrderNo}</p>
                                        <p className="mt-1 text-sm text-slate-600">
                                            Waiting for {order.salespersonName || 'the salesperson'} to fill the following
                                        </p>
                                        <ul className="mt-1 list-disc pl-5 text-sm text-slate-600">
                                            {missingLpoFill.map((item) => <li key={item}>{item}</li>)}
                                        </ul>
                                    </button>
                                ) : null}
                                {!projectTask && !bellTasks.length && !missingLpoFill.length ? (
                                    <p className="px-4 py-6 text-sm text-slate-500">No notifications.</p>
                                ) : null}
                            </div>
                        ) : null}
                    </div>
                </div>
            </header>

            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
                <Summary icon={UserRound} tint="bg-violet-50 text-violet-600" label="Customer" value={order.customer || '—'} />
                <Summary icon={ClipboardList} tint="bg-blue-50 text-[#2f6fed]" label="Work Status" value={workStatusLabel(order.status)} />
                <Summary icon={ClipboardList} tint="bg-violet-50 text-violet-600" label="Type" value={order.type || '—'} />
                <Summary icon={FileText} tint="bg-sky-50 text-sky-600" label="Total Value" value={formatAed(total)} />
                <Summary icon={CheckCircle2} tint="bg-emerald-50 text-emerald-600" label="Invoiced" value={formatAed(invoiced)} />
                <Summary icon={FileText} tint="bg-orange-50 text-orange-500" label="Balance" value={formatAed(balance)} />
            </div>

            {order.lpoApproval?.status === 'draft' ? (
                <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800">
                    <p className="font-semibold">LPO draft</p>
                    <p className="mt-1">The status stays {lpoCopy.status} until {viewerIsProjectManager ? 'OK' : 'Submit'}. {viewerIsProjectManager ? 'OK saves this LPO.' : `Submit sends it to ${order.projectManagerName || 'the project manager'} for approval.`}</p>
                </div>
            ) : null}
            {approvalRejected && order.lpoApproval?.reason ? (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                    <p className="font-semibold">LPO update rejected</p>
                    <p className="mt-1">{order.lpoApproval.reason}</p>
                </div>
            ) : null}

            {quoteSync?.canUpdate && quoteSync.changed ? (
                <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="font-semibold">This quotation changed in Zoho</p>
                            <p className="mt-1 text-[calc(13px*var(--erp-ui))] text-amber-900">
                                The work order still shows the quotation that was saved. Update only when you want those Zoho changes here.
                            </p>
                            {Array.isArray(quoteSync.changes) && quoteSync.changes.length ? (
                                <ul className="mt-2 space-y-1 text-[calc(13px*var(--erp-ui))]">
                                    {quoteSync.changes.map((change) => (
                                        <li key={change.label}>
                                            <span className="font-semibold">{change.label}:</span> {briefChange(change.from)} → {briefChange(change.to)}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </div>
                        <button
                            type="button"
                            disabled={updatingQuote}
                            onClick={updateQuotation}
                            className={`inline-flex h-10 shrink-0 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                        >
                            {updatingQuote ? 'Updating…' : 'Update changes'}
                        </button>
                    </div>
                </div>
            ) : null}

            <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
                <div className="space-y-4">
                    <div className="flex gap-1 overflow-x-auto rounded-2xl border border-[#e6eef6] bg-white p-1.5">
                        {Object.values(WORK_ORDER_TAB_SLUGS).map((item) => (
                            <button
                                key={item}
                                type="button"
                                onClick={() => {
                                    if (item !== tab) selectTab(item);
                                }}
                                className={tab === item
                                    ? `rounded-lg bg-[#2f6fed] px-3.5 py-1.5 text-sm font-semibold text-white ${FOCUS}`
                                    : `rounded-lg px-3.5 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50 ${FOCUS}`}
                            >
                                {item}
                            </button>
                        ))}
                    </div>

                    {tab === 'Overview' ? (
                        <>
                        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
                            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                <Info size={16} className="text-[#2f6fed]" /> Work Order Information
                            </h2>
                            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <InfoItem label="Work Order Number" value={order.workOrderNo} />
                                <InfoItem label="Created Date" value={formatWorkOrderDate(order.createdOn)} />
                                <InfoItem label="Salesperson" value={order.salespersonName || '—'} />
                                <InfoItem label="Quotation Ref" value={quotationRefValue} />
                                <InfoItem label="Order Confirmation Date" value={formatWorkOrderDate(order.confirmationDate)} />
                                <InfoItem label="Quotation Date" value={formatWorkOrderDate(order.quotationDate)} />
                                <InfoItem label="Delivery Location" value={order.location || '—'} />
                                <InfoItem label="Work Order Description" value={order.description || '—'} />
                            </dl>
                        </section>
                        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
                            <section className={PANEL}>
                                <h2 className="mb-4 flex min-h-11 items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                    <FileText size={16} className="text-[#2f6fed]" /> Quote
                                </h2>
                                <dl className="space-y-4">
                                    <InfoItem label="Quote no" value={quotationRefValue} />
                                    <InfoItem label="Quote value" value={formatAed(total)} />
                                    <InfoItem label="Salesperson" value={order.salespersonName || '—'} />
                                </dl>
                            </section>
                            <section className={PANEL}>
                                <div className="mb-4 flex min-h-11 items-center justify-between gap-3">
                                    <h2 className="flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                        <FileText size={16} className="text-[#2f6fed]" /> Invoice
                                    </h2>
                                    <p className="text-right text-[calc(12px*var(--erp-ui))] leading-4 text-slate-500">
                                        Remaining amount
                                        <span className="mt-0.5 block text-sm font-semibold text-slate-800">{formatAed(balance)}</span>
                                    </p>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full border-collapse text-left text-[calc(13px*var(--erp-ui))]">
                                        <thead>
                                            <tr className="border-b border-slate-100 text-[calc(11px*var(--erp-ui))] font-medium text-slate-400">
                                                <th className="py-2 pr-2 font-medium">Invoice no</th>
                                                <th className="px-2 py-2 font-medium">Value</th>
                                                <th className="py-2 pl-2 font-medium">Date</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {invoiceRows.length ? invoiceRows.map((row, index) => (
                                                <tr key={`${row.invoiceNo}-${row.invoiceDate}-${index}`} className="border-b border-slate-100 last:border-0">
                                                    <td className="py-2.5 pr-2 font-semibold text-slate-800">{row.invoiceNo || '—'}</td>
                                                    <td className="px-2 py-2.5 whitespace-nowrap text-slate-700">{formatAed(row.value)}</td>
                                                    <td className="py-2.5 pl-2 whitespace-nowrap text-slate-600">{formatWorkOrderDate(row.invoiceDate)}</td>
                                                </tr>
                                            )) : (
                                                <tr>
                                                    <td colSpan={3} className="py-4 text-sm text-slate-500">No invoices yet.</td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="mt-4 border-t border-slate-100 pt-3">
                                    <p className="text-[calc(12px*var(--erp-ui))] text-slate-400">Total invoiced amount</p>
                                    <p className="mt-1 text-base font-bold text-slate-900">{formatAed(invoiced)}</p>
                                </div>
                            </section>
                            <section className={PANEL}>
                                <h2 className="mb-4 flex min-h-11 items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                    <Paperclip size={16} className="text-[#2f6fed]" /> LPO
                                </h2>
                                <dl className="space-y-4">
                                    <InfoItem label="Status" value={lpoCopy.status} />
                                    {savedLpoMode === 'not_required' ? (
                                        <>
                                            <InfoItem label="WO no" value={order.workOrderNo || '—'} />
                                            {supportNote ? <InfoItem label="Reason" value={supportNote} /> : null}
                                            {supportName ? (
                                                <InfoItem
                                                    label="Supporting document"
                                                    value={<AttachmentLink name={supportName} mime={supportMime} data={supportData} />}
                                                />
                                            ) : null}
                                            {!supportNote || !supportName ? (
                                                <div>
                                                    <p className="text-sm font-medium text-slate-800">
                                                        Waiting for {order.salespersonName || 'the salesperson'} to fill the following
                                                    </p>
                                                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-600">
                                                        {!supportNote ? <li>Reason</li> : null}
                                                        {!supportName ? <li>Supporting document</li> : null}
                                                    </ul>
                                                </div>
                                            ) : null}
                                        </>
                                    ) : (
                                        <InfoItem label="Description" value={lpoCopy.description} />
                                    )}
                                    {order.lpoApproval?.status === 'draft' ? (
                                        <InfoItem label="Draft" value={viewerIsProjectManager ? 'Saved. OK saves this LPO.' : 'Saved. Submit sends it to the project manager.'} />
                                    ) : null}
                                    {approvalPending ? (
                                        <InfoItem label="Approval" value={`Waiting for ${order.projectManagerName || 'the project manager'}`} />
                                    ) : null}
                                    {approvalRejected && order.lpoApproval?.reason ? (
                                        <InfoItem label="Rejection reason" value={order.lpoApproval.reason} />
                                    ) : null}
                                    {savedLpoMode === 'received' || rows.length > 0 ? (
                                        (rows.length ? rows : [null]).map((row, index) => (
                                            <div key={row?._id || row?.lpoNo || `lpo-${index}`} className="space-y-4">
                                                <InfoItem label="LPO no" value={row?.lpoNo || '—'} />
                                                <InfoItem label="Date" value={row ? formatWorkOrderDate(row.lpoDate) : '—'} />
                                                <InfoItem label="Value" value={row ? formatAed(row.lpoValue) : '—'} />
                                                <InfoItem
                                                    label="Attachment"
                                                    value={row?.attachmentName
                                                        ? <AttachmentLink name={row.attachmentName} mime={row.attachmentMime} data={row.attachmentData} />
                                                        : '—'}
                                                />
                                            </div>
                                        ))
                                    ) : null}
                                </dl>
                            </section>
                        </div>
                        </>
                    ) : null}

                    <div className="contents">
                    {showLpo ? (
                        <section id="lpo-details" className="min-w-0 rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
                            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                <Paperclip size={16} className="text-[#2f6fed]" /> LPO Details
                            </h2>
                            <div className="flex flex-wrap items-center gap-2">
                            <div role="radiogroup" aria-label="LPO option" className="inline-flex max-w-full flex-wrap gap-1 rounded-full bg-[#f4f7fb] p-1">
                                {lpoModeOptions.map((item) => {
                                    const active = displayMode === item.id;
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            role="radio"
                                            aria-checked={active}
                                            disabled={saving || !canSubmitLpo}
                                            onClick={() => {
                                                if (!canSubmitLpo || (savedLpoMode === 'received' && !viewerIsProjectManager)) return;
                                                setFormError('');
                                                if (pmCanRevise || (viewerIsProjectManager && savedLpoMode === 'received' && !order.lpoFollowUp)) {
                                                    startLpoEdit(item.id);
                                                    return;
                                                }
                                                if (order.lpoFollowUp) {
                                                    setFollowMode(item.id);
                                                    return;
                                                }
                                                setChoice(item.id);
                                                setOpeningReceived(item.id === 'received');
                                            }}
                                            className={active
                                                ? `h-8 rounded-full bg-[#2f6fed] px-3 text-[calc(13px*var(--erp-ui))] font-semibold text-white ${FOCUS}`
                                                : `h-8 rounded-full px-3 text-[calc(13px*var(--erp-ui))] font-medium text-slate-600 hover:bg-white disabled:opacity-60 ${FOCUS}`}
                                        >
                                            {item.label}
                                        </button>
                                    );
                                })}
                            </div>
                            {pmCanRevise && !editingLpo ? (
                                <button
                                    type="button"
                                    onClick={() => startLpoEdit(savedLpoMode)}
                                    className={`inline-flex h-8 items-center rounded-full border border-[#2f6fed] bg-white px-3 text-[calc(13px*var(--erp-ui))] font-semibold text-[#2f6fed] hover:bg-[#f4f7fb] ${FOCUS}`}
                                >
                                    Edit
                                </button>
                            ) : null}
                            </div>
                            <p className="mt-3 text-[calc(13px*var(--erp-ui))] leading-5 text-slate-500">
                                {displayMode === 'required'
                                    ? `Saved status: ${lpoCopy.status}. ${lpoCopy.description} Upload LPO opens the received details. Save keeps this status. ${lpoConfirm} stays available there after a save, once the number, date, value and attachment are complete.`
                                    : (
                                        <>
                                            Saved status: {lpoCopy.status}. Save as Draft stores this LPO without changing the status. {lpoConfirm} sends it after the required fields are complete.
                                            {viewerIsProjectManager
                                                ? pmCanRevise
                                                    ? ' Edit, or choose Required, Not required, or LPO received. OK saves that change for everyone.'
                                                    : ' OK saves this LPO now.'
                                                : ` Submit sends it to ${nextApproval} for approval. A rejection needs a reason.`}
                                        </>
                                    )}
                            </p>
                            {order.lpoLocked && !viewerIsProjectManager ? (
                                <p className="mt-2 text-sm leading-6 text-slate-600">Only the project manager can update the LPO.</p>
                            ) : null}
                            {approvalPending && viewerCanDecideLpo ? (
                                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                                    <p className="text-sm font-semibold text-amber-950">
                                        {order.lpoApproval?.requestedByName || 'An employee'} asked to set this LPO to {lpoStatusLabel(order.lpoApproval?.mode)}.
                                    </p>
                                    <p className="mt-2 text-sm text-amber-950">
                                        {approvalStage === 'manager' || viewerIsProjectManager
                                            ? 'Approve saves this LPO. Reject needs a reason.'
                                            : 'Approve sends this to the project manager. Reject needs a reason.'}
                                    </p>
                                    {order.lpoApproval?.note ? <p className="mt-2 text-sm text-amber-950">Reason: {order.lpoApproval.note}</p> : null}
                                    {order.lpoApproval?.lpoNo ? (
                                        <p className="mt-2 text-sm text-amber-950">
                                            {order.lpoApproval.lpoNo} · {formatWorkOrderDate(order.lpoApproval.lpoDate)} · {formatAed(order.lpoApproval.lpoValue)}
                                        </p>
                                    ) : null}
                                    {order.lpoApproval?.attachmentName ? (
                                        <button
                                            type="button"
                                            className={`mt-2 inline-flex items-center gap-1 text-sm font-semibold text-[#2f6fed] hover:underline ${FOCUS}`}
                                            onClick={() => downloadAttachment(order.lpoApproval.attachmentName, order.lpoApproval.attachmentMime, order.lpoApproval.attachmentData)}
                                        >
                                            <Paperclip size={14} />
                                            {order.lpoApproval.attachmentName}
                                        </button>
                                    ) : null}
                                    <label htmlFor="lpo-reject-reason" className="mt-3 block">
                                        <FieldLabel>Rejection reason</FieldLabel>
                                        <textarea
                                            id="lpo-reject-reason"
                                            value={rejectReason}
                                            onChange={(event) => setRejectReason(event.target.value)}
                                            rows={3}
                                            className={`w-full resize-y rounded-xl border border-[#e5edf6] bg-white px-3 py-2 text-sm outline-none ${FOCUS}`}
                                        />
                                    </label>
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => (editingLpo ? submitLpoUpdate(mode) : decideLpo('approve'))}
                                            className={`inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                                        >
                                            {saving ? 'Saving…' : 'Approve'}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => decideLpo('reject')}
                                            className={`inline-flex h-11 items-center rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}
                                        >
                                            Reject
                                        </button>
                                    </div>
                                </div>
                            ) : null}
                            {approvalPending && !viewerCanDecideLpo ? (
                                <p className="mt-3 text-sm leading-6 text-slate-600">
                                    Waiting for {waitingApprover} to approve.
                                    {approvalStage === 'manager' ? '' : ' The project manager approves after that.'}
                                    {' '}The status stays {lpoCopy.status}.
                                </p>
                            ) : null}

                            {formError && !invoiceError ? (
                                <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>
                            ) : null}

                            {rows.length ? (
                                stacked ? (
                                    <dl className="mt-4 space-y-4">
                                        {rows.map((row) => (
                                            <div key={row._id || row.lpoNo} className="space-y-4">
                                                <InfoItem label="LPO Number" value={row.lpoNo || '—'} />
                                                <InfoItem label="LPO Date" value={formatWorkOrderDate(row.lpoDate)} />
                                                <InfoItem label="LPO Value" value={formatAed(row.lpoValue)} />
                                                <InfoItem
                                                    label="Attachment"
                                                    value={row.attachmentName ? (
                                                        <button
                                                            type="button"
                                                            disabled={!row.attachmentData}
                                                            onClick={() => downloadAttachment(row.attachmentName, row.attachmentMime, row.attachmentData)}
                                                            className={`inline-flex items-center gap-1 text-[#2f6fed] hover:underline disabled:cursor-default disabled:no-underline ${FOCUS}`}
                                                        >
                                                            <Paperclip size={14} />
                                                            {row.attachmentName}
                                                        </button>
                                                    ) : '—'}
                                                />
                                            </div>
                                        ))}
                                    </dl>
                                ) : (
                                    <div className="mt-4 overflow-x-auto">
                                        <table className="w-full min-w-[640px] border-collapse text-left text-[calc(13px*var(--erp-ui))]">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-[calc(11px*var(--erp-ui))] font-medium text-slate-400">
                                                    {['LPO Number', 'LPO Date', 'LPO Value', 'Attachment'].map((column) => (
                                                        <th key={column} className="px-2 py-2 font-medium">{column}</th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {rows.map((row) => (
                                                    <tr key={row._id || row.lpoNo} className="border-b border-slate-100 last:border-0">
                                                        <td className="px-2 py-3 font-semibold text-[#2f6fed]">{row.lpoNo || '—'}</td>
                                                        <td className="px-2 py-3 text-slate-600">{formatWorkOrderDate(row.lpoDate)}</td>
                                                        <td className="px-2 py-3 text-slate-700">{formatAed(row.lpoValue)}</td>
                                                        <td className="px-2 py-3">
                                                            {row.attachmentName ? (
                                                                <button
                                                                    type="button"
                                                                    disabled={!row.attachmentData}
                                                                    onClick={() => downloadAttachment(row.attachmentName, row.attachmentMime, row.attachmentData)}
                                                                    className={`inline-flex items-center gap-1 text-[#2f6fed] hover:underline disabled:cursor-default disabled:no-underline ${FOCUS}`}
                                                                >
                                                                    <Paperclip size={14} />
                                                                    {row.attachmentName}
                                                                    {row.attachmentBytes ? ` (${formatBytes(row.attachmentBytes)})` : ''}
                                                                </button>
                                                            ) : (
                                                                <span className="text-slate-400">—</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )
                            ) : null}

                            {editingLpo && viewerIsProjectManager && !order.lpoFollowUp ? (
                                <div className="mt-4 rounded-xl border border-[#e6eef6] bg-[#f8fbff] p-4">
                                    {mode === 'required' ? (
                                        <p className="text-sm leading-6 text-slate-600">OK sets this LPO to Required. The saved LPO is replaced for everyone.</p>
                                    ) : mode === 'not_required' ? (
                                        <NotRequiredFields
                                            workOrderNo={order.workOrderNo}
                                            note={supportingNote}
                                            onNote={setSupportingNote}
                                            noteId="lpo-edit-note"
                                            fileId="lpo-edit-file"
                                            fileKey={`edit-support-${fileKey}`}
                                            onFile={setNoticeFile}
                                            onInvalid={setFormError}
                                            existingName={order.supportingDocument?.name || order.lpoApproval?.attachmentName}
                                            existingMime={order.supportingDocument?.mime || order.lpoApproval?.attachmentMime}
                                            existingData={order.supportingDocument?.data || order.lpoApproval?.attachmentData}
                                        />
                                    ) : (
                                        <div className={stacked ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
                                            <label htmlFor="lpo-edit-no">
                                                <FieldLabel required>LPO Number</FieldLabel>
                                                <input id="lpo-edit-no" value={lpoNo} onChange={(event) => setLpoNo(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none ${FOCUS}`} />
                                            </label>
                                            <label htmlFor="lpo-edit-date">
                                                <FieldLabel required>LPO Date</FieldLabel>
                                                <DatePicker
                                                    value={lpoDate}
                                                    onChange={setLpoDate}
                                                    placeholder="dd/MM/yyyy"
                                                    disabledDays={{ after: dubaiDayEnd() }}
                                                    className={`h-11 w-full justify-start rounded-xl border-[#e5edf6] bg-white px-3 text-sm font-normal shadow-none hover:bg-white ${FOCUS}`}
                                                />
                                            </label>
                                            <label htmlFor="lpo-edit-value">
                                                <FieldLabel required>LPO Value</FieldLabel>
                                                <input id="lpo-edit-value" type="number" min="0" step="0.01" value={lpoValue} onChange={(event) => setLpoValue(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none ${FOCUS}`} />
                                            </label>
                                            <label htmlFor="lpo-edit-file">
                                                <FieldLabel>Attachment</FieldLabel>
                                                <input
                                                    id="lpo-edit-file"
                                                    key={`lpo-edit-${fileKey}`}
                                                    type="file"
                                                    accept="application/pdf,.pdf"
                                                    onChange={(event) => {
                                                        const file = event.target.files?.[0] || null;
                                                        const message = lpoPdfError(file);
                                                        if (message) {
                                                            event.target.value = '';
                                                            setLpoFile(null);
                                                            setFormError(message);
                                                            return;
                                                        }
                                                        setFormError('');
                                                        setLpoFile(file);
                                                    }}
                                                    className={`block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#f4f7fb] file:px-3 file:py-2 file:text-sm file:font-semibold ${FOCUS}`}
                                                />
                                                <span className="mt-1 block text-[calc(12px*var(--erp-ui))] text-slate-500">PDF only, maximum 5 MB. Leave this empty to keep the current file.</span>
                                                {rows[0]?.attachmentName || order.lpoApproval?.attachmentName ? (
                                                    <span className="mt-1 block text-[calc(12px*var(--erp-ui))] text-slate-500">Current file: {rows[0]?.attachmentName || order.lpoApproval.attachmentName}</span>
                                                ) : null}
                                            </label>
                                        </div>
                                    )}
                                    <LpoDraftActions
                                        saving={saving}
                                        direct
                                        onDraft={() => saveLpoDraft(mode)}
                                        onSubmit={() => submitLpoUpdate(mode)}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setEditingLpo(false)}
                                        className={`mt-2 inline-flex h-10 items-center text-sm font-semibold text-slate-500 hover:text-slate-700 ${FOCUS}`}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            ) : displayMode === 'required' ? null : order.lpoFollowUp && !uploadingLpo ? (
                                canSubmitLpo ? (
                                    <div className="mt-4 rounded-xl border border-[#e6eef6] bg-[#f8fbff] p-4">
                                        {mode === 'not_required' ? (
                                            <NotRequiredFields
                                                workOrderNo={order.workOrderNo}
                                                note={supportingNote}
                                                onNote={setSupportingNote}
                                                noteId="lpo-support-note"
                                                fileId="lpo-support-file"
                                                fileKey={`support-${fileKey}`}
                                                onFile={setSupportFile}
                                                onInvalid={setFormError}
                                                existingName={order.lpoApproval?.attachmentName || order.supportingDocument?.name}
                                                existingMime={order.lpoApproval?.attachmentMime || order.supportingDocument?.mime}
                                                existingData={order.lpoApproval?.attachmentData || order.supportingDocument?.data}
                                            />
                                        ) : mode === 'received' ? (
                                            <div id="lpo-received" className={stacked ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
                                                <label htmlFor="lpo-no">
                                                    <FieldLabel required>LPO Number</FieldLabel>
                                                    <input id="lpo-no" value={lpoNo} onChange={(event) => setLpoNo(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none ${FOCUS}`} />
                                                </label>
                                                <label htmlFor="lpo-date">
                                                    <FieldLabel required>LPO Date</FieldLabel>
                                                    <DatePicker
                                                        value={lpoDate}
                                                        onChange={setLpoDate}
                                                        placeholder="dd/MM/yyyy"
                                                        disabledDays={{ after: dubaiDayEnd() }}
                                                        className={`h-11 w-full justify-start rounded-xl border-[#e5edf6] bg-white px-3 text-sm font-normal shadow-none hover:bg-white ${FOCUS}`}
                                                    />
                                                </label>
                                                <label htmlFor="lpo-value">
                                                    <FieldLabel required>LPO Value</FieldLabel>
                                                    <input id="lpo-value" type="number" min="0" step="0.01" value={lpoValue} onChange={(event) => setLpoValue(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none ${FOCUS}`} />
                                                </label>
                                                <label htmlFor="lpo-file">
                                                    <FieldLabel required>Attachment</FieldLabel>
                                                    <input
                                                        id="lpo-file"
                                                        key={`lpo-${fileKey}`}
                                                        type="file"
                                                        accept="application/pdf,.pdf"
                                                        onChange={(event) => {
                                                            const file = event.target.files?.[0] || null;
                                                            const message = lpoPdfError(file);
                                                            if (message) {
                                                                event.target.value = '';
                                                                setLpoFile(null);
                                                                setFormError(message);
                                                                return;
                                                            }
                                                            setFormError('');
                                                            setLpoFile(file);
                                                        }}
                                                        className={`block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#f4f7fb] file:px-3 file:py-2 file:text-sm file:font-semibold ${FOCUS}`}
                                                    />
                                                    <span className="mt-1 block text-[calc(12px*var(--erp-ui))] text-slate-500">PDF only, maximum 5 MB</span>
                                                    {order.lpoApproval?.attachmentName ? (
                                                        <span className="mt-1 block text-[calc(12px*var(--erp-ui))] text-slate-500">Saved file: {order.lpoApproval.attachmentName}</span>
                                                    ) : null}
                                                </label>
                                            </div>
                                        ) : null}
                                        <LpoDraftActions
                                            saving={saving}
                                            direct={viewerIsProjectManager}
                                            onDraft={() => saveLpoDraft(mode)}
                                            onSubmit={() => submitLpoUpdate(mode)}
                                        />
                                    </div>
                                ) : displayMode === 'not_required' && (supportName || supportNote) ? (
                                    <NotRequiredSummary
                                        workOrderNo={order.workOrderNo}
                                        reason={supportNote}
                                        name={supportName}
                                        mime={supportMime}
                                        data={supportData}
                                    />
                                ) : (
                                    <p className="mt-3 text-sm leading-6 text-slate-600">
                                        {lpoOverviewCopy(order, coordinatorName, displayMode).description}
                                    </p>
                                )
                            ) : displayMode === 'not_required' && (supportName || supportNote) && !order.attachmentPending && !canSubmitLpo ? (
                                <NotRequiredSummary
                                    workOrderNo={order.workOrderNo}
                                    reason={supportNote}
                                    name={supportName}
                                    mime={supportMime}
                                    data={supportData}
                                />
                            ) : displayMode === 'not_required' && canSubmitLpo ? (
                                <div className="mt-4 rounded-xl border border-[#e6eef6] bg-[#f8fbff] p-4">
                                    <NotRequiredFields
                                        workOrderNo={order.workOrderNo}
                                        note={supportingNote}
                                        onNote={setSupportingNote}
                                        noteId="lpo-notice-note"
                                        fileId="lpo-notice-file"
                                        fileKey={`notice-${fileKey}`}
                                        onFile={setNoticeFile}
                                        onInvalid={setFormError}
                                        existingName={order.lpoApproval?.attachmentName || supportName}
                                        existingMime={order.lpoApproval?.attachmentMime || supportMime}
                                        existingData={order.lpoApproval?.attachmentData || supportData}
                                    />
                                    <p className="mt-2 text-[calc(12px*var(--erp-ui))] text-slate-500">
                                        Save as Draft can be incomplete. {lpoConfirm} needs the reason and supporting document.
                                    </p>
                                    <LpoDraftActions
                                        saving={saving}
                                        direct={viewerIsProjectManager}
                                        onDraft={() => saveLpoDraft('not_required')}
                                        onSubmit={() => submitLpoUpdate('not_required')}
                                    />
                                </div>
                            ) : (uploadingLpo || (displayMode === 'received' && rows.length === 0 && canSubmitLpo)) ? (
                                <fieldset id="lpo-received" disabled={saving} className="mt-4">
                                    <div className={stacked ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
                                        <label htmlFor="lpo-no">
                                            <FieldLabel required>LPO Number</FieldLabel>
                                            <input id="lpo-no" value={lpoNo} onChange={(event) => setLpoNo(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none disabled:bg-[#f4f7fb] ${FOCUS}`} />
                                        </label>
                                        <label htmlFor="lpo-date">
                                            <FieldLabel required>LPO Date</FieldLabel>
                                            <DatePicker
                                                value={lpoDate}
                                                onChange={setLpoDate}
                                                placeholder="dd/MM/yyyy"
                                                disabledDays={{ after: dubaiDayEnd() }}
                                                className={`h-11 w-full justify-start rounded-xl border-[#e5edf6] bg-white px-3 text-sm font-normal shadow-none hover:bg-white disabled:bg-[#f4f7fb] ${FOCUS}`}
                                            />
                                        </label>
                                        <label htmlFor="lpo-value">
                                            <FieldLabel required>LPO Value</FieldLabel>
                                            <input id="lpo-value" type="number" min="0" step="0.01" value={lpoValue} onChange={(event) => setLpoValue(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none disabled:bg-[#f4f7fb] ${FOCUS}`} />
                                        </label>
                                        <label htmlFor="lpo-file">
                                            <FieldLabel required>Attachment</FieldLabel>
                                            <input
                                                id="lpo-file"
                                                key={`lpo-${fileKey}`}
                                                type="file"
                                                accept="application/pdf,.pdf"
                                                onChange={(event) => {
                                                    const file = event.target.files?.[0] || null;
                                                    const message = lpoPdfError(file);
                                                    if (message) {
                                                        event.target.value = '';
                                                        setLpoFile(null);
                                                        setFormError(message);
                                                        return;
                                                    }
                                                    setFormError('');
                                                    setLpoFile(file);
                                                }}
                                                className={`block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#f4f7fb] file:px-3 file:py-2 file:text-sm file:font-semibold ${FOCUS}`}
                                            />
                                            <span className="mt-1 block text-[calc(12px*var(--erp-ui))] text-slate-500">PDF only, maximum 5 MB</span>
                                            {order.lpoApproval?.attachmentName ? (
                                                <span className="mt-1 block text-[calc(12px*var(--erp-ui))] text-slate-500">Saved file: {order.lpoApproval.attachmentName}</span>
                                            ) : null}
                                        </label>
                                    </div>
                                    <LpoDraftActions
                                        saving={saving}
                                        direct={viewerIsProjectManager}
                                        onDraft={() => saveLpoDraft('received')}
                                        onSubmit={() => submitLpoUpdate('received')}
                                    />
                                </fieldset>
                            ) : null}
                        </section>
                    ) : null}

                    {tab === 'Quotation' ? (
                        <WorkOrderQuotationPanel
                            order={order}
                            onOpen={() => setQuoteOpen(true)}
                            onSaved={(next) => setOrder((current) => keepOrderFields(current, next))}
                            view={quotationView}
                            onViewChange={(next) => selectTab('Quotation', next)}
                        />
                    ) : null}

                    {showInvoice ? (
                        <section className="min-w-0 rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
                            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                <FileText size={16} className="text-[#2f6fed]" /> Invoice
                            </h2>
                            {formError && invoiceError ? (
                                <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>
                            ) : null}
                            <div className={stacked ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 sm:grid-cols-3'}>
                                <label htmlFor="invoice-date">
                                    <FieldLabel required>Invoice date</FieldLabel>
                                    <input id="invoice-date" type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none ${FOCUS}`} />
                                </label>
                                <label htmlFor="invoice-no">
                                    <FieldLabel required>Invoice number</FieldLabel>
                                    <input id="invoice-no" value={invoiceNo} onChange={(event) => setInvoiceNo(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none ${FOCUS}`} />
                                </label>
                                <label htmlFor="invoice-value">
                                    <FieldLabel required>Value</FieldLabel>
                                    <input id="invoice-value" type="number" min="0" step="0.01" value={invoiceAmount} onChange={(event) => setInvoiceAmount(event.target.value)} className={`h-11 w-full rounded-xl border border-[#e5edf6] px-3 text-sm outline-none ${FOCUS}`} />
                                </label>
                            </div>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={createInvoice}
                                className={`mt-4 inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                            >
                                {saving ? 'Saving…' : 'Create'}
                            </button>
                            <div className="mt-4 space-y-4">
                                {invoiceRows.length ? invoiceRows.map((row, index) => (
                                    <dl key={`${row.invoiceNo}-${row.invoiceDate}-${index}`} className="space-y-3 border-t border-slate-100 pt-4">
                                        <InfoItem label="Invoice date" value={formatWorkOrderDate(row.invoiceDate)} />
                                        <InfoItem label="Invoice number" value={row.invoiceNo || '—'} />
                                        <InfoItem label="Value" value={formatAed(row.value)} />
                                    </dl>
                                )) : (
                                    <p className="border-t border-slate-100 pt-4 text-sm text-slate-500">No invoices yet.</p>
                                )}
                            </div>
                            <div className={stacked ? 'mt-4 grid grid-cols-1 gap-3' : 'mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3'}>
                                <div className="rounded-xl bg-[#f4f8fd] px-4 py-3">
                                    <p className="text-[calc(12px*var(--erp-ui))] text-slate-400">Order value</p>
                                    <p className="mt-1 text-lg font-bold text-slate-900">{formatAed(total)}</p>
                                </div>
                                <div className="rounded-xl bg-[#f4f8fd] px-4 py-3">
                                    <p className="text-[calc(12px*var(--erp-ui))] text-slate-400">Invoice value</p>
                                    <p className="mt-1 text-lg font-bold text-slate-900">{formatAed(invoiced)}</p>
                                </div>
                                <div className="rounded-xl bg-amber-50 px-4 py-3">
                                    <p className="text-[calc(12px*var(--erp-ui))] text-amber-700/80">Pending value</p>
                                    <p className="mt-1 text-lg font-bold text-slate-900">{formatAed(balance)}</p>
                                </div>
                            </div>
                        </section>
                    ) : null}
                    </div>

                    {tab === 'Bills' ? (
                        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
                            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                <FileText size={16} className="text-[#2f6fed]" /> Bills
                            </h2>
                            <p className="text-sm text-slate-500">No bills yet.</p>
                        </section>
                    ) : null}

                    {tab === 'Budget' ? (
                        <div className="space-y-4">
                            {approvedMaterialRequest(order) ? <MaterialBudgetProcessing /> : null}
                            <WorkOrderBudgetPanel order={order} />
                        </div>
                    ) : null}

                    {tab === 'MOM' ? (
                        <WorkOrderMomPanel
                            order={order}
                            onSaved={(next) => setOrder((current) => keepOrderFields(current, next))}
                        />
                    ) : null}

                    {tab === WORK_ORDER_TAB_SLUGS.material ? (
                        <ActualMaterialBoqSections order={order} />
                    ) : null}

                    {tab === 'Delivery' ? (
                        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
                            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                <ClipboardList size={16} className="text-[#2f6fed]" /> Delivery
                            </h2>
                            <p className="text-sm text-slate-500">No deliveries yet.</p>
                        </section>
                    ) : null}

                    {tab === 'Workflow' ? (
                        <WorkOrderWorkflowPanel
                            order={order}
                            onSaved={(next) => setOrder((current) => keepOrderFields(current, next))}
                        />
                    ) : null}

                    {tab === 'History' ? (
                        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
                            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                <History size={16} className="text-[#2f6fed]" /> History
                            </h2>
                            {historyEvents(order).length ? (
                                <ol className="space-y-4">
                                    {historyEvents(order).map((event) => (
                                        <li key={event.id} className="border-b border-slate-100 pb-4 text-sm text-slate-700 last:border-0 last:pb-0">
                                            {event.text}
                                        </li>
                                    ))}
                                </ol>
                            ) : (
                                <p className="text-sm text-slate-500">No history yet.</p>
                            )}
                        </section>
                    ) : null}

                    {tab === 'Old documents' ? (
                        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
                            <h2 className="mb-4 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                                <FolderOpen size={16} className="text-[#2f6fed]" /> Old documents
                            </h2>
                            {workOrderDocuments(order).length ? (
                                <div className="overflow-x-auto">
                                    <table className="w-full min-w-[760px] border-collapse text-left text-[calc(13px*var(--erp-ui))]">
                                        <thead>
                                            <tr className="border-b border-slate-100 text-[calc(11px*var(--erp-ui))] font-medium text-slate-400">
                                                {['Document', 'Type', 'Old status', 'LPO status', 'Stored', 'File'].map((column) => (
                                                    <th key={column} className="px-2 py-2 font-medium">{column}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {workOrderDocuments(order).map((document, index) => (
                                                <tr key={`${document.kind}-${document.name}-${document.replacedAt || index}`} className="border-b border-slate-100 last:border-0">
                                                    <td className="px-2 py-3">
                                                        <span className="block font-semibold text-slate-800">{document.name || '—'}</span>
                                                        {document.note ? <span className="mt-0.5 block text-[calc(12px*var(--erp-ui))] text-slate-500">{document.note}</span> : null}
                                                    </td>
                                                    <td className="px-2 py-3 text-slate-600">{document.kind || '—'}</td>
                                                    <td className="px-2 py-3 text-slate-600">{document.fromStatus || '—'}</td>
                                                    <td className="px-2 py-3 whitespace-nowrap text-slate-600">{lpoStatusLabel(document.fromLpoMode)}</td>
                                                    <td className="px-2 py-3 whitespace-nowrap text-slate-600">{formatWorkOrderDate(document.replacedAt)}</td>
                                                    <td className="px-2 py-3">
                                                        {document.data ? (
                                                            <AttachmentLink name={document.name} mime={document.mime} data={document.data} />
                                                        ) : (
                                                            <span className="text-slate-400">—</span>
                                                        )}
                                                        {document.bytes ? <span className="ml-1 text-slate-400">({formatBytes(document.bytes)})</span> : null}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <p className="text-sm text-slate-500">No old documents yet. Files from the previous LPO or status are kept here when either one changes.</p>
                            )}
                        </section>
                    ) : null}
                </div>

                <div className="space-y-4">
                    <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)]">
                        <h2 className="mb-3 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                            <Zap size={16} className="text-[#2f6fed]" /> Quick Actions
                        </h2>
                        <div className="flex flex-col gap-2">
                            <button
                                type="button"
                                disabled={saving || !canUploadLpo}
                                title={approvalPending
                                    ? `This LPO is waiting for ${waitingApprover}`
                                    : savedLpoMode === 'not_required'
                                    ? 'Upload an LPO. The salesperson approves it, then the project manager, unless you are that person.'
                                    : canUploadLpo
                                        ? 'Anyone with permission can upload the LPO. Accounts approves it, then the project manager.'
                                        : 'Upload LPO is available when LPO is required or not required'}
                                onClick={openUploadLpo}
                                className={`flex h-11 items-center justify-center gap-2 rounded-xl bg-[#2f6fed] text-sm font-semibold text-white hover:bg-[#245fe0] disabled:cursor-not-allowed disabled:bg-slate-300 ${FOCUS}`}
                            >
                                <Link2 size={16} /> Upload LPO
                            </button>
                            <button
                                type="button"
                                disabled={Boolean(budgetSaving) || !order.quotationRef}
                                title={order.quotationRef ? undefined : 'A quotation is required'}
                                onClick={() => saveBudget(order.budgeted ? 'rebudget' : 'convert')}
                                className={`flex h-11 items-center justify-center gap-2 rounded-xl border border-[#e5edf6] bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
                            >
                                <Wallet size={16} />
                                {budgetSaving === 'convert' || budgetSaving === 'rebudget'
                                    ? 'Saving…'
                                    : order.budgeted ? 'Re budget' : 'Convert to budget'}
                            </button>
                            {order.budgeted && canResyncBudget ? (
                                <button
                                    type="button"
                                    disabled={Boolean(budgetSaving)}
                                    onClick={() => saveBudget('resync')}
                                    className={`flex h-11 items-center justify-center gap-2 rounded-xl border border-[#e5edf6] bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
                                >
                                    <RefreshCw size={16} />
                                    {budgetSaving === 'resync' ? 'Resyncing…' : 'Resync'}
                                </button>
                            ) : null}
                            {(order.type || 'Standalone') === 'Standalone' ? (
                                <button
                                    type="button"
                                    className={`flex h-11 items-center justify-center gap-2 rounded-xl border border-[#e5edf6] bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 ${FOCUS}`}
                                >
                                    <FileText size={16} /> Add a variation
                                </button>
                            ) : null}
                        </div>
                    </section>
                    <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)]">
                        <h2 className="mb-1 flex items-center gap-2 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-800">
                            <ClipboardList size={16} className="text-[#2f6fed]" /> Pending tasks
                        </h2>
                        {pendingTasks.length ? (
                            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                                {pendingTasks.map((task) => (
                                    <li key={task.id || task.line}>
                                        {task.actionId ? (
                                            <button
                                                type="button"
                                                onClick={() => openPendingTask(task)}
                                                className={`block w-full py-2 text-left text-[calc(13px*var(--erp-ui))] leading-5 text-slate-700 hover:text-[#2f6fed] ${FOCUS}`}
                                            >
                                                {task.line}
                                            </button>
                                        ) : (
                                            <p className="py-2 text-[calc(13px*var(--erp-ui))] leading-5 text-slate-700">{task.line}</p>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="py-2 text-[calc(13px*var(--erp-ui))] text-slate-500">No pending tasks.</p>
                        )}
                    </section>
                    <button type="button" onClick={leaveDetails} className={`inline-flex h-11 items-center gap-2 rounded-xl border border-[#e5edf6] bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 ${FOCUS}`}>
                        <ChevronLeft size={16} /> Back to dashboard
                    </button>
                </div>
            </div>
            {quoteOpen && order.quotationRef ? (
                <WorkOrderQuotationModal
                    workOrderId={order._id}
                    quotationRef={order.quotationRef}
                    quotationId={order.quotationId}
                    onClose={() => setQuoteOpen(false)}
                />
            ) : null}
        </div>
    );
}

function Summary({ icon: Icon, tint, label, value }) {
    return (
        <div className="flex items-center gap-3 rounded-2xl border border-[#e6eef6] bg-white px-3 py-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon size={18} /></span>
            <span className="min-w-0">
                <span className="block text-[calc(11px*var(--erp-ui))] text-slate-400">{label}</span>
                <span className="block truncate text-sm font-bold text-slate-800">{value}</span>
            </span>
        </div>
    );
}

function InfoItem({ label, value }) {
    return (
        <div>
            <dt className="text-[calc(11px*var(--erp-ui))] uppercase tracking-wide text-slate-400">{label}</dt>
            <dd className="mt-1 break-words text-sm font-medium text-slate-800">{value}</dd>
        </div>
    );
}
