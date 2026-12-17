/**
 * Service Workflow History.
 * Shows the path that actually applies, in order. A step turns green only after it has happened.
 * Waiting steps stay neutral and do not use completed wording.
 *
 * Every service except Car Wash:
 * Initiate → Vehicle Admin Review → HR → Accounts → Schedule → Complete
 * → Accounts payment and bill → Vehicle Damage fine when an employee is liable → closed.
 */

import { normalizeMongoId, parseVehicleServiceRemark, vehicleServiceTypeKey } from '../components/vehicleServiceUtils';
import {
    formatEmployeeName,
    nameFromFlowchartRow,
    pickFlowchartAdminRow,
} from './vehicleHandoverAssignWorkflow';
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

function samePerson(a, b) {
    const left = cleanName(a).toLowerCase();
    const right = cleanName(b).toLowerCase();
    if (!left || !right) return false;
    if (left === right) return true;
    const leftFirst = left.split(' ')[0];
    const rightFirst = right.split(' ')[0];
    return leftFirst.length >= 3 && leftFirst === rightFirst && (left === leftFirst || right === rightFirst);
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
    const remarkStage = String(remark.workflowStage || '').toLowerCase();
    const billingStatus = String(remark.billingStatus || '').toLowerCase();
    const history = Array.isArray(snap?.history)
        ? snap.history
        : Array.isArray(activeWf?.history) && wfMatch
          ? activeWf.history
          : [];

    if (remarkStage === 'pending_billing') {
        return { stage: 'pending_billing', history, wf: wfMatch ? activeWf : {} };
    }
    if (remarkStage === 'billed' || billingStatus === 'billed' || hasText(remark.zohoBillId)) {
        return { stage: 'billed', history, wf: wfMatch ? activeWf : {} };
    }
    if (remarkStage === 'complete' || String(remark.vehicleServiceCompleted || '').toLowerCase() === 'live') {
        return { stage: remarkStage === 'pending_billing' ? 'pending_billing' : 'complete', history, wf: wfMatch ? activeWf : {} };
    }
    if (wfMatch && activeWf?.stage) {
        return { stage: String(activeWf.stage).toLowerCase(), history: Array.isArray(activeWf.history) ? activeWf.history : history, wf: activeWf };
    }
    if (snap && (snap.stage || (Array.isArray(snap.history) && snap.history.length))) {
        return { stage: String(snap.stage || '').toLowerCase(), history, wf: wfMatch ? activeWf : {} };
    }
    const requestStatus = String(remark.requestStatus || '').toLowerCase();
    if (requestStatus === 'draft' || requestStatus === 'pending') {
        return { stage: 'pending', history: [], wf: {} };
    }
    if (requestStatus === 'submitted') {
        return { stage: 'pending_hr', history: [], wf: {} };
    }
    return { stage: remarkStage, history, wf: {} };
}

function lastHistory(history, predicate) {
    const rows = (history || []).filter(predicate);
    return rows.length ? rows[rows.length - 1] : null;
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

function isHrDone(remark, history) {
    if (hasText(remark.hrReviewApprovedAt) || hasText(remark.hrApprovedAt) || hasText(remark.hrScheduleApprovedAt) || hasText(remark.hrOnServiceApprovedAt)) {
        return true;
    }
    return (history || []).some(
        (row) =>
            String(row?.action || '').toLowerCase() === 'approve' &&
            String(row?.stage || '').toLowerCase() === 'pending_hr',
    );
}

function isAccountsDone(remark, history) {
    if (hasText(remark.accountsQuoteApprovedAt) || hasText(remark.accountsGarageApprovedAt) || hasText(remark.accountsApprovedAt)) {
        return true;
    }
    return (history || []).some(
        (row) =>
            String(row?.action || '').toLowerCase() === 'approve' &&
            String(row?.stage || '').toLowerCase() === 'pending_accounts',
    );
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

function rejectTargetKey(rejectStage, rows) {
    const stageName = String(rejectStage || '').toLowerCase();
    const has = (key) => rows.some((row) => row.key === key);
    if ((stageName === 'pending_hr' || stageName === 'hr' || stageName === 'pending_accounts' || stageName === 'accounts') && has('admin')) {
        return 'admin';
    }
    if (stageName === 'pending_billing' && has('complete')) return 'complete';
    if (
        (stageName === 'scheduled' || stageName === 'scheduled_service' || stageName === 'pending_admin_return') &&
        has('schedule')
    ) {
        return 'schedule';
    }
    if (stageName === 'pending_admin_officer') return has('admin') ? 'admin' : 'initiate';
    const firstOpen = rows.find((row) => !row.done);
    return firstOpen?.key || '';
}

function stepEvent(step, { done, active, rejected, date, detail }) {
    return {
        id: `service-history-${step.key}`,
        kind: 'workflow',
        stepNumber: step.number,
        label: step.label,
        badge: done ? 'Done' : rejected ? 'Rejected' : active ? 'Pending' : 'Waiting',
        badgeVariant: done ? 'approved' : rejected ? 'rejected' : active ? 'pending' : 'scheduled',
        actor: '',
        date: done || active ? date : null,
        detail: done || active || rejected ? detail : '',
        connectorGreen: done,
        isLast: false,
    };
}

export function buildVehicleServiceHistoryEvents(asset, service, flowchartRows = []) {
    const remark = parseVehicleServiceRemark(service) || {};
    const serviceType = String(service?.serviceType || vehicleServiceTypeKey(service) || '').trim();
    const { stage, history, wf } = resolveWorkflow(asset, service);
    const actors = resolveShopServiceFlowchartActors(flowchartRows);
    const adminOfficer =
        cleanName(actors.adminOfficer) ||
        cleanName(nameFromFlowchartRow(pickFlowchartAdminRow(flowchartRows))) ||
        'Admin Officer';
    const hrOfficer = cleanName(actors.hr) || 'HR';
    const accountsOfficer = cleanName(actors.accounts) || 'Accounts';

    const createdBy =
        cleanName(remark.createdByName) ||
        cleanName(remark.requestedByName) ||
        cleanName(formatEmployeeName(service?.requestedBy)) ||
        '';
    const submittedBy = cleanName(remark.submittedByName);
    const sameActor = !submittedBy || samePerson(createdBy, submittedBy);
    const creatorIsAdmin =
        samePerson(createdBy, adminOfficer) ||
        (sameActor && remark.initiatedByAdminOfficer === true);
    const submitterIsAdmin =
        remark.submittedByIsAdminOfficer === true ||
        samePerson(submittedBy, adminOfficer) ||
        (sameActor && creatorIsAdmin);

    const paying = true;
    const showPayment = true;

    const initiateDone = isInitiateDone(remark);
    const scheduleDone = isScheduleDone(remark, wf, serviceType);
    const hrDone = paying && isHrDone(remark, history);
    const accountsDone = paying && isAccountsDone(remark, history);
    const completeDone =
        hasText(remark.vehicleServiceCompletedAt) ||
        hasText(remark.oilServiceEndedAt) ||
        String(remark.vehicleServiceCompleted || '').toLowerCase() === 'live' ||
        stage === 'pending_billing' ||
        stage === 'billed' ||
        stage === 'complete';
    const paymentDone =
        showPayment &&
        (stage === 'billed' ||
            String(remark.billingStatus || '').toLowerCase() === 'billed' ||
            hasText(remark.zohoBillId) ||
            hasText(remark.accountsPaymentApprovedAt));

    const explicitAdminAccept = hasText(remark.adminOfficerAcceptedAt);
    const legacyPassedInitiate =
        remark.serviceFlow !== 'sequential' &&
        initiateDone &&
        ['pending_hr', 'pending_accounts', 'scheduled_service', 'pending_admin_return', 'pending_billing', 'billed', 'complete'].includes(stage);
    const adminDone =
        explicitAdminAccept ||
        hrDone ||
        accountsDone ||
        scheduleDone ||
        completeDone ||
        legacyPassedInitiate;

    const hrHist = lastHistory(
        history,
        (row) => String(row?.action || '').toLowerCase() === 'approve' && String(row?.stage || '').toLowerCase() === 'pending_hr',
    );
    const accountsHist = lastHistory(
        history,
        (row) => String(row?.action || '').toLowerCase() === 'approve' && String(row?.stage || '').toLowerCase() === 'pending_accounts',
    );
    const lastReject = lastHistory(history, (row) => String(row?.action || '').toLowerCase() === 'reject');
    const returnNote = String(remark.workflowReturnNote || lastReject?.note || '').trim();

    const initiateName = createdBy || (creatorIsAdmin ? adminOfficer : 'Employee');
    const submitName = submittedBy || initiateName;
    const employeeStartedAdminSubmitted =
        initiateDone && !creatorIsAdmin && !sameActor && submitterIsAdmin;
    const adminStartedAndSubmitted = initiateDone && creatorIsAdmin && (sameActor || submitterIsAdmin);
    const adminActor = cleanName(remark.adminOfficerAcceptedByName) || adminOfficer;
    const hrActor = cleanName(remark.hrReviewApprovedByName || remark.hrApprovedByName || remark.hrScheduleApprovedByName || remark.hrOnServiceApprovedByName || hrHist?.byName) || hrOfficer;
    const accountsActor = cleanName(remark.accountsQuoteApprovedByName || remark.accountsGarageApprovedByName || accountsHist?.byName) || accountsOfficer;
    const scheduleActor = cleanName(remark.garageSubmittedByName) || adminOfficer;
    const completeActor = cleanName(remark.serviceCompletedByName) || adminOfficer;
    const paymentActor = cleanName(remark.accountsPaymentApprovedByName) || accountsOfficer;

    const initiateDate =
        timestampOrNull(remark.assignmentSubmittedAt) ||
        timestampOrNull(remark.oilServiceInitiatedAt) ||
        timestampOrNull(service?.createdAt) ||
        null;
    const adminDate = timestampOrNull(remark.adminOfficerAcceptedAt) || (adminDone ? initiateDate : null);
    const hrDate = timestampOrNull(remark.hrReviewApprovedAt || remark.hrApprovedAt || remark.hrScheduleApprovedAt || remark.hrOnServiceApprovedAt || hrHist?.at);
    const accountsDate = timestampOrNull(remark.accountsQuoteApprovedAt || remark.accountsGarageApprovedAt || remark.accountsApprovedAt || accountsHist?.at);
    const scheduleDate = timestampOrNull(remark.garageSubmittedAt || wf?.garageSubmittedAt || remark.oilServiceScheduledAt);
    const completeDate = timestampOrNull(remark.vehicleServiceCompletedAt || remark.oilServiceEndedAt);
    const paymentDate = timestampOrNull(remark.accountsPaymentApprovedAt || remark.zohoBillCreatedAt);

    const startLabel = String(remark.serviceStartDate || remark.scheduledServiceDate || '').trim();

    const rows = [];
    if (!initiateDone) {
        rows.push({
            key: 'initiate',
            label: `Initiated by ${initiateName}`,
            done: false,
            date: null,
            doneDetail: 'Service request created',
            activeDetail: 'Add the service details, then send',
        });
    } else if (employeeStartedAdminSubmitted) {
        rows.push({
            key: 'initiate',
            label: `Initiated by ${initiateName}`,
            done: true,
            date: timestampOrNull(service?.createdAt) || initiateDate,
            doneDetail: 'Service request created',
            activeDetail: 'Add the service details, then send',
        });
        rows.push({
            key: 'create',
            label: `Created by ${submitName}`,
            done: true,
            date: initiateDate,
            doneDetail: 'Admin submitted the request',
            activeDetail: 'Admin submits the request',
        });
    } else if (adminStartedAndSubmitted) {
        rows.push({
            key: 'initiate',
            label: `Initiated and created by ${initiateName}`,
            done: true,
            date: initiateDate,
            doneDetail: 'Service request sent',
            activeDetail: 'Add the service details, then send',
        });
    } else {
        rows.push({
            key: 'initiate',
            label: `Initiated and created by ${initiateName}`,
            done: true,
            date: initiateDate,
            doneDetail: 'Service request sent',
            activeDetail: 'Add the service details, then send',
        });
    }

    if (initiateDone) {
        rows.push({
            key: 'admin',
            label: 'Vehicle Admin Review',
            done: adminDone && String(remark.requestStatus || '').toLowerCase() !== 'cancelled',
            date: adminDate,
            doneDetail: `Submitted by ${adminActor}`,
            activeDetail: 'Enter quotation, cost, and liability, then submit',
        });
    }

    if (paying) {
        rows.push({
            key: 'hr',
            label: 'HR Approval',
            done: hrDone,
            date: hrDate,
            doneDetail: 'HR approved',
            activeDetail: 'HR must approve',
        });
        rows.push({
            key: 'accounts',
            label: 'Accounts Approval',
            done: accountsDone,
            date: accountsDate,
            doneDetail: 'Accounts approved the quotation',
            activeDetail: 'Accounts must approve the quotation',
        });
    }

    rows.push({
        key: 'schedule',
        label: 'Vehicle Service Schedule',
        done: scheduleDone,
        date: scheduleDate,
        doneDetail: startLabel ? `Scheduled · start ${startLabel}` : 'Garage and dates saved',
        activeDetail: 'Admin Officer sets the garage and the service dates',
    });

    rows.push({
        key: 'complete',
        label: 'Complete Vehicle Service',
        done: completeDone,
        date: completeDate,
        doneDetail: `Completed by ${completeActor}`,
        activeDetail: 'Admin Officer completes the service',
    });

    if (showPayment) {
        rows.push({
            key: 'payment',
            label: 'Accounts – Payment & Bill',
            done: paymentDone,
            date: paymentDate,
            doneDetail: 'Invoice and cost allocation submitted',
            activeDetail: 'Accounts submits the invoice and cost allocation',
        });
    }

    const liabilityRows = Array.isArray(remark.employeeLiabilityRows) ? remark.employeeLiabilityRows : [];
    const hasEmployeeLiability = liabilityRows.some((row) => Number(row?.paidAmount) > 0);
    if (hasEmployeeLiability) {
        rows.push({
            key: 'fine',
            label: 'Vehicle Damage Fine',
            done: hasText(remark.vehicleDamageFinesCreatedAt),
            date: timestampOrNull(remark.vehicleDamageFinesCreatedAt),
            doneDetail: 'Vehicle Damage fine created',
            activeDetail: 'Created when an employee is liable',
        });
    }

    rows.push({
        key: 'closed',
        label: 'Service & Task Closed',
        done:
            (paymentDone || (!showPayment && completeDone)) &&
            (!hasEmployeeLiability || hasText(remark.vehicleDamageFinesCreatedAt)),
        date: paymentDate || completeDate,
        doneDetail: 'All required actions completed',
        activeDetail: 'Closes after payment, and after a fine when an employee is liable',
    });

    const sentBack = stage === 'rejected' || hasText(remark.workflowReturnNote);
    const rejectKey = sentBack ? rejectTargetKey(lastReject?.stage, rows) : '';
    const rejectIndex = rejectKey ? rows.findIndex((row) => row.key === rejectKey) : -1;
    if (rejectIndex >= 0) {
        rows.forEach((row, index) => {
            if (index >= rejectIndex) row.done = false;
        });
        if (rejectIndex > 0) {
            rows[rejectIndex - 1].done = false;
            rows[rejectIndex - 1].sentBack = true;
        }
        rows[rejectIndex].rejected = true;
        rows[rejectIndex].date = timestampOrNull(lastReject?.at) || rows[rejectIndex].date;
    }

    let activeIndex = rows.findIndex((row) => !row.done && !row.rejected);
    if (activeIndex < 0) activeIndex = -1;
    // Show finished steps and the one that is pending now. Later steps appear when this one is done.
    const visibleEnd = activeIndex < 0 ? rows.length - 1 : Math.max(activeIndex, rejectIndex);
    const visibleRows = rows.slice(0, visibleEnd + 1);

    const events = visibleRows.map((row, index) => {
        const rejected = Boolean(row.rejected);
        const active = Boolean(row.sentBack) || (index === activeIndex && !rejected);
        let detail = row.done ? row.doneDetail : active ? row.activeDetail : '';
        if (rejected) {
            detail = returnNote ? `Rejected — ${returnNote}` : 'Rejected';
        } else if (row.sentBack) {
            detail = returnNote
                ? `Sent back to update. ${returnNote}`
                : 'Sent back to update and submit again';
        }
        return stepEvent(
            { ...row, number: index + 1 },
            {
                done: row.done && !rejected,
                active: active && !rejected,
                rejected,
                date: row.done || active || rejected ? row.date : null,
                detail,
            },
        );
    });

    events.forEach((row, index) => {
        row.stepNumber = index + 1;
        row.isLast = index === events.length - 1;
    });
    return events;
}
