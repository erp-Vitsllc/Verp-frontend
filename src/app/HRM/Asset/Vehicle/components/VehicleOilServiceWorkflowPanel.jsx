'use client';

import { useEffect, useMemo, useState } from 'react';
import VehicleServiceHistoryList from './VehicleServiceHistoryList';
import { buildOilServiceDetailWorkflowEvents } from '../utils/vehicleOilServiceDetailWorkflow';
import { buildTireChangeDetailWorkflowEvents } from '../utils/vehicleTireChangeDetailWorkflow';
import { vehicleServiceTypeKey } from '../components/vehicleServiceUtils';
import { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG } from '../utils/vehicleHandoverAssignWorkflowTrackerConfig';
import { fetchFlowchartRows } from '@/utils/flowchartRowsCache';

const { card } = VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG;

export default function VehicleOilServiceWorkflowPanel({
    asset,
    service,
    flowchartRows: flowchartRowsProp,
    className = '',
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
            <VehicleServiceHistoryList
                serviceNo={service?.serviceReqNo || service?.serviceNumber || ''}
                events={events}
            />
        </div>
    );
}

