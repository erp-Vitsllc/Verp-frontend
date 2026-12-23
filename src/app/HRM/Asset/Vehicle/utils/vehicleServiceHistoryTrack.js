/**
 * Service Workflow History.
 * Each completed action is kept with the date and time stored when it happened.
 * A later approval or rejection adds a new line. It does not rewrite an earlier line.
 * The last line, while the service is open, is who the step is pending with.
 */

import { normalizeMongoId, parseVehicleServiceRemark, vehicleServiceTypeKey } from '../components/vehicleServiceUtils';
import { adminEnteredTheServiceDetails, serviceInitiatorName, serviceStartLines, vehicleServiceInitiated } from './vehicleServiceFlowStep';
import { resolveShopServiceFlowchartActors } from './vehicleShopServiceWorkflowActors';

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

function isInitiateDone(remark, service) {
    return vehicleServiceInitiated(remark, service);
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

/** A stored calendar date has no click time. UTC midnight is that date, not 4:00 AM. */
function clockInstant(value) {
    if (value == null || value === '') return null;
    const raw = value instanceof Date ? value.toISOString() : String(value).trim();
    if (!raw || /^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return null;
    if (
        date.getUTCHours() === 0 &&
        date.getUTCMinutes() === 0 &&
        date.getUTCSeconds() === 0 &&
        date.getUTCMilliseconds() === 0
    ) {
        return null;
    }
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
    if (action === 'recall') return 'recall';
    if (action === 'cancel' || action === 'cancelled' || action === 'canceled') return 'cancel';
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
            action: String(item?.action || item?.type || '').toLowerCase(),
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

/** Admin cancel is stored as a reject on the admin step. The history status must still say Cancelled. */
function historyRowCancelled(row) {
    if (row?.kind === 'cancel') return true;
    if (row?.kind !== 'reject') return false;
    const action = String(row.action || '').toLowerCase();
    if (action === 'cancel' || action === 'cancelled' || action === 'canceled') return true;
    if (rejectLabel(row.stage) === 'Cancelled') return true;
    return /^cancelled\b/i.test(String(row.note || ''));
}

function historyLabel(row, oil) {
    const who = row.byName || '';
    if (row.kind === 'recall') return 'Recalled to Admin';
    if (row.kind === 'fine') return 'Vehicle Damage Fine';
    if (row.kind === 'cancel' || historyRowCancelled(row)) return 'Cancelled';
    if (row.kind === 'reject') return rejectLabel(row.stage);
    if (!oil) {
        if (row.kind === 'initiate') return 'Initiate';
        if (row.kind === 'admin') return `Approved by ${who || 'Admin'}`;
        if (row.kind === 'hr') return 'HR approval';
        if (row.kind === 'accounts') return 'Accounts approval';
        if (row.kind === 'schedule') return 'Schedule service';
        if (row.kind === 'complete') return 'Complete service';
        if (row.kind === 'payment') return 'Zoho payment update';
        return `Approved by ${who || 'the assignee'}`;
    }
    if (row.kind === 'initiate') return 'Initiate Service';
    if (row.kind === 'admin') return 'Vehicle Admin Review';
    if (row.kind === 'hr') return 'HR Service Approval';
    if (row.kind === 'accounts') return 'Accounts Approval';
    if (row.kind === 'schedule') return 'Vehicle Service Schedule';
    if (row.kind === 'complete') return 'Complete Vehicle Service';
    if (row.kind === 'payment') return 'Accounts & Payment';
    return who ? 'Vehicle Admin Review' : 'Update';
}

function historyDetail(row) {
    if (row.kind === 'reject' || row.kind === 'cancel') {
        const by = row.byName ? `By ${row.byName}` : '';
        return [by, row.note].filter(Boolean).join('. ') || (historyRowCancelled(row) ? 'Cancelled' : 'Rejected');
    }
    if (row.kind === 'hr' || row.kind === 'accounts' || row.kind === 'admin' || row.kind === 'complete' || row.kind === 'schedule') {
        return row.byName ? `By ${row.byName}` : '';
    }
    if (row.kind === 'recall') return row.note || 'Task returned from HR. Pending with Vehicle Admin';
    if (row.kind === 'initiate') return 'Service request sent';
    return row.note || '';
}

function pendingLine(stage, remark, scheduleDone, workFinished, oil, service) {
    const resend = String(remark.awaitingResendStep || '').toLowerCase();
    const step = resend || String(stage || '').toLowerCase();
    const names = oil
        ? {
            initiate: 'Initiate Service',
            hr: 'HR Service Approval',
            accounts: 'Accounts Approval',
            payment: 'Accounts & Payment',
            schedule: 'Vehicle Service Schedule',
            complete: 'Complete Vehicle Service',
            admin: 'Vehicle Admin Review',
        }
        : {
            initiate: 'Initiate',
            hr: 'HR approval',
            accounts: 'Accounts approval',
            payment: 'Zoho payment update',
            schedule: 'Schedule service',
            complete: 'Complete service',
            admin: 'Vehicle Admin Review',
        };
    // pending/draft after create means the request is waiting on Vehicle Admin Review, not Initiate.
    if (!isInitiateDone(remark, service) || step === 'initiate') {
        return { label: names.initiate, detail: 'Add the service details, then send to Vehicle Admin Review' };
    }
    if (adminEnteredTheServiceDetails(remark) && (step === 'admin' || step === 'pending_admin_officer')) {
        return { label: names.hr, detail: 'Send to HR approval' };
    }
    if (step === 'hr' || step === 'pending_hr') {
        return { label: names.hr, detail: 'Send to HR approval' };
    }
    if (step === 'payment' || step === 'pending_billing' || ((step === 'accounts' || step === 'pending_accounts') && workFinished)) {
        return { label: names.payment, detail: 'Send to Accounts payment' };
    }
    if (step === 'accounts' || step === 'pending_accounts') {
        return { label: names.accounts, detail: 'Send to Accounts approval' };
    }
    if (step === 'schedule' || (step === 'scheduled_service' && !scheduleDone && resend !== 'complete')) {
        return { label: names.schedule, detail: 'Set the garage and the service dates' };
    }
    if (step === 'complete' || step === 'pending_admin_return' || (step === 'scheduled_service' && scheduleDone)) {
        return { label: names.complete, detail: 'Complete the service' };
    }
    const rejectedFrom = String(remark.workflowRejectedFrom || '').toLowerCase();
    if (remark.awaitingResend && (rejectedFrom === 'accounts' || rejectedFrom === 'pending_accounts')) {
        return { label: names.admin, detail: 'Correct the request and resubmit to Accounts' };
    }
    return { label: names.admin, detail: 'Send to HR approval' };
}

function completedNextAction(kind, oil) {
    if (kind === 'initiate') return 'Sent to Vehicle Admin Review';
    if (kind === 'admin' || kind === 'approve') return 'Sent to HR approval';
    if (kind === 'hr') return 'Sent to Accounts approval';
    if (kind === 'accounts') return 'Sent to Vehicle Service Schedule';
    if (kind === 'schedule') return 'Sent to Complete Vehicle Service';
    if (kind === 'complete') return oil ? 'Sent to Accounts payment' : 'Sent to Zoho payment';
    if (kind === 'payment') return 'Service completed';
    if (kind === 'cancel') return 'Service cancelled';
    if (kind === 'reject' || kind === 'recall') return 'Returned to Vehicle Admin Review';
    return '';
}

function pendingActorName(label, actors, requester) {
    const text = String(label || '').toLowerCase();
    if (text.includes('initiate')) return requester || actors.adminOfficer;
    if (text.includes('hr')) return actors.hr;
    if (text.includes('account') || text.includes('payment')) return actors.accounts;
    return actors.adminOfficer;
}

function toEvent(row, index) {
    const cancelled = historyRowCancelled(row);
    const rejected = row.kind === 'reject' || cancelled;
    const pending = row.kind === 'pending';
    return {
        id: `service-history-${row.kind}-${index}`,
        kind: 'workflow',
        stepNumber: index + 1,
        label: row.label,
        badge: cancelled ? 'Cancelled' : rejected ? 'Rejected' : pending ? 'Pending' : 'Completed',
        badgeVariant: rejected ? 'rejected' : pending ? 'pending' : 'approved',
        actor: row.actor || row.byName || '',
        date: row.at || null,
        detail: row.detail || '',
        titleEmphasis: Boolean(row.titleEmphasis),
        connectorGreen: !rejected && !pending,
        isLast: false,
    };
}

export function buildVehicleServiceHistoryEvents(asset, service, flowchartRows = []) {
    const remark = parseVehicleServiceRemark(service) || {};
    const serviceType = String(service?.serviceType || vehicleServiceTypeKey(service) || '').trim();
    const { stage, history, wf } = resolveWorkflow(asset, service);
    const activityLogs = [
        ...(Array.isArray(remark.oilActivityLog) ? remark.oilActivityLog : []),
        ...(Array.isArray(remark.tireActivityLog) ? remark.tireActivityLog : []),
        ...(Array.isArray(remark.mechanicalActivityLog) ? remark.mechanicalActivityLog : []),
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

    const started = isInitiateDone(remark, service);
    const namedRemark = {
        ...remark,
        initiatedByName: requester,
        requestedByName: requester || remark.requestedByName,
    };
    const adminCreated = adminEnteredTheServiceDetails({ ...namedRemark, awaitingResend: false });
    const createdLog = [...activityLogs].reverse().find((row) => (
        /created|initiated/i.test(String(row?.type || '')) || /created|initiated/i.test(String(row?.note || ''))
    ));
    const initiateAt = clockInstant(remark.initiatedAt)
        || clockInstant(createdLog?.at)
        || clockInstant(service?.createdAt)
        || timestampOrNull(remark.initiatedAt || service?.createdAt || service?.date);
    const createdAt = clockInstant(remark.oilServiceInitiatedAt || remark.assignmentSubmittedAt)
        || initiateAt;
    const oil = serviceType === 'Oil Service' || serviceType === 'Tire Change' || serviceType === 'Mechanical Work' || serviceType === 'Body Work' || serviceType === 'Accident Repair' || serviceType === 'Car Wash';
    const actors = resolveShopServiceFlowchartActors(flowchartRows);
    const reviewer = cleanName(
        remark.adminOfficerAcceptedByName || remark.detailsEnteredByName || remark.submittedByName,
    );
    const opening = !oil && started
        ? serviceStartLines(namedRemark, service).filter((line) => !String(line).startsWith('Approval by'))
        : [];
    const followLines = opening.filter(
        (line) => !/^Initiated by\b/i.test(line) && !/^Initiated and created by\b/i.test(line),
    );
    const captionRows = started
        ? [
            {
                kind: 'initiate',
                at: initiateAt || createdAt,
                actor: requester,
                label: oil ? 'Initiate Service' : 'Initiate',
                detail: '',
                titleEmphasis: true,
                fixedLabel: true,
            },
            ...(oil && adminCreated
                ? [{
                    kind: 'admin',
                    at: createdAt || initiateAt,
                    actor: reviewer || requester,
                    label: 'Vehicle Admin Review',
                    detail: '',
                    fixedLabel: true,
                }]
                : followLines.map((label) => ({
                    kind: 'initiate',
                    at: createdAt || initiateAt,
                    label,
                    detail: '',
                    fixedLabel: true,
                }))),
        ]
        : [];
    let skippedOpeningAdmin = false;
    const kept = [];
    rows.forEach((row) => {
        if (row.kind === 'initiate') return;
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
                actor: oil ? (row.byName || '') : '',
                label: oil ? 'Vehicle Admin Review' : `Approval by ${row.byName || 'Admin'}`,
                detail: '',
            });
            return;
        }
        kept.push(row);
    });

    const events = [...captionRows, ...kept].map((row) => ({
        ...row,
        label: row.fixedLabel ? row.label : historyLabel(row, oil),
        detail: row.fixedLabel ? row.detail || '' : historyDetail(row),
    }));

    if (scheduleDone && !events.some((row) => row.kind === 'schedule')) {
        const scheduler = cleanName(remark.garageSubmittedByName);
        const scheduleRow = {
            kind: 'schedule',
            at: timestampOrNull(
                remark.garageSubmittedAt
                || remark.oilServiceScheduledAt
                || remark.serviceScheduleCompletedAt
                || wf?.garageSubmittedAt
                || remark.serviceStartDate,
            ),
            actor: scheduler,
            label: oil ? 'Vehicle Service Schedule' : 'Schedule service',
            detail: scheduler ? `By ${scheduler}` : '',
            fixedLabel: true,
        };
        const later = events.findIndex((row) => row.kind === 'complete' || row.kind === 'payment' || row.kind === 'fine');
        if (later >= 0) events.splice(later, 0, scheduleRow);
        else events.push(scheduleRow);
    }

    if (!started) {
        if (!cancelled) {
            events.push({
                kind: 'pending',
                label: oil ? 'Initiate Service' : 'Initiate',
                detail: 'Add the service details, then send to Vehicle Admin Review',
                actor: requester,
                at: initiateAt || createdAt,
            });
        }
    } else if (!cancelled && !closed) {
        const pending = pendingLine(stage, remark, scheduleDone, workFinished, oil, service);
        const previousAt = events.length ? events[events.length - 1].at : initiateAt || createdAt;
        events.push({
            kind: 'pending',
            label: pending.label,
            detail: pending.detail,
            actor: pendingActorName(pending.label, actors, requester),
            at: previousAt || null,
        });
    }

    events.forEach((row) => {
        if (row.kind === 'pending') return;
        if (!row.actor && row.byName) row.actor = row.byName;
        if (historyRowCancelled(row)) {
            row.detail = [row.note, completedNextAction('cancel', oil)].filter(Boolean).join('. ');
            return;
        }
        if (row.kind === 'reject') {
            row.detail = [row.note, completedNextAction('reject', oil)].filter(Boolean).join('. ');
            return;
        }
        if (!row.detail || /^By\s+/i.test(row.detail)) {
            if ((row.kind === 'admin' || row.kind === 'approve') && /accounts/i.test(row.note || '')) {
                row.detail = 'Sent to Accounts approval';
            } else {
                row.detail = completedNextAction(row.kind, oil);
            }
        }
    });

    const built = events.map((row, index) => toEvent(row, index));
    built.forEach((row, index) => {
        row.isLast = index === built.length - 1;
    });
    return built;
}
