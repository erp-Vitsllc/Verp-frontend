const STEP_ORDER = ['initiate', 'admin', 'hr', 'accounts', 'schedule', 'complete', 'payment'];

export function serviceAwaitingResendStep(remark) {
    if (!remark?.awaitingResend) return '';
    return String(remark.awaitingResendStep || '').trim();
}

export function serviceResubmitsToAccounts(remark) {
    if (!remark?.awaitingResend) return false;
    const from = String(remark.workflowRejectedFrom || '').trim().toLowerCase();
    return from === 'accounts' || from === 'pending_accounts';
}

/** Admin review action shared by every service type. */
export function adminForwardButtonLabel(remark) {
    if (serviceResubmitsToAccounts(remark)) return 'Resend to Accounts';
    const from = String(remark?.workflowRejectedFrom || '').trim().toLowerCase();
    if (remark?.awaitingResend && (from === 'hr' || from === 'pending_hr')) return 'Resend to HR';
    return 'Send to HR';
}

export function serviceForwardLabel(remark, step, label) {
    return serviceAwaitingResendStep(remark) === step ? 'Resend' : label;
}

export function serviceReturnNote(remark) {
    if (!serviceAwaitingResendStep(remark)) return '';
    return String(remark?.workflowReturnNote || '').trim();
}

export function vehicleServiceRequestCancelled(remark) {
    const status = String(remark?.requestStatus || '').trim().toLowerCase();
    return status === 'cancelled' || status === 'canceled';
}

export function serviceRejectionSummary(remark) {
    const reason = String(remark?.workflowReturnNote || '').trim();
    if (!remark?.awaitingResend && !reason) return null;
    const at = String(remark?.workflowRejectedAt || '').trim();
    let when = at;
    if (at) {
        const date = new Date(at);
        if (!Number.isNaN(date.getTime())) when = date.toLocaleString();
    }
    const cancelled = vehicleServiceRequestCancelled(remark);
    const stored = String(remark?.workflowRejectedStatus || '').trim();
    return {
        cancelled,
        status: cancelled ? 'Cancelled' : stored || 'Rejected',
        by: String(remark?.workflowRejectedBy || '').trim(),
        at: when,
        reason,
    };
}

export function serviceStepIsAfterResend(remark, step) {
    const current = serviceAwaitingResendStep(remark);
    if (!current) return false;
    const currentIndex = STEP_ORDER.indexOf(current);
    const stepIndex = STEP_ORDER.indexOf(step);
    if (currentIndex < 0 || stepIndex < 0) return false;
    return stepIndex > currentIndex;
}
