/**
 * Service Workflow History.
 * Each completed action is kept with the date and time stored when it happened.
 * A later approval or rejection adds a new line. It does not rewrite an earlier line.
 * The last line, while the service is open, is who the step is pending with.
 */

import { normalizeMongoId, parseVehicleServiceRemark, vehicleServiceTypeKey } from '../components/vehicleServiceUtils';
import { adminEnteredTheServiceDetails, serviceInitiatorName, serviceStartLines } from './vehicleServiceFlowStep';

export const SERVICE_HISTORY_PAYING_SUBTITLE =
    'Initiate, Admin Review, HR, Accounts, Schedule, Complete, Payment and bill';

export const SERVICE_HISTORY_WARRANTY_SUBTITLE = SERVICE_HISTORY_PAYING_SUBTITLE;

function cleanName(value) {
    let cleaned = String(value || '')
        .replace(/\s*\([^)]*\)\s*$/, '')
        .trim();
    if (!cleaned) return '';
    const lower = cleaned.toLowerCase();
    if (lower === 'user' || lower === 'system' || lower === '—' || lower === '-') return '';
    if (/^[a-fA-F0-9]{24}$/.test(cleaned)) return '';
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2 && parts[0].toLowerCase() === parts[1].toLowerCase()) {
        return parts[0];
    }
    return parts.join(' ');
}

function hasText(value) {
    return Boolean(String(value || '').trim());
}

function resolveWorkflow(asset, service) {
    const serviceId = normalizeMongoId(service?._id);
    const activeWf = asset?.activeServiceWorkflow || {};
    const wfMatch = normalizeMongoId(activeWf.serviceRecordId) === serviceId;
    const snap = service?.workflowSnapshot;
    const remark = parseVehicleServiceRemark(service) || {};
    const activeHistory = wfMatch && Array.isArray(activeWf.history) ? activeWf.history : [];
    const snapHistory = Array.isArray(snap?.history) ? snap.history : [];
    const history = activeHistory.length >= snapHistory.length ? activeHistory : snapHistory;
    const stage = String(
        (wfMatch && activeWf.stage) || snap?.stage || remark.workflowStage || '',
    ).toLowerCase();
    return { stage, history, wf: wfMatch ? activeWf : {} };
}

function isInitiateDone(remark) {
    const status = String(remark.requestStatus || '').toLowerCase();
    if (status === 'submitted') return true;
    if (hasText(remark.assignmentSubmittedAt)) return true;
    if (hasText(remark.oilServiceInitiatedAt)) return true;
    return false;
}

function isScheduleDone(remark, wf, serviceType) {
    if (serviceType === 'Oil Service') {
        const garage = String(remark.garageName || remark.vendorName || '').trim();
        const location = String(remark.garageLocation || '').trim();
        const contact = String(remark.garageContact || '').trim();
        const start = String(remark.serviceStartDate || remark.scheduledServiceDate || '').trim();
        const end = String(remark.serviceEndDate || remark.nextChangeMonth || '').trim();
        const submitted = String(remark.requestStatus || '').toLowerCase() === 'submitted';
        return submitted && Boolean(garage && location && contact && start && end);
    }
    return Boolean(hasText(remark.garageSubmittedByName) || remark.garageSubmittedAt || wf?.garageSubmittedAt);
}

function timestampOrNull(value) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString();
}

export function vehicleServiceHistorySubtitle(service) {
    if (String(service?.serviceType || vehicleServiceTypeKey(service) || '').trim() === 'Car Wash') {
        return 'Initiate, Admin Review, HR, Accounts, Schedule, Complete, Payment and bill';
    }
    return SERVICE_HISTORY_PAYING_SUBTITLE;
}

function historyKind(row) {
    const action = String(row?.action || row?.type || '').toLowerCase();
    const stage = String(row?.stage || '').toLowerCase();
    const note = String(row?.note || '');
    if (action === 'reject' || action === 'rejected') return 'reject';
    if (action === 'approve' || action.endsWith('_approved')) {
        if (stage.includes('hr') || action === 'hr_approved' || /hr approved/i.test(note)) return 'hr';
        if (stage.includes('account') || action.includes('accounts') || /accounts approved/i.test(note)) return 'accounts';
        if (stage.includes('billing') || action === 'zoho_bill_created' || /payment|invoice|zoho/i.test(note)) return 'payment';
        if (stage.includes('admin') || /admin/i.test(note)) return 'admin';
        if (/complet/i.test(note)) return 'complete';
        return 'approve';
    }
    if (/initiated|service logged/i.test(note)) return 'initiate';
    if (['scheduled', 'schedule_submitted', 'schedule_resubmitted', 'service_scheduled'].includes(action)) return 'schedule';
    if (action === 'completed' || action === 'service_completed') return 'complete';
    if (action === 'zoho_bill_created') return 'payment';
    return '';
}

function sameActor(left, right) {
    const a = String(left || '').trim().toLowerCase();
    const b = String(right || '').trim().toLowerCase();
    if (!a || !b) return true;
    return a === b;
}

function collapseRepeatedActions(rows) {
    const kept = [];
    rows.forEach((row) => {
        let priorIndex = -1;
        for (let index = kept.length - 1; index >= 0; index -= 1) {
            if (kept[index].kind === row.kind && sameActor(kept[index].byName, row.byName)) {
                priorIndex = index;
                break;
            }
        }
        if (priorIndex >= 0) {
            const prior = kept[priorIndex];
            const gap = Math.abs(new Date(row.at).getTime() - new Date(prior.at).getTime());
            const somethingBetween = kept.slice(priorIndex + 1).some((item) => item.kind !== row.kind);
            if (gap < 2 * 60 * 1000 && !somethingBetween) return;
        }
        kept.push(row);
    });
    return kept;
}

function storedHistoryRows(history, activityLogs) {
    const rows = [];
    const push = (item) => {
        const kind = historyKind(item);
        const at = timestampOrNull(item?.at);
        if (!kind || !at) return;
        rows.push({
            kind,
            at,
            byName: cleanName(item?.byName),
            note: String(item?.note || '').trim(),
            stage: String(item?.stage || '').toLowerCase(),
        });
    };
    (history || []).forEach(push);
    (activityLogs || []).forEach(push);
    rows.sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime());
    return collapseRepeatedActions(rows);
}

function stampRow(kind, at, byName, note) {
    const when = timestampOrNull(at);
    if (!when) return null;
    return { kind, at: when, byName: cleanName(byName), note: String(note || '').trim(), stage: '' };
}

function legacyStampRows(remark) {
    const rows = [
        stampRow('initiate', remark.oilServiceInitiatedAt, remark.requestedByName || remark.createdByName, ''),
        stampRow('admin', remark.adminOfficerAcceptedAt, remark.adminOfficerAcceptedByName, ''),
        stampRow('hr', remark.hrReviewApprovedAt || remark.hrApprovedAt || remark.hrScheduleApprovedAt || remark.hrOnServiceApprovedAt, remark.hrReviewApprovedByName || remark.hrApprovedByName || remark.hrScheduleApprovedByName, ''),
        stampRow('accounts', remark.accountsQuoteApprovedAt || remark.accountsGarageApprovedAt || remark.accountsApprovedAt, remark.accountsQuoteApprovedByName || remark.accountsGarageApprovedByName || remark.accountsApprovedByName, ''),
        stampRow('schedule', remark.garageSubmittedAt || remark.oilServiceScheduledAt, remark.garageSubmittedByName, ''),
        stampRow('complete', remark.vehicleServiceCompletedAt || remark.oilServiceEndedAt, remark.serviceCompletedByName, ''),
        stampRow('payment', remark.accountsPaymentApprovedAt || remark.zohoBillCreatedAt, remark.accountsPaymentApprovedByName, ''),
        stampRow('fine', remark.vehicleDamageFinesCreatedAt, '', ''),
    ];
    return rows.filter(Boolean);
}

function rejectLabel(stage) {
    const name = String(stage || '').toLowerCase();
    if (name.includes('account') || name.includes('billing') || name === 'payment') return 'Accounts rejected';
    if (name.includes('hr')) return 'HR rejected';
    if (name.includes('admin')) return 'Cancelled';
    return 'Rejected';
}

function historyLabel(row) {
    const who = row.byName || '';
    if (row.kind === 'initiate') return `Initiated by ${who || 'Employee'}`;
    if (row.kind === 'admin') return `Approved by ${who || 'Admin'}`;
    if (row.kind === 'hr') return 'HR approval';
    if (row.kind === 'accounts') return 'Accounts approval';
    if (row.kind === 'schedule') return 'Service scheduled';
    if (row.kind === 'complete') return 'Service completed';
    if (row.kind === 'payment') return 'Payment and bill';
    if (row.kind === 'fine') return 'Vehicle Damage Fine';
    if (row.kind === 'reject') return rejectLabel(row.stage);
    return `Approved by ${who || 'the assignee'}`;
}

function historyDetail(row) {
    if (row.kind === 'reject') {
        const by = row.byName ? `By ${row.byName}` : '';
        return [by, row.note].filter(Boolean).join('. ') || 'Rejected';
    }
    if (row.kind === 'hr' || row.kind === 'accounts' || row.kind === 'admin' || row.kind === 'complete' || row.kind === 'schedule') {
        return row.byName ? `By ${row.byName}` : '';
    }
    if (row.kind === 'initiate') return 'Service request sent';
    return row.note || '';
}

function pendingLine(stage, remark, scheduleDone, workFinished) {
    const resend = String(remark.awaitingResendStep || '').toLowerCase();
    const step = resend || String(stage || '').toLowerCase();
    if (!isInitiateDone(remark) || step === 'initiate' || step === 'pending' || step === 'draft') {
        return { label: 'Pending on service initiation', detail: 'Add the service details, then send' };
    }
    if (adminEnteredTheServiceDetails(remark) && (step === 'admin' || step === 'pending_admin_officer')) {
        return { label: 'Pending on HR approval', detail: 'HR must approve' };
    }
    if (step === 'hr' || step === 'pending_hr') {
        return { label: 'Pending on HR approval', detail: 'HR must approve' };
    }
    if (step === 'payment' || step === 'pending_billing' || ((step === 'accounts' || step === 'pending_accounts') && workFinished)) {
        return { label: 'Pending on Accounts payment', detail: 'Accounts submits the invoice and cost allocation' };
    }
    if (step === 'accounts' || step === 'pending_accounts') {
        return { label: 'Pending on Accounts approval', detail: 'Accounts must approve' };
    }
    if (step === 'schedule' || (step === 'scheduled_service' && !scheduleDone && resend !== 'complete')) {
        return { label: 'Pending on service schedule', detail: 'Admin Officer sets the garage and the service dates' };
    }
    if (step === 'complete' || step === 'pending_admin_return' || (step === 'scheduled_service' && scheduleDone)) {
        return { label: 'Pending on service completion', detail: 'Admin Officer completes the service' };
    }
    return { label: 'Pending on Admin approval', detail: 'Enter quotation, cost, and liability, then submit' };
}

function toEvent(row, index) {
    const rejected = row.kind === 'reject';
    const pending = row.kind === 'pending';
    return {
        id: `service-history-${row.kind}-${index}`,
        kind: 'workflow',
        stepNumber: index + 1,
        label: row.label,
        badge: rejected ? 'Rejected' : pending ? 'Pending' : 'Done',
        badgeVariant: rejected ? 'rejected' : pending ? 'pending' : 'approved',
        actor: '',
        date: pending ? null : row.at,
        detail: row.detail || '',
        connectorGreen: !rejected && !pending,
        isLast: false,
    };
}

export function buildVehicleServiceHistoryEvents(asset, service) {
    const remark = parseVehicleServiceRemark(service) || {};
    const serviceType = String(service?.serviceType || vehicleServiceTypeKey(service) || '').trim();
    const { stage, history, wf } = resolveWorkflow(asset, service);
    const activityLogs = [
        ...(Array.isArray(remark.oilActivityLog) ? remark.oilActivityLog : []),
        ...(Array.isArray(remark.tireActivityLog) ? remark.tireActivityLog : []),
    ];
    const stored = storedHistoryRows(history, activityLogs);
    const seen = new Set(stored.map((row) => row.kind));
    const rows = stored.concat(legacyStampRows(remark).filter((row) => !seen.has(row.kind)));
    rows.sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime());

    const requester = serviceInitiatorName(remark, service);
    const scheduleDone = isScheduleDone(remark, wf, serviceType);
    const workFinished =
        String(remark.vehicleServiceCompleted || '').toLowerCase() === 'live' ||
        hasText(remark.vehicleServiceCompletedAt) ||
        hasText(remark.oilServiceEndedAt);
    const cancelled =
        ['cancelled', 'canceled'].includes(String(remark.requestStatus || '').toLowerCase()) ||
        (stage === 'rejected' && !remark.awaitingResend);
    const closed =
        !remark.awaitingResend &&
        !cancelled &&
        (stage === 'billed' ||
            stage === 'complete' ||
            String(remark.billingStatus || '').toLowerCase() === 'billed' ||
            hasText(remark.zohoBillId) ||
            hasText(remark.zohoExpenseId));

    const started = isInitiateDone(remark);
    const namedRemark = {
        ...remark,
        initiatedByName: requester,
        requestedByName: requester || remark.requestedByName,
    };
    const adminCreated = adminEnteredTheServiceDetails({ ...namedRemark, awaitingResend: false });
    const opening = started
        ? serviceStartLines(namedRemark, service).filter((line) => !String(line).startsWith('Approval by'))
        : [];
    const initiateAt = timestampOrNull(remark.initiatedAt || service?.createdAt || service?.date);
    const createdAt = timestampOrNull(remark.oilServiceInitiatedAt || remark.assignmentSubmittedAt || service?.date);
    const captionRows = opening.map((label, index) => ({
        kind: 'initiate',
        at: index === 0 ? initiateAt || createdAt : createdAt || initiateAt,
        byName: '',
        note: '',
        stage: '',
        label,
        detail: '',
        fixedLabel: true,
    }));
    let skippedOpeningAdmin = false;
    const kept = [];
    rows.forEach((row) => {
        if (opening.length && row.kind === 'initiate') return;
        if (row.kind === 'admin' || row.kind === 'approve') {
            const at = new Date(row.at).getTime();
            const afterReject = rows.some((other) => other.kind === 'reject' && new Date(other.at).getTime() < at);
            if (adminCreated && !afterReject && !skippedOpeningAdmin) {
                skippedOpeningAdmin = true;
                return;
            }
            kept.push({
                ...row,
                fixedLabel: true,
                label: `Approval by ${row.byName || 'Admin'}`,
                detail: '',
            });
            return;
        }
        kept.push(row);
    });

    const events = [...captionRows, ...kept].map((row) => ({
        ...row,
        label: row.fixedLabel ? row.label : historyLabel(row),
        detail: row.fixedLabel ? row.detail || '' : historyDetail(row),
    }));

    if (!started) {
        events.unshift({
            kind: 'initiate',
            label: `Initiated by ${requester}`,
            detail: '',
            at: timestampOrNull(remark.initiatedAt || service?.createdAt || service?.date),
            fixedLabel: true,
        });
        if (!cancelled) {
            events.push({
                kind: 'pending',
                label: 'Create by admin',
                detail: 'Enter the service details, then send',
                at: null,
            });
        }
    } else if (!cancelled && !closed) {
        const pending = pendingLine(stage, remark, scheduleDone, workFinished);
        events.push({ kind: 'pending', label: pending.label, detail: pending.detail, at: null });
    }

    const built = events.map((row, index) => toEvent(row, index));
    built.forEach((row, index) => {
        row.isLast = index === built.length - 1;
    });
    return built;
}
