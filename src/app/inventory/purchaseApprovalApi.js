import axiosInstance from '@/utils/axios';

export const PURCHASE_APPROVALS_CHANGED = 'purchase-approvals-changed';

export const PENDING_APPROVAL_TOAST = {
    title: 'Sent for approval',
    description: 'The purchase officer has to approve this before it is saved.',
};

function dataOf(response) {
    return response.data;
}

export function isHeldApproval(saved) {
    return Boolean(saved?.pendingApproval) && !saved?._id && !saved?.delivery;
}

export function announcePurchaseApprovalsChanged() {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new Event(PURCHASE_APPROVALS_CHANGED));
}

export function listPurchaseApprovals(kinds, { scope = 'inventory', parentId = '' } = {}) {
    const base = scope === 'crm' ? '/CRM' : '/Inventory';
    return axiosInstance.get(`${base}/purchase-approvals`, {
        params: { kinds: kinds.join(','), parentId },
        skipToast: true,
    }).then(dataOf);
}

export function approvePurchaseApproval(id, scope = 'inventory') {
    const base = scope === 'crm' ? '/CRM' : '/Inventory';
    return axiosInstance.post(`${base}/purchase-approvals/${id}/approve`, {}, { skipToast: true }).then(dataOf);
}

export function rejectPurchaseApproval(id, reason, scope = 'inventory') {
    const base = scope === 'crm' ? '/CRM' : '/Inventory';
    return axiosInstance.post(`${base}/purchase-approvals/${id}/reject`, { reason }, { skipToast: true }).then(dataOf);
}

export function purchaseApprovalMessage(error, fallback) {
    return error?.response?.data?.message || error?.message || fallback;
}
