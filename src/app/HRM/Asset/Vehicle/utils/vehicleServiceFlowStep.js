/** Which vertical card is open for a vehicle service. Pure so the same rules can be checked without the page. */

function text(value) {
    return String(value || '').trim();
}

function personName(value) {
    if (!value || typeof value === 'string') {
        const name = text(value);
        if (/^[a-f0-9]{24}$/i.test(name)) return '';
        return name;
    }
    return text([value.firstName, value.lastName].filter(Boolean).join(' ')) || text(value.name) || text(value.employeeName);
}

function clickerFromActivity(remark = {}) {
    const logs = [
        ...(Array.isArray(remark.oilActivityLog) ? remark.oilActivityLog : []),
        ...(Array.isArray(remark.tireActivityLog) ? remark.tireActivityLog : []),
    ];
    const created = logs.find((row) => String(row?.type || row?.action || '').toLowerCase() === 'service_created');
    return text(created?.byName);
}

/** The person who clicked Initiate. A later admin send must not replace this name. */
export function serviceInitiatorName(remark = {}, service) {
    const clicker = clickerFromActivity(remark);
    const stored = text(remark.initiatedByName);
    const requested = text(remark.requestedByName);
    const fromService = personName(service?.requestedBy);
    const sender = text(remark.detailsEnteredByName || remark.submittedByName);
    const ordered = [stored, clicker, requested, fromService].filter(Boolean);
    if (sender) {
        const other = ordered.find((name) => name.toLowerCase() !== sender.toLowerCase());
        if (other) return other;
    }
    return ordered[0] || text(remark.createdByName) || 'Employee';
}

function has(value) {
    return Boolean(text(value));
}

export function serviceRemarkObject(service) {
    if (!service) return {};
    if (service.remark && typeof service.remark === 'object') return service.remark;
    try {
        return service.remark ? JSON.parse(service.remark) : {};
    } catch {
        return {};
    }
}

function mongoId(value) {
    if (value == null || value === '') return '';
    if (typeof value === 'object') {
        if (typeof value.$oid === 'string') return value.$oid;
        if (value._id != null) return mongoId(value._id);
    }
    return String(value).trim();
}

export function serviceWorkflowStage(asset, service) {
    const remark = serviceRemarkObject(service);
    const wf = asset?.activeServiceWorkflow;
    const serviceId = mongoId(service?._id || service?.id);
    const activeId = mongoId(wf?.serviceRecordId);
    const active = wf && serviceId && activeId === serviceId ? text(wf.stage) : '';
    const stored = (
        active ||
        text(remark.workflowStage) ||
        text(service?.workflowSnapshot?.stage)
    ).toLowerCase();
    if (stored) return stored;
    if (text(remark.requestStatus).toLowerCase() === 'submitted') {
        if (remark.awaitingResend || remark.recalledToAdmin) return 'pending_admin_officer';
        if (text(remark.adminOfficerAcceptedAt) || adminEnteredTheServiceDetails(remark)) return 'pending_hr';
        return 'pending_admin_officer';
    }
    return '';
}

export function vehicleServiceWorkFinished(remark = {}) {
    return (
        text(remark.vehicleServiceCompleted).toLowerCase() === 'live' ||
        has(remark.vehicleServiceCompletedAt) ||
        has(remark.oilServiceEndedAt)
    );
}

export function vehicleServiceScheduleDone(remark = {}) {
    return (
        has(remark.garageSubmittedByName) ||
        has(remark.serviceScheduleCompletedAt) ||
        has(remark.oilServiceScheduledAt) ||
        has(remark.garageSubmittedAt)
    );
}

export function adminEnteredTheServiceDetails(remark = {}) {
    if (remark.awaitingResend || remark.recalledToAdmin) return false;
    if (remark.detailsEnteredByIsAdminOfficer === true || remark.submittedByIsAdminOfficer === true) return true;
    const initiator = text(remark.initiatedByName || remark.requestedByName).toLowerCase();
    const sender = text(remark.detailsEnteredByName || remark.submittedByName).toLowerCase();
    if (remark.initiatedByAdminOfficer === true && (!sender || sender === initiator)) return true;
    return false;
}

export function serviceStartLines(remark = {}, service) {
    const initiator = serviceInitiatorName(remark, service);
    const creator = text(remark.detailsEnteredByName || remark.submittedByName || remark.createdByName) || initiator;
    const same = initiator.toLowerCase() === creator.toLowerCase();
    const adminCreated = adminEnteredTheServiceDetails({ ...remark, awaitingResend: false });
    if (adminCreated && !same) {
        return [`Initiated by ${initiator}`, `Created and approved by ${creator}`];
    }
    if (adminCreated) {
        return [`Initiated and created by ${creator}`];
    }
    const lines = [`Initiated and created by ${initiator}`];
    const approver = text(remark.adminOfficerAcceptedByName);
    if (approver) lines.push(`Approval by ${approver}`);
    return lines;
}
/** A request sent back to the requester is the only case where Initiate is open again. */
export function vehicleServiceReturnedToInitiate(remark = {}) {
    return Boolean(remark?.awaitingResend) && text(remark.awaitingResendStep).toLowerCase() === 'initiate';
}

/**
 * Creating the service completes Initiate.
 * Draft, pending, and already-saved requests are past that card.
 * The next open step is Vehicle Admin Review.
 */
export function vehicleServiceInitiated(remark = {}, service) {
    if (vehicleServiceReturnedToInitiate(remark)) return false;
    const status = text(remark.requestStatus).toLowerCase();
    if (status === 'submitted' || status === 'pending' || status === 'draft' || status === 'cancelled' || status === 'canceled') {
        return true;
    }
    if (has(remark.oilServiceInitiatedAt) || has(remark.assignmentSubmittedAt) || has(remark.initiatedAt)) {
        return true;
    }
    return Boolean(service && (service._id || service.id || service.createdAt || service.serviceReqNo));
}

/**
 * 1 initiation, 2 admin review, 3 HR, 4 accounts approval,
 * 5 schedule, 6 complete, 7 accounts payment, 8 closed.
 */
function thisServiceHasLeftAdminReview(remark = {}) {
    if (remark.recalledToAdmin || remark.awaitingResend) return false;
    if (text(remark.adminOfficerAcceptedAt) || adminEnteredTheServiceDetails(remark)) return true;
    return (
        has(remark.hrReviewApprovedAt) ||
        has(remark.hrApprovedAt) ||
        has(remark.hrScheduleApprovedAt) ||
        has(remark.accountsApprovedAt) ||
        has(remark.accountsQuoteApprovedAt) ||
        has(remark.accountsGarageApprovedAt) ||
        has(remark.garageSubmittedByName) ||
        has(remark.garageSubmittedAt) ||
        vehicleServiceWorkFinished(remark) ||
        text(remark.billingStatus).toLowerCase() === 'billed' ||
        has(remark.zohoBillId)
    );
}

function isWarrantyPayment(remark = {}) {
    return text(remark.amountMode).toLowerCase() === 'warranty';
}

function hrApprovedForWarranty(remark = {}) {
    return (
        has(remark.hrScheduleApprovedAt) ||
        has(remark.hrApprovedAt) ||
        has(remark.hrPaymentApprovedAt) ||
        has(remark.hrReviewApprovedAt) ||
        has(remark.hrOnServiceApprovedAt)
    );
}

function thisServiceIsClosed(remark = {}, stage = '') {
    if (remark.awaitingResend) return false;
    if (text(remark.carWashPaymentStatus).toLowerCase() === 'paid') return true;
    const stored = text(remark.workflowStage).toLowerCase();
    const effective = stage || stored;
    if (isWarrantyPayment(remark) && vehicleServiceWorkFinished(remark)) return true;
    if (effective === 'pending_billing') return false;
    if (stored === 'billed' || stored === 'complete' || text(remark.billingStatus).toLowerCase() === 'billed') return true;
    if (text(remark.billingStatus).toLowerCase() === 'not_required' && vehicleServiceWorkFinished(remark)) return true;
    return effective === 'billed' || effective === 'complete'
        ? vehicleServiceWorkFinished(remark)
        : false;
}

export function resolveVehicleServiceFlowStep(asset, service, stageOverride = '') {
    const remark = serviceRemarkObject(service);
    const stage = text(stageOverride).toLowerCase() || serviceWorkflowStage(asset, service);
    const requestStatus = text(remark.requestStatus).toLowerCase();
    const closed = thisServiceIsClosed(remark, stage);
    const cancelled =
        requestStatus === 'cancelled' ||
        requestStatus === 'canceled' ||
        (stage === 'rejected' && !remark.awaitingResend);
    const initiated = vehicleServiceInitiated(remark, service);
    const workDone = vehicleServiceWorkFinished(remark);
    const scheduleDone = vehicleServiceScheduleDone(remark);
    const pack = (step, extra = {}) => ({
        step,
        cancelled: false,
        closed: false,
        stage,
        remark,
        ...extra,
    });

    if (cancelled) return pack(2, { cancelled: true });
    if (!initiated && !closed) return pack(1);
    if (closed) return pack(8, { closed: true });
    if (
        initiated &&
        !thisServiceHasLeftAdminReview(remark) &&
        (requestStatus === 'submitted' || requestStatus === 'pending' || requestStatus === 'draft' || !requestStatus)
    ) {
        return pack(2);
    }
    if (isWarrantyPayment(remark) && workDone) return pack(8, { closed: true });
    if (stage === 'pending_billing' || (workDone && stage === 'pending_accounts')) return pack(7);
    if (stage === 'pending_hr') return pack(3);
    if (isWarrantyPayment(remark) && hrApprovedForWarranty(remark) && (stage === 'pending_accounts' || stage === 'scheduled_service' || stage === 'pending_admin' || stage === 'pending_admin_return')) {
        return pack(scheduleDone ? 6 : 5);
    }
    if (stage === 'pending_accounts') return pack(4);
    if (stage === 'pending_admin_officer' || stage === 'admin') {
        if (adminEnteredTheServiceDetails(remark) || text(remark.adminOfficerAcceptedAt)) return pack(3);
        return pack(2);
    }
    if (!stage && requestStatus === 'submitted') {
        if (adminEnteredTheServiceDetails(remark) || text(remark.adminOfficerAcceptedAt)) return pack(3);
        return pack(2);
    }
    if (scheduleDone && !workDone) return pack(6);
    if (stage === 'scheduled_service' || stage === 'pending_admin' || stage === 'pending_admin_return') {
        return pack(scheduleDone ? 6 : 5);
    }
    if (isWarrantyPayment(remark) && hrApprovedForWarranty(remark)) {
        return pack(scheduleDone ? 6 : 5);
    }
    if (has(remark.accountsQuoteApprovedAt) || has(remark.accountsApprovedAt) || has(remark.accountsGarageApprovedAt)) {
        return pack(5);
    }
    return pack(initiated ? 2 : 1);
}

/** Admin review stays editable only while the request is waiting on Vehicle Admin. */
export function vehicleServiceAdminReviewOpen(asset, service, stageOverride = '') {
    const remark = serviceRemarkObject(service);
    const stage = text(stageOverride).toLowerCase() || serviceWorkflowStage(asset, service);
    const status = text(remark.requestStatus).toLowerCase();
    if (status === 'cancelled' || status === 'canceled') return false;
    if (remark.recalledToAdmin) return true;
    if (remark.awaitingResend) {
        const step = text(remark.awaitingResendStep).toLowerCase();
        return !step || step === 'admin' || step === 'pending_admin_officer';
    }
    if (
        !thisServiceHasLeftAdminReview(remark) &&
        (status === 'submitted' || status === 'pending' || status === 'draft' || !status)
    ) {
        return true;
    }
    if (['pending_hr', 'pending_accounts', 'scheduled_service', 'pending_admin_return', 'pending_billing', 'billed', 'complete', 'rejected'].includes(stage)) {
        return false;
    }
    if (text(remark.adminOfficerAcceptedAt) && stage !== 'pending_admin_officer' && stage !== 'admin') return false;
    return !stage || stage === 'pending_admin_officer' || stage === 'admin' || stage === 'pending' || stage === 'draft';
}

export function vehicleServiceFlowStatusLabel(resolved) {
    if (!resolved) return 'Not started';
    if (resolved.cancelled) return 'Cancelled';
    if (resolved.closed) return 'Completed';
    const remark = resolved.remark || {};
    if (resolved.step === 2 && remark.awaitingResend) {
        const rejectedFrom = text(remark.workflowRejectedFrom).toLowerCase();
        if (rejectedFrom === 'accounts' || rejectedFrom === 'pending_accounts') {
            return 'Rejected by Accounts – Admin Review Required';
        }
        return 'Rejected by HR – Admin Review Required';
    }
    if (resolved.step === 1) return 'Draft';
    if (resolved.step === 2) return 'Pending Admin Review';
    if (resolved.step === 3) return 'Pending HR Approval';
    if (resolved.step === 4) return 'Pending Accounts Approval';
    if (resolved.step === 5) return 'Pending Service Schedule';
    if (resolved.step === 6) return 'Service Scheduled';
    if (resolved.step === 7) return 'Service Completed – Payment Pending';
    return 'Completed';
}
