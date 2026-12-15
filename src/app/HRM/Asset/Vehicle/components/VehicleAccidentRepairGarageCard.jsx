'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from '@/components/ui/date-picker';
import { FineFormCard } from '@/app/HRM/Fine/components/FineFormCardShared';
import { parseVehicleServiceRemark } from './vehicleServiceUtils';
import { serviceAwaitingResendStep } from '../utils/vehicleServiceResend';
import { VehicleServiceRejectButton, VehicleServiceReturnNote } from './VehicleServiceRejectButton';
import { isOilServiceAssignmentPending } from '../utils/vehicleOilServiceAccess';
import {
    canEditAccidentRepairGarage,
    ACCIDENT_REPAIR_WORKFLOW_STAGES,
} from '../utils/vehicleAccidentRepairWorkflow';
import VehicleAccidentRepairFormFieldCell from './VehicleAccidentRepairFormFieldCell';
import VehicleServiceLockedSection from './VehicleServiceLockedSection';
import ZohoVendorSelect from '@/components/ZohoVendorSelect';
import { buildGarageHistoryOptions } from '../utils/buildGarageHistoryOptions';
import {
    buildAccidentRepairGarageFormState,
    buildAccidentRepairGarageUpdateBody,
    isAccidentRepairGarageFormComplete,
    validateAccidentRepairGarageForm,
} from '../utils/vehicleAccidentRepairGarageForm';
import { isAccidentOtherPartyService } from '../utils/vehicleAccidentRepairWorkflow';
import {
    ACCIDENT_REPAIR_DETAIL_GRID_LAYOUT,
    tireBtnPrimary,
    tireDatePickerClass,
    tireFieldSelect,
} from '../utils/vehicleAccidentRepairDetailUi';
import VehicleGarageZohoBillRetry from './VehicleGarageZohoBillRetry';
import {
    SHOP_SERVICE_CARD,
    resolveShopServiceCardGate,
} from '../utils/vehicleShopServiceCardGates';
import {
    serviceEndDisabledDays,
    serviceStartDisabledDays,
} from '../utils/vehicleServiceScheduleDates';
import {
    getScheduleSubmitButtonLabel,
    getScheduleSubmitStatus,
    getScheduleSubmitStatusLabel,
} from '../utils/vehicleServiceScheduleSubmitStatus';

export default function VehicleAccidentRepairGarageCard({
    asset,
    service,
    vehicleId,
    serviceId,
    canManage = false,
    workflowStage = '',
    onUpdated,
    className = '',
}) {
    const { toast } = useToast();
    const [saving, setSaving] = useState(false);
    const [formData, setFormData] = useState(() => buildAccidentRepairGarageFormState(service, asset));

    const remark = useMemo(() => parseVehicleServiceRemark(service) || {}, [service]);
    const otherParty = useMemo(() => isAccidentOtherPartyService(service), [service]);
    const scheduleSubmitStatus = getScheduleSubmitStatus(
        remark,
        asset?.activeServiceWorkflow,
    );
    const scheduleStatusLabel = getScheduleSubmitStatusLabel(scheduleSubmitStatus);
    const assignmentPending = isOilServiceAssignmentPending(remark);
    const stage = String(workflowStage || '').toLowerCase();
    const isComplete = stage === ACCIDENT_REPAIR_WORKFLOW_STAGES.COMPLETE;

    const canEditGarage = canEditAccidentRepairGarage(stage, canManage, { asset, service });
    const scheduleGate = resolveShopServiceCardGate({
        assignmentPending,
        workflowStage: stage,
        service,
        cardKey: SHOP_SERVICE_CARD.SCHEDULE,
    });
    const garageFormComplete = isAccidentRepairGarageFormComplete(formData);
    const fieldsDisabled =
        !canEditGarage || saving || isComplete || assignmentPending || scheduleGate.locked || scheduleGate.readOnly;

    const { fieldMinHeightPx, gapClass } = ACCIDENT_REPAIR_DETAIL_GRID_LAYOUT;

    useEffect(() => {
        setFormData(buildAccidentRepairGarageFormState(service, asset));
    }, [service?._id, service?.updatedAt, service?.remark, asset]);

    const garageOptions = useMemo(
        () => buildGarageHistoryOptions(asset, service, formData.garageName),
        [asset, service, formData.garageName],
    );

    const set = useCallback((key, value) => {
        setFormData((prev) => ({ ...prev, [key]: value }));
    }, []);

    const handleUpdate = async () => {
        if (!vehicleId || !serviceId || !canEditGarage) return;
        if (!isAccidentRepairGarageFormComplete(formData)) {
            const errors = validateAccidentRepairGarageForm(formData);
            toast({
                variant: 'destructive',
                title: 'Complete garage details',
                description: Object.values(errors).join(', '),
            });
            return;
        }

        setSaving(true);
        try {
            const body = buildAccidentRepairGarageUpdateBody(formData);
            const { data } = await axiosInstance.put(
                `/AssetItem/${vehicleId}/service/${serviceId}/accident-repair/garage`,
                body,
            );
            toast({
                title: scheduleSubmitStatus ? 'Schedule resubmitted' : 'Schedule submitted',
                description: scheduleSubmitStatus
                    ? 'Garage and dates were resubmitted for this accident repair.'
                    : 'Garage and dates were submitted for this accident repair.',
            });
            if (typeof onUpdated === 'function') onUpdated(data?.asset);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not update garage',
                description: error.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    const subtitle = scheduleGate.locked
        ? scheduleGate.message
        : otherParty
          ? 'Other party damage — garage vendor fields optional; amount is 0'
          : !canManage
            ? 'Waiting for Admin / Admin Officer to schedule / reschedule'
            : canEditGarage
              ? 'Admin / Admin Officer can schedule / reschedule anytime until Complete Service'
              : 'Garage vendor and scheduled service window';
    const garageFieldOptionalSuffix = otherParty ? ' (optional)' : '';

    return (
        <div className={`w-full ${className}`.trim()}>
            <VehicleServiceLockedSection
                locked={scheduleGate.locked}
                message={scheduleGate.message || 'Complete Initiate Service first'}
            >
            <FineFormCard
                title="Schedule and Reschedule Service"
                subtitle={subtitle}
                icon={CalendarClock}
                iconBg="bg-violet-50"
                iconColor="text-violet-600"
                className={`w-full ${fieldsDisabled ? 'opacity-[0.97]' : ''}`}
            >
                <VehicleGarageZohoBillRetry
                    vehicleId={vehicleId}
                    serviceId={serviceId}
                    service={service}
                    serviceTypeLabel="Accident Repair"
                    onUpdated={onUpdated}
                />
                {otherParty ? (
                    <div className="mb-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        Not required — other party damage. Service dates are still required; garage vendor
                        details are optional.
                    </div>
                ) : null}
                <div className={`grid grid-cols-1 sm:grid-cols-3 ${gapClass} mb-2.5`}>
                    <VehicleAccidentRepairFormFieldCell
                        label={`Garage Location${garageFieldOptionalSuffix}`}
                        accentClass="border-gray-200 bg-white"
                        minHeightPx={fieldMinHeightPx}
                    >
                        <input
                            className={tireFieldSelect}
                            type="text"
                            value={formData.garageLocation || ''}
                            onChange={(e) => set('garageLocation', e.target.value)}
                            disabled={fieldsDisabled}
                        />
                    </VehicleAccidentRepairFormFieldCell>
                    <VehicleAccidentRepairFormFieldCell
                        label={`Garage Contact${garageFieldOptionalSuffix}`}
                        accentClass="border-gray-200 bg-white"
                        minHeightPx={fieldMinHeightPx}
                    >
                        <input
                            className={tireFieldSelect}
                            type="text"
                            value={formData.garageContact || ''}
                            onChange={(e) => set('garageContact', e.target.value)}
                            disabled={fieldsDisabled}
                        />
                    </VehicleAccidentRepairFormFieldCell>
                </div>

                <div className={`grid grid-cols-1 sm:grid-cols-3 ${gapClass}`}>
                    <VehicleAccidentRepairFormFieldCell
                        label={`Garage Name (Vendor)${garageFieldOptionalSuffix}`}
                        accentClass="border-gray-200 bg-white"
                        minHeightPx={fieldMinHeightPx}
                    >
                        <ZohoVendorSelect
                            className="w-full"
                            value={formData.garageName || ''}
                            onChange={(nextValue, vendor) => {
                                set('garageName', nextValue);
                                set(
                                    'zohoVendorId',
                                    String(vendor?.id || vendor?.zohoContactId || vendor?.value || '').trim(),
                                );
                            }}
                            disabled={fieldsDisabled}
                            placeholder="Select vendor"
                            extraOptions={garageOptions}
                        />
                    </VehicleAccidentRepairFormFieldCell>
                    <VehicleAccidentRepairFormFieldCell
                        label="Service Start Date"
                        accentClass="border-gray-200 bg-white"
                        minHeightPx={fieldMinHeightPx}
                    >
                        <DatePicker
                            value={formData.serviceStartDate || ''}
                            onChange={(value) => set('serviceStartDate', value || '')}
                            placeholder="dd/mm/yyyy"
                            className={tireDatePickerClass}
                            disabled={fieldsDisabled}
                            disabledDays={serviceStartDisabledDays()}
                        />
                    </VehicleAccidentRepairFormFieldCell>
                    <VehicleAccidentRepairFormFieldCell
                        label="Service End Date"
                        accentClass="border-gray-200 bg-white"
                        minHeightPx={fieldMinHeightPx}
                    >
                        <DatePicker
                            value={formData.serviceEndDate || ''}
                            onChange={(value) => set('serviceEndDate', value || '')}
                            placeholder="dd/mm/yyyy"
                            className={tireDatePickerClass}
                            disabled={fieldsDisabled}
                            disabledDays={serviceEndDisabledDays(formData.serviceStartDate)}
                        />
                    </VehicleAccidentRepairFormFieldCell>
                    {otherParty ? (
                        <VehicleAccidentRepairFormFieldCell
                            label="Amount"
                            accentClass="border-gray-200 bg-white"
                            minHeightPx={fieldMinHeightPx}
                        >
                            <div className="relative">
                                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">
                                    AED
                                </span>
                                <input
                                    className={`${tireFieldSelect} pl-11 opacity-70`}
                                    type="text"
                                    readOnly
                                    value="0"
                                    disabled
                                />
                            </div>
                        </VehicleAccidentRepairFormFieldCell>
                    ) : null}
                </div>

                <div className="mt-4 border-t border-gray-100 pt-4">
                    <span className="text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-wide text-gray-400">
                        Description (optional)
                    </span>
                    <textarea
                        className={`${tireFieldSelect} mt-1.5 min-h-[88px] resize-y font-medium`}
                        rows={3}
                        value={formData.serviceIssue || ''}
                        onChange={(e) => set('serviceIssue', e.target.value)}
                        disabled={fieldsDisabled}
                        placeholder="Enter work description"
                    />
                </div>

                {canEditGarage ? (
                    <div className="mt-4 flex items-center justify-end gap-3 border-t border-gray-100 pt-4">
                        {scheduleStatusLabel ? (
                            <span className="rounded-full bg-emerald-50 px-3 py-1 text-[calc(11px*var(--erp-ui))] font-bold uppercase tracking-wide text-emerald-700 border border-emerald-100">
                                {scheduleStatusLabel}
                            </span>
                        ) : null}
                        {serviceAwaitingResendStep(remark) === 'schedule' ? (
                            <VehicleServiceReturnNote remark={remark} />
                        ) : null}
                        <VehicleServiceRejectButton
                            vehicleId={vehicleId}
                            serviceId={serviceId}
                            rejectFrom="schedule"
                            onUpdated={onUpdated}
                            disabled={saving}
                        />
                        <button
                            type="button"
                            disabled={saving || !garageFormComplete}
                            onClick={() => void handleUpdate()}
                            className={tireBtnPrimary}
                        >
                            {saving ? (
                                <span className="inline-flex items-center justify-center gap-2">
                                    <Loader2 size={14} className="animate-spin" />
                                    {getScheduleSubmitButtonLabel({
                                        status: scheduleSubmitStatus,
                                        saving: true,
                                        resend: serviceAwaitingResendStep(remark) === 'schedule',
                                    })}
                                </span>
                            ) : (
                                getScheduleSubmitButtonLabel({
                                    status: scheduleSubmitStatus,
                                    resend: serviceAwaitingResendStep(remark) === 'schedule',
                                })
                            )}
                        </button>
                    </div>
                ) : null}
            </FineFormCard>
            </VehicleServiceLockedSection>
        </div>
    );
}
