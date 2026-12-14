'use client';

import { useEffect, useMemo, useState } from 'react';
import WorkflowHistoryTimeline from '@/app/HRM/shared/workflowHistory/WorkflowHistoryTimeline';
import { buildOilServiceDetailWorkflowEvents } from '../utils/vehicleOilServiceDetailWorkflow';
import { buildTireChangeDetailWorkflowEvents } from '../utils/vehicleTireChangeDetailWorkflow';
import { vehicleServiceHistorySubtitle } from '../utils/vehicleServiceHistoryTrack';
import { vehicleServiceTypeKey } from '../components/vehicleServiceUtils';
import { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG } from '../utils/vehicleHandoverAssignWorkflowTrackerConfig';
import { fetchFlowchartRows } from '@/utils/flowchartRowsCache';
import VehicleServiceAdminOfficerGateCard from './VehicleServiceAdminOfficerGateCard';

const { card, timeline, steps, header, list, text, connector, spread } =
    VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG;

export default function VehicleOilServiceWorkflowPanel({
    asset,
    service,
    flowchartRows: flowchartRowsProp,
    className = '',
    onUpdated,
}) {
    const isTireChange = vehicleServiceTypeKey(service) === 'Tire Change';
    const [flowchartRowsLocal, setFlowchartRowsLocal] = useState(() =>
        Array.isArray(flowchartRowsProp) ? flowchartRowsProp : [],
    );

    useEffect(() => {
        if (Array.isArray(flowchartRowsProp) && flowchartRowsProp.length > 0) {
            setFlowchartRowsLocal(flowchartRowsProp);
            return undefined;
        }
        let cancelled = false;
        fetchFlowchartRows()
            .then((rows) => {
                if (!cancelled) setFlowchartRowsLocal(rows);
            })
            .catch(() => {
                if (!cancelled) setFlowchartRowsLocal([]);
            });
        return () => {
            cancelled = true;
        };
    }, [flowchartRowsProp]);

    const flowchartRows =
        Array.isArray(flowchartRowsProp) && flowchartRowsProp.length > 0
            ? flowchartRowsProp
            : flowchartRowsLocal;

    const events = useMemo(() => {
        if (isTireChange) {
            return buildTireChangeDetailWorkflowEvents(asset, service, flowchartRows);
        }
        return buildOilServiceDetailWorkflowEvents(asset, service, flowchartRows);
    }, [asset, service, isTireChange, flowchartRows]);

    const cardHeightClass = className.includes('flex-1') || className.includes('h-full')
        ? 'h-full min-h-0 flex-1'
        : card.stretchFullHeight
          ? 'h-full min-h-0'
          : '';

    return (
        <div
            className={`flex w-full flex-col ${cardHeightClass} ${card.roundedClass} ${card.borderClass} ${card.backgroundClass} ${card.paddingClass} ${className}`}
        >
            <VehicleServiceAdminOfficerGateCard
                asset={asset}
                service={service}
                flowchartRows={flowchartRows}
                onUpdated={onUpdated}
            />
            <WorkflowHistoryTimeline
                title="Service Workflow History"
                subtitle={vehicleServiceHistorySubtitle(service)}
                emptyMessage="No workflow activity recorded yet."
                size={timeline.size}
                verticalSpread={timeline.verticalSpread}
                className={timeline.verticalSpread ? 'min-h-0 flex-1' : ''}
                layoutConfig={{
                    verticalSpread: timeline.verticalSpread,
                    steps,
                    header,
                    list,
                    text,
                    connector,
                    spread,
                }}
                events={events}
            />
        </div>
    );
}

