/**
 * Sequential lock messages for shop services (Tire / Mechanical / Body / Accident),
 * matching Oil Service always-visible locked card shells.
 *
 * Page order: Initiate → Admin Officer (when someone else started it) → HR → Accounts → Schedule → Complete → Make Payment.
 * Warranty and other-party damage skip HR, Accounts, and payment.
 */

import { parseVehicleServiceRemark } from '../components/vehicleServiceUtils';
import { serviceAwaitingResendStep, serviceStepIsAfterResend } from './vehicleServiceResend';

export const SHOP_SERVICE_CARD = {
    SCHEDULE: 'schedule',
    HR: 'hr',
    ACCOUNTS: 'accounts',
    COMPLETE: 'complete',
    PAYMENT: 'payment',
};

function stageOf(workflowStage) {
    return String(workflowStage || '').toLowerCase().trim();
}

function isServiceCompletedLive(service) {
    const remark = parseVehicleServiceRemark(service) || {};
    return String(remark.vehicleServiceCompleted || '').toLowerCase() === 'live';
}

function remarkOf(service) {
    return parseVehicleServiceRemark(service) || {};
}

function payingShopService(service) {
    const remark = remarkOf(service);
    if (String(remark.amountMode || '').toLowerCase() === 'warranty') return false;
    if (remark.hrApprovalNotRequired === true || remark.accountsApprovalNotRequired === true) return false;
    if (String(remark.accidentOwnerType || '').trim().toLowerCase() === 'thirdparty') return false;
    return true;
}

function accountsQuoteApproved(service) {
    const remark = remarkOf(service);
    return Boolean(
        String(remark.accountsQuoteApprovedAt || '').trim() ||
            String(remark.accountsGarageApprovedAt || '').trim() ||
            String(remark.accountsApprovedAt || '').trim(),
    );
}

/**
 * Schedule/Reschedule stays editable after Initiate until Complete Service finishes.
 * Accounts Approve must NOT close Schedule.
 */
export function isShopScheduleOpenForAdmin(workflowStage = '', service = null) {
    const stage = stageOf(workflowStage);
    if (!stage || stage === 'pending' || stage === 'draft') {
        return false;
    }
    if (stage === 'rejected') {
        return true;
    }
    const remark = remarkOf(service);
    const resendStep = serviceAwaitingResendStep(remark);
    if (remark.awaitingResend && (resendStep === 'complete' || resendStep === 'payment')) {
        return false;
    }
    const garageDone = Boolean(
        String(remark.garageSubmittedByName || '').trim() || remark.garageSubmittedAt,
    );
    // Paying services: garage opens after Accounts approves, including a reschedule.
    if (payingShopService(service) && !accountsQuoteApproved(service)) {
        return false;
    }
    if (stage === 'pending_admin_officer' && !garageDone && (payingShopService(service) || remark.serviceFlow === 'sequential')) {
        return false;
    }
    if (stage === 'complete' || stage === 'billed' || stage === 'pending_billing') {
        return false;
    }
    if (isServiceCompletedLive(service)) {
        return false;
    }
    return (
        stage === 'pending_hr' ||
        stage === 'pending_admin_officer' ||
        stage === 'pending_accounts' ||
        stage === 'scheduled_service' ||
        stage === 'pending_admin_return'
    );
}

/** Admin Officer (or super user via canManage) may edit Schedule while it is open. */
export function canEditShopServiceSchedule(workflowStage, canManageAsAdmin, { service } = {}) {
    if (!canManageAsAdmin) return false;
    return isShopScheduleOpenForAdmin(workflowStage, service);
}

export function resolveShopServiceCardGate({
    assignmentPending = false,
    workflowStage = '',
    service = null,
    cardKey,
}) {
    const stage = stageOf(workflowStage);
    const remark = parseVehicleServiceRemark(service) || {};
    const garageDone = Boolean(
        String(remark.garageSubmittedByName || '').trim() || remark.garageSubmittedAt,
    );
    const skipHrAccounts =
        String(remark.amountMode || '').toLowerCase() === 'warranty' ||
        remark.hrApprovalNotRequired === true ||
        remark.accountsApprovalNotRequired === true ||
        String(remark.accidentOwnerType || '').trim().toLowerCase() === 'thirdparty';
    const returnDone =
        stage === 'pending_billing' ||
        stage === 'billed' ||
        stage === 'complete' ||
        isServiceCompletedLive(service);

    if (assignmentPending) {
        if (cardKey === SHOP_SERVICE_CARD.HR || cardKey === SHOP_SERVICE_CARD.ACCOUNTS) {
            return {
                locked: true,
                message: skipHrAccounts
                    ? 'Not required for this service'
                    : 'Complete Initiate Service and click Send first',
            };
        }
        if (cardKey === SHOP_SERVICE_CARD.SCHEDULE) {
            return {
                locked: true,
                message: 'Complete Initiate Service and click Send first',
            };
        }
        if (cardKey === SHOP_SERVICE_CARD.COMPLETE) {
            return {
                locked: true,
                message: 'Complete Initiate Service, HR, and Schedule first',
            };
        }
        if (cardKey === SHOP_SERVICE_CARD.PAYMENT) {
            return {
                locked: true,
                message: 'Complete Service first — then Make Payment unlocks',
            };
        }
    }

    switch (cardKey) {
        case SHOP_SERVICE_CARD.SCHEDULE: {
            if (serviceAwaitingResendStep(remark) === 'complete' || serviceAwaitingResendStep(remark) === 'payment') {
                return {
                    locked: false,
                    readOnly: true,
                    done: true,
                    message: 'Schedule saved — sent back to Complete Service',
                };
            }
            if (serviceStepIsAfterResend(remark, 'schedule')) {
                return { locked: true, message: 'Sent back to an earlier step' };
            }
            if (isShopScheduleOpenForAdmin(stage, service)) {
                return {
                    locked: false,
                    message: '',
                    active: true,
                    done: garageDone,
                };
            }
            if (returnDone || stage === 'pending_billing' || stage === 'billed' || stage === 'complete') {
                return {
                    locked: false,
                    readOnly: true,
                    done: true,
                    message: 'Schedule saved — fields are read only',
                };
            }
            if (assignmentPending) {
                return { locked: true, message: 'Complete Initiate Service and click Send first' };
            }
            if (stage === 'rejected') {
                return { locked: true, message: 'Schedule locked — request rejected' };
            }
            if (stage === 'pending_admin_officer') {
                return { locked: true, message: 'Admin Officer must review this request first' };
            }
            if (payingShopService(service) && !accountsQuoteApproved(service)) {
                return { locked: true, message: 'Complete HR Approval and Accounts Approve first' };
            }
            return {
                locked: true,
                message: 'Complete Initiate Service and click Send first',
            };
        }
        case SHOP_SERVICE_CARD.HR: {
            if (stage === 'pending_admin_officer' && !skipHrAccounts) {
                return {
                    locked: true,
                    done: false,
                    message: 'Admin Officer must review this request first',
                };
            }
            if (stage === 'rejected') {
                const note = String(remark.workflowReturnNote || '').trim();
                return {
                    locked: true,
                    done: false,
                    message: note ? `Rejected — ${note}` : 'Rejected — sent back to update',
                };
            }
            if (skipHrAccounts) {
                return {
                    locked: true,
                    message: 'Not required for this service',
                    done: !assignmentPending,
                };
            }
            if (stage === 'pending_hr') {
                return { locked: false, message: '', active: true, done: false };
            }
            if (!assignmentPending) {
                return { locked: false, message: '', active: false, done: true };
            }
            return { locked: true, message: 'Complete Initiate Service and click Send first' };
        }
        case SHOP_SERVICE_CARD.ACCOUNTS: {
            if (skipHrAccounts) {
                return {
                    locked: true,
                    message: 'Not required for this service',
                    done: !assignmentPending,
                };
            }
            const accountsApproved = Boolean(
                String(remark.accountsQuoteApprovedAt || '').trim() ||
                    String(remark.accountsGarageApprovedAt || '').trim() ||
                    String(remark.accountsApprovedAt || '').trim(),
            );
            const pastAccountsByStage = [
                'pending_admin_return',
                'pending_billing',
                'billed',
                'complete',
                'scheduled_service',
            ].includes(stage);
            const done = accountsApproved || pastAccountsByStage;

            if (stage === 'pending_hr') {
                return { locked: true, message: 'Complete HR Approval first (HR once)' };
            }
            if (done) {
                return { locked: false, message: '', active: false, done: true };
            }
            if (stage === 'pending_accounts') {
                return {
                    locked: false,
                    message: '',
                    active: stage === 'pending_accounts',
                    done: false,
                };
            }
            return { locked: true, message: 'Complete HR Approval first (HR once)' };
        }
        case SHOP_SERVICE_CARD.COMPLETE: {
            if (serviceStepIsAfterResend(remark, 'complete')) {
                return { locked: true, message: 'Sent back — the earlier step must be sent again' };
            }
            const accountsApproved = Boolean(
                String(remark.accountsQuoteApprovedAt || '').trim() ||
                    String(remark.accountsGarageApprovedAt || '').trim() ||
                    String(remark.accountsApprovedAt || '').trim(),
            );
            if (returnDone || stage === 'pending_billing' || stage === 'billed' || stage === 'complete') {
                return { locked: false, message: '', active: false, done: true };
            }
            if (!garageDone || (!skipHrAccounts && !accountsApproved)) {
                return {
                    locked: true,
                    message: skipHrAccounts
                        ? 'Complete Schedule/Reschedule first'
                        : 'Complete Schedule/Reschedule and Accounts Approve first',
                };
            }
            if (stage === 'pending_admin_return' || stage === 'scheduled_service') {
                return { locked: false, message: '', active: true, done: false };
            }
            return {
                locked: true,
                message: skipHrAccounts
                    ? 'Complete Schedule/Reschedule first'
                    : 'Complete Schedule/Reschedule and Accounts Approve first',
            };
        }
        case SHOP_SERVICE_CARD.PAYMENT: {
            const billingStatus = String(remark.billingStatus || '').toLowerCase();
            const warranty = String(remark.amountMode || '').toLowerCase() === 'warranty';
            const otherParty =
                String(remark.accidentOwnerType || '').trim().toLowerCase() === 'thirdparty';
            if (warranty || remark.accountsApprovalNotRequired === true) {
                return {
                    locked: true,
                    message: 'Payment is not required for this service',
                    done: true,
                };
            }
            if (billingStatus === 'not_required' || (otherParty && returnDone)) {
                return {
                    locked: true,
                    message: 'Zoho bill not required — other party damage',
                    done: true,
                };
            }
            if (otherParty) {
                return {
                    locked: true,
                    message: 'Zoho bill not required — other party damage',
                };
            }
            if (stage === 'billed') {
                return {
                    locked: false,
                    readOnly: true,
                    done: true,
                    message: 'Zoho bill already created — payment done',
                };
            }
            if (stage === 'pending_billing') {
                return { locked: false, message: '', active: true, done: false };
            }
            return {
                locked: true,
                message: 'Complete Service first — then Make Payment unlocks',
            };
        }
        default:
            return { locked: true, message: 'Unavailable' };
    }
}
