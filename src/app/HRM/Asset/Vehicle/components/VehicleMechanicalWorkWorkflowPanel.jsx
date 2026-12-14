'use client';

import { useEffect, useMemo, useState } from 'react';
import axiosInstance from '@/utils/axios';
import WorkflowHistoryTimeline from '@/app/HRM/shared/workflowHistory/WorkflowHistoryTimeline';
import { buildMechanicalWorkDetailWorkflowEvents } from '../utils/vehicleMechanicalWorkDetailWorkflow';
import { vehicleServiceHistorySubtitle } from '../utils/vehicleServiceHistoryTrack';
import { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG } from '../utils/vehicleHandoverAssignWorkflowTrackerConfig';
import VehicleServiceAdminOfficerGateCard from './VehicleServiceAdminOfficerGateCard';

const { card, timeline, steps, header, list, text, connector, spread } =
    VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG;

export default function VehicleMechanicalWorkWorkflowPanel({ asset, service, className = '', onUpdated }) {
    const [flowchartRows, setFlowchartRows] = useState([]);

    useEffect(() => {
        let cancelled = false;
        axiosInstance
            .get('/Flowchart', { skipToast: true })
            .then(({ data }) => {
                if (!cancelled) setFlowchartRows(Array.isArray(data) ? data : []);
            })
            .catch(() => {
                if (!cancelled) setFlowchartRows([]);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const events = useMemo(
        () => buildMechanicalWorkDetailWorkflowEvents(asset, service, flowchartRows),
        [asset, service, flowchartRows],
    );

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
