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
    window.dispatchEvent(new Event('inventory-bell-counts-refresh'));
}

export function listPurchaseApprovals(kinds, { scope = 'inventory', parentId = '' } = {}) {
    const base = scope === 'crm' ? '/CRM' : '/Inventory';
    return axiosInstance.get(`${base}/purchase-approvals`, {
        params: { kinds: kinds.join(','), parentId },
        skipToast: true,
    }).then(dataOf);
}

export function getPurchaseApproval(id, scope = 'inventory') {
    const base = scope === 'crm' ? '/CRM' : '/Inventory';
    return axiosInstance.get(`${base}/purchase-approvals/${id}`, { skipToast: true }).then(dataOf);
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

export function currentActorIds() {
    if (typeof window === 'undefined') return [];
    const read = (key) => {
        try {
            const parsed = JSON.parse(localStorage.getItem(key) || 'null');
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
            return null;
        }
    };
    const ids = [];
    [read('employeeUser'), read('user')].forEach((user) => {
        if (!user) return;
        [user.employeeObjectId, user._id, user.id, user.empObjectId].forEach((value) => {
            const id = String(value || '').trim();
            if (id && !ids.includes(id)) ids.push(id);
        });
    });
    return ids;
}

export function sameActor(userId) {
    const owner = String(userId || '');
    return Boolean(owner) && currentActorIds().includes(owner);
}

export function updatePurchaseApproval(id, payload) {
    return axiosInstance.put(`/Inventory/purchase-approvals/${id}`, payload, { skipToast: true }).then(dataOf);
}

export function withdrawPurchaseApproval(id) {
    return axiosInstance.delete(`/Inventory/purchase-approvals/${id}`, { skipToast: true }).then(dataOf);
}

export function heldPartyRecord(payload = {}) {
    const body = payload && typeof payload === 'object' ? payload : {};
    const code = body.vendorCode || body.customerCode || body.code || '';
    return {
        zohoContactId: body.zohoContactId || '',
        code,
        vendorCode: body.vendorCode || code,
        customerCode: body.customerCode || code,
        name: body.name || '',
        location: body.location || '',
        contact: body.primaryContact || body.contact || '',
        email: body.email || '',
        phone: body.phone || '',
        paymentTerms: body.paymentTerms || '',
        status: body.status === 'Inactive' ? 'Inactive' : 'Active',
    };
}

export function heldContactRecord(payload = {}) {
    const body = payload && typeof payload === 'object' ? payload : {};
    const entries = Array.isArray(body.entries) ? body.entries : [];
    const first = entries[0] || {};
    return {
        name: body.name || '',
        designation: body.designation || '',
        emails: [first.email || body.email || ''],
        phones: [first.phone || body.phone || ''],
        id: body.action === 'update' ? String(body.contactId || '') : '',
        action: body.action === 'update' ? 'update' : '',
        lines: entries
            .map((entry) => ({
                categoryId: entry?.categoryId || '',
                brandId: entry?.brandId || '',
            }))
            .filter((line) => line.categoryId || line.brandId),
    };
}
