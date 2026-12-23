'use client';

import { useEffect, useMemo, useState } from 'react';
import axiosInstance from '@/utils/axios';
import {
    buildHandoverAssignWorkflowEvents,
    pickFlowchartAdminRow,
    pickFlowchartHrRow,
} from '../utils/vehicleHandoverAssignWorkflow';
import { isHandoverHistoryFullyApproved, isHandoverHistoryRejected } from '../utils/vehicleHandoverAssignActions';
import { getHandoverByLabel, getHandoverToLabel } from '../utils/vehicleHandoverHistory';
import {
    buildInspectionHandoverWorkflowEvents,
    isInspectionHandoverDetailEntry,
} from '../utils/vehicleInspectionHandoverWorkflow';
import { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG } from '../utils/vehicleHandoverAssignWorkflowTrackerConfig';

import VehicleHandoverAssignActions from './VehicleHandoverAssignActions';
import VehicleHandoverHistoryList from './VehicleHandoverHistoryList';

const { card, timeline } = VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG;

function handoverStepTitle(label) {
    return String(label || '')
        .replace(/\s+Stage$/i, '')
        .trim() || 'Update';
}

function handoverActor(actor) {
    const value = String(actor || '').trim();
    return !value || value === '—' ? '' : value;
}

function isReturnHandover(historyEntry) {
    const action = String(historyEntry?.action || '').trim();
    return action === 'Returned' || action === 'Unassigned';
}

function handoverDisplayActor(event, historyEntry, vehicle, assetHistory) {
    const title = handoverStepTitle(event.label);
    const fromEvent = handoverActor(event.actor);
    const labelOptions = { assetHistory };

    if (/^handover by$/i.test(title)) {
        return fromEvent || handoverActor(getHandoverByLabel(historyEntry, vehicle, labelOptions));
    }

    if (/^handover to$/i.test(title)) {
        const fromDetails = handoverActor(getHandoverToLabel(historyEntry, vehicle, labelOptions));
        if (isReturnHandover(historyEntry)) return fromDetails || fromEvent;
        return fromEvent || fromDetails;
    }

    return fromEvent;
}

function handoverDisplayDate(event, historyEntry) {
    if (event?.date) return event.date;
    if (event?.badgeVariant !== 'approved' && event?.badgeVariant !== 'rejected') return null;

    const title = handoverStepTitle(event.label);
    const details = historyEntry?.details || {};
    if (/hr approval/i.test(title)) {
        return details.handoverHrApprovedAt || details.vehicleHandoverWorkflow?.stages?.hr?.date || historyEntry?.date || historyEntry?.createdAt || null;
    }
    return historyEntry?.date || historyEntry?.createdAt || null;
}

function handoverNextActionNote(event, nextEvent, previousEvent, { isInspection }) {
    const title = handoverStepTitle(event.label);

    if (event.badgeVariant === 'rejected') {
        const reason = String(event.rejectionReason || '').trim();
        const returnedTo = previousEvent ? handoverStepTitle(previousEvent.label) : '';
        if (reason && returnedTo) return `${reason}. Returned to ${returnedTo}`;
        if (reason) return reason;
        if (returnedTo) return `Returned to ${returnedTo}`;
        return 'Handover rejected';
    }

    if (event.badgeVariant === 'pending') {
        return `Waiting for ${title}`;
    }

    if (event.badgeVariant !== 'approved') return '';

    if (nextEvent) {
        const nextTitle = handoverStepTitle(nextEvent.label);
        if (/hr approval/i.test(nextTitle)) return 'Sent to HR approval';
        if (/damage fine/i.test(nextTitle)) return 'Sent to Admin Officer for vehicle damage fine';
        return `Sent to ${nextTitle}`;
    }

    if (/damage fine/i.test(title)) return 'Vehicle damage fine added';
    return isInspection ? 'Inspection approved' : 'Handover approved';
}

function mapHandoverHistoryEvents(events, { isInspection, historyEntry, vehicle, assetHistory }) {
    const source = Array.isArray(events) ? events : [];
    const visible = source.filter((event) => event?.badgeVariant !== 'scheduled');

    return visible.map((event) => {
        const sourceIndex = source.indexOf(event);
        const title = handoverStepTitle(event.label);
        const approved = event.badgeVariant === 'approved';
        const rejected = event.badgeVariant === 'rejected';
        const pending = event.badgeVariant === 'pending';
        const fineAdded = approved && /damage fine/i.test(title);

        return {
            ...event,
            label: title,
            actor: handoverDisplayActor(event, historyEntry, vehicle, assetHistory),
            date: handoverDisplayDate(event, historyEntry),
            detail: handoverNextActionNote(
                event,
                source[sourceIndex + 1] || null,
                source[sourceIndex - 1] || null,
                { isInspection },
            ),
            badge: rejected ? 'Rejected' : pending ? 'Pending' : fineAdded ? 'Added' : 'Completed',
            badgeVariant: rejected ? 'rejected' : pending ? 'pending' : 'approved',
            statusKind: fineAdded ? 'added' : undefined,
        };
    });
}

export default function VehicleHandoverAssignWorkflowPanel({
    vehicle,
    historyEntry,
    assetHistory = [],
    handoverItemFines = {},
    handoverItemFineWaivers = {},
    handoverItemFineInclusions = {},
    className = '',
    canApprove = false,
    isHrStage = false,
    onApproveWithIncludedFines,
    approvalBusy = false,
    onApprovalBusyChange,
    onVehicleUpdated,
    onHistoryUpdated,
    onResponded,
    onScrollToAssessment,
    accessoriesSidePanel = false,
    flowchartRows: flowchartRowsProp,
    hrActiveHolder: hrActiveHolderProp,
}) {
    const [flowchartRows, setFlowchartRows] = useState([]);
    const [hrActiveHolder, setHrActiveHolder] = useState(null);

    const hasExternalFlowchart = flowchartRowsProp !== undefined;
    const resolvedFlowchartRows = hasExternalFlowchart ? flowchartRowsProp : flowchartRows;
    const resolvedHrActiveHolder =
        hrActiveHolderProp !== undefined ? hrActiveHolderProp : hrActiveHolder;

    useEffect(() => {
        if (hasExternalFlowchart) return undefined;

        let cancelled = false;

        const load = async () => {
            try {
                const [flowRes, hrRes] = await Promise.all([
                    axiosInstance.get('/Flowchart', { skipToast: true }).catch(() => ({ data: [] })),
                    axiosInstance.get('/Flowchart/active-holder/hr', { skipToast: true }).catch(() => ({ data: null })),
                ]);
                if (cancelled) return;
                setFlowchartRows(Array.isArray(flowRes?.data) ? flowRes.data : []);
                setHrActiveHolder(hrRes?.data || null);
            } catch {
                if (!cancelled) {
                    setFlowchartRows([]);
                    setHrActiveHolder(null);
                }
            }
        };

        load();
        return () => {
            cancelled = true;
        };
    }, [hasExternalFlowchart]);

    const isInspection = isInspectionHandoverDetailEntry(historyEntry, vehicle);
    const handoverFullyApproved = isHandoverHistoryFullyApproved(historyEntry, vehicle, assetHistory);
    const handoverRejected = isHandoverHistoryRejected(historyEntry);

    const events = useMemo(() => {
        const source = isInspection
            ? buildInspectionHandoverWorkflowEvents({
                  vehicle,
                  historyEntry,
                  flowchartHrRow: pickFlowchartHrRow(resolvedFlowchartRows),
                  hrActiveHolder: resolvedHrActiveHolder,
              })
            : buildHandoverAssignWorkflowEvents({
                  vehicle,
                  historyEntry,
                  flowchartAdminRow: pickFlowchartAdminRow(resolvedFlowchartRows),
                  flowchartHrRow: pickFlowchartHrRow(resolvedFlowchartRows),
                  hrActiveHolder: resolvedHrActiveHolder,
                  assetHistory,
              });
        return mapHandoverHistoryEvents(source, { isInspection, historyEntry, vehicle, assetHistory });
    }, [vehicle, historyEntry, assetHistory, resolvedFlowchartRows, resolvedHrActiveHolder, isInspection]);

    const cardMinHeightClass = card.minHeightClass || '';
    const sidePanelPaddingClass = accessoriesSidePanel ? 'p-4' : card.paddingClass;

    return (
        <div
            className={`h-fit w-full shrink-0 ${cardMinHeightClass} ${card.roundedClass} ${card.borderClass} ${card.backgroundClass} ${sidePanelPaddingClass} ${className}`}
        >
            <VehicleHandoverHistoryList
                title={isInspection ? 'Inspection Handover Workflow' : timeline.title}
                emptyMessage={timeline.emptyMessage}
                events={events}
            />
            {!isInspection &&
            canApprove &&
            isHrStage &&
            !handoverFullyApproved &&
            !handoverRejected ? (
                <div className="mt-4 border-t border-slate-100 pt-4">
                    <p className="mb-2 text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide text-slate-500">
                        HR approval
                    </p>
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
                    />
                </div>
            ) : null}
        </div>
    );
}

export { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG };
