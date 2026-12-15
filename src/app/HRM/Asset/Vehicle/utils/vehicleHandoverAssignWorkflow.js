import { buildWorkflowStepEvents } from '@/app/HRM/shared/workflowHistory/buildWorkflowHistoryEvents';
import { getHandoverDisplayStatus } from './vehicleHandoverHistory';
import { isHandoverNoEditComplete } from './vehicleHandoverPhotoComparison';

export const HANDOVER_ASSIGN_WORKFLOW_STEPS = [
    { id: 1, label: 'Handover By', role: 'Assigner' },
    { id: 2, label: 'Handover To', role: 'Target' },
    { id: 3, label: 'HR Approval', role: 'HR' },
];

const HANDOVER_ADMIN_FINE_STEP = { id: 4, label: 'Vehicle Damage Fine', role: 'AdminOfficer' };

function handoverHasAdminFineStep(historyEntry) {
    const details = historyEntry?.details || {};
    if (details.handoverFineAwaitingAdminOfficer === true) return true;
    if (String(details.handoverFineId || '').trim()) return true;
    if (Array.isArray(details.handoverFineIds) && details.handoverFineIds.some((id) => String(id || '').trim())) {
        return true;
    }
    return details.handoverApprovedWithFine === true;
}

function handoverAdminFineDone(historyEntry) {
    const details = historyEntry?.details || {};
    const fineId = String(details.handoverFineId || '').trim();
    const fineIds = Array.isArray(details.handoverFineIds)
        ? details.handoverFineIds.some((id) => String(id || '').trim())
        : false;
    if (details.handoverFineAwaitingAdminOfficer === true && !fineId && !fineIds) return false;
    return Boolean(fineId || fineIds);
}


function handoverHrActuallyActed(historyEntry) {
    if (!historyEntry) return false;
    if (historyEntry?.details?.hrApprovalSkipped === true) return false;
    const lifecycle = String(historyEntry?.details?.handoverLifecycleStatus || '')
        .trim()
        .toLowerCase();
    if (lifecycle !== 'approved') return false;
    return Boolean(
        historyEntry?.details?.vehicleHandoverWorkflow?.stages?.hr?.date ||
            historyEntry?.details?.handoverHrApprovedAt,
    );
}

/**
 * Show HR when this handover is waiting on HR, or HR has already approved it.
 * A skipped or no-edit handover has no HR step.
 */
export function handoverAssignWorkflowNeedsHrStep(vehicle, historyEntry, assetHistory = []) {
    if (!historyEntry) return false;
    if (historyEntry?.details?.hrApprovalSkipped === true) return false;
    if (isHandoverNoEditComplete(historyEntry, assetHistory, vehicle)) return false;
    if (handoverHrActuallyActed(historyEntry)) return true;

    const statusKey = String(
        getHandoverDisplayStatus(historyEntry, vehicle, {
            assetHistory,
            noEditApproved: false,
        })?.key || '',
    ).toLowerCase();
    return statusKey === 'accepted';
}

export function normalizeCategory(c) {
    return String(c || '').trim().toLowerCase().replace(/\s+/g, '');
}

/** Flowchart Admin / Admin Officer / Administrator / Admin Controller. */
export function isFlowchartAdminCategory(cat) {
    const c = normalizeCategory(cat);
    if (!c) return false;
    return (
        c === 'admincontroller' ||
        c === 'adminofficer' ||
        c === 'admin' ||
        c === 'administrator' ||
        (c.includes('admin') && c.includes('controller')) ||
        (c.includes('admin') && c.includes('officer'))
    );
}

export function pickFlowchartAdminRow(flowchartRows = []) {
    if (!Array.isArray(flowchartRows)) return null;
    return (
        flowchartRows.find((row) => {
            const cat = normalizeCategory(row?.category);
            const status = normalizeCategory(row?.status);
            return isFlowchartAdminCategory(cat) && status === 'active';
        }) ||
        flowchartRows.find((row) => isFlowchartAdminCategory(normalizeCategory(row?.category))) ||
        null
    );
}

export function pickFlowchartHrRow(flowchartRows = []) {
    if (!Array.isArray(flowchartRows)) return null;
    return flowchartRows.find(row => {
        const cat = normalizeCategory(row?.category);
        const status = normalizeCategory(row?.status);
        return cat === 'hr' && status === 'active';
    }) || flowchartRows.find(row => {
        const cat = normalizeCategory(row?.category);
        return cat === 'hr';
    }) || null;
}

export function pickFlowchartAccountsRow(flowchartRows = []) {
    if (!Array.isArray(flowchartRows)) return null;
    return flowchartRows.find(row => {
        const cat = normalizeCategory(row?.category);
        const status = normalizeCategory(row?.status);
        return cat === 'accounts' && status === 'active';
    }) || flowchartRows.find(row => {
        const cat = normalizeCategory(row?.category);
        return cat === 'accounts';
    }) || null;
}

export function nameFromFlowchartRow(row) {
    if (!row) return '';
    const name = String(row.employeeName || '').trim();
    const empId = String(row.employeeId || '').trim();
    if (name && empId) return `${name} (${empId})`;
    if (name) return name;
    return empId || '';
}

export function formatEmployeeName(ref) {
    if (!ref) return '';
    const looksLikeObjectId = (value) => /^[a-fA-F0-9]{24}$/.test(String(value || '').trim());
    if (typeof ref === 'object') {
        const name = `${ref.firstName || ''} ${ref.lastName || ''}`.trim();
        if (name) return name;
        const empId = String(ref.employeeId || '').trim();
        if (empId && !looksLikeObjectId(empId)) return empId;
        return '';
    }
    const raw = String(ref).trim();
    return looksLikeObjectId(raw) ? '' : raw;
}

export function resolveHandoverAssignWorkflowState(vehicle, historyEntry, options = {}) {
    const { needsHrStep = true, assetHistory = [] } = options;
    const statusObj = getHandoverDisplayStatus(historyEntry, vehicle, {
        noEditApproved: isHandoverNoEditComplete(historyEntry, assetHistory, vehicle),
    }) || {};
    const statusKey = String(statusObj.key || '').toLowerCase();

    if (statusKey === 'rejected') {
        const wasAccepted = historyEntry?.details?.vehicleHandoverWorkflow?.stages?.target?.date ||
                            String(historyEntry?.details?.acceptanceStatus || '').trim() === 'Accepted';
        return {
            currentActiveStepId: wasAccepted ? 3 : 2,
            isRejected: true,
        };
    }

    if (statusKey === 'approved') {
        // With HR: steps 1-3, active 4. Without HR: steps 1-2, active 3.
        return { currentActiveStepId: needsHrStep ? 4 : 3, isRejected: false };
    }

    if (statusKey === 'accepted') {
        // Waiting on HR when HR is part of the track; without HR this is transitional.
        return { currentActiveStepId: 3, isRejected: false };
    }

    return { currentActiveStepId: 2, isRejected: false };
}

export function formatWorkflowActor(stage, fallbackPerson = null, fallbackType = 'Employee') {
    const name = String(stage?.actorName || '').trim();
    const empId = String(stage?.actorEmployeeId || '').trim();
    if (name && empId) return `${name} (${empId})`;
    if (name) return name;
    if (empId) return empId;

    if (fallbackPerson) {
        if (String(fallbackType).toLowerCase() === 'company') {
            if (typeof fallbackPerson === 'object') {
                return fallbackPerson.name || fallbackPerson.companyId || '';
            }
            return String(fallbackPerson);
        }
        if (typeof fallbackPerson === 'object') {
            const firstName = fallbackPerson.firstName || '';
            const lastName = fallbackPerson.lastName || '';
            const personName = `${firstName} ${lastName}`.trim();
            if (personName && fallbackPerson.employeeId) {
                return `${personName} (${fallbackPerson.employeeId})`;
            }
            return personName || fallbackPerson.employeeId || '';
        }
        return String(fallbackPerson);
    }
    return '';
}

function localResolveHandoverAssigneeRef(vehicle, historyEntry = null) {
    return historyEntry?.assignedTo || vehicle?.assignedTo || null;
}

function localGetHandoverAssigneeCanSelfAcknowledge(vehicle, assignee = null, historyEntry = null) {
    const meta = historyEntry?.details?.vehicleHandoverWorkflow;
    if (typeof meta?.assigneeCanSelfAcknowledge === 'boolean') {
        return meta.assigneeCanSelfAcknowledge;
    }

    const stored = vehicle?.pendingActionDetails?.vehicleHandoverFlow?.assigneeCanSelfAcknowledge;
    if (typeof stored === 'boolean') return stored;

    const target = assignee || localResolveHandoverAssigneeRef(vehicle, historyEntry);
    if (!target || typeof target !== 'object') return false;
    const loginThrough = target.loginThrough;
    const hasStored =
        loginThrough &&
        (typeof loginThrough.portalApp === 'boolean' || typeof loginThrough.web === 'boolean');
    if (!hasStored) return false;
    return loginThrough.portalApp === true || loginThrough.web === true;
}

export function resolveHandoverWorkflowActors({
    vehicle,
    historyEntry = null,
    flowchartAdminRow = null,
    flowchartHrRow = null,
    hrActiveHolder = null,
}) {
    const meta = historyEntry?.details?.vehicleHandoverWorkflow || null;

    // 1. Target User / Admin
    const targetStage = meta?.stages?.target;
    let targetedUserActor = formatWorkflowActor(targetStage);
    if (!targetedUserActor) {
        const assigneeRef = historyEntry?.assignedTo || vehicle?.assignedTo || historyEntry?.assignedCompany || vehicle?.assignedCompany || null;
        const assigneeType = historyEntry?.assignedToType || vehicle?.assignedToType || 'Employee';
        targetedUserActor = formatWorkflowActor(null, assigneeRef, assigneeType);
    }

    // 2. Admin Actor
    let adminActorName = nameFromFlowchartRow(flowchartAdminRow);
    if (!adminActorName) {
        adminActorName = formatWorkflowActor(null, vehicle?.assetController || historyEntry?.performedBy);
    }

    // 3. HR Actor
    const hrStage = meta?.stages?.hr;
    let hrActor = formatWorkflowActor(hrStage);
    if (!hrActor) {
        hrActor = nameFromFlowchartRow(flowchartHrRow);
    }
    if (!hrActor) {
        hrActor = String(hrActiveHolder?.employeeId || '').trim();
    }
    if (!hrActor) {
        hrActor = 'HR';
    }

    return {
        targetedUserActor: targetedUserActor || '—',
        adminActorName: adminActorName || 'Admin Officer',
        hrActor: hrActor || 'HR',
    };
}

export function buildHandoverAssignWorkflowEvents({
    vehicle,
    historyEntry,
    flowchartAdminRow = null,
    flowchartHrRow = null,
    hrActiveHolder = null,
    assetHistory = [],
}) {
    const meta = historyEntry?.details?.vehicleHandoverWorkflow || null;
    const needsHrStep = handoverAssignWorkflowNeedsHrStep(vehicle, historyEntry, assetHistory);
    const showAdminFine = handoverHasAdminFineStep(historyEntry);
    const adminFineDone = showAdminFine && handoverAdminFineDone(historyEntry);
    let steps = needsHrStep
        ? HANDOVER_ASSIGN_WORKFLOW_STEPS
        : HANDOVER_ASSIGN_WORKFLOW_STEPS.filter((step) => step.id !== 3);
    if (showAdminFine) {
        steps = [
            ...steps,
            {
                ...HANDOVER_ADMIN_FINE_STEP,
                detail: adminFineDone
                    ? 'Vehicle damage fine added.'
                    : 'Waiting for the Admin Officer to add the vehicle damage fine.',
            },
        ];
    }
    const resolved = resolveHandoverAssignWorkflowState(
        vehicle,
        historyEntry,
        { needsHrStep, assetHistory },
    );
    let currentActiveStepId = resolved.currentActiveStepId;
    const isRejected = resolved.isRejected;
    if (showAdminFine && !isRejected) {
        currentActiveStepId = adminFineDone ? 5 : 4;
    }

    const assignDate = historyEntry?.date || historyEntry?.createdAt || null;

    const getStepActor = (step) => {
        if (step.id === 1) {
            return formatWorkflowActor(meta?.stages?.assigner, historyEntry?.performedBy) || '—';
        }
        if (step.id === 2) {
            const targetStage = meta?.stages?.target;
            const fromMeta = formatWorkflowActor(targetStage);
            if (fromMeta) return fromMeta;

            const assigneeRef = historyEntry?.assignedTo || vehicle?.assignedTo || historyEntry?.assignedCompany || vehicle?.assignedCompany || null;
            const assigneeType = historyEntry?.assignedToType || vehicle?.assignedToType || 'Employee';
            const assigneeCanSelf = localGetHandoverAssigneeCanSelfAcknowledge(vehicle, assigneeRef, historyEntry);

            if (assigneeCanSelf) {
                return formatWorkflowActor(targetStage, assigneeRef, assigneeType) || '—';
            } else {
                const fromFlowchart = nameFromFlowchartRow(flowchartAdminRow);
                if (fromFlowchart) return fromFlowchart;
                const assetControllerName = formatWorkflowActor(null, vehicle?.assetController || historyEntry?.performedBy);
                if (assetControllerName) return assetControllerName;
                return 'Admin Officer';
            }
        }
        if (step.id === 3) {
            return (
                formatWorkflowActor(meta?.stages?.hr) ||
                nameFromFlowchartRow(flowchartHrRow) ||
                'HR'
            );
        }
        if (step.id === 4) {
            return nameFromFlowchartRow(flowchartAdminRow) || 'Admin Officer';
        }
        return '—';
    };

    const getStepDate = (step) => {
        if (step.id === 1) return meta?.stages?.assigner?.date || assignDate;
        if (step.id === 2) return meta?.stages?.target?.date || null;
        if (step.id === 3) {
            return meta?.stages?.hr?.date || historyEntry?.details?.handoverHrApprovedAt || null;
        }
        return null;
    };

    return buildWorkflowStepEvents({
        steps,
        isStepApproved: (step) => step.id < currentActiveStepId,
        isConnectorGreen: (step) => step.id < currentActiveStepId,
        getStepActor,
        getStepDate,
        isRejected,
        currentActiveStepId,
        rejectionReason: historyEntry?.comments || '',
    }).map((event) => (
        event.badge === 'Approved' ? { ...event, badge: 'Done' } : event
    ));
}
