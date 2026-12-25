/**
 * Shared notification / pending-inbox row presentation for bells, Command Center, and modals.
 */

import { parseExpiryLabelToDate } from '@/utils/expiryNotificationFallbacks';
import { getDaysUntil } from '@/utils/documentExpiryReminderStages';
import { notificationCreatedAt } from '@/utils/notificationCreatedDate';
import { notificationModulePendingPath } from '@/utils/notificationPendingSectionPath';

const NOTIFICATION_TIME_ZONE = 'Asia/Dubai';

function asDate(value) {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
}

export { notificationCreatedAt };

const EXPIRY_REMINDER_TYPES = new Set([
    'Employee Document Expiry Reminder',
    'Document Expiry Reminder',
    'Vehicle Document Expiry Reminder',
]);

function extractExpLabelFromExtra1(extra1 = '') {
    const m = String(extra1 || '').match(/\(Exp:\s*([^)]+)\)/i);
    return m?.[1] ? String(m[1]).trim() : '';
}

/**
 * Footer for document-expiry cards: "expired 8 days ago" / "expires in 2 days"
 * based on (Exp: …) in extra1 vs today — not the notification sent time.
 */
export function formatNotificationExpiryRelative(raw) {
    const type = String(raw?.type || raw?.requestType || '').trim();
    if (!EXPIRY_REMINDER_TYPES.has(type)) return '';

    const expDate = parseExpiryLabelToDate(extractExpLabelFromExtra1(raw?.extra1));
    if (!expDate) return '';

    const days = getDaysUntil(expDate);
    if (days == null) return '';

    if (days < 0) {
        const n = Math.abs(days);
        return n === 1 ? 'expired 1 day ago' : `expired ${n} days ago`;
    }
    if (days === 0) return 'expires today';
    return days === 1 ? 'expires in 1 day' : `expires in ${days} days`;
}

function parseExtra3(extra3) {
    if (extra3 == null || extra3 === '') return null;
    if (typeof extra3 === 'object') return extra3;
    try {
        return JSON.parse(extra3);
    } catch {
        return null;
    }
}

export function readNotificationMeta(extra3) {
    return parseExtra3(extra3) || {};
}

export function isReassignedTaskNotice(item = {}) {
    const type = String(item?.type || item?.requestType || '').trim();
    if (type !== 'Task Manager') return false;
    return Boolean(readNotificationMeta(item.extra3)?.reassignedNotice);
}

/** A returned task stays on the task. It does not belong in a module bell. */
export function isReturnedTaskNotice(item = {}) {
    const type = String(item?.type || item?.requestType || '').trim();
    if (type !== 'Task Manager') return false;
    const text = [item?.extra2, item?.category, item?.description].filter(Boolean).join(' ');
    return /returned this task/i.test(text);
}

export function reassignedNoticeModule(item = {}) {
    return String(readNotificationMeta(item.extra3)?.module || '').trim();
}

function applyReassignedTaskNotice(row, item = {}) {
    if (!isReassignedTaskNotice(item)) return row;
    const meta = readNotificationMeta(item.extra3);
    const taskName = sanitizeNotificationText(item.extra1 || '');
    const who = sanitizeNotificationText(meta.reassignedToName || '');
    if (taskName) row.title = taskName;
    row.category = who ? `Reassigned to: ${who}` : sanitizeNotificationText(item.extra2 || 'Reassigned');
    row.href = notificationModulePendingPath(item);
    row.openTaskLabel = '';
    row.highlight = '';
    return row;
}

export function formatNotificationTime(requestedDate, raw) {
    const d = notificationCreatedAt({ ...(raw || {}), requestedDate: requestedDate || raw?.requestedDate });
    if (!d) return '';
    return d.toLocaleString('en-GB', {
        timeZone: NOTIFICATION_TIME_ZONE,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
}

export function formatNotificationPendingSince(requestedDate, raw, status) {
    const s = String(status || raw?.status || '').toLowerCase();
    if (s && s !== 'pending') return '';
    const d = notificationCreatedAt({ ...(raw || {}), requestedDate: requestedDate || raw?.requestedDate });
    if (!d) return '';
    const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
    if (mins < 60) return `${mins}m`;
    const hours = Math.round(mins / 60);
    if (hours < 48) return `${hours}h`;
    const days = Math.round(hours / 24);
    return `${days}d`;
}

/** Absolute calendar date (notification received / created). */
export function formatNotificationDateShort(value) {
    const d = asDate(value);
    if (!d) return '';
    return d.toLocaleDateString('en-GB', {
        timeZone: NOTIFICATION_TIME_ZONE,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
}

/**
 * Timeline dates for inbox bars: when the notification arrived, plus optional start/end.
 * Does not remove or replace existing relative/expiry formatters.
 */
export function getNotificationTimelineDates(row) {
    const raw = row?.raw ?? row;
    const meta = parseExtra3(raw?.extra3);
    const received = notificationCreatedAt(row);
    const start =
        asDate(meta?.startDate) ||
        asDate(meta?.fromDate) ||
        asDate(raw?.startDate) ||
        asDate(raw?.fromDate) ||
        null;
    const end =
        asDate(meta?.endDate) ||
        asDate(meta?.expiryDate) ||
        asDate(raw?.endDate) ||
        asDate(raw?.expiryDate) ||
        parseExpiryLabelToDate(extractExpLabelFromExtra1(raw?.extra1)) ||
        null;
    return { received, start, end };
}

/** Day bounds for date-range filtering (inclusive). */
function dubaiDayStamp(date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: NOTIFICATION_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
    return parts;
}

export function notificationReceivedDayMs(row) {
    const { received } = getNotificationTimelineDates(row);
    if (!received) return null;
    const stamp = dubaiDayStamp(received);
    const day = new Date(`${stamp}T00:00:00+04:00`);
    return Number.isNaN(day.getTime()) ? null : day.getTime();
}

export function notificationStatusClass(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'approved' || s === 'paid' || s === 'completed') {
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (s === 'rejected' || s === 'cancelled') {
        return 'bg-red-50 text-red-700 border-red-200';
    }
    if (s.includes('pending')) {
        return 'bg-amber-50 text-amber-700 border-amber-200';
    }
    return 'bg-slate-50 text-slate-600 border-slate-200';
}

export function groupNotificationsByDate(rows = []) {
    const groups = new Map();
    const todayStamp = dubaiDayStamp(new Date());
    const yesterdayStamp = dubaiDayStamp(new Date(Date.now() - 24 * 60 * 60 * 1000));

    (rows || []).forEach((row) => {
        const d = notificationCreatedAt(row);
        if (!d) {
            if (!groups.has('none')) groups.set('none', { label: 'No created date', items: [], sort: -1 });
            groups.get('none').items.push(row);
            return;
        }
        const stamp = dubaiDayStamp(d);
        const sort = new Date(`${stamp}T00:00:00+04:00`).getTime();
        let label = d.toLocaleDateString('en-GB', {
            timeZone: NOTIFICATION_TIME_ZONE,
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
        if (stamp === todayStamp) label = 'Today';
        else if (stamp === yesterdayStamp) label = 'Yesterday';
        if (!groups.has(stamp)) groups.set(stamp, { label, items: [], sort });
        groups.get(stamp).items.push(row);
    });

    return [...groups.values()]
        .sort((a, b) => b.sort - a.sort)
        .map(({ label, items }) => ({ label, items }));
}

export function resolveNotificationIconVariant(typeOrItem) {
    const type =
        typeof typeOrItem === 'string'
            ? typeOrItem
            : String(typeOrItem?.type || typeOrItem?.requestType || '').trim();

    switch (type) {
        case 'Attendance Off Day Work':
            return 'attendance-calendar';
        case 'Employee Document Expiry Reminder':
            return 'expiry-idcard';
        case 'Document Expiry Reminder':
            return 'expiry-idcard-teal';
        case 'Vehicle Document Expiry Reminder':
            return 'expiry-idcard-amber';
        case 'Employee Document Not Renew':
            return 'renew-idcard';
        case 'Company Activation Incomplete':
            return 'incomplete-settings';
        case 'Probation Change':
            return 'probation-settings';
        case 'Left User Request':
        case 'Attendance Suspension Request':
            return 'activation-profile';
        case 'Payment Approval':
        case 'Inventory Bill Draft':
            return 'payment-card';
        case 'Fine':
            return 'fine-book';
        case 'Group Fine Request':
            return 'fine-group';
        case 'Reward':
            return 'reward-award';
        case 'Asset Accessory':
            return 'asset-settings-accessory';
        case 'Asset Accessory Approval':
            return 'asset-badge-accessory';
        case 'Asset Accessory Unattach':
            return 'asset-settings-unattach';
        case 'Utility Bill Payment':
        case 'Utility Bill Payment Reminder':
        case 'Utility Contract Expiry':
        case 'Utility Entry Status Change':
            return 'asset-settings-service';
        case 'Vehicle Service Request':
            return 'asset-settings-service';
        case 'Vehicle Profile Activation':
        case 'Vehicle Profile Edit':
        case 'Vehicle Profile Incomplete':
        case 'Vehicle Inspection':
        case 'Vehicle Assignment Photo Review':
        case 'Vehicle Mortgage Close':
            return 'asset-badge-vehicle';
        case 'Asset Bulk Action':
            return 'asset-settings-bulk';
        case 'Asset Overdue':
            return 'asset-settings-urgent';
        case 'Asset Owner On Duty':
        case 'Asset On Duty Request':
            return 'asset-badge-duty';
        case 'Asset':
            return 'asset-settings';
        default:
            if (type.startsWith('Asset ')) return 'asset-settings';
            if (type.startsWith('Vehicle ')) return 'asset-badge-vehicle';
            if (type.toLowerCase().includes('loan')) return 'payment-card';
            if (type.toLowerCase().includes('activat')) return 'activation-profile';
            return 'asset-settings';
    }
}

/** Pull document label from "Expiry follow-up required: Passport (Exp: …)". */
function extractExpiryDocLabel(extra1 = '') {
    const raw = String(extra1 || '').trim();
    if (!raw) return '';
    const prefix = 'Expiry follow-up required:';
    const body = raw.toLowerCase().startsWith(prefix.toLowerCase())
        ? raw.slice(prefix.length).trim()
        : raw;
    return body.replace(/\s*\(Exp:\s*[^)]+\)\s*$/i, '').trim();
}

/** Subject name from subjectName, or "Name (ID)" in extra2. */
function extractExpirySubjectName(item = {}) {
    const fromSubject = String(item.subjectName || '').trim();
    if (fromSubject) return fromSubject;
    const extra2 = String(item.extra2 || '').trim();
    if (!extra2) return '';
    const withoutId = extra2.replace(/\s*\([^)]*\)\s*$/, '').trim();
    return withoutId || extra2;
}

/**
 * Employee / Company / Vehicle document expiry titles:
 * "{Name} {Doc} Expiry Reminder" instead of the static requestType.
 */
export function buildExpiryReminderTitle(item = {}) {
    const type = String(item.type || item.requestType || '').trim();
    const isEmployee = type === 'Employee Document Expiry Reminder';
    const isCompany = type === 'Document Expiry Reminder';
    const isVehicle = type === 'Vehicle Document Expiry Reminder';
    if (!isEmployee && !isCompany && !isVehicle) return type || 'Request';

    const name = extractExpirySubjectName(item);
    const doc = extractExpiryDocLabel(item.extra1);
    const fallbackOwner = isEmployee ? 'Employee' : isCompany ? 'Company' : 'Vehicle';

    if (name && doc) return `${name} ${doc} Expiry Reminder`;
    if (name) return `${name} Document Expiry Reminder`;
    if (doc) return `${fallbackOwner} ${doc} Expiry Reminder`;
    return type;
}

/**
 * Pull the approval stage so Vehicle pending headers can show it at a glance.
 * New copy: "Current stage: Ready to Service". Older rows: garage / created / HR / Accounts.
 */
function vehicleServiceStageFromInboxItem(item = {}) {
    const e2 = sanitizeNotificationText(item.extra2 || '');
    const fromCurrent = e2.match(/Current stage:\s*([^.,]+)/i);
    if (fromCurrent?.[1]) return fromCurrent[1].trim();
    const youHave = e2.match(/You have\s+(.+?)\s+pending/i);
    if (youHave?.[1] && !/^complete service$/i.test(youHave[1].trim())) {
        return youHave[1].trim();
    }
    const t = `${item.extra1 || ''} ${e2}`.toLowerCase();
    if (/\bmake payment\b/.test(t) || /accounts billing/.test(t) || /zoho bill/.test(t)) return 'Make Payment';
    if (/zoho expense/.test(t)) return 'Zoho Expense';
    if (/accounts approve|awaiting accounts/.test(t)) return 'Accounts Approve';
    if (/ready to service/.test(t)) return 'Ready to Service';
    if (/\bon service\b/.test(t)) return 'On Service';
    if (/hr approval|awaiting hr/.test(t)) return 'HR Approval';
    if (/schedule|garage|reschedule/.test(t)) return 'Schedule';
    if (/created by|please complete/.test(t)) return 'Created';
    return '';
}

function appendVehicleServiceStageToTitle(title, item = {}) {
    const stage = vehicleServiceStageFromInboxItem(item);
    if (!stage) return title;
    const head = String(title || '').trim();
    if (!head) return stage;
    if (head.toLowerCase().includes(stage.toLowerCase())) return head;
    return `${head} — ${stage}`;
}

/** Align stored salary-enrolment extra1 with payroll-style waiting copy. */
function rewriteSalaryEnrollmentInboxCopy(text) {
    const raw = sanitizeNotificationText(text);
    if (!raw) return '';
    if (/enrolment waiting for /i.test(raw)) {
        return raw
            .replace(/enrolment waiting for .+?(?: approval)?\.?$/i, 'enrolment waiting for HR approval.')
            .replace(/\s{2,}/g, ' ')
            .trim();
    }
    return raw
        .replace(
            /\s*salary profile(?: update)? is waiting for HR approval\.?/i,
            ' enrolment waiting for HR approval.',
        )
        .replace(/\s{2,}/g, ' ')
        .trim();
}

function salaryEnrollmentInboxTitle(item = {}) {
    return rewriteSalaryEnrollmentInboxCopy(item.extra1) || 'Enrolment waiting for HR approval.';
}

/**
 * Clear task title for utility (and other) inbox rows so the action is obvious.
 */
export function buildUnderstandableNotificationTitle(item = {}) {
    const type = String(item.type || item.requestType || '').trim();
    const expiryTitle = buildExpiryReminderTitle(item);
    if (
        type === 'Employee Document Expiry Reminder' ||
        type === 'Document Expiry Reminder' ||
        type === 'Vehicle Document Expiry Reminder'
    ) {
        return expiryTitle;
    }

    if (type === 'Work Order MR' || /^Work Order MR \d+$/.test(type)) {
        return sanitizeNotificationText(item.extra1 || '') || 'Material request';
    }

    switch (type) {
        case 'Utility Contract Expiry':
            return 'Utility Contract Expiry — Renew or Deactivate';
        case 'Utility Bill Payment Reminder': {
            const extra2 = String(item.extra2 || '').trim();
            if (extra2) return extra2;
            const meta = parseExtra3(item.extra3);
            const billMonth = String(meta?.billMonth || meta?.yearMonth || '').trim();
            const utilityType = String(meta?.utilityType || '').trim() || 'utility';
            const accountNo = String(meta?.accountNo || '').trim() || 'account';
            if (/^\d{4}-\d{2}$/.test(billMonth)) {
                const [y, m] = billMonth.split('-');
                const probe = new Date(Number(y), Number(m) - 1, 1);
                const monthName = probe.toLocaleDateString('en-GB', { month: 'long' });
                return `${monthName} bill payment day on ${utilityType} on the ${accountNo}, please pay the bill`;
            }
            return 'Utility bill payment day, please pay the bill';
        }
        case 'Utility Bill Payment':
            return 'Utility Bill Payment — Review / Pay';
        case 'Utility Entry Status Change':
            return 'Utility Activate / Deactivate Request';
        case 'Attendance Off Day Work':
            return (
                sanitizeNotificationText(item.extra2 || item.message || '') ||
                'Worked on a Sunday, weekly off, or holiday'
            );
        case 'Profile HR Submit Reminder':
            return (
                sanitizeNotificationText(item.extra1 || '') ||
                'You edited but HR approval not added. Send for HR approval for updation.'
            );
        case 'Salary Enrollment':
            return salaryEnrollmentInboxTitle(item);
        case 'Salary Month Open':
            return sanitizeNotificationText(item.extra1 || '') || 'Complete the salary process and payment';
        case 'Salary DMF Approval': {
            const raw = String(item.extra1 || '').trim();
            const cleaned = raw
                .replace(/\s*payroll DMF is waiting on\s*/i, ' payroll waiting for ')
                .replace(/\s*DMF is waiting on\s*/i, ' payroll waiting for ')
                .replace(/\bDMF\b/gi, '')
                .replace(/\s{2,}/g, ' ')
                .replace(/\s+\./g, '.')
                .trim();
            return cleaned || 'Payroll waiting for approval';
        }
        case 'Vehicle Service Request': {
            const e1 = sanitizeNotificationText(item.extra1 || '');
            const title = e1 || 'Vehicle Service Request';
            return appendVehicleServiceStageToTitle(title, item);
        }
        case 'Vehicle Handover Images Missing':
            return (
                sanitizeNotificationText(item.extra2 || item.extra1 || '') ||
                'Images were not added. This handover cannot go to the next step. Do not update without images.'
            );
        case 'Vehicle Access Fuel Reminder': {
            const e1 = sanitizeNotificationText(item.extra1 || '');
            return e1 || 'Assigned vehicles have to add this month monthly limit';
        }
        case 'Vehicle Excess Fuel Limit':
            return sanitizeNotificationText(item.extra1 || '') || 'Excess fuel limit check';
        case 'Vehicle Off Day Km':
            return sanitizeNotificationText(item.extra1 || '') || 'Weekend or holiday kilometer check';
        case 'Vehicle Excess Km Approval':
            return sanitizeNotificationText(item.extra1 || '') || 'Excess fuel limit approval';
        case 'Vehicle Value Missing':
        case 'Asset Value Missing':
            return sanitizeNotificationText(item.extra1 || '') || type;
        case 'Asset Assignment Escalation':
            return (
                sanitizeNotificationText(item.extra2 || '') ||
                'This user is not responding. You can force assign him or return the assignment.'
            );
        case 'Asset Leave': {
            const leaveTitle = sanitizeNotificationText(item.extra1 || '');
            if (/is complete leave take action/i.test(leaveTitle)) return leaveTitle;
            return type || 'Asset Leave';
        }
        case 'Work Order Project':
            return sanitizeNotificationText(item.extra1 || '') || 'New work order created';
        case 'Work Order Checklist':
            return sanitizeNotificationText(item.extra1 || '') || 'Work order checklist';
        case 'Work Order LPO':
        case 'Work Order LPO Attachment':
        case 'Work Order LPO Approval':
            return sanitizeNotificationText(item.extra1 || '') || 'LPO was not filled';
        case 'Work Order Vendor LPO':
            return sanitizeNotificationText(item.extra1 || '') || 'Vendor LPO approval';
        case 'Work Order Actual BOQ':
            return sanitizeNotificationText(item.extra1 || '') || 'Actual BOQ';
        case 'Work Order Actual BOQ Update':
            return sanitizeNotificationText(item.extra1 || '') || 'Actual BOQ update';
        case 'Work Order MOM':
            return sanitizeNotificationText(item.extra1 || '') || 'MOM approval';
        case 'Inventory Bill Draft':
            return sanitizeNotificationText(item.extra1 || item.subjectName || '') || 'Draft bill';
        case 'Fine':
        case 'Group Fine Request': {
            const hint = sanitizeNotificationText(item.extra2 || '');
            if (/draft/i.test(hint)) return hint;
            return sanitizeNotificationText(item.extra1 || '') || type;
        }
        default:
            return expiryTitle || type || 'Request';
    }
}

function baseRow(item = {}, index = 0) {
    const type = String(item.requestType || item.type || '').trim();
    const meta = parseExtra3(item.extra3);
    // Prefer DashboardAction _id (actionId / dashboardActionId). Falling back to request
    // subject id alone collides when one employee has multiple expiry reminders.
    const stableActionId =
        item.dashboardActionId || item.actionId || item._id || null;
    const subjectId = item.id || item.requestId || item.requestObjectId || '';
    const serviceHint = String(meta?.serviceRecordId || meta?.oilStage || meta?.historyId || '')
        .trim()
        .slice(0, 48);
    const extraHint = String(item.extra1 || item.extra2 || '')
        .trim()
        .slice(0, 96);
    const key = stableActionId
        ? `${String(stableActionId)}:${type}${serviceHint ? `:${serviceHint}` : ''}`
        : `${String(subjectId || 'row')}:${type}:${serviceHint || extraHint}:${index}`;
    const created = notificationCreatedAt(item);
    const requestedDate = created ? created.toISOString() : null;

    return {
        key,
        title: buildUnderstandableNotificationTitle(item) || type || 'Request',
        source: String(
            item.subjectName ||
            item.requestedByName ||
            item.requestedBy ||
            item.source ||
            '',
        ).trim(),
        category: String(item.extra2 || item.extra1 || '').trim() || 'Pending task',
        highlight: '',
        entityName: String(
            item.entityName ||
            item.asset?.name ||
            meta?.utilityType ||
            meta?.entityName ||
            '',
        ).trim(),
        entityId: String(
            item.entityDisplayId ||
            item.asset?.assetId ||
            item.primaryAssetId ||
            meta?.entryId ||
            meta?.batchId ||
            '',
        ).trim(),
        status: String(
            item.status ||
            item.approvalStatus ||
            item.loan?.approvalStatus ||
            item.loan?.status ||
            'Pending',
        ).trim() || 'Pending',
        requestedDate,
        href: '',
        iconVariant: resolveNotificationIconVariant(type),
        raw: item,
    };
}

/** Fix UTF-8 mojibake / normalize dash separators in notification text. */
function sanitizeNotificationText(value = '') {
    return String(value || '')
        .replace(/â€”/g, '—')
        .replace(/â€“/g, '–')
        .replace(/\u00a0/g, ' ')
        .trim();
}

/**
 * Secondary line: what account / bill, plus the action hint from extra2.
 */
function buildUtilityCategoryLine(item = {}) {
    const type = String(item.type || item.requestType || '').trim();
    const e1 = sanitizeNotificationText(item.extra1 || '');
    const e2 = sanitizeNotificationText(item.extra2 || '');
    if (type === 'Salary Enrollment') {
        return (
            rewriteSalaryEnrollmentInboxCopy(e1) ||
            rewriteSalaryEnrollmentInboxCopy(e2) ||
            'Enrolment waiting for HR approval.'
        );
    }
    if (type === 'Vehicle Service Request') {
        return e2 || e1 || 'Pending task';
    }
    if (type === 'Utility Bill Payment Reminder') {
        return e1 || e2 || 'Pending utility task';
    }
    if (type === 'Asset Leave' && /is complete leave take action/i.test(e1)) {
        return e2 && e2 !== e1 ? e2 : '';
    }
    if (type === 'Work Order Project') {
        return e2 || 'A project task is waiting for the project coordinator.';
    }
    if (type === 'Work Order Checklist') {
        return e2 || 'Open the work order checklist.';
    }
    if (type === 'Work Order LPO' || type === 'Work Order LPO Attachment' || type === 'Work Order LPO Approval') {
        return e2 || 'LPO number, date and value were left empty.';
    }
    if (type === 'Work Order Vendor LPO') {
        return e2 || 'Open the notification to approve this purchase order.';
    }
    if (type === 'Work Order Actual BOQ') {
        return e2 || 'Open the notification to approve or reject.';
    }
    if (type === 'Work Order Actual BOQ Update') {
        return e2 || 'Open the notification to approve or reject this update.';
    }
    if (type === 'Work Order MOM') {
        return e2 || 'Open the notification to approve or reject the MOM.';
    }
    if (type === 'Work Order MR' || /^Work Order MR \d+$/.test(type)) {
        return e2 || 'Open the notification to approve or reject the material request.';
    }
    if (type === 'Inventory Bill Draft') {
        return e2 || 'Bill you created is on draft. Submit it.';
    }
    const isUtility =
        type === 'Utility Contract Expiry' ||
        type === 'Utility Bill Payment Reminder' ||
        type === 'Utility Bill Payment' ||
        type === 'Utility Entry Status Change';
    if (!isUtility) return e1 || e2 || 'Pending task';

    if (e1 && e2 && e2 !== e1) return `${e1} — ${e2}`;
    return e1 || e2 || 'Pending utility task';
}

function groupedBulkAssetIds(item = {}) {
    const meta = parseExtra3(item.extra3);
    return []
        .concat(item.bulkAssetIds || [])
        .concat(item.bulkAssets || [])
        .concat(meta?.bulkAssetIds || [])
        .concat(meta?.assetIds || [])
        .map((value) => String(value?._id || value?.id || value || '').trim())
        .filter(Boolean);
}

/** Bulk inbox rows stay one card. They do not list each added asset or the total count. */
function isGroupedBulkAssetNotification(item = {}) {
    const meta = parseExtra3(item.extra3);
    const extra1 = String(item.extra1 || '').trim();
    const ids = groupedBulkAssetIds(item);
    if (item.isBulk && (ids.length > 1 || Number(meta?.totalAssets) > 1)) return true;
    if (meta?.isBulkAssignment === true) return true;
    if (meta?.isBulkCreation === true && ids.length > 1) return true;
    if (meta?.isBulk === true && (ids.length > 1 || Number(meta?.totalAssets) > 1)) return true;
    return /^bulk\s+/i.test(extra1);
}

function compactBulkAssetLabel(extra1 = '') {
    let label = sanitizeNotificationText(extra1);
    if (!label) return 'Bulk request';
    label = label.replace(/\s*\(\s*\d+\s+assets?\s*\)/gi, '');
    label = label.replace(/\s*\(\s*\d+\s*\)/gi, '');
    const colon = label.indexOf(':');
    if (colon > 0) label = label.slice(0, colon);
    label = label.replace(/\s+[—–-]\s+.*$/, '').trim();
    return label || 'Bulk request';
}

function hideBulkAssetDetails(row, item = {}) {
    if (!isGroupedBulkAssetNotification(item)) return row;
    row.category = compactBulkAssetLabel(item.extra1 || row.category);
    row.entityName = '';
    row.entityId = '';
    row.highlight = '';
    return row;
}

/** Dashboard / page-bell notification item → inbox row. */
export function mapDashboardNotificationToRow(item = {}, index = 0) {
    const row = baseRow(item, index);
    const type = String(item.type || item.requestType || '').trim();
    row.title = sanitizeNotificationText(
        buildUnderstandableNotificationTitle(item) || type || row.title,
    );
    row.category = buildUtilityCategoryLine(item) || row.category;
    if (item.extra2 && !/Utility/.test(type)) {
        const e2 = sanitizeNotificationText(item.extra2);
        if (/exp|expiry|due/i.test(e2)) row.highlight = e2;
    }
    hideBulkAssetDetails(row, item);
    return applyReassignedTaskNotice(row, item);
}

/** Generic pending-inbox API row (Fine / Reward / Payment). */
export function mapPendingInboxToRow(item = {}, index = 0) {
    const row = baseRow(item, index);
    const type = String(item.requestType || item.type || '').trim();
    row.title = sanitizeNotificationText(
        buildUnderstandableNotificationTitle(item) || type || row.title,
    );
    row.category = buildUtilityCategoryLine(item) || row.category;
    return applyReassignedTaskNotice(row, item);
}

/** Asset pending-inbox API row. */
export function mapAssetPendingInboxToRow(item = {}, index = 0) {
    const row = baseRow(item, index);
    const type = String(item.requestType || item.type || '').trim();
    row.title = sanitizeNotificationText(
        buildUnderstandableNotificationTitle(item) || type || row.title,
    );
    row.category = buildUtilityCategoryLine(item) || row.category;
    if (!isGroupedBulkAssetNotification(item)) {
        if (item.asset?.name) row.entityName = String(item.asset.name).trim();
        if (item.asset?.assetId) row.entityId = String(item.asset.assetId).trim();
    }
    if (type === 'Vehicle Value Missing' || type === 'Asset Value Missing') {
        row.source = '';
        row.category = '';
        row.entityName = '';
        row.entityId = '';
    }
    hideBulkAssetDetails(row, item);
    return applyReassignedTaskNotice(row, item);
}
