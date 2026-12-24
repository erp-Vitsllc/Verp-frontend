'use client';

import { useMemo } from 'react';
import { Car, User } from 'lucide-react';
const HANDOVER_HEADER_CARD = 'flex h-auto min-w-0 w-full flex-col overflow-hidden';
import {
    getHandoverByLabel,
    getHandoverDisplayStatus,
    getHandoverHistoryStatus,
    getHandoverToLabel,
    isVehicleInspectionHandoverEntry,
} from '../utils/vehicleHandoverHistory';
import {
    formatHandoverEscalationDayLabel,
    getHandoverEscalationDayInfo,
} from '../utils/vehicleHandoverEscalationUi';
import {
    getEffectiveHandoverStage,
    handoverStageLabel,
    isHandoverHistoryFullyApproved,
} from '../utils/vehicleHandoverAssignActions';
import { isHandoverNoEditComplete } from '../utils/vehicleHandoverPhotoComparison';
import { inspectionHandoverStageLabel } from '../utils/vehicleInspectionHandoverWorkflow';
import { getVehicleBrandLabel } from '../lib/vehicleProfileCompletion';
import VehicleHandoverAssignActions from './VehicleHandoverAssignActions';
import VehicleInspectionHandoverActions from './VehicleInspectionHandoverActions';
import { formatVehicleProfilePendingStatusText, resolveHandoverDetailPendingItem } from '../utils/resolveVehicleProfilePendingItems';
import { handoverBodyPhotosAdded } from '../utils/vehicleHandoverBodyCondition';

const COMPACT_BOX =
    'p-2 rounded-lg border flex items-center justify-between px-4 min-h-[44px] transition-all break-words gap-2';

function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

function formatPlate(vehicle) {
    const plate = `${vehicle?.plateEmirate || ''} ${vehicle?.plateNumber || ''}`.trim();
    return plate || '—';
}

function buildVehicleSummaryFields(vehicle, historyEntry, statusKey, assetHistory = []) {
    const labelOpts = { allRows: assetHistory };
    const handoverTo = getHandoverToLabel(historyEntry, vehicle, labelOpts);

    return [
        { label: 'Vehicle', value: vehicle?.name || '—', tone: 'bg-blue-50 border-blue-100 text-blue-800' },
        { label: 'Plate', value: formatPlate(vehicle), tone: 'bg-slate-50 border-slate-100 text-slate-800' },
        { label: 'Asset No', value: vehicle?.assetId || '—', tone: 'bg-slate-50 border-slate-100 text-slate-800' },
        {
            label: 'Brand',
            value: getVehicleBrandLabel(vehicle) || '—',
            tone: 'bg-slate-50 border-slate-100 text-slate-800',
        },
        {
            label: 'Handover By',
            value: getHandoverByLabel(historyEntry, vehicle, labelOpts),
            tone: 'bg-violet-50 border-violet-100 text-violet-800',
        },
        {
            label: 'Handover To',
            value: handoverTo,
            tone: 'bg-violet-50 border-violet-100 text-violet-800',
        },
    ];
}

function VehicleHandoverAssignHeaderCardsSkeleton() {
    return (
        <div className="mb-4 flex w-full flex-col items-stretch gap-3 print:hidden lg:flex-row lg:gap-4">
            {[0, 1].map((index) => (
                <div key={index} className={`min-w-0 flex-1 ${HANDOVER_HEADER_CARD}`}>
                    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg bg-white p-4 shadow-sm">
                        <div className="mb-3 h-[26px] w-36 animate-pulse rounded bg-slate-100" />
                        <div className="grid flex-1 grid-cols-2 gap-2 sm:gap-3">
                            {Array.from({ length: 6 }).map((_, fieldIndex) => (
                                <div
                                    key={fieldIndex}
                                    className="min-h-[44px] animate-pulse rounded-lg border border-slate-100 bg-slate-50"
                                />
                            ))}
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}

export default function VehicleHandoverAssignHeaderCards({
    vehicle,
    historyEntry,
    assetHistory = [],
    onVehicleUpdated,
    onHistoryUpdated,
    onResponded,
    canApprove = false,
    isHrStage = false,
    onApproveWithIncludedFines,
    approvalBusy = false,
    onApprovalBusyChange,
    handoverItemFines = {},
    handoverItemFineWaivers = {},
    handoverItemFineInclusions = {},
    approvedHandoverFineIds = [],
    showAddHandoverFine = false,
    addHandoverFineLabel = 'Add Fine',
    onAddHandoverFine,
    handoverFineWaitingNote = '',
    canReviewInspection = false,
    canSubmitInspectionForHr = false,
    onScrollToAssessment,
}) {
    const pendingItem = useMemo(
        () =>
            vehicle && historyEntry
                ? resolveHandoverDetailPendingItem(vehicle, historyEntry, { assetHistory })
                : null,
        [vehicle, historyEntry, assetHistory],
    );

    if (!vehicle || !historyEntry) {
        return <VehicleHandoverAssignHeaderCardsSkeleton />;
    }

    const isInspection = isVehicleInspectionHandoverEntry(historyEntry, vehicle);
    const noEditApproved = isHandoverNoEditComplete(historyEntry, assetHistory, vehicle);
    const baseStatus = getHandoverDisplayStatus(historyEntry, vehicle, {
        noEditApproved,
        assetHistory,
    });
    const status = getHandoverHistoryStatus(historyEntry, vehicle, { assetHistory, noEditApproved });
    const stage = getEffectiveHandoverStage(vehicle, historyEntry, assetHistory);
    const dayInfo =
        !isInspection && baseStatus.key === 'pending'
            ? getHandoverEscalationDayInfo(vehicle, historyEntry, { assetHistory })
            : null;
    const stageLabel = isInspection
        ? inspectionHandoverStageLabel(vehicle, historyEntry)
        : handoverStageLabel(stage, vehicle, historyEntry);
    const handoverFullyApproved = isHandoverHistoryFullyApproved(historyEntry, vehicle, assetHistory);

    const statusBoxClass =
        baseStatus.key === 'pending' || baseStatus.key === 'accepted'
            ? 'bg-amber-50 border-amber-200 text-amber-950'
            : baseStatus.key === 'rejected'
                ? 'bg-slate-50 border-slate-100 text-slate-600'
                : 'bg-emerald-50 border-emerald-100 text-emerald-700';

    const vehicleSummaryFields = buildVehicleSummaryFields(
        vehicle,
        historyEntry,
        baseStatus.key,
        assetHistory,
    );

    return (
        <div className="mb-4 flex w-full flex-col items-stretch gap-3 print:hidden lg:flex-row lg:gap-4">
            <div className={`flex-1 min-w-0 ${HANDOVER_HEADER_CARD}`}>
                <div className="bg-white rounded-lg shadow-sm p-3 w-full h-full flex flex-col overflow-hidden">
                    <div className="flex items-center gap-2 mb-3 shrink-0 min-h-[26px]">
                        <Car size={18} className="text-slate-500" />
                        <p className="text-[calc(10px*var(--erp-ui))] font-bold text-slate-400 uppercase tracking-widest">
                            {isInspection ? 'Vehicle Inspection' : 'Vehicle Summary'}
                        </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:gap-3 w-full min-w-0 flex-1 content-start">
                        {vehicleSummaryFields.map((field) => (
                            <div
                                key={field.label}
                                className={`${COMPACT_BOX} ${field.tone} !items-start !justify-start flex-col gap-1`}
                            >
                                <span className="text-[calc(10px*var(--erp-ui))] font-medium uppercase tracking-wide opacity-80">
                                    {field.label}
                                </span>
                                <span className="text-sm font-bold leading-snug">{field.value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div id="service-focus-record" className={`flex-1 min-w-0 ${HANDOVER_HEADER_CARD}`}>
                <div className="bg-white rounded-lg shadow-sm p-3 w-full h-full flex flex-col overflow-hidden">
                    <div className="flex items-center gap-2 mb-3 shrink-0 min-h-[26px]">
                        <User size={18} className="text-slate-500" />
                        <p className="text-[calc(10px*var(--erp-ui))] font-bold text-slate-400 uppercase tracking-widest">
                            Handover Summary
                        </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:gap-3 w-full min-w-0 flex-1 content-start">
                        <div
                            className={`${COMPACT_BOX} ${statusBoxClass} !items-start !justify-start flex-col gap-1.5 min-h-[88px]`}
                        >
                            <span className="text-[calc(10px*var(--erp-ui))] font-medium uppercase tracking-wide opacity-80">
                                Current Status
                            </span>
                            {pendingItem && baseStatus.key === 'pending' ? (
                                <>
                                    <span className="text-sm font-bold leading-snug">
                                        {formatVehicleProfilePendingStatusText({
                                            ...pendingItem,
                                            dayInfo: null,
                                        })}
                                    </span>
                                    {dayInfo ? (
                                        <span className="text-base font-black tabular-nums tracking-tight">
                                            {formatHandoverEscalationDayLabel(dayInfo)}
                                            {dayInfo.daysLeft > 0 ? (
                                                <span className="text-xs font-semibold ml-1.5 opacity-80">
                                                    ({dayInfo.daysLeft} day{dayInfo.daysLeft === 1 ? '' : 's'} left)
                                                </span>
                                            ) : handoverBodyPhotosAdded(historyEntry) ? (
                                                <span className="text-xs font-semibold ml-1.5 opacity-80">
                                                    (auto-forward to HR today)
                                                </span>
                                            ) : (
                                                <span className="text-xs font-semibold ml-1.5 opacity-80">
                                                    (add images before it can continue)
                                                </span>
                                            )}
                                        </span>
                                    ) : null}
                                </>
                            ) : (
                                <span className="text-sm font-bold">{status.label}</span>
                            )}
                        </div>
                        <div className={`${COMPACT_BOX} bg-slate-50 border-slate-100 !items-start !justify-start flex-col gap-1`}>
                            <span className="text-[calc(10px*var(--erp-ui))] text-slate-600 font-medium uppercase tracking-wide">
                                Handover Date
                            </span>
                            <span className="text-sm font-bold text-slate-800 tabular-nums">
                                {formatDate(historyEntry?.date || historyEntry?.createdAt)}
                            </span>
                        </div>
                        <div className={`${COMPACT_BOX} bg-slate-50 border-slate-100 !items-start !justify-start flex-col gap-1`}>
                            <span className="text-[calc(10px*var(--erp-ui))] text-slate-600 font-medium uppercase tracking-wide">
                                Approval Stage
                            </span>
                            <span className="text-sm font-bold leading-snug text-slate-800">
                                {stageLabel}
                            </span>
                        </div>
                        <div className={`${COMPACT_BOX} bg-gray-50 border-gray-100 text-gray-500 !items-start !justify-start flex-col gap-1`}>
                            <span className="text-[calc(10px*var(--erp-ui))] font-medium uppercase tracking-wide">
                                Record ID
                            </span>
                            <span className="text-xs font-bold font-mono">
                                {String(historyEntry?._id || '').slice(-8) || '—'}
                            </span>
                        </div>

                        {isInspection ? (
                            <VehicleInspectionHandoverActions
                                vehicle={vehicle}
                                historyEntry={historyEntry}
                                onVehicleUpdated={onVehicleUpdated}
                                onHistoryUpdated={onHistoryUpdated}
                                canReview={canReviewInspection}
                                canSubmitForHr={canSubmitInspectionForHr}
                                className="col-span-2"
                            />
                        ) : handoverFullyApproved ? (
                            approvedHandoverFineIds.length > 0 || showAddHandoverFine || handoverFineWaitingNote ? (
                                <div className="col-span-2 space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                                    <p className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-amber-800">
                                        {showAddHandoverFine || handoverFineWaitingNote
                                            ? 'Vehicle damage fine'
                                            : 'Handover fines (Draft)'}
                                    </p>
                                    {handoverFineWaitingNote ? (
                                        <p className="text-xs font-medium text-amber-900">{handoverFineWaitingNote}</p>
                                    ) : null}
                                    <div className="flex flex-wrap gap-2">
                                        {showAddHandoverFine ? (
                                            <button
                                                type="button"
                                                onClick={onAddHandoverFine}
                                                className="inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[calc(11px*var(--erp-ui))] font-bold text-amber-900 hover:bg-amber-100"
                                            >
                                                {addHandoverFineLabel}
                                            </button>
                                        ) : null}
                                        {approvedHandoverFineIds.map((fineId) => (
                                            <a
                                                key={fineId}
                                                href={`/HRM/Fine/${fineId}`}
                                                className="inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[calc(11px*var(--erp-ui))] font-bold text-amber-900 hover:bg-amber-100"
                                            >
                                                Open fine · Edit amounts
                                            </a>
                                        ))}
                                    </div>
                                </div>
                            ) : null
                        ) : (
                            <VehicleHandoverAssignActions
                                vehicle={vehicle}
                                historyEntry={historyEntry}
                                assetHistory={assetHistory}
                                handoverItemFines={handoverItemFines}
                                handoverItemFineWaivers={handoverItemFineWaivers}
                                handoverItemFineInclusions={handoverItemFineInclusions}
                                onVehicleUpdated={onVehicleUpdated}
                                onHistoryUpdated={onHistoryUpdated}
                                onResponded={onResponded}
                                canApprove={canApprove}
                                isHrStage={isHrStage}
                                onApproveWithIncludedFines={onApproveWithIncludedFines}
                                approvalBusy={approvalBusy}
                                onApprovalBusyChange={onApprovalBusyChange}
                                onScrollToAssessment={onScrollToAssessment}
                                hideWhenInactive
                                className="col-span-2"
                            />
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
