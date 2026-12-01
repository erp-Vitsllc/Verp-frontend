import axiosInstance from '@/utils/axios';

export const INVENTORY_BELL_COUNTS_REFRESH = 'inventory-bell-counts-refresh';

export const EMPTY_INVENTORY_BELL_COUNTS = {
    bills: 0,
    itemMaster: 0,
    vendor: 0,
    delivery: 0,
    customer: 0,
};

function listOf(value) {
    return Array.isArray(value) ? value : [];
}

function deliveryIsDelivered(row) {
    return Boolean(row?.stockApplied) || row?.status === 'Confirmed';
}

/** Same rows as the Bills bell: drafts saved by this user, plus bills waiting for the purchase officer. */
export function billBellCount(data) {
    if (!data) return 0;
    const drafts = listOf(data.myDrafts);
    const waiting = data.isPurchaseOfficer
        ? listOf(data.bills).filter((bill) => bill?.awaitingApproval)
        : [];
    const seen = new Set();
    return [...waiting, ...drafts].filter((item) => {
        const id = item?.id;
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
    }).length;
}

function officerApprovals(data) {
    return data?.isPurchaseOfficer ? listOf(data.approvals) : [];
}

/** Same rows as the Item Master bell. Bills stay on the Bills bell. */
export function itemMasterBellCount(boq, catalog) {
    const boqCount = boq?.isPurchaseOfficer ? listOf(boq.items).length : 0;
    return boqCount + officerApprovals(catalog).length;
}

/** Same rows as the Delivery bell. */
export function deliveryBellCount(data, held) {
    const rows = listOf(data?.deliveries);
    const viewerId = String(data?.viewerId || '');
    const waiting = data?.purchasingOfficer
        ? rows.filter((row) => !deliveryIsDelivered(row) && (row?.status === 'Submitted' || row?.editPending))
        : [];
    const drafts = viewerId
        ? rows.filter((row) => row?.status === 'Draft' && String(row?.createdBy || '') === viewerId)
        : [];
    const heldCount = data?.purchasingOfficer ? listOf(held?.approvals).length : 0;
    return waiting.length + drafts.length + heldCount;
}

export function inventoryBellCountsEqual(left, right) {
    if (left === right) return true;
    if (!left || !right) return false;
    return left.bills === right.bills
        && left.itemMaster === right.itemMaster
        && left.vendor === right.vendor
        && left.delivery === right.delivery
        && left.customer === right.customer;
}

export function announceInventoryBellCountsRefresh() {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new Event(INVENTORY_BELL_COUNTS_REFRESH));
}

function read(url, params) {
    return axiosInstance.get(url, { skipToast: true, params }).then((response) => response.data).catch(() => null);
}

/** Bell totals for the logged-in user. Each number matches the bell on that page. */
export async function loadInventoryBellCounts() {
    const [bills, boq, catalog, vendor, deliveries, deliveryHeld, customer] = await Promise.all([
        read('/Inventory/bills'),
        read('/Inventory/boq-new-items'),
        read('/Inventory/purchase-approvals', { kinds: 'category,subcategory,brand,item' }),
        read('/Inventory/purchase-approvals', { kinds: 'vendor,vendorContact' }),
        read('/Inventory/deliveries'),
        read('/Inventory/purchase-approvals', { kinds: 'delivery' }),
        read('/CRM/purchase-approvals', { kinds: 'customer,customerContact' }),
    ]);
    return {
        bills: billBellCount(bills),
        itemMaster: itemMasterBellCount(boq, catalog),
        vendor: officerApprovals(vendor).length,
        delivery: deliveryBellCount(deliveries, deliveryHeld),
        customer: officerApprovals(customer).length,
    };
}
