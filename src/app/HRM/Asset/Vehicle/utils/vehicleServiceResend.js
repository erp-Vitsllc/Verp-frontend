const STEP_ORDER = ['initiate', 'admin', 'hr', 'accounts', 'schedule', 'complete', 'payment'];

export function serviceAwaitingResendStep(remark) {
    if (!remark?.awaitingResend) return '';
    return String(remark.awaitingResendStep || '').trim();
}

export function serviceForwardLabel(remark, step, label) {
    return serviceAwaitingResendStep(remark) === step ? 'Resend' : label;
}

export function serviceReturnNote(remark) {
    if (!serviceAwaitingResendStep(remark)) return '';
    return String(remark?.workflowReturnNote || '').trim();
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
    return {
        status: String(remark?.workflowRejectedStatus || 'Rejected').trim() || 'Rejected',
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
