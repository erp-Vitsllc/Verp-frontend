import axiosInstance from '@/utils/axios';

const assetIdOf = (asset) => String(asset?._id || asset?.id || '');

const isAssignedTool = (asset) =>
    String(asset?.status || '').trim() === 'Assigned' && !asset?.pendingAction;

/**
 * Load Assigned tools for one holder without pulling every assigned asset in the company.
 */
export async function fetchHolderAssignedTools(holderId, { preferSelfReturnList = false } = {}) {
    if (preferSelfReturnList) {
        try {
            const response = await axiosInstance.get('/AssetItem/assigned/me-for-return', {
                skipToast: true,
            });
            const items = Array.isArray(response.data?.items)
                ? response.data.items
                : Array.isArray(response.data)
                    ? response.data
                    : [];
            return items.filter((asset) => assetIdOf(asset) && !asset?.pendingAction);
        } catch {
            // Fall through to the holder profile list.
        }
    }

    if (holderId) {
        try {
            const response = await axiosInstance.get(`/Employee/${holderId}`, { skipToast: true });
            const employee = response.data?.employee || response.data;
            const assets = Array.isArray(employee?.assets) ? employee.assets : [];
            return assets.filter((asset) => assetIdOf(asset) && isAssignedTool(asset));
        } catch {
            // Fall through to the assigned-all list.
        }
    }

    const response = await axiosInstance.get('/AssetItem/assigned/all', {
        params: { status: 'Assigned' },
        skipToast: true,
    });
    const list = Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.items)
            ? response.data.items
            : [];
    return list.filter((asset) => {
        const assignedId = asset?.assignedTo?._id || asset?.assignedTo;
        return (
            assetIdOf(asset) &&
            isAssignedTool(asset) &&
            (!holderId || String(assignedId) === String(holderId))
        );
    });
}
