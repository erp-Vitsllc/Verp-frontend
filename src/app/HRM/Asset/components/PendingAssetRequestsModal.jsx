'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import ConfirmAlertDialog from '@/components/ConfirmAlertDialog';
import { useRouter } from 'next/navigation';
import BulkPendingResolveModal from './BulkPendingResolveModal';
import BulkAssignmentAcknowledgeModal from './BulkAssignmentAcknowledgeModal';
import OwnerOnDutyReviewModal from './OwnerOnDutyReviewModal';
import { isPendingInboxRowVisible } from '../utils/assetRequestLabels';
import { dedupeAssetPendingInboxItems, invalidateAssetPendingInbox } from '../utils/assetPendingInboxCount';
import {
    filterToolsAssetInboxRows,
    filterVehicleAssetInboxRows,
    isUtilityBillInboxRow,
    collapseSimBillPaymentReminders,
} from '@/utils/assetInboxScope';
import {
    resolveBulkAssignmentGroupId,
    isBulkAssignmentInboxRow,
    isBulkActionInboxRow,
    withBulkActionAssetIds,
    resolvePendingInboxRowPath,
    isDisplayableAssetPendingInboxRow,
} from '@/utils/assetNotificationRouting';
import { navigateFromNotificationClick } from '@/utils/listReturnNavigation';
import { canDismissAssetInboxNotifications } from '@/utils/permissions';
import { shouldUseBlockingNotificationLoader } from '@/utils/notificationModalLoad';
import {
    ASSET_PENDING_INBOX_ENDPOINT,
    fetchAssetPendingInbox,
    getCachedPendingInbox,
    rememberPendingInbox,
} from '@/utils/pendingInboxFetch';
import {
    getCachedModuleNotificationBundle,
    getVehicleModuleInboxRows,
    loadModuleNotificationBundle,
} from '@/utils/moduleNotifications';
import { mapAssetPendingInboxToRow } from '@/utils/notificationInboxPresentation';
import NotificationInboxModal from '@/components/notifications/NotificationInboxModal';

/**
 * Pending inbox: one row per dashboard item. Single-asset rows navigate to the asset.
 * Bulk groups open a sub-modal to approve/reject per asset.
 */
/**
 * @param {'all'|'tools'|'vehicle'|'utility'} inboxScope — tools = equipment; vehicle = fleet; utility = Utility Bill Payment only.
 * @param {(path: string, row: object) => boolean} [onActivatePath] — return true if the parent handled
 *   opening (e.g. same-page Utility Bills review). When true, navigation is skipped.
 */
export default function PendingAssetRequestsModal({
    isOpen,
    onClose,
    onRefreshParent,
    inboxScope = 'all',
    onPendingInboxCount,
    onActivatePath,
}) {
    const { toast } = useToast();
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [items, setItems] = useState([]);
    const itemsRef = useRef(items);
    itemsRef.current = items;
    const [bulkRow, setBulkRow] = useState(null);
    const [bulkAssignmentGroupId, setBulkAssignmentGroupId] = useState(null);
    const [ownerOnDutyRow, setOwnerOnDutyRow] = useState(null);
    const [deletingId, setDeletingId] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [canDeleteNotifications, setCanDeleteNotifications] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        setCanDeleteNotifications(canDismissAssetInboxNotifications());
    }, [isOpen]);

    const mergeVehicleModuleRows = useCallback(async (apiRows) => {
        if (inboxScope !== 'vehicle') return apiRows;
        let moduleRows = getVehicleModuleInboxRows();
        // Sidebar already warmed the bundle; only rebuild if cache is cold.
        if (!moduleRows.length && !getCachedModuleNotificationBundle()) {
            try {
                const { bundle } = await loadModuleNotificationBundle(axiosInstance, {
                    skipEmployees: true,
                });
                moduleRows = getVehicleModuleInboxRows(bundle);
            } catch {
                moduleRows = [];
            }
        }
        const expiryKey = (row) =>
            `${row?.requestObjectId || row?.primaryAssetId || ''}|${String(row?.extra1 || '').trim()}`;
        const isDocumentExpiryRow = (row) =>
            String(row?.requestType || '') === 'Vehicle Document Expiry Reminder';
        const liveExpiryKeys = new Set((apiRows || []).filter(isDocumentExpiryRow).map(expiryKey));
        const moduleKept = moduleRows.filter(
            (row) => !isDocumentExpiryRow(row) || liveExpiryKeys.has(expiryKey(row)),
        );
        return dedupeAssetPendingInboxItems([...(apiRows || []), ...moduleKept]);
    }, [inboxScope]);

    const load = useCallback(async ({ force = false } = {}) => {
        const fetchScope = inboxScope === 'utility' ? 'tools' : inboxScope;
        const cacheParams =
            fetchScope === 'tools' || fetchScope === 'vehicle' ? { scope: fetchScope } : {};
        const cached = !force ? getCachedPendingInbox(ASSET_PENDING_INBOX_ENDPOINT, cacheParams) : null;
        const partitionByScope = (list) => {
            const deduped = dedupeAssetPendingInboxItems(list);
            if (inboxScope === 'utility') return deduped.filter(isUtilityBillInboxRow);
            if (inboxScope === 'tools') return filterToolsAssetInboxRows(deduped);
            if (inboxScope === 'vehicle') return filterVehicleAssetInboxRows(deduped);
            return deduped;
        };

        if (cached?.length && itemsRef.current.length === 0) {
            const dedupedCached = await mergeVehicleModuleRows(partitionByScope(cached));
            setItems(dedupedCached);
            if (typeof onPendingInboxCount === 'function') {
                onPendingInboxCount(
                    dedupedCached.filter(isPendingInboxRowVisible).filter(isDisplayableAssetPendingInboxRow).length,
                );
            }
        }

        const hasVisibleItems =
            itemsRef.current.length > 0 || (cached?.length ?? 0) > 0;
        const block = shouldUseBlockingNotificationLoader(hasVisibleItems ? 1 : 0);
        if (block) setLoading(true);
        else setRefreshing(true);
        try {
            // Always skipSync for UI open — full sync was hanging the Vehicle pending modal.
            const list = await mergeVehicleModuleRows(
                partitionByScope(
                    await fetchAssetPendingInbox(axiosInstance, {
                        inboxScope: fetchScope,
                        skipSync: true,
                        skipToast: true,
                        force,
                    }),
                ),
            );
            setItems(list);
            if (typeof onPendingInboxCount === 'function') {
                onPendingInboxCount(
                    list.filter(isPendingInboxRowVisible).filter(isDisplayableAssetPendingInboxRow).length,
                );
            }
        } catch (e) {
            toast({ variant: 'destructive', title: 'Error', description: e?.response?.data?.message || 'Could not load pending requests.' });
            if (itemsRef.current.length === 0) {
                setItems([]);
            }
            if (typeof onPendingInboxCount === 'function') {
                onPendingInboxCount(0);
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [toast, inboxScope, onPendingInboxCount, mergeVehicleModuleRows]);

    useEffect(() => {
        if (!isOpen) return;
        // Hydrate from badge cache immediately (same frame as open) before network.
        const fetchScope = inboxScope === 'utility' ? 'tools' : inboxScope;
        const cacheParams =
            fetchScope === 'tools' || fetchScope === 'vehicle' ? { scope: fetchScope } : {};
        const cached = getCachedPendingInbox(ASSET_PENDING_INBOX_ENDPOINT, cacheParams);
        if (cached?.length) {
            const deduped = dedupeAssetPendingInboxItems(cached);
            const partitioned =
                inboxScope === 'utility'
                    ? deduped.filter(isUtilityBillInboxRow)
                    : inboxScope === 'tools'
                        ? filterToolsAssetInboxRows(deduped)
                        : inboxScope === 'vehicle'
                            ? filterVehicleAssetInboxRows(deduped)
                            : deduped;
            // Include sidebar Vehicle module rows so open never flashes empty while API loads.
            const hydrated =
                inboxScope === 'vehicle'
                    ? dedupeAssetPendingInboxItems([...partitioned, ...getVehicleModuleInboxRows()])
                    : partitioned;
            setItems(hydrated);
            if (typeof onPendingInboxCount === 'function') {
                onPendingInboxCount(
                    hydrated.filter(isPendingInboxRowVisible).filter(isDisplayableAssetPendingInboxRow).length,
                );
            }
        } else if (inboxScope === 'vehicle') {
            const moduleRows = getVehicleModuleInboxRows();
            if (moduleRows.length) {
                setItems(moduleRows);
                if (typeof onPendingInboxCount === 'function') {
                    onPendingInboxCount(
                        moduleRows.filter(isPendingInboxRowVisible).filter(isDisplayableAssetPendingInboxRow).length,
                    );
                }
            }
        }
        load({ force: true });
        setBulkRow(null);
        setBulkAssignmentGroupId(null);
    }, [isOpen, load, inboxScope, onPendingInboxCount]);

    const handleRowActivate = (row) => {
        if (row.requestType === 'Asset Owner On Duty' && row.dashboardActionId) {
            setOwnerOnDutyRow(row);
            return;
        }

        // Bulk-assign → Accept/Reject checkbox modal (never single-asset page).
        const assignmentGroupId = resolveBulkAssignmentGroupId(row);
        if (assignmentGroupId || isBulkAssignmentInboxRow(row)) {
            if (assignmentGroupId) {
                setBulkAssignmentGroupId(assignmentGroupId);
                return;
            }
            toast({
                variant: 'destructive',
                title: 'Batch unavailable',
                description: 'This bulk assignment has no group id. Refresh and try again.',
            });
            return;
        }

        // Bulk leave / return / EOL / L&D / transfer / creation → list modal BEFORE any page redirect.
        if (
            isBulkActionInboxRow(row) ||
            (row?.isBulk && Array.isArray(row?.bulkAssetIds) && row.bulkAssetIds.length > 1) ||
            (Array.isArray(row?.bulkAssets) && row.bulkAssets.length > 1)
        ) {
            setBulkRow(withBulkActionAssetIds(row));
            return;
        }

        const path = resolvePendingInboxRowPath(row);
        if (path) {
            // Same-page Utility Bills: parent opens review modal directly (router.push alone often no-ops).
            if (typeof onActivatePath === 'function' && onActivatePath(path, row)) {
                onClose();
                return;
            }
            navigateFromNotificationClick(router, path);
            onClose();
            return;
        }

        toast({
            variant: 'destructive',
            title: 'Missing asset',
            description: 'Could not resolve this request.',
        });
    };

    const executeDeleteNotification = async () => {
        const row = deleteTarget;
        if (!row) return;
        const actionIds = [
            ...new Set(
                [
                    ...(Array.isArray(row.groupedDashboardActionIds) ? row.groupedDashboardActionIds : []),
                    row.dashboardActionId,
                ].filter(Boolean).map(String),
            ),
        ];
        const actionId = actionIds[0];
        if (!actionId) return;
        setDeletingId(actionId);
        try {
            await Promise.all(
                actionIds.map((id) => axiosInstance.delete(`/AssetItem/dashboard/pending-inbox/${id}`)),
            );
            setItems((prev) => {
                const drop = new Set(actionIds);
                const next = prev.filter((item) => !drop.has(String(item.dashboardActionId)));
                const fetchScope = inboxScope === 'utility' ? 'tools' : inboxScope;
                const cacheParams =
                    fetchScope === 'tools' || fetchScope === 'vehicle' ? { scope: fetchScope } : {};
                rememberPendingInbox(ASSET_PENDING_INBOX_ENDPOINT, cacheParams, next);
                if (typeof onPendingInboxCount === 'function') {
                    onPendingInboxCount(
                        collapseSimBillPaymentReminders(
                            next.filter(isPendingInboxRowVisible).filter(isDisplayableAssetPendingInboxRow),
                        ).length,
                    );
                }
                return next;
            });
            invalidateAssetPendingInbox(
                inboxScope === 'vehicle'
                    ? 'vehicle'
                    : inboxScope === 'tools' || inboxScope === 'utility'
                      ? 'tools'
                      : 'all',
            );
            toast({ title: 'Notification removed' });
            setBulkRow((prev) => (prev?.dashboardActionId === actionId ? null : prev));
            await load({ force: true });
            onRefreshParent?.();
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not remove',
                description: err?.response?.data?.message || 'Try again.',
            });
        } finally {
            setDeletingId(null);
            setDeleteTarget(null);
        }
    };

    const visibleRows = useMemo(() => {
        return collapseSimBillPaymentReminders(
            dedupeAssetPendingInboxItems(items)
                .filter(isPendingInboxRowVisible)
                .filter(isDisplayableAssetPendingInboxRow),
        );
    }, [items]);

    // Bell badge must match what the modal actually lists (never count 4 / show 0).
    useEffect(() => {
        if (!isOpen) return;
        if (typeof onPendingInboxCount === 'function') {
            onPendingInboxCount(visibleRows.length);
        }
    }, [isOpen, visibleRows, onPendingInboxCount]);

    const notificationRows = useMemo(
        () => visibleRows.map((row, index) => mapAssetPendingInboxToRow(row, index)),
        [visibleRows],
    );

    const modalTitle =
        inboxScope === 'vehicle'
            ? 'Vehicle pending'
            : inboxScope === 'tools'
                ? 'Tools & equipment pending'
                : 'Pending requests';

    if (!isOpen) return null;

    return (
        <>
            {!bulkRow && !ownerOnDutyRow && !bulkAssignmentGroupId && (
                <NotificationInboxModal
                    isOpen={isOpen}
                    onClose={onClose}
                    title={modalTitle}
                    items={notificationRows}
                    loading={loading && visibleRows.length === 0}
                    refreshing={refreshing}
                    emptyMessage={
                        inboxScope === 'vehicle'
                            ? 'No pending vehicle tasks in your inbox.'
                            : 'No pending asset requests in your inbox.'
                    }
                    onItemClick={handleRowActivate}
                    getItemHref={(row) => {
                        if (
                            resolveBulkAssignmentGroupId(row) ||
                            isBulkAssignmentInboxRow(row) ||
                            isBulkActionInboxRow(row) ||
                            (row?.isBulk && Array.isArray(row?.bulkAssetIds) && row.bulkAssetIds.length > 1) ||
                            (Array.isArray(row?.bulkAssets) && row.bulkAssets.length > 1)
                        ) {
                            return '';
                        }
                        return resolvePendingInboxRowPath(row) || '';
                    }}
                    onDelete={
                        canDeleteNotifications
                            ? (row) => setDeleteTarget(row)
                            : undefined
                    }
                />
            )}

            <BulkPendingResolveModal
                isOpen={!!bulkRow}
                row={bulkRow}
                onClose={() => setBulkRow(null)}
                onSuccess={() => {
                    invalidateAssetPendingInbox(inboxScope === 'vehicle' ? 'vehicle' : inboxScope === 'tools' ? 'tools' : 'all');
                    load({ force: true });
                    onRefreshParent?.();
                }}
            />
            <BulkAssignmentAcknowledgeModal
                isOpen={!!bulkAssignmentGroupId}
                groupId={bulkAssignmentGroupId || ''}
                onClose={() => setBulkAssignmentGroupId(null)}
                onSuccess={() => {
                    setBulkAssignmentGroupId(null);
                    invalidateAssetPendingInbox(inboxScope === 'vehicle' ? 'vehicle' : inboxScope === 'tools' ? 'tools' : 'all');
                    load({ force: true });
                    onRefreshParent?.();
                }}
            />
            <OwnerOnDutyReviewModal
                isOpen={!!ownerOnDutyRow}
                dashboardActionId={ownerOnDutyRow?.dashboardActionId}
                onClose={() => {
                    setOwnerOnDutyRow(null);
                }}
                onCompleted={() => {
                    setOwnerOnDutyRow(null);
                    invalidateAssetPendingInbox(inboxScope === 'vehicle' ? 'vehicle' : inboxScope === 'tools' ? 'tools' : 'all');
                    load({ force: true });
                    onRefreshParent?.();
                }}
            />
            <ConfirmAlertDialog
                open={Boolean(deleteTarget)}
                onOpenChange={(open) => !open && !deletingId && setDeleteTarget(null)}
                title="Remove notification?"
                description={
                    deleteTarget?.isCreatorOutcome
                        ? 'Remove this notification from your list? You can still edit or delete the draft asset from its detail page.'
                        : 'Remove this notification from the inbox? Only administrators can dismiss items assigned to other users.'
                }
                confirmLabel="Remove"
                destructive
                loading={Boolean(deletingId)}
                onConfirm={executeDeleteNotification}
            />
        </>
    );
}
