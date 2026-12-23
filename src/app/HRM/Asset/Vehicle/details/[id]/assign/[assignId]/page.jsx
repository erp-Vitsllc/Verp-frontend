'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, startTransition } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useNotificationFocusScroll } from '@/hooks/useNotificationFocusScroll';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import ListReturnBackButton from '@/components/ListReturnBackButton';
import { useListReturnBack } from '@/hooks/useListReturnBack';
import axiosInstance from '@/utils/axios';
import { Car, Loader2, FileText } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import VehicleHandoverAssignGrid from '../../../../components/VehicleHandoverAssignGrid';
import VehicleHandoverAssignWorkflowPanel from '../../../../components/VehicleHandoverAssignWorkflowPanel';
import VehicleHandoverReceiverAssessmentCard from '../../../../components/VehicleHandoverReceiverAssessmentCard';
import VehicleHandoverBodyConditionCard from '../../../../components/VehicleHandoverBodyConditionCard';
import AddVehicleFineModal from '@/app/HRM/Fine/components/AddVehicleFineModal';
import { invalidateAssetPendingInbox } from '@/app/HRM/Asset/utils/assetPendingInboxCount';
import {
    applyVehicleAfterHandoverApproval,
    isFlowchartAdminOfficerUser,
    isHandoverHrStage,
    isHandoverHistoryFullyApproved,
    mergeHandoverHistoryAfterHrApproval,
} from '../../../../utils/vehicleHandoverAssignActions';
import {
    buildLiveHandoverEntry,
    getHandoverDisplayStatus,
    isVehicleInspectionHandoverEntry,
    resolveHandoverDeleteHistoryId,
} from '../../../../utils/vehicleHandoverHistory';
import VehicleHandoverAssignHeaderCards from '../../../../components/VehicleHandoverAssignHeaderCards';
import VehicleHandoverAttachmentPanel from '../../../../components/VehicleHandoverAttachmentPanel';
import { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG } from '../../../../utils/vehicleHandoverAssignWorkflowTrackerConfig';
import { useHandoverAssignPermissions } from '../../../../hooks/useHandoverAssignPermissions';
import { BODY_CONDITION_VIEW_FIELDS } from '../../../../utils/vehicleHandoverBodyCondition';
import {
    buildHandoverApprovalFineInitialData,
    buildHandoverItemFineInitialData,
    HANDOVER_DAMAGE_FINE_MODAL_PROPS,
    resolveHandoverAggregateApprovalFine,
    canManageHandoverItemFines,
    indexHandoverItemFineInclusions,
    indexHandoverItemFineWaivers,
    indexHandoverItemFines,
    updateHandoverItemFineWaiver,
} from '../../../../utils/vehicleHandoverItemFineUtils';
import {
    isReceiverAssessmentMarkedDone,
} from '../../../../utils/vehicleHandoverReceiverAssessment';
import { enrichVehicleWithLocatorKm } from '../../../../utils/enrichVehicleWithLocatorKm';

function mergeHistoryEntryIntoList(list, entry) {
    if (!entry?._id || !Array.isArray(list)) return list;
    const entryId = String(entry._id);
    const index = list.findIndex((row) => String(row?._id) === entryId);
    if (index === -1) return [...list, entry];
    const next = [...list];
    next[index] = { ...next[index], ...entry };
    return next;
}

function readPendingServicePhotoReview(historyEntry) {
    const pending = historyEntry?.details?.pendingServicePhotoReview;
    if (!pending || typeof pending !== 'object') return null;
    if (String(pending.status || '').toLowerCase() !== 'pending') return null;
    if (!Array.isArray(pending.images) || !pending.images.length) return null;
    return pending;
}

function bodyPartLabel(key) {
    const field = BODY_CONDITION_VIEW_FIELDS.find((row) => row.key === key);
    return field?.label || key;
}

const { page: assignPageLayout } = VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG;

const PAGE_SECTION_ANIMATION =
    'animate-in fade-in slide-in-from-bottom-4 duration-500 fill-mode-forwards';

const ASSIGN_TABS = [
    { id: 'details', label: 'Details' },
    { id: 'attachment', label: 'Attachment' },
];

function AssignPageTabs({ activeTab, onChange }) {
    return (
        <div className="mb-6 flex gap-2 border-b border-gray-200 print:hidden">
            {ASSIGN_TABS.map((tab) => (
                <button
                    key={tab.id}
                    type="button"
                    onClick={() => onChange(tab.id)}
                    className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${
                        activeTab === tab.id
                            ? 'border-slate-900 text-slate-900'
                            : 'border-transparent text-gray-500 hover:text-gray-700'
                    }`}
                >
                    {tab.label}
                </button>
            ))}
        </div>
    );
}

function VehicleHandoverAssignPageContent() {
    const params = useParams();
    const router = useRouter();
    const searchParams = useSearchParams();
    const { toast } = useToast();
    const vehicleId = params?.id;
    const assignId = params?.assignId;
    const activeTab = searchParams.get('tab') === 'attachment' ? 'attachment' : 'details';

    const [vehicle, setVehicle] = useState(null);
    const [historyEntry, setHistoryEntry] = useState(null);
    const [assetHistory, setAssetHistory] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showHandoverFineModal, setShowHandoverFineModal] = useState(false);
    const pendingHandoverApprovalRef = useRef(false);
    const [handoverFineSubmitting, setHandoverFineSubmitting] = useState(false);
    const [handoverFines, setHandoverFines] = useState([]);
    const [itemFineInitialData, setItemFineInitialData] = useState(null);
    const [photoReviewBusy, setPhotoReviewBusy] = useState(false);
    const [approvalBusy, setApprovalBusy] = useState(false);
    const approvalHeaderRef = useRef(null);
    const assessmentSectionRef = useRef(null);

    const {
        canEditReports,
        canApprove,
        canReviewInspection,
        canEditInspectionForm,
        canEditInspectionAccessories,
        canSubmitInspectionForHr,
        canForceEditPhotos,
        isHandoverHrStage: handoverAtHrStage,
        isFlowchartHr,
        currentUser,
        flowchartAdminRow,
        flowchartRows,
        hrActiveHolder,
        loading: permissionsLoading,
    } = useHandoverAssignPermissions(vehicle, historyEntry, assetHistory);
    const isInspectionHandover = isVehicleInspectionHandoverEntry(historyEntry, vehicle);
    const reportsReadOnly = !permissionsLoading && !canEditReports && !canForceEditPhotos;
    const inspectionFormReadOnly =
        !permissionsLoading && !canEditInspectionForm && !canForceEditPhotos;
    const inspectionAccessoriesReadOnly =
        permissionsLoading || (!canEditInspectionAccessories && !canForceEditPhotos);
    const accessoriesReadOnly = isInspectionHandover
        ? inspectionAccessoriesReadOnly
        : reportsReadOnly;

    const isHrReviewStage = useMemo(
        () =>
            handoverAtHrStage ||
            isHandoverHrStage(vehicle, historyEntry, assetHistory) ||
            canReviewInspection,
        [canReviewInspection, handoverAtHrStage, vehicle, historyEntry],
    );

    const handoverFineVehicles = useMemo(
        () =>
            vehicle
                ? [
                      {
                          _id: vehicle._id,
                          assetId: vehicle.assetId || '',
                          name: vehicle.name || vehicle.assetId || 'Vehicle',
                          plateNumber: vehicle.plateNumber || '',
                          assignedTo: vehicle.assignedTo || null,
                          assignedCompany: vehicle.assignedCompany || null,
                          status: vehicle.status || '',
                      },
                  ]
                : [],
        [vehicle],
    );

    const handoverFineEmployees = useMemo(() => {
        const assignee = historyEntry?.assignedTo || vehicle?.assignedTo;
        if (!assignee?.employeeId) return [];
        return [
            {
                employeeId: assignee.employeeId,
                firstName: assignee.firstName || '',
                lastName: assignee.lastName || '',
                company: assignee.company || null,
            },
        ];
    }, [historyEntry, vehicle]);

    const handoverItemFineIndex = useMemo(
        () => indexHandoverItemFines(handoverFines, historyEntry?._id),
        [handoverFines, historyEntry?._id],
    );

    const handoverItemFineWaiverIndex = useMemo(
        () => indexHandoverItemFineWaivers(historyEntry),
        [historyEntry],
    );

    const handoverItemFineInclusionIndex = useMemo(
        () => indexHandoverItemFineInclusions(historyEntry),
        [historyEntry],
    );

    const handoverItemFineIndexForUi = useMemo(
        () => (isInspectionHandover ? {} : handoverItemFineIndex),
        [isInspectionHandover, handoverItemFineIndex],
    );

    const handoverItemFineWaiversForUi = useMemo(
        () => (isInspectionHandover ? {} : handoverItemFineWaiverIndex),
        [isInspectionHandover, handoverItemFineWaiverIndex],
    );

    const handoverItemFineInclusionsForUi = useMemo(
        () => (isInspectionHandover ? {} : handoverItemFineInclusionIndex),
        [isInspectionHandover, handoverItemFineInclusionIndex],
    );

    const handoverFinesForUi = useMemo(
        () => (isInspectionHandover ? [] : handoverFines),
        [handoverFines, isInspectionHandover],
    );

    const approvedHandoverFineIds = useMemo(() => {
        const fromDetails = Array.isArray(historyEntry?.details?.handoverFineIds)
            ? historyEntry.details.handoverFineIds
            : [];
        const primary = historyEntry?.details?.handoverFineId
            ? [historyEntry.details.handoverFineId]
            : [];
        const fromFines = handoverFines
            .filter(
                (fine) =>
                    String(fine?.handoverApprovalContext?.historyId || '') ===
                    String(historyEntry?._id || ''),
            )
            .map((fine) => fine._id);
        const ids = [...new Set([...fromDetails, ...primary, ...fromFines].map((id) => String(id)).filter(Boolean))];
        return ids.filter((id) => {
            const fine = handoverFines.find((row) => String(row?._id) === id);
            const ctx = fine?.handoverApprovalContext;
            const isAggregateDraft =
                fine &&
                String(fine.fineStatus || '') === 'Draft' &&
                ctx &&
                !ctx.itemType &&
                !ctx.itemKey;
            return !isAggregateDraft;
        });
    }, [handoverFines, historyEntry]);

    const aggregateHandoverFine = useMemo(
        () => resolveHandoverAggregateApprovalFine(handoverFinesForUi, historyEntry?._id),
        [handoverFinesForUi, historyEntry?._id],
    );
    const isHandoverAdminOfficer = useMemo(
        () => isFlowchartAdminOfficerUser(currentUser, flowchartAdminRow),
        [currentUser, flowchartAdminRow],
    );
    const handoverFullyApprovedForFine = isHandoverHistoryFullyApproved(historyEntry, vehicle, assetHistory);
    const handoverFineAwaitingAdmin =
        historyEntry?.details?.handoverFineAwaitingAdminOfficer === true &&
        !String(historyEntry?.details?.handoverFineId || '').trim();
    const aggregateFineIsDraft =
        Boolean(aggregateHandoverFine?._id) &&
        String(aggregateHandoverFine?.fineStatus || '') === 'Draft';
    const showAddHandoverFine =
        !permissionsLoading &&
        !isInspectionHandover &&
        handoverFullyApprovedForFine &&
        isHandoverAdminOfficer &&
        (handoverFineAwaitingAdmin || aggregateFineIsDraft);
    const handoverFineWaitingNote =
        !permissionsLoading &&
        !isInspectionHandover &&
        handoverFullyApprovedForFine &&
        !isHandoverAdminOfficer &&
        (handoverFineAwaitingAdmin || aggregateFineIsDraft)
            ? 'Waiting for the Admin Officer to add the vehicle damage fine.'
            : '';

    const canManageItemFines = useMemo(
        () =>
            !isInspectionHandover &&
            canManageHandoverItemFines({ isFlowchartHr, vehicle, historyEntry }),
        [isInspectionHandover, isFlowchartHr, vehicle, historyEntry],
    );

    const pendingPhotoReview = useMemo(
        () => readPendingServicePhotoReview(historyEntry),
        [historyEntry],
    );
    const canReviewServicePhotos = Boolean(pendingPhotoReview && isFlowchartHr);

    const fetchHandoverFines = useCallback(async (vehicleData) => {
        if (!vehicleData?._id) return;
        try {
            const [byObjectIdResp, byAssetCodeResp] = await Promise.all([
                axiosInstance.get('/Fine', { params: { vehicleId: vehicleData._id } }),
                vehicleData.assetId
                    ? axiosInstance.get('/Fine', { params: { assetId: vehicleData.assetId } })
                    : Promise.resolve({ data: { fines: [] } }),
            ]);
            const merged = [
                ...(byObjectIdResp?.data?.fines || []),
                ...(byAssetCodeResp?.data?.fines || []),
            ];
            const seen = new Set();
            const deduped = [];
            merged.forEach((fine) => {
                const id = String(fine?._id || '');
                if (!id || seen.has(id)) return;
                seen.add(id);
                deduped.push(fine);
            });
            setHandoverFines(deduped);
        } catch {
            setHandoverFines([]);
        }
    }, []);

    const removeHandoverItemFine = useCallback(
        async ({ itemType, itemKey, itemLabel }) => {
            const historyId = historyEntry?._id;
            if (!historyId || String(historyId).startsWith('live-')) {
                toast({
                    variant: 'destructive',
                    title: 'Cannot remove fine',
                    description: 'Save the handover record before updating item fines.',
                });
                return;
            }
            try {
                const updated = await updateHandoverItemFineWaiver(axiosInstance, historyId, {
                    itemType,
                    itemKey,
                    decision: 'exclude',
                });
                setHistoryEntry(updated);
                setAssetHistory((prev) => mergeHistoryEntryIntoList(prev, updated));
                if (vehicle) {
                    await fetchHandoverFines(vehicle);
                }
                toast({
                    title: 'Removed from fine',
                    description: `${itemLabel || itemKey} will not be included in the handover fine.`,
                });
            } catch (error) {
                toast({
                    variant: 'destructive',
                    title: 'Could not remove from fine',
                    description: error.response?.data?.message || error.message || 'Please try again.',
                });
            }
        },
        [fetchHandoverFines, historyEntry?._id, toast, vehicle],
    );

    const markHandoverItemFineInclude = useCallback(
        async ({ itemType, itemKey, itemLabel }) => {
            const historyId = historyEntry?._id;
            if (!historyId || String(historyId).startsWith('live-')) {
                toast({
                    variant: 'destructive',
                    title: 'Cannot add to fine',
                    description: 'Save the handover record before updating item fines.',
                });
                return;
            }
            try {
                const updated = await updateHandoverItemFineWaiver(axiosInstance, historyId, {
                    itemType,
                    itemKey,
                    decision: 'include',
                });
                setHistoryEntry(updated);
                setAssetHistory((prev) => mergeHistoryEntryIntoList(prev, updated));
                toast({
                    title: 'Added in fine',
                    description: `${itemLabel || itemKey} is marked for fine. After approval, the Admin Officer adds the vehicle damage fine.`,
                });
            } catch (error) {
                toast({
                    variant: 'destructive',
                    title: 'Could not add to fine',
                    description: error.response?.data?.message || error.message || 'Please try again.',
                });
            }
        },
        [historyEntry?._id, toast],
    );

    const openHandoverItemFine = useCallback(
        (payload) => {
            if (payload?.existingFine?._id) {
                const assignee = historyEntry?.assignedTo || vehicle?.assignedTo;
                setItemFineInitialData(
                    buildHandoverItemFineInitialData({
                        vehicle,
                        historyEntry,
                        itemType: payload.itemType,
                        itemKey: payload.itemKey,
                        itemLabel: payload.itemLabel,
                        existingFine: payload.existingFine,
                        assignee,
                        photo: payload.photo,
                        previousPhoto: payload.previousPhoto,
                        comment: payload.comment,
                        previousComment: payload.previousComment,
                        present: payload.present,
                        previousPresent: payload.previousPresent,
                        photoUrl: payload.photoUrl,
                        previousPhotoUrl: payload.previousPhotoUrl,
                        photoChanged: payload.photoChanged,
                    }),
                );
                pendingHandoverApprovalRef.current = false;
                setShowHandoverFineModal(true);
                return;
            }
            void markHandoverItemFineInclude(payload);
        },
        [historyEntry, markHandoverItemFineInclude, vehicle],
    );

    const handoverAssetHistory = useMemo(() => {
        if (!historyEntry?._id) return assetHistory;
        const entryId = String(historyEntry._id);
        const index = assetHistory.findIndex((row) => String(row?._id) === entryId);
        if (index >= 0) {
            const merged = [...assetHistory];
            merged[index] = {
                ...merged[index],
                ...historyEntry,
                details: {
                    ...(merged[index]?.details && typeof merged[index].details === 'object'
                        ? merged[index].details
                        : {}),
                    ...(historyEntry?.details && typeof historyEntry.details === 'object'
                        ? historyEntry.details
                        : {}),
                },
            };
            return merged;
        }
        return [historyEntry, ...assetHistory];
    }, [assetHistory, historyEntry]);

    const scrollToApprovalHeader = useCallback(() => {
        approvalHeaderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, []);

    const scrollToAssessmentSection = useCallback(() => {
        assessmentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, []);

    const setActiveTab = useCallback(
        (tabId) => {
            const query = tabId === 'attachment' ? '?tab=attachment' : '';
            router.replace(`/HRM/Asset/Vehicle/details/${vehicleId}/assign/${assignId}${query}`);
        },
        [assignId, router, vehicleId],
    );

    const refreshAll = useCallback(async () => {
        if (!vehicleId || !assignId) return;
        try {
            const [vehicleRes, historyRes, recordRes] = await Promise.all([
                // Skip signing every service/doc — handover reads accessories/photos via storage proxy.
                axiosInstance.get(`/AssetItem/detail/${vehicleId}`, {
                    params: { deferServiceSigning: '1' },
                }),
                axiosInstance.get(`/AssetItem/${vehicleId}/history`, {
                    params: { forHandover: '1', includeReports: '1' },
                    skipToast: true,
                }),
                axiosInstance
                    .get(`/AssetItem/history-record/${assignId}`, { skipToast: true })
                    .catch(() => ({ data: null })),
            ]);
            const vehicleData = await enrichVehicleWithLocatorKm(vehicleRes.data);
            const historyList = Array.isArray(historyRes.data)
                ? historyRes.data
                : historyRes.data?.history || [];
            const entry =
                recordRes?.data ||
                historyList.find((row) => String(row?._id) === String(assignId)) ||
                null;

            setVehicle(vehicleData);
            setAssetHistory(entry ? mergeHistoryEntryIntoList(historyList, entry) : historyList);
            if (entry) setHistoryEntry(entry);
            await fetchHandoverFines(vehicleData);
        } catch {
            /* keep current */
        }
    }, [assignId, fetchHandoverFines, vehicleId]);

    const handleServicePhotoReview = useCallback(
        async (action) => {
            if (!vehicle?._id || !historyEntry?._id || photoReviewBusy) return;
            setPhotoReviewBusy(true);
            try {
                const res = await axiosInstance.post(
                    `/AssetItem/${vehicle._id}/handover/${historyEntry._id}/service-photo-review`,
                    { action },
                );
                if (res.data?.history) {
                    setHistoryEntry(res.data.history);
                    setAssetHistory((prev) => mergeHistoryEntryIntoList(prev, res.data.history));
                }
                if (res.data?.asset) {
                    setVehicle((prev) => ({ ...(prev || {}), ...res.data.asset }));
                }
                toast({
                    title: action === 'approve' ? 'Photos replaced' : 'Previous photos kept',
                    description:
                        action === 'approve'
                            ? 'Assignment body-condition photos were updated.'
                            : 'The previous assignment photos were kept.',
                });
                invalidateAssetPendingInbox('vehicle');
                await refreshAll();
            } catch (error) {
                toast({
                    variant: 'destructive',
                    title: 'Could not complete photo review',
                    description: error.response?.data?.message || error.message || 'Please try again.',
                });
            } finally {
                setPhotoReviewBusy(false);
            }
        },
        [historyEntry?._id, photoReviewBusy, refreshAll, toast, vehicle?._id],
    );

    const completeHandoverAcceptance = useCallback(
        async (handoverFineId = null, handoverFineIds = null, options = {}) => {
            if (!vehicle?._id) return;
            setHandoverFineSubmitting(true);
            try {
                const payload = { action: 'Accept', comments: '' };
                const ids = [
                    ...(Array.isArray(handoverFineIds) ? handoverFineIds : []),
                    ...(handoverFineId ? [handoverFineId] : []),
                ]
                    .map((id) => String(id || '').trim())
                    .filter(Boolean);
                const uniqueIds = [...new Set(ids)];
                if (uniqueIds.length > 0) {
                    payload.handoverFineId = uniqueIds[0];
                    payload.handoverFineIds = uniqueIds;
                }
                const respondRes = await axiosInstance.put(
                    `/AssetItem/${vehicle._id}/respond`,
                    payload,
                    { skipActionDedupe: true },
                );
                const savedVehicle = respondRes.data?.asset || (respondRes.data?._id ? respondRes.data : null);
                if (historyEntry) {
                    const nextHistory = mergeHandoverHistoryAfterHrApproval(historyEntry);
                    setHistoryEntry(nextHistory);
                    setAssetHistory((prev) => mergeHistoryEntryIntoList(prev, nextHistory));
                    setVehicle((prev) => {
                        const base = applyVehicleAfterHandoverApproval(prev, nextHistory);
                        if (!savedVehicle?._id) return base;
                        return {
                            ...base,
                            status: savedVehicle.status || base.status,
                            acceptanceStatus: savedVehicle.acceptanceStatus || base.acceptanceStatus,
                            pendingActionDetails: savedVehicle.pendingActionDetails ?? base.pendingActionDetails,
                        };
                    });
                }
                toast({
                    title: 'Approved',
                    description: options.adminFineFollowUp
                        ? 'Handover approved. The Admin Officer will add the vehicle damage fine.'
                        : uniqueIds.length
                          ? 'Handover approved. Draft fine rows are ready to edit amounts.'
                          : 'Handover approved successfully.',
                });
                invalidateAssetPendingInbox('vehicle');
                void refreshAll();
            } catch (error) {
                toast({
                    variant: 'destructive',
                    title: 'Approval failed',
                    description: error.response?.data?.message || 'Could not complete handover approval.',
                });
                throw error;
            } finally {
                setHandoverFineSubmitting(false);
            }
        },
        [historyEntry, refreshAll, toast, vehicle?._id],
    );

    const approveHandoverWithMarkedFines = useCallback(async () => {
        await completeHandoverAcceptance(null, null, { adminFineFollowUp: true });
    }, [completeHandoverAcceptance]);

    const openAdminHandoverFine = useCallback(() => {
        const assignee = historyEntry?.assignedTo || vehicle?.assignedTo;
        const employeeName = `${assignee?.firstName || ''} ${assignee?.lastName || ''}`.trim();
        const existingFine = resolveHandoverAggregateApprovalFine(handoverFines, historyEntry?._id);
        const seeded = buildHandoverApprovalFineInitialData({
            vehicle,
            historyEntry,
            assetHistory: handoverAssetHistory,
            handoverItemFineIndex,
            handoverItemFineWaiverIndex,
            handoverItemFineInclusionIndex,
            assignee,
        });
        const vehicleLabel = [vehicle?.name, vehicle?.plateNumber].filter(Boolean).join(' ');
        const seededDescription = [
            vehicleLabel ? `Vehicle: ${vehicleLabel}` : '',
            employeeName ? `Assignee: ${employeeName}` : '',
            seeded.description || '',
        ]
            .filter(Boolean)
            .join('\n\n');
        const existingAttachments = Array.isArray(existingFine?.attachments) && existingFine.attachments.length
            ? existingFine.attachments
            : seeded.attachments;

        setItemFineInitialData({
            ...seeded,
            handoverApprovalFine: false,
            assetName: vehicle?.name || vehicle?.assetId || '',
            employeeName,
            assignedEmployees: seeded.employeeId
                ? [{ employeeId: seeded.employeeId, ...(employeeName ? { employeeName } : {}) }]
                : [],
            description: existingFine?.description || seededDescription,
            attachments: existingAttachments,
            ...(existingFine?._id
                ? {
                      _id: existingFine._id,
                      fineStatus: existingFine.fineStatus,
                      fineAmount: existingFine.fineAmount != null ? String(existingFine.fineAmount) : seeded.fineAmount,
                      serviceCharge: existingFine.serviceCharge != null ? String(existingFine.serviceCharge) : '',
                      discount: existingFine.discount != null ? String(existingFine.discount) : '',
                      responsibleFor: existingFine.responsibleFor || 'Employee',
                      payableDuration: String(existingFine.payableDuration || '1'),
                      monthStart: existingFine.monthStart || '',
                      fineSource: existingFine.fineSource || '',
                      attachment: existingFine.attachment || existingAttachments?.[0] || null,
                  }
                : {}),
        });
        pendingHandoverApprovalRef.current = false;
        setShowHandoverFineModal(true);
    }, [
        handoverAssetHistory,
        handoverFines,
        handoverItemFineIndex,
        handoverItemFineInclusionIndex,
        handoverItemFineWaiverIndex,
        historyEntry,
        vehicle,
    ]);

    const handleHandoverFineCreated = useCallback(
        async () => {
            pendingHandoverApprovalRef.current = false;
            setShowHandoverFineModal(false);
            setItemFineInitialData(null);
            await refreshAll();
        },
        [refreshAll],
    );

    const handleHandoverFineModalClose = useCallback(() => {
        if (handoverFineSubmitting) return;
        pendingHandoverApprovalRef.current = false;
        setShowHandoverFineModal(false);
        setItemFineInitialData(null);
    }, [handoverFineSubmitting]);

    const handleHistorySaved = useCallback((entry, options = {}) => {
        startTransition(() => {
            setHistoryEntry(entry);
            setAssetHistory((prev) => mergeHistoryEntryIntoList(prev, entry));
        });
    }, []);

    const handleAssessmentDone = useCallback(() => {
        scrollToAssessmentSection();
    }, [scrollToAssessmentSection]);

    const handleVehicleUpdated = useCallback((nextVehicle) => {
        setVehicle(nextVehicle);
    }, []);

    const handleHandoverResponded = useCallback(async () => {
        await refreshAll();
    }, [refreshAll]);

    const handleBack = useListReturnBack(
        useCallback(() => {
            if (vehicleId) {
                router.push(`/HRM/Asset/Vehicle/details/${vehicleId}?tab=handover`);
            } else {
                router.push('/HRM/Asset/Vehicle');
            }
        }, [router, vehicleId]),
    );

    useEffect(() => {
        let cancelled = false;

        const load = async () => {
            if (!vehicleId || !assignId) return;
            setLoading(true);

            try {
                const [vehicleRes, historyRes, recordRes] = await Promise.all([
                    // Fast path: skip signing every oil/shop/doc attachment (same as vehicle details).
                    axiosInstance.get(`/AssetItem/detail/${vehicleId}`, {
                        params: { deferServiceSigning: '1' },
                    }),
                    axiosInstance.get(`/AssetItem/${vehicleId}/history`, {
                        params: { forHandover: '1', includeReports: '1' },
                        skipToast: true,
                    }),
                    String(assignId).startsWith('live-')
                        ? Promise.resolve({ data: null })
                        : axiosInstance
                              .get(`/AssetItem/history-record/${assignId}`, { skipToast: true })
                              .catch(() => ({ data: null })),
                ]);

                if (cancelled) return;

                const vehicleData = await enrichVehicleWithLocatorKm(vehicleRes.data);
                if (cancelled) return;

                const historyList = Array.isArray(historyRes.data)
                    ? historyRes.data
                    : historyRes.data?.history || [];

                setVehicle(vehicleData);

                let entry = null;
                if (String(assignId).startsWith('live-')) {
                    const liveStub = buildLiveHandoverEntry(vehicleData);
                    const resolvedHistoryId = resolveHandoverDeleteHistoryId(
                        liveStub,
                        vehicleData,
                        historyList,
                    );
                    if (resolvedHistoryId) {
                        // Prefer the real Assigned history row so Process Next / body photos
                        // persist for HR instead of staying on a synthetic live- entry.
                        try {
                            const { data: resolvedRecord } = await axiosInstance.get(
                                `/AssetItem/history-record/${resolvedHistoryId}`,
                                { skipToast: true },
                            );
                            entry =
                                resolvedRecord ||
                                historyList.find((row) => String(row?._id) === String(resolvedHistoryId)) ||
                                null;
                        } catch {
                            entry =
                                historyList.find((row) => String(row?._id) === String(resolvedHistoryId)) ||
                                null;
                        }
                        if (entry?._id && String(entry._id) !== String(assignId)) {
                            const tabQuery = activeTab === 'attachment' ? '?tab=attachment' : '';
                            router.replace(
                                `/HRM/Asset/Vehicle/details/${vehicleId}/assign/${entry._id}${tabQuery}`,
                            );
                            return;
                        }
                    }
                    if (!entry) {
                        entry = liveStub;
                    }
                } else {
                    entry =
                        recordRes?.data ||
                        historyList.find((row) => String(row?._id) === String(assignId)) ||
                        null;
                }

                setHistoryEntry(entry);
                setAssetHistory(entry ? mergeHistoryEntryIntoList(historyList, entry) : historyList);
                if (entry) {
                    if (!isVehicleInspectionHandoverEntry(entry, vehicleData)) {
                        void fetchHandoverFines(vehicleData);
                    } else {
                        setHandoverFines([]);
                    }
                }
            } catch (error) {
                if (!cancelled) {
                    toast({
                        variant: 'destructive',
                        title: 'Error',
                        description: error.response?.data?.message || 'Failed to load handover assignment details.',
                    });
                    setHistoryEntry(null);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        load();

        return () => {
            cancelled = true;
        };
        // activeTab only used for live- → real-id redirect query; do not reload on tab switch.
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: avoid reload on Details/Attachment tab
    }, [assignId, router, toast, vehicleId, fetchHandoverFines]);

    useNotificationFocusScroll({
        loading,
        focusCardPrefix: '',
        deps: [vehicle?._id, assignId, historyEntry?._id],
    });

    if (loading) {
        return (
            <div className="flex min-h-screen w-full bg-[#F2F6F9]">
                <Sidebar />
                <div className="flex-1 flex flex-col">
                    <Navbar />
                    <div className="flex-1 flex flex-col items-stretch justify-start py-8 w-full px-6 md:px-8 animate-in fade-in duration-300">
                        <div className="w-full flex items-center justify-between mb-2 print:hidden animate-in fade-in slide-in-from-top-2 duration-500">
                            <ListReturnBackButton onNavigate={handleBack} />
                        </div>
                        <div className="flex flex-1 items-center justify-center animate-in fade-in zoom-in-95 duration-500">
                            <div className="flex flex-col items-center gap-3 text-slate-500">
                                <Loader2 className="animate-spin" size={32} />
                                <span className="text-sm font-medium">Loading handover details...</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (!vehicle || !historyEntry) {
        return (
            <div className="flex min-h-screen w-full bg-[#F2F6F9]">
                <Sidebar />
                <div className="flex-1 flex flex-col">
                    <Navbar />
                    <div className="flex-1 flex flex-col items-stretch justify-start py-8 w-full px-6 md:px-8 animate-in fade-in duration-300">
                        <div className="w-full flex items-center justify-between mb-2 print:hidden animate-in fade-in slide-in-from-top-2 duration-500">
                            <ListReturnBackButton onNavigate={handleBack} />
                        </div>
                        <div className="bg-white rounded-lg p-12 text-center shadow-sm border border-gray-100 animate-in fade-in slide-in-from-bottom-4 zoom-in-95 duration-500">
                            <FileText className="mx-auto text-gray-300 mb-4" size={56} />
                            <h2 className="text-2xl font-bold text-gray-800 mb-2">Handover record not found</h2>
                            <p className="text-sm text-gray-500">
                                This assignment may have been removed or the link is invalid.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="flex min-h-screen w-full bg-[#F2F6F9]">
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0">
                <Navbar />
                <div className="flex-1 flex flex-col items-stretch justify-start py-4 relative overflow-y-auto w-full px-4 md:px-6 print:py-0 animate-in fade-in duration-300">
                        <div className="w-full flex items-center justify-between mb-2 print:hidden animate-in fade-in slide-in-from-top-2 duration-500">
                            <div className="flex items-center gap-2 flex-wrap">
                                <ListReturnBackButton onNavigate={handleBack} />
                                <ListReturnBackButton
                                    inline
                                    label="Return to vehicle list"
                                    ariaLabel="Return to vehicle list"
                                    title="Return to vehicle list"
                                    onNavigate={() => router.push('/HRM/Asset/Vehicle')}
                                />
                                <div className="ml-1 flex items-center gap-2">
                                    <Car size={18} className="text-slate-600" />
                                    <h1 className="text-lg font-bold text-slate-900">
                                        {isInspectionHandover ? 'Vehicle Inspection' : 'Vehicle Handover'}
                                    </h1>
                                    {(() => {
                                        const status = getHandoverDisplayStatus(historyEntry, vehicle, {
                                            assetHistory,
                                        });
                                        const badgeClass =
                                            status.key === 'approved' || status.key === 'accepted'
                                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                                : status.key === 'rejected'
                                                  ? 'border-slate-200 bg-slate-50 text-slate-600'
                                                  : 'border-amber-200 bg-amber-50 text-amber-800';
                                        return (
                                            <span
                                                className={`rounded-full border px-2.5 py-0.5 text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide ${badgeClass}`}
                                            >
                                                {status.label}
                                            </span>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>

                    <div ref={approvalHeaderRef} className="scroll-mt-6 w-full">
                        <VehicleHandoverAssignHeaderCards
                            key={`${vehicleId}-${assignId}`}
                            vehicle={vehicle}
                            historyEntry={historyEntry}
                            assetHistory={handoverAssetHistory}
                            onVehicleUpdated={handleVehicleUpdated}
                            onHistoryUpdated={setHistoryEntry}
                            onResponded={handleHandoverResponded}
                            canApprove={canApprove}
                            isHrStage={isHrReviewStage}
                            onApproveWithIncludedFines={
                                isInspectionHandover ? undefined : approveHandoverWithMarkedFines
                            }
                            showAddHandoverFine={showAddHandoverFine}
                            addHandoverFineLabel={aggregateFineIsDraft ? 'Edit fine draft' : 'Add Fine'}
                            onAddHandoverFine={openAdminHandoverFine}
                            handoverFineWaitingNote={handoverFineWaitingNote}
                            approvalBusy={approvalBusy}
                            onApprovalBusyChange={setApprovalBusy}
                            handoverItemFines={handoverItemFineIndexForUi}
                            handoverItemFineWaivers={handoverItemFineWaiversForUi}
                            handoverItemFineInclusions={handoverItemFineInclusionsForUi}
                            approvedHandoverFineIds={
                                isHandoverHistoryFullyApproved(historyEntry, vehicle, assetHistory) ? approvedHandoverFineIds : []
                            }
                            canReviewInspection={canReviewInspection}
                            canSubmitInspectionForHr={canSubmitInspectionForHr}
                        />
                    </div>

                    {pendingPhotoReview ? (
                        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 print:hidden">
                            <p className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-amber-800">
                                Assignment photo review
                            </p>
                            <p className="mt-1 text-sm font-semibold text-amber-950">
                                Current vehicle assignment photos changed after{' '}
                                {pendingPhotoReview.serviceTypeLabel || 'service'} complete. Please review.
                            </p>
                            <p className="mt-1 text-xs text-amber-800">
                                Vehicle:{' '}
                                <span className="font-bold">
                                    {vehicle.assetId || '—'}
                                    {vehicle.plateNumber
                                        ? ` (${[vehicle.plateEmirate, vehicle.plateNumber].filter(Boolean).join(' ')})`
                                        : ''}
                                </span>
                                {' · '}
                                Assigned user:{' '}
                                <span className="font-bold">
                                    {(() => {
                                        const assigned = historyEntry?.assignedTo || vehicle?.assignedTo;
                                        const name = `${assigned?.firstName || ''} ${assigned?.lastName || ''}`.trim();
                                        return (
                                            name ||
                                            assigned?.employeeId ||
                                            'Unassigned'
                                        );
                                    })()}
                                </span>
                            </p>
                            <p className="mt-2 text-xs text-amber-900">
                                Changed views:{' '}
                                {(pendingPhotoReview.images || [])
                                    .map((img) => bodyPartLabel(img.bodyPartKey))
                                    .join(', ') || '—'}
                            </p>
                            {canReviewServicePhotos ? (
                                <div className="mt-3 flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        disabled={photoReviewBusy}
                                        onClick={() => handleServicePhotoReview('approve')}
                                        className="min-h-[40px] rounded-lg bg-emerald-600 px-4 py-2 text-xs font-black uppercase tracking-wide text-white hover:bg-emerald-700 disabled:opacity-50"
                                    >
                                        {photoReviewBusy ? 'Saving…' : 'Approve'}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={photoReviewBusy}
                                        onClick={() => handleServicePhotoReview('reject')}
                                        className="min-h-[40px] rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-black uppercase tracking-wide text-red-700 hover:bg-red-100 disabled:opacity-50"
                                    >
                                        Reject
                                    </button>
                                </div>
                            ) : (
                                <p className="mt-2 text-xs text-amber-700">
                                    Waiting for flowchart HR to approve (replace photos) or reject (keep previous photos).
                                </p>
                            )}
                        </div>
                    ) : null}

                    <AssignPageTabs activeTab={activeTab} onChange={setActiveTab} />

                    {activeTab === 'details' ? (
                        <>
                            <div
                                className={`${assignPageLayout.rowClassName} ${PAGE_SECTION_ANIMATION} delay-150`}
                            >
                                <div className={assignPageLayout.mainColumnClassName}>
                                    <VehicleHandoverAssignGrid
                                        historyEntry={historyEntry}
                                        vehicle={vehicle}
                                        assetHistory={handoverAssetHistory}
                                    />
                                </div>

                                <div className={`${assignPageLayout.sideColumnClassName}`}>
                                    <VehicleHandoverAssignWorkflowPanel
                                        historyEntry={historyEntry}
                                        vehicle={vehicle}
                                        assetHistory={handoverAssetHistory}
                                        handoverItemFines={handoverItemFineIndexForUi}
                                        handoverItemFineWaivers={handoverItemFineWaiversForUi}
                                        handoverItemFineInclusions={handoverItemFineInclusionsForUi}
                                        className={assignPageLayout.panelClassName}
                                        canApprove={canApprove}
                                        isHrStage={isHrReviewStage}
                                        onApproveWithIncludedFines={
                                            isInspectionHandover ? undefined : approveHandoverWithMarkedFines
                                        }
                                        approvalBusy={approvalBusy}
                                        onApprovalBusyChange={setApprovalBusy}
                                        onVehicleUpdated={handleVehicleUpdated}
                                        onHistoryUpdated={setHistoryEntry}
                                        onResponded={handleHandoverResponded}
                                        flowchartRows={permissionsLoading ? undefined : flowchartRows}
                                        hrActiveHolder={permissionsLoading ? undefined : hrActiveHolder}
                                    />
                                </div>
                            </div>

                            <div
                                ref={assessmentSectionRef}
                                className={`mt-4 w-full min-w-0 scroll-mt-6 ${PAGE_SECTION_ANIMATION} delay-200`}
                            >
                                <VehicleHandoverReceiverAssessmentCard
                                    historyEntry={historyEntry}
                                    vehicle={vehicle}
                                    assetHistory={handoverAssetHistory}
                                    onSaved={handleHistorySaved}
                                    onDone={handleAssessmentDone}
                                    onVehicleUpdated={handleVehicleUpdated}
                                    inspectionHandover={isInspectionHandover}
                                    mirrorLiveAccessories={
                                        !isInspectionHandover &&
                                        !accessoriesReadOnly &&
                                        !isReceiverAssessmentMarkedDone(historyEntry)
                                    }
                                    readOnly={accessoriesReadOnly}
                                    forceEditable={canForceEditPhotos}
                                    handoverItemFines={handoverItemFineIndexForUi}
                                    handoverFines={handoverFinesForUi}
                                    handoverItemFineWaivers={handoverItemFineWaiversForUi}
                                    handoverItemFineInclusions={handoverItemFineInclusionsForUi}
                                    canManageItemFines={canManageItemFines}
                                    isHrApprovalStage={isHrReviewStage}
                                    onOpenItemFine={openHandoverItemFine}
                                    onRemoveItemFine={removeHandoverItemFine}
                                />
                            </div>

                            <div className={`mt-4 w-full min-w-0 ${PAGE_SECTION_ANIMATION} delay-300`}>
                                <VehicleHandoverBodyConditionCard
                                    historyEntry={historyEntry}
                                    vehicle={vehicle}
                                    assetHistory={handoverAssetHistory}
                                    onSaved={handleHistorySaved}
                                    readOnly={
                                        isInspectionHandover ? inspectionFormReadOnly : reportsReadOnly
                                    }
                                    forceEditable={canForceEditPhotos}
                                    inspectionHandover={isInspectionHandover}
                                    onVehicleUpdated={handleVehicleUpdated}
                                    onGoToApproval={scrollToApprovalHeader}
                                    onGoToAssessment={scrollToAssessmentSection}
                                    handoverItemFines={handoverItemFineIndexForUi}
                                    handoverFines={handoverFinesForUi}
                                    handoverItemFineWaivers={handoverItemFineWaiversForUi}
                                    handoverItemFineInclusions={handoverItemFineInclusionsForUi}
                                    canManageItemFines={canManageItemFines}
                                    isHrApprovalStage={isHrReviewStage}
                                    onOpenItemFine={openHandoverItemFine}
                                    onRemoveItemFine={removeHandoverItemFine}
                                />
                            </div>
                        </>
                    ) : (
                        <div className={`w-full ${PAGE_SECTION_ANIMATION} delay-150`}>
                            <VehicleHandoverAttachmentPanel
                                vehicle={vehicle}
                                historyEntry={historyEntry}
                                vehicleId={vehicleId}
                            />
                        </div>
                    )}

                </div>
            </div>

            <AddVehicleFineModal
                isOpen={showHandoverFineModal}
                onClose={handleHandoverFineModalClose}
                onSuccess={handleHandoverFineCreated}
                initialData={itemFineInitialData}
                employees={handoverFineEmployees}
                vehicles={handoverFineVehicles}
                {...HANDOVER_DAMAGE_FINE_MODAL_PROPS}
            />
        </div>
    );
}

export default function VehicleHandoverAssignPage() {
    return (
        <Suspense
            fallback={(
                <div className="flex items-center justify-center min-h-screen bg-[#F2F6F9] animate-in fade-in duration-300">
                    <Loader2 className="animate-spin text-slate-400" size={32} />
                </div>
            )}
        >
            <VehicleHandoverAssignPageContent />
        </Suspense>
    );
}
