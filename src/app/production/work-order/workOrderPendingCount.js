function viewerIdSet(viewerKeys) {
    return new Set((Array.isArray(viewerKeys) ? viewerKeys : []).filter(Boolean).map(String));
}

function seenByViewer(ids, keys) {
    return (Array.isArray(ids) ? ids : []).filter(Boolean).some((id) => keys.has(String(id)));
}

/** Draft and LPO notices that belong to this viewer. Same list as the work-order bell. */
export function workOrderPendingNotices(orders, viewerKeys) {
    const keys = viewerIdSet(viewerKeys);
    const rows = Array.isArray(orders) ? orders : [];
    const drafts = rows.filter((order) => (
        order?.status === 'Draft' && seenByViewer([
            order.salespersonId,
            order.salespersonEmployeeId,
            order.createdBy,
            ...(Array.isArray(order.draftForEmployeeIds) ? order.draftForEmployeeIds : []),
        ], keys)
    ));
    const lpos = rows.filter((order) => (
        order?.lpoAlert?.active && seenByViewer(order.lpoAlert.forEmployeeIds || [], keys)
    ));
    return { drafts, lpos, count: drafts.length + lpos.length };
}

export function viewerKeysFromStorage() {
    try {
        const raw = localStorage.getItem('employeeUser') || localStorage.getItem('user');
        const user = raw ? JSON.parse(raw) : null;
        return [
            user?.employeeObjectId,
            user?.empObjectId,
            user?._id,
            user?.id,
            user?.employeeId,
        ].filter(Boolean).map(String);
    } catch {
        return [];
    }
}
