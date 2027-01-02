'use client';

import { User } from 'lucide-react';
import { HEADER_PAIR_CARD, HEADER_PAIR_CARD_BODY, HEADER_PAIR_CARD_PADDING, HEADER_PAIR_GRID } from '@/utils/headerPairLayout';
import { resolveAssetPrimaryPhoto } from '../utils/resolveAssetPrimaryPhoto';
import { getAttachedAccessoriesValueTotal } from '../utils/getToolsAssetTotalValue';
import StorageImage from '@/components/StorageImage';
import EmployeeNameLink from '@/components/EmployeeNameLink';
import { formatAssetWaitingChipText, getAssetWaitingForMeta } from '@/utils/assetStatusHelpers';

const ACTION_BTN_BASE =
    'min-h-[44px] sm:min-h-[52px] rounded-xl sm:rounded-2xl px-2 sm:px-3 py-2 sm:py-3 text-[calc(10px*var(--erp-ui))] sm:text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-wide text-center leading-snug transition-all break-words';

/**
 * Tools asset detail header — reference layout: profile card + blue Asset History action panel.
 */
export default function ToolsAssetProfileHeaderCards({
    asset,
    assetAge,
    warrantyRemaining,
    assignedSince,
    isTerminalAssetStatus,
    isAssetActivelyAssigned,
    isActiveCompanyAllocationUi,
    getAssetDetailsPrimaryStatusLabel,
    isOnServiceFlagActive,
    isOnLeaveFlagActive,
    accessoriesVisibleOnAssetPage = [],
    temporaryAssignmentEndsInfo,
    userHistoryCount = 0,
    serviceHistoryCount = 0,
    primaryActionButtons = [],
    /** When set, shows RETURN in the 6th slot instead of OTHERS. */
    onOpenReturnActions,
    returnActionsDisabled = false,
    /** Evaluated On Duty action — rendered beside RETURN while the asset is on leave. */
    onDutyAction = null,
    /** Asset Controller / Admin parking extend — rendered beside ON DUTY while the asset is on leave. */
    extendAction = null,
    /** Asset controller only, while the employee has not accepted the assignment. */
    forceAssignAction = null,
}) {
    const totalValue =
        (Number(asset?.assetValue) || 0) +
        getAttachedAccessoriesValueTotal(accessoriesVisibleOnAssetPage, asset?.status);
    const primaryPhoto = resolveAssetPrimaryPhoto(asset);

    return (
        <div className={`${HEADER_PAIR_GRID}`}>
            {/* Left — asset summary (reference card) */}
            <div className={`bg-white rounded-2xl overflow-hidden shadow-sm border border-slate-200 ${HEADER_PAIR_CARD}`}>
                <div className={`${HEADER_PAIR_CARD_PADDING} flex flex-col ${HEADER_PAIR_CARD_BODY}`}>
                    <div className="flex flex-row gap-3 sm:gap-4 lg:gap-5 flex-1 min-h-0">
                        <div className="flex flex-col items-center shrink-0 w-[112px] sm:w-[140px] lg:w-[156px]">
                            <div className="w-full aspect-square max-w-[112px] sm:max-w-[140px] lg:max-w-[156px] rounded-xl sm:rounded-2xl bg-sky-50 border-2 border-slate-200 flex items-center justify-center overflow-hidden shadow-sm">
                                {primaryPhoto ? (
                                    <StorageImage
                                        src={primaryPhoto}
                                        alt={asset.name}
                                        className="w-full h-full object-cover"
                                        placeholderClassName="w-full h-full flex items-center justify-center bg-sky-50 text-blue-400 font-black text-2xl sm:text-3xl lg:text-4xl uppercase"
                                    />
                                ) : (
                                    <span className="text-blue-400 font-black text-2xl sm:text-3xl lg:text-4xl uppercase">
                                        {asset?.name?.substring(0, 1) || 'A'}
                                    </span>
                                )}
                            </div>
                            <p className="mt-2 sm:mt-3 text-[calc(11px*var(--erp-ui))] sm:text-[calc(13px*var(--erp-ui))] font-black text-red-500 tracking-[0.15em] uppercase text-center leading-tight">
                                {asset?.assetId}
                            </p>
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col break-words">
                            <h1 className="text-lg sm:text-xl lg:text-[calc(22px*var(--erp-ui))] font-black text-slate-900 leading-tight tracking-tight mb-1.5 sm:mb-2 break-words">
                                {asset?.name}
                            </h1>

                            <div className="flex flex-wrap gap-2 mb-3">
                                <span
                                    className={`px-3 py-1 rounded-full text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest ${isTerminalAssetStatus(asset)
                                        ? 'bg-rose-100 text-rose-800'
                                        : asset?.pendingAction
                                            ? 'bg-amber-100 text-amber-800'
                                            : isAssetActivelyAssigned(asset)
                                                ? 'bg-[#5CD1FF] text-white'
                                                : 'bg-emerald-100 text-emerald-700'
                                        }`}
                                >
                                    {getAssetDetailsPrimaryStatusLabel(asset)}
                                </span>
                                {isOnServiceFlagActive(asset) && (
                                    <span className="px-3 py-1 rounded-full bg-rose-100 text-rose-700 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest">
                                        On Service
                                    </span>
                                )}
                                {isOnLeaveFlagActive(asset) && (
                                    <span className="px-3 py-1 rounded-full bg-purple-100 text-purple-700 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest">
                                        On Leave
                                    </span>
                                )}
                                <span className="px-3 py-1 rounded-full bg-[#5CD1FF] text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest">
                                    {assetAge}
                                </span>
                            </div>

                            <p className="text-[calc(13px*var(--erp-ui))] font-black text-slate-800 uppercase tracking-wide">
                                {asset?.categoryId?.name || 'Generic category'}
                            </p>
                            {asset?.description ? (
                                <p className="text-[calc(12px*var(--erp-ui))] font-semibold text-slate-500 mt-1 leading-relaxed break-words">
                                    {asset.description}
                                </p>
                            ) : null}
                            <p className="text-[calc(14px*var(--erp-ui))] font-black text-emerald-700 mt-3">
                                {new Intl.NumberFormat().format(totalValue)} AED
                            </p>
                            <p className="text-[calc(12px*var(--erp-ui))] font-bold text-slate-500 mt-1">
                                Purchase Date:{' '}
                                {asset?.purchaseDate
                                    ? new Date(asset.purchaseDate).toLocaleDateString('en-GB', {
                                        day: '2-digit',
                                        month: 'short',
                                        year: 'numeric',
                                    })
                                    : '—'}
                            </p>
                            <p className="text-[calc(12px*var(--erp-ui))] font-bold text-slate-500 mt-1">{warrantyRemaining}</p>

                            {isAssetActivelyAssigned(asset) && (
                                <div className="mt-2 flex items-center gap-1.5 text-[calc(11px*var(--erp-ui))] font-bold uppercase tracking-wide text-slate-600">
                                    <User size={13} className="text-blue-500 shrink-0" />
                                    {isActiveCompanyAllocationUi ? (
                                        <span className="truncate">
                                            {asset?.assignedCompany?.name}
                                        </span>
                                    ) : (
                                        <EmployeeNameLink
                                            employee={asset?.assignedTo}
                                            variant="inherit"
                                            className="truncate text-[calc(11px*var(--erp-ui))] font-bold uppercase tracking-wide text-slate-600"
                                        />
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                            {(() => {
                                const isAckPending =
                                    (asset?.status === 'Pending' || asset?.acceptanceStatus === 'Pending') &&
                                    (asset?.assignedTo || asset?.assignedCompany) &&
                                    !asset?.pendingAction;
                                const holderName = isActiveCompanyAllocationUi
                                    ? asset?.assignedCompany?.name || 'Company assigned'
                                    : asset?.assignedTo
                                        ? `${asset.assignedTo.firstName || ''} ${asset.assignedTo.lastName || ''}`.trim()
                                        : asset?.assignedCompany?.name || 'Company assigned';

                                let title = 'Unassigned';
                                let subtitle = 'Available for assignment';
                                if (isTerminalAssetStatus(asset)) {
                                    title = String(asset?.status || 'Lost');
                                    subtitle = 'No longer assigned — see history for prior holders';
                                } else if (isActiveCompanyAllocationUi || isAssetActivelyAssigned(asset)) {
                                    title = holderName;
                                    subtitle = `Since ${assignedSince}`;
                                } else if (isAckPending) {
                                    title = holderName || 'Pending assignment';
                                    const waitingMeta = getAssetWaitingForMeta(asset);
                                    subtitle = waitingMeta.kind === 'reportee' && waitingMeta.name
                                        ? `Awaiting reportee ${waitingMeta.name}`
                                        : waitingMeta.name
                                            ? `Awaiting ${waitingMeta.name}`
                                            : 'Awaiting assignment acknowledgment';
                                } else if (asset?.pendingAction) {
                                    title = `Pending — ${asset.pendingAction}`;
                                    const waitingMeta = getAssetWaitingForMeta(asset);
                                    subtitle = waitingMeta.kind === 'reportee' && waitingMeta.name
                                        ? `Awaiting reportee ${waitingMeta.name}`
                                        : waitingMeta.name
                                            ? `Awaiting ${waitingMeta.name}`
                                            : 'Awaiting approval';
                                }

                                return (
                                    <>
                                        <p className="text-[calc(14px*var(--erp-ui))] font-black text-slate-900 uppercase tracking-tight truncate">
                                            {!isActiveCompanyAllocationUi &&
                                                asset?.assignedTo &&
                                                (isAssetActivelyAssigned(asset) || isAckPending) &&
                                                title === holderName ? (
                                                <EmployeeNameLink
                                                    employee={asset.assignedTo}
                                                    name={holderName}
                                                    variant="inherit"
                                                    className="text-[calc(14px*var(--erp-ui))] font-black text-slate-900 uppercase tracking-tight"
                                                />
                                            ) : (
                                                title
                                            )}
                                        </p>
                                        <p className="text-[calc(12px*var(--erp-ui))] font-bold text-slate-500 mt-1">{subtitle}</p>
                                    </>
                                );
                            })()}
                            {temporaryAssignmentEndsInfo &&
                                (asset?.status === 'Assigned' ||
                                    asset?.acceptanceStatus === 'Accepted' ||
                                    asset?.acceptanceStatus === 'Approved') && (
                                    <div className="mt-2 p-2.5 bg-amber-50 border border-amber-100 rounded-xl">
                                        <p className="text-[calc(11px*var(--erp-ui))] font-black text-amber-800 uppercase tracking-wide">
                                            Assignment ends {temporaryAssignmentEndsInfo.endTxt}
                                        </p>
                                        <p className="text-[calc(11px*var(--erp-ui))] font-semibold text-amber-900/80 mt-0.5">
                                            {temporaryAssignmentEndsInfo.label}
                                        </p>
                                    </div>
                                )}
                        </div>

                        {(() => {
                            const namedWait = formatAssetWaitingChipText(asset);
                            const genericAcknowledgment = /^waiting:\s*acknowledg(e)?ment$/i.test(
                                String(namedWait || '').trim(),
                            );
                            const approvalWait =
                                asset?.status === 'Draft' ||
                                asset?.status === 'Submitted for Approval' ||
                                !!asset?.pendingAction;
                            const chipText =
                                asset?.status === 'Draft' && !asset?.actionRequiredBy
                                    ? 'Waiting for submission'
                                    : !genericAcknowledgment && namedWait
                                        ? namedWait
                                        : approvalWait
                                            ? 'Waiting: approval'
                                            : '';
                            if (!chipText) return null;
                            return (
                                <div className="px-4 py-2 bg-rose-50 rounded-2xl border border-rose-200 shrink-0">
                                    <span className="text-[calc(11px*var(--erp-ui))] font-black text-rose-600 uppercase tracking-wide flex items-center gap-2">
                                        <span className="w-2 h-2 bg-rose-500 rounded-full animate-pulse" />
                                        {chipText}
                                    </span>
                                </div>
                            );
                        })()}
                    </div>
                </div>
            </div>

            {/* Right — Asset History + actions (reference blue panel) */}
            <div
                className={`rounded-2xl overflow-hidden shadow-md text-white border-2 border-white/30 ${HEADER_PAIR_CARD}`}
                style={{ backgroundColor: '#29b6f6' }}
            >
                <div className={`flex flex-col sm:flex-row ${HEADER_PAIR_CARD_PADDING} gap-3 sm:gap-4 lg:gap-5 ${HEADER_PAIR_CARD_BODY}`}>
                    <div className="flex flex-col justify-evenly gap-3 sm:gap-4 lg:gap-6 shrink-0 sm:w-[40%] min-w-0 sm:min-w-[110px] lg:min-w-[130px] py-1 sm:py-2">
                        <h3 className="text-xl sm:text-2xl lg:text-[calc(34px*var(--erp-ui))] font-black text-white leading-none tracking-tight">
                            Asset History
                        </h3>
                        <div className="flex flex-col gap-3 sm:gap-5 lg:gap-7">
                            <p className="text-sm sm:text-base lg:text-[calc(19px*var(--erp-ui))] font-bold text-white leading-snug">
                                Number of User = {userHistoryCount}
                            </p>
                            <p className="text-sm sm:text-base lg:text-[calc(19px*var(--erp-ui))] font-bold text-white leading-snug">
                                Number of Service = {serviceHistoryCount}
                            </p>
                        </div>
                    </div>

                    <div className="flex-1 flex flex-col justify-center gap-3 min-w-0">
                        <div className="grid grid-cols-2 gap-3">
                            {forceAssignAction ? (
                                <button
                                    type="button"
                                    disabled={forceAssignAction.disabled}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!forceAssignAction.disabled) forceAssignAction.onClick?.();
                                    }}
                                    className={`${ACTION_BTN_BASE} col-span-2 ${forceAssignAction.disabled
                                        ? 'opacity-50 cursor-not-allowed bg-slate-200/90 text-slate-500'
                                        : 'hover:opacity-95 hover:shadow-lg active:scale-[0.98] text-slate-900'
                                        }`}
                                    style={{
                                        backgroundColor: forceAssignAction.disabled ? undefined : '#fde68a',
                                    }}
                                >
                                    {forceAssignAction.loading ? 'Please wait…' : 'FORCE ASSIGN TO HIM'}
                                </button>
                            ) : null}
                            {primaryActionButtons.map((action) => (
                                <button
                                    key={action.key || action.label}
                                    type="button"
                                    disabled={action.disabled}
                                    title={action.title || undefined}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!action.disabled) action.onClick?.();
                                    }}
                                    className={`${ACTION_BTN_BASE} ${action.disabled
                                        ? 'opacity-50 cursor-not-allowed bg-slate-200/90 text-slate-500'
                                        : 'hover:opacity-95 hover:shadow-lg active:scale-[0.98] text-slate-700'
                                        }`}
                                    style={{
                                        backgroundColor: action.disabled ? undefined : action.bgColor || '#dde5c8',
                                    }}
                                >
                                    {action.loading ? 'Please wait…' : action.displayLabel || action.label}
                                </button>
                            ))}
                            {typeof onOpenReturnActions === 'function' ? (
                                <button
                                    type="button"
                                    disabled={returnActionsDisabled}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!returnActionsDisabled) onOpenReturnActions();
                                    }}
                                    className={`${ACTION_BTN_BASE} ${returnActionsDisabled
                                            ? 'opacity-50 cursor-not-allowed bg-slate-200/90 text-slate-500'
                                            : 'hover:opacity-95 hover:shadow-lg active:scale-[0.98] text-slate-700 bg-[#dde5c8]'
                                        }`}
                                >
                                    RETURN
                                </button>
                            ) : null}
                            {onDutyAction ? (
                                <button
                                    type="button"
                                    disabled={onDutyAction.disabled}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!onDutyAction.disabled) onDutyAction.onClick?.();
                                    }}
                                    className={`${ACTION_BTN_BASE} ${onDutyAction.disabled
                                        ? 'opacity-50 cursor-not-allowed bg-slate-200/90 text-slate-500'
                                        : 'hover:opacity-95 hover:shadow-lg active:scale-[0.98] text-emerald-900'
                                        }`}
                                    style={{
                                        backgroundColor: onDutyAction.disabled ? undefined : '#bbf7d0',
                                    }}
                                >
                                    {onDutyAction.loading ? 'Please wait…' : onDutyAction.displayLabel || 'ON DUTY'}
                                </button>
                            ) : null}
                            {extendAction ? (
                                <button
                                    type="button"
                                    disabled={extendAction.disabled}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!extendAction.disabled) extendAction.onClick?.();
                                    }}
                                    className={`${ACTION_BTN_BASE} ${extendAction.disabled
                                        ? 'opacity-50 cursor-not-allowed bg-slate-200/90 text-slate-500'
                                        : 'hover:opacity-95 hover:shadow-lg active:scale-[0.98] text-indigo-950'
                                        }`}
                                    style={{
                                        backgroundColor: extendAction.disabled ? undefined : '#c7d2fe',
                                    }}
                                >
                                    {extendAction.displayLabel || 'EXTEND'}
                                </button>
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
