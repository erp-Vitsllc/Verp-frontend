'use client';

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { navHrefProps } from '@/utils/linkContextMenu';
import { useToast } from '@/hooks/use-toast';
import { isAdmin, crudAccess, crudAccessUnion } from '@/utils/permissions';
import { employeeProfileCardCrudAccess } from '@/utils/employeeProfileCardAccess';
import { canDeleteEmployeeCard } from '@/utils/employeeActivationSections';
import { isOldestSalaryHistoryEntry } from '@/utils/employeeSalaryValidation';
import { formatSalaryMonthYear, salaryHistoryToDateLabel, sortSalaryHistoryDesc } from '@/utils/salaryHistoryUtils';
import { monthKeyFromDate } from '@/utils/employeeSalaryValidation';
import { getActiveSalaryOfferLetter } from '../../utils/salaryDisplay';
import { aedForLocalAmount, formatPayMoney, payCurrencyCode, useAedRates } from '@/utils/workPayLocation';
import Select from 'react-select';
// Import cards directly to test if DynamicCards re-exports are causing issues
import SalaryDetailsCard from '../cards/SalaryDetailsCard';
import BankAccountCard from '../cards/BankAccountCard';
import SalaryPrivacyEye, { SALARY_MASK } from '../SalaryPrivacyEye';

import {
    Download, Award, X, Undo2, ArrowRightLeft, User, Clock, CheckCircle2, UserPlus,
    Monitor, MoreHorizontal, History, XCircle, ChevronDown, ChevronRight, FileText, ClipboardList, PenTool, Lock,
    PackageX, Plus, AlertTriangle, ExternalLink, Wallet
} from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { invalidateAssetPendingInbox } from '@/app/HRM/Asset/utils/assetPendingInboxCount';
import {
    categorizeAssetsForBulkLeave,
    categorizeAssetsForBulkReturnOrEos,
    formatAssetAssignmentStatusLine,
    formatOnLeaveStatusLine,
    formatOnServiceStatusLine,
    getAssetStatusBadgeClass,
    hasActiveParkingContext,
    isLeaveActive,
    isPoolAssignableAssetStatus,
    isServiceActive,
    isServiceOperationalStatus,
    filterOnLeaveFlagActiveAssets,
    filterOnServiceFlagActiveAssets,
    userIsPendingAssetActionApprover,
} from '@/utils/assetStatusHelpers';
import { saveListReturnState } from '@/utils/listReturnNavigation';
import {
    hasPositiveAssetValue,
    ZERO_ASSET_VALUE_TRANSFER_MESSAGE,
} from '@/app/HRM/Asset/utils/canPerformAssetAction';
import {
    ensureAssetFlowchartRoleMeta,
    getCachedAssetFlowchartRoleMeta,
} from '@/utils/assetFlowchartModuleAccess';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import AddLossDamageModal from '@/app/HRM/Fine/components/AddLossDamageModal';
import {
    canAccountsPayFineEmployeeShare,
    formatFineProfilePaymentLabel,
    formatFineProfileStatus,
    isAccountsFinanceUser,
} from '@/app/HRM/Fine/utils/fineVendorPaymentPrefill';
import FineCompanyRefundModal from '@/app/HRM/Fine/components/FineCompanyRefundModal';
import FinePayChoiceModal from '@/app/HRM/Fine/components/FinePayChoiceModal';
import FineEmployeePayModal from '@/app/HRM/Fine/components/FineEmployeePayModal';
import FineVendorCreditModal from '@/app/HRM/Fine/components/FineVendorCreditModal';
import LoanEmployeePayModal from '@/app/HRM/LoanAndAdvance/components/LoanEmployeePayModal';
import { formatRewardPaymentLabel, formatRewardStatusLabel, isRewardVisibleOnEmployeeProfile, isRewardPaymentEligible } from '@/app/HRM/Reward/utils/rewardStatusDisplay';
import { canAccountsPayCashReward, buildRewardPaymentPrefill } from '@/app/HRM/Reward/utils/rewardPaymentPrefill';
import {
    canAccountsCollectLoanRepayment,
} from '@/app/HRM/LoanAndAdvance/utils/loanPaymentPrefill';
import {
    isLoanVisibleOnEmployeeProfile,
    formatLoanProfileStatus,
    formatLoanProfilePaymentLabel,
    getLoanRepaymentBalance,
} from '@/app/HRM/LoanAndAdvance/utils/loanStatusConstants';
import { buildEntityPaymentSchedule } from '@/app/HRM/shared/utils/buildEntityPaymentSchedule';
import LoanPaymentReceiptsExpandPanel, {
    LoanDocumentExpandButton,
} from '@/app/HRM/LoanAndAdvance/components/LoanPaymentReceiptsDropdown';
import {
    getFinePaymentsForDocuments,
    getLoanRepaymentPaymentsForDocuments,
} from '@/app/HRM/LoanAndAdvance/utils/loanPaymentReceipts';
import { MonthYearPicker } from '@/components/ui/month-year-picker';
import AssignAssetModal from '@/app/HRM/Asset/components/AssignAssetModal';
import AssetCheckboxAssignModal from '../modals/AssetCheckboxAssignModal';
import HandoverFormModal from '@/app/HRM/Asset/components/HandoverFormModal';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    getPaymentStatusBadgeClass,
    isPaymentCountableTowardPaid,
    shouldShowPaymentInHistory,
} from '@/utils/paymentStatusDisplay';
import { resolveEmployeeFinePayableAmount } from '@/utils/finePayableAmount';
import EmployeeSalaryVehicleUtilityPanel from './EmployeeSalaryVehicleUtilityPanel';
import EmployeePayrollHistoryPanel from './EmployeePayrollHistoryPanel';
import AssetHeaderChoiceModal from '@/app/HRM/Asset/components/AssetHeaderChoiceModal';
import TransferAssetModal from '@/app/HRM/Asset/components/TransferAssetModal';
import ReturnAssetModal from '@/app/HRM/Asset/components/ReturnAssetModal';
import ParkingExtendModal from '@/app/HRM/Asset/components/ParkingExtendModal';
import BulkAssignAssetModal from '@/app/HRM/Asset/components/BulkAssignAssetModal';

/** Extract Mongo id from actionRequiredBy (ObjectId, string, or populated employee). */
function getActionRequiredById(actionRequiredBy) {
    if (!actionRequiredBy) return null;
    if (typeof actionRequiredBy === 'object' && actionRequiredBy._id) {
        return actionRequiredBy._id.toString();
    }
    return actionRequiredBy.toString();
}

/** Employee → company repayments for loan/advance installment boxes (not disbursement). */
function getLoanRepaymentPaymentsForSchedule(loan, allPayments = []) {
    if (!loan) return [];
    const loanMongoId = String(loan._id || loan.id || '');
    const loanCode = String(loan.loanId || '');
    const repaymentType =
        String(loan.type || 'Loan').trim() === 'Advance' ? 'AdvanceRepayment' : 'LoanRepayment';

    const fromPayments = (allPayments || []).filter((p) => {
        if (!isPaymentCountableTowardPaid(p.status)) return false;
        if (String(p.relatedEntityType || '') !== repaymentType) return false;
        const refOk = loanCode && String(p.referenceId || '') === loanCode;
        const idOk =
            loanMongoId &&
            String(p.relatedEntityId?._id || p.relatedEntityId || '') === loanMongoId;
        return refOk || idOk;
    });

    if (fromPayments.length > 0) return fromPayments;

    const repaid = Number(loan.repaidAmount) || 0;
    if (repaid > 0.01) {
        return [
            {
                amount: repaid,
                paymentDate: loan.updatedAt || loan.createdAt || new Date().toISOString(),
                status: 'Completed',
                relatedEntityType: repaymentType,
            },
        ];
    }
    return [];
}

function formatScheduleChipAmount(value) {
    const n = parseFloat(value) || 0;
    return n.toLocaleString(undefined, {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    });
}

/** Compact loan/advance month chips: red unpaid, green paid, red+green partial; amount on chip, month on hover. */
function renderLoanAdvanceScheduleChips(loan, allPayments = []) {
    const entityType = String(loan?.type || 'Loan').trim() === 'Advance' ? 'Advance' : 'Loan';
    const boxes = buildEntityPaymentSchedule({
        entityType,
        entity: loan,
        payments: getLoanRepaymentPaymentsForSchedule(loan, allPayments),
    });

    if (!boxes.length) {
        return <span className="text-gray-400 text-xs">—</span>;
    }

    return boxes.map((box) => {
        const paidPct =
            box.monthlyAmount > 0
                ? Math.min(100, Math.max(0, (box.paidAmount / box.monthlyAmount) * 100))
                : box.isPaid
                    ? 100
                    : 0;
        const hover = `${box.monthTitle || box.label}: ${formatScheduleChipAmount(box.paidAmount)} / ${formatScheduleChipAmount(box.monthlyAmount)} AED`;
        const baseClass = box.isPaid
            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
            : box.isPartial
                ? 'bg-rose-50 text-slate-800 border-rose-300'
                : 'bg-rose-50 text-rose-700 border-rose-300';

        return (
            <span
                key={box.key}
                title={hover}
                className={`relative overflow-hidden inline-flex flex-col items-center justify-center min-w-[3.25rem] px-1.5 py-1 text-[calc(9px*var(--erp-ui))] font-black uppercase tracking-tighter rounded border ${baseClass}`}
            >
                {box.isPartial ? (
                    <span
                        className="absolute inset-y-0 left-0 bg-emerald-200/90 pointer-events-none"
                        style={{ width: `${paidPct}%` }}
                        aria-hidden
                    />
                ) : null}
                <span className="relative z-[1] leading-tight">
                    {formatScheduleChipAmount(box.paidAmount)}/{formatScheduleChipAmount(box.monthlyAmount)}
                </span>
            </span>
        );
    });
}
/** View Employee → Salary: core rows use employee modules; Rewards/Fine/NCR/Loan/Advance/Asset use the same HRM top-level modules as the sidebar. */
const SALARY_ACTION_TO_MODULE = {
    'Salary History': 'hrm_employees_view_salary',
    'Payroll History': 'hrm_employees_view_payroll_history',
    Fine: 'hrm_fine',
    Rewards: 'hrm_reward',
    NCR: 'hrm_ncr',
    Loans: 'hrm_loan',
    Advance: 'hrm_loan',
    'Tools Asset': 'hrm_asset',
    Vehicle: 'hrm_asset',
    'Utility Bills': 'hrm_asset',
    CTC: 'hrm_employees_view_salary',
};

const SALARY_ACTION_ORDER = [
    'Salary History',
    'Payroll History',
    'Fine',
    'Rewards',
    'NCR',
    'Loans',
    'Advance',
    'Tools Asset',
    'Vehicle',
    'Utility Bills',
    'CTC',
];

/** Vehicle / fleet rows belong under Salary → Vehicle only — never Tools Asset. */
function isProfileVehicleAsset(asset) {
    if (!asset) return false;
    const typeLower = String(asset.type || asset.typeId?.name || '').toLowerCase();
    const catLower = String(asset.category || asset.categoryId?.name || '').toLowerCase();
    return (
        typeLower.includes('vehicle') ||
        typeLower.includes('car') ||
        typeLower.includes('van') ||
        typeLower.includes('pickup') ||
        typeLower.includes('fleet') ||
        catLower.includes('vehicle') ||
        catLower.includes('car') ||
        !!(asset.plateNumber && String(asset.plateNumber).trim())
    );
}

function isProfileToolsAsset(asset) {
    return Boolean(asset) && !isProfileVehicleAsset(asset);
}

/** Avoid infinite setState loops: only return a new array when ids actually change. */
function pruneSelectionToValidIds(prev, validIds) {
    const next = prev.filter((id) => validIds.has(String(id)));
    if (next.length !== prev.length) return next;
    for (let i = 0; i < next.length; i++) {
        if (String(next[i]) !== String(prev[i])) return next;
    }
    return prev;
}

export default function SalaryTab({
    searchParams,
    employee,
    isAdmin,
    hasPermission,
    hasSalaryDetails,
    hasBankDetailsSection,
    formatDate,
    selectedSalaryAction,
    setSelectedSalaryAction,
    onSalaryActionSelect,
    salaryHistoryPage,
    setSalaryHistoryPage,
    salaryHistoryItemsPerPage,
    setSalaryHistoryItemsPerPage,
    calculateTotalSalary,
    onOpenSalaryModal,
    onOpenBankModal,
    onViewDocument,
    onDeleteSalaryCard,
    onDeleteBankCard,
    onEditSalary,
    onDeleteSalary,
    editingSalaryIndex,
    setEditingSalaryIndex,
    setSalaryForm,
    setSalaryFormErrors,
    setShowSalaryModal,
    employeeId,
    fetchEmployee,
    fines = [],
    rewards = [],
    loans = [],
    assets = [],
    employeeOptions = [],
    onIncrementSalary,
    currentUser,
    onOpenCertificateModal,
    onEditCertificate,
    onDeleteDocument,
    profileBackHandlerRef,
    viewerCanSeePendingActivationQueue = false,
    onAssetControllerSummaryChange,
}) {
    const router = useRouter();
    const pathname = usePathname();
    const { toast } = useToast();

    const selectSalaryAction = onSalaryActionSelect || setSelectedSalaryAction;

    const canSeeSalaryActionButton = useCallback((action) => {
        if (typeof isAdmin === 'function' ? isAdmin() : isAdmin) return true;
        if (action === 'Payroll History') {
            return (
                crudAccess('hrm_employees_view_payroll_history').view ||
                crudAccess('hrm_employees_view_salary').view ||
                crudAccess('hrm_salary').view
            );
        }
        const moduleId = SALARY_ACTION_TO_MODULE[action];
        if (!moduleId) return false;
        return crudAccess(moduleId).view;
    }, [isAdmin]);

    useEffect(() => {
        if (canSeeSalaryActionButton(selectedSalaryAction)) return;
        const next = SALARY_ACTION_ORDER.find((a) => canSeeSalaryActionButton(a));
        if (next) setSelectedSalaryAction(next);
    }, [selectedSalaryAction, setSelectedSalaryAction, canSeeSalaryActionButton]);

    const [accountsFlowchartRows, setAccountsFlowchartRows] = useState([]);
    const [salaryValuesVisible, setSalaryValuesVisible] = useState(false);
    const toggleSalaryValues = () => setSalaryValuesVisible((visible) => !visible);
    const payRates = useAedRates();
    const payMoney = (amount, digits = 2) => formatPayMoney(
        amount,
        payCurrencyCode(employee),
        payRates,
        digits,
        aedForLocalAmount(
            amount,
            payCurrencyCode(employee),
            payRates,
            employee?.monthlySalaryAed,
            employee?.totalSalary || employee?.monthlySalary,
        ),
    );
    const salaryHistoryMoney = (amount, digits = 2) => (
        salaryValuesVisible ? payMoney(amount, digits) : SALARY_MASK
    );

    useEffect(() => {
        let cancelled = false;
        axiosInstance
            .get('/Flowchart')
            .then(({ data }) => {
                if (!cancelled) setAccountsFlowchartRows(Array.isArray(data) ? data : []);
            })
            .catch(() => {
                if (!cancelled) setAccountsFlowchartRows([]);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const isAccountsUser = useMemo(
        () => isAccountsFinanceUser(currentUser, accountsFlowchartRows),
        [currentUser, accountsFlowchartRows],
    );

    const accSalaryHistory = employeeProfileCardCrudAccess('hrm_employees_view_salary');
    const canDeleteSalaryHistory = canDeleteEmployeeCard(employee, accSalaryHistory.delete);
    const accSalaryReward = crudAccessUnion(['hrm_reward', 'hrm_reward_create']);
    const accSalaryFines = crudAccessUnion(['hrm_fine', 'hrm_fine_create']);
    const accSalaryLoans = crudAccessUnion([
        'hrm_loan',
        'hrm_loan_loan',
        'hrm_loan_loan_create',
        'hrm_loan_advance',
        'hrm_loan_advance_create',
    ]);
    const accSalaryAdvance = crudAccessUnion([
        'hrm_loan',
        'hrm_loan_advance',
        'hrm_loan_advance_create',
    ]);
    const accSalaryAssetsTab = crudAccess('hrm_asset');
    const accViewBank = employeeProfileCardCrudAccess('hrm_employees_view_bank');
    const bankRowsForCheck = [
        { label: 'Bank Name', value: employee?.bankName || employee?.bank },
        { label: 'Account Name', value: employee?.accountName || employee?.bankAccountName },
        { label: 'Account Number', value: employee?.accountNumber || employee?.bankAccountNumber },
        { label: 'IBAN Number', value: employee?.ibanNumber },
        { label: 'SWIFT Code', value: employee?.swiftCode || employee?.ifscCode || employee?.ifsc },
        { label: 'Other Details (if any)', value: employee?.bankOtherDetails || employee?.otherBankDetails }
    ].filter(row => row.value && row.value !== '—' && String(row.value).trim() !== '');
    const hasBankRows = bankRowsForCheck.length > 0;
    const [showReturnModal, setShowReturnModal] = useState(false);
    const [selectedReturnAsset, setSelectedReturnAsset] = useState(null);
    const [employees, setEmployees] = useState([]);
    const [assignmentData, setAssignmentData] = useState({
        reassignTo: '',
        assignmentType: 'Permanent',
        assignedDays: ''
    });
    const [isReturning, setIsReturning] = useState(false);
    const [showDamageModal, setShowDamageModal] = useState(false);
    const [selectedDamageAsset, setSelectedDamageAsset] = useState(null);
    const [showAssignModal, setShowAssignModal] = useState(false);
    const [selectedAssignAsset, setSelectedAssignAsset] = useState(null);

    // New states for Asset Management
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [selectedHistoryAsset, setSelectedHistoryAsset] = useState(null);
    const [assetHistory, setAssetHistory] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [respondingToAsset, setRespondingToAsset] = useState(null);
    const [responseComments, setResponseComments] = useState('');
    const [unassignedAssets, setUnassignedAssets] = useState([]);
    const [onLeaveAssets, setOnLeaveAssets] = useState([]);
    const [onServiceAssets, setOnServiceAssets] = useState([]);
    const [isAssetController, setIsAssetController] = useState(false);
    const [showHandoverModal, setShowHandoverModal] = useState(false);
    const [selectedHandoverAsset, setSelectedHandoverAsset] = useState(null);
    const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, asset: null, action: null });
    const [assetSubTab, setAssetSubTab] = useState('Your Assets');
    const [previousAssets, setPreviousAssets] = useState([]);
    const [loadingPreviousAssets, setLoadingPreviousAssets] = useState(false);
    const [selectedCompanyTab, setSelectedCompanyTab] = useState(null); // For company sub-tabs
    const [companies, setCompanies] = useState([]);
    const [isHR, setIsHR] = useState(false);
    const [showCertificate, setShowCertificate] = useState(false);
    const [selectedCertificate, setSelectedCertificate] = useState(null);
    // Viewer permissions (for action buttons only). Tabs visibility is based on the *viewed* profile role.
    const [viewerIsAssetController, setViewerIsAssetController] = useState(false);
    const [viewerIsHR, setViewerIsHR] = useState(false);
    const [companyAssets, setCompanyAssets] = useState([]);
    const [loadingCompanyAssets, setLoadingCompanyAssets] = useState(false);

    const resolveAssetProfileHref = useCallback(
        (assetOrId, extraQuery = '') => {
            if (!assetOrId) return '';
            let assetObj = typeof assetOrId === 'object' ? assetOrId : null;
            const assetId = assetObj ? (assetObj._id || assetObj.id) : assetOrId;
            if (!assetId) return '';

            if (!assetObj) {
                const allLists = [
                    ...(assets || []),
                    ...(unassignedAssets || []),
                    ...(onLeaveAssets || []),
                    ...(onServiceAssets || []),
                    ...(companyAssets || []),
                    ...(previousAssets || []),
                    ...(employee?.assets || []),
                ];
                assetObj = allLists.find((a) => a && (a._id === assetId || a.id === assetId));
            }

            let isVehicle = false;
            if (assetObj) {
                const typeLower = String(assetObj.type || assetObj.typeId?.name || '').toLowerCase();
                const catLower = String(assetObj.category || assetObj.categoryId?.name || '').toLowerCase();
                isVehicle =
                    typeLower.includes('vehicle') ||
                    typeLower.includes('car') ||
                    typeLower.includes('van') ||
                    typeLower.includes('pickup') ||
                    catLower.includes('vehicle') ||
                    !!(assetObj.plateNumber && String(assetObj.plateNumber).trim());
            }

            const q = extraQuery ? (extraQuery.startsWith('?') ? extraQuery : `?${extraQuery}`) : '';
            const baseRoute = isVehicle ? '/HRM/Asset/Vehicle/details' : '/HRM/Asset/details';
            return `${baseRoute}/${assetId}${q}`;
        },
        [assets, unassignedAssets, onLeaveAssets, onServiceAssets, companyAssets, previousAssets, employee?.assets],
    );

    /** Ignore stale responses when switching between employee profiles */
    const hrCompanyAssetsFetchIdRef = useRef(0);
    const [processingOnLeaveAction, setProcessingOnLeaveAction] = useState(null);
    const [onLeaveActionDialog, setOnLeaveActionDialog] = useState({ isOpen: false, asset: null, action: null });
    const [selectedParkingEmployee, setSelectedParkingEmployee] = useState(null);
    const [selectedOnLeaveAssets, setSelectedOnLeaveAssets] = useState([]);
    const [selectedOnServiceAssets, setSelectedOnServiceAssets] = useState([]);
    /** Your Assets tab — same pattern as Parking; bulk return/transfer use selected IDs in BulkHolderActionModal. */
    const [selectedYourAssets, setSelectedYourAssets] = useState([]);
    const [yourAssetsOnDutyBusy, setYourAssetsOnDutyBusy] = useState(false);
    const [yourAssetsOnDutyPendingId, setYourAssetsOnDutyPendingId] = useState(null);
    const [yourAssetsOnDutyCanApprove, setYourAssetsOnDutyCanApprove] = useState(false);
    const [selectedCompanyAssets, setSelectedCompanyAssets] = useState([]);
    const [extensionDays, setExtensionDays] = useState(1);
    const [extensionReason, setExtensionReason] = useState('');
    const [parkingExtendModal, setParkingExtendModal] = useState({ isOpen: false, assets: [] });
    const [parkingExtendBusy, setParkingExtendBusy] = useState(false);
    /** Parking tab: bulk transfer uses same Leave + duration API as TransferAssetModal (1–30 days). */
    const [bulkParkingTransferDuration, setBulkParkingTransferDuration] = useState('7');
    /** Your Assets: same Leave / EOS / Return modals as asset details. */
    const [showYourAssetsReturnChoice, setShowYourAssetsReturnChoice] = useState(false);
    const [profileTransferModal, setProfileTransferModal] = useState({
        isOpen: false,
        actionOption: 'Leave',
        assets: [],
        selectedIds: [],
    });
    const [profileReturnModal, setProfileReturnModal] = useState({
        isOpen: false,
        assets: [],
        selectedIds: [],
    });
    const [processingPendingRespond, setProcessingPendingRespond] = useState(false);
    const [pendingRespondConfirm, setPendingRespondConfirm] = useState({
        isOpen: false,
        action: null,
        mode: null,
    });
    const [downloadingAssetList, setDownloadingAssetList] = useState(false);
    const [isBulkAssignModalOpen, setIsBulkAssignModalOpen] = useState(false);
    const [isProfileBulkReassignOpen, setIsProfileBulkReassignOpen] = useState(false);
    const [profileBulkReassignAssets, setProfileBulkReassignAssets] = useState([]);
    const [profileBulkReassignPool, setProfileBulkReassignPool] = useState([]);
    const [selectedUnassignedAssets, setSelectedUnassignedAssets] = useState([]);

    const selectionQueryForCurrentTab = useMemo(() => {
        const ids =
            assetSubTab === 'Company Assets'
                ? selectedCompanyAssets
                : assetSubTab === 'Your Assets'
                    ? selectedYourAssets
                    : [];
        const list = (ids || []).map(String).filter(Boolean);
        return list.length ? `selectedAssetIds=${list.join(',')}` : '';
    }, [assetSubTab, selectedCompanyAssets, selectedYourAssets]);

    const mergeProfileAssetQuery = useCallback(
        (extraQuery = '') => [extraQuery, selectionQueryForCurrentTab].filter(Boolean).join('&'),
        [selectionQueryForCurrentTab],
    );

    const assetHrefFromProfile = useCallback(
        (assetOrId, extraQuery = '') =>
            resolveAssetProfileHref(assetOrId, mergeProfileAssetQuery(extraQuery)),
        [mergeProfileAssetQuery, resolveAssetProfileHref],
    );

    const openAssetDetailFromProfile = useCallback(
        (assetOrId, extraQuery = '') => {
            const href = assetHrefFromProfile(assetOrId, extraQuery);
            if (!href) return;
            const suffix = typeof window !== 'undefined' ? window.location.search : '';
            saveListReturnState(`${pathname}${suffix}`);
            router.push(href);
        },
        [assetHrefFromProfile, pathname, router],
    );
    const previousProfileEmployeeIdRef = useRef(null);

    /** Company profile certificates where Issued To matches this employee (Salary → Certificate). */

    const calculateBusinessExpiryMidnight = useCallback((days) => {
        const start = new Date();
        const target = new Date(start);
        let remaining = Number(days);

        while (remaining > 0) {
            target.setDate(target.getDate() + 1);
            // Sunday (0) is excluded from leave/service duration counting
            if (target.getDay() !== 0) remaining -= 1;
        }

        const expiry = new Date(target);
        const hasTimePortion =
            expiry.getHours() !== 0 ||
            expiry.getMinutes() !== 0 ||
            expiry.getSeconds() !== 0 ||
            expiry.getMilliseconds() !== 0;
        if (hasTimePortion) {
            expiry.setDate(expiry.getDate() + 1);
        }
        expiry.setHours(0, 0, 0, 0);
        return expiry;
    }, []);

    const hasOpenTargetApproval = useCallback((asset) => {
        if (!asset) return false;
        const status = String(asset.status || '').trim().toLowerCase();
        const acceptance = String(asset.acceptanceStatus || '').trim().toLowerCase();
        const hasActionOwner = !!(asset?.actionRequiredBy?._id || asset?.actionRequiredBy);
        const isClosedByStatus =
            status === 'rejected' ||
            status === 'returned' ||
            status === 'unassigned';
        const isClosedByAcceptance =
            acceptance === 'accepted' ||
            acceptance === 'reject' ||
            acceptance === 'rejected';
        return (
            status === 'pending' ||
            status === 'submitted for approval' ||
            acceptance === 'pending' ||
            !!asset.pendingAction ||
            (hasActionOwner && !isClosedByStatus && !isClosedByAcceptance)
        );
    }, []);

    const getFallbackOpenCompanyAssetsFromProfile = useCallback(() => {
        return (employee?.assets || []).filter((asset) => {
            const isCompanyAsset =
                String(asset?.assignedToType || '').toLowerCase() === 'company' || !!asset?.assignedCompany;
            return isCompanyAsset && hasOpenTargetApproval(asset);
        });
    }, [employee?.assets, hasOpenTargetApproval]);

    const getProfilePendingCompanyAssetsFromAssignedAll = useCallback(async (profileOwnerId) => {
        if (!profileOwnerId) return [];
        try {
            const res = await axiosInstance.get('/AssetItem/assigned/all', { skipToast: true }).catch(() => null);
            const items = res?.data?.items || [];
            if (!Array.isArray(items)) return [];

            const profileRefSet = new Set(
                [profileOwnerId, employee?._id, employee?.employeeId]
                    .map((v) => (v == null ? '' : String(v)))
                    .filter(Boolean)
            );

            const extractIdentityRefs = (val) => {
                if (!val) return [];
                if (typeof val === 'object') {
                    return [val._id, val.id, val.employeeId]
                        .map((v) => (v == null ? '' : String(v)))
                        .filter(Boolean);
                }
                return [String(val)];
            };

            return items.filter((asset) => {
                const isCompanyAsset =
                    String(asset?.assignedToType || '').toLowerCase() === 'company' || !!asset?.assignedCompany;
                if (!isCompanyAsset || !hasOpenTargetApproval(asset)) return false;

                const assignedByRefs = extractIdentityRefs(asset?.assignedBy);
                const createdByRefs = extractIdentityRefs(asset?.createdBy);
                return [...assignedByRefs, ...createdByRefs].some((ref) => profileRefSet.has(ref));
            });
        } catch {
            return [];
        }
    }, [hasOpenTargetApproval, employee?._id, employee?.employeeId]);

    const assetControllerTrulyUnassigned = useMemo(() => {
        return (unassignedAssets || []).filter(isProfileToolsAsset).filter((asset) => {
            const status = asset.status?.toString().trim();
            return (
                status === 'Unassigned' ||
                status === 'Returned' ||
                status === 'Draft' ||
                !status ||
                status === ''
            );
        });
    }, [unassignedAssets]);

    const assetControllerHasBulkAssignable = useMemo(
        () =>
            assetControllerTrulyUnassigned.some((a) => String(a?.status ?? '').trim() === 'Unassigned'),
        [assetControllerTrulyUnassigned]
    );

    /** Tools only — vehicles are listed under Salary → Vehicle. */
    const yourAssetsAllRows = useMemo(() => {
        const initial = assets?.length ? assets : employee?.assets || [];
        return initial.filter(Boolean).filter(isProfileToolsAsset);
    }, [assets, employee?.assets]);

    const toolsPreviousAssets = useMemo(
        () => (previousAssets || []).filter(isProfileToolsAsset),
        [previousAssets],
    );

    const toolsUnassignedAssets = useMemo(
        () => (unassignedAssets || []).filter(isProfileToolsAsset),
        [unassignedAssets],
    );

    const companyAssetsForActiveTab = useMemo(() => {
        const acceptedOnly = (companyAssets || []).filter(
            (asset) =>
                String(asset?.acceptanceStatus || '').toLowerCase() === 'accepted' &&
                isProfileToolsAsset(asset),
        );
        if (!selectedCompanyTab) return acceptedOnly;
        return acceptedOnly.filter((asset) => {
            if (!asset?.assignedCompany) return false;
            const companyId = asset.assignedCompany._id || asset.assignedCompany.id || asset.assignedCompany;
            return companyId?.toString() === selectedCompanyTab?.toString();
        });
    }, [companyAssets, selectedCompanyTab]);

    const selectedCompanyAssetsBlockTransfer = useMemo(() => {
        const idSet = new Set((selectedCompanyAssets || []).map((id) => String(id)));
        return (companyAssetsForActiveTab || [])
            .filter((asset) => idSet.has(String(asset?._id || asset?.id)))
            .some((asset) => !hasPositiveAssetValue(asset));
    }, [companyAssetsForActiveTab, selectedCompanyAssets]);

    const yourAssetsLeaveBulkSummary = useMemo(
        () => categorizeAssetsForBulkLeave(yourAssetsAllRows, selectedYourAssets),
        [yourAssetsAllRows, selectedYourAssets],
    );

    const yourAssetsReturnBulkSummary = useMemo(
        () => categorizeAssetsForBulkReturnOrEos(yourAssetsAllRows, selectedYourAssets),
        [yourAssetsAllRows, selectedYourAssets],
    );

    const selectedYourAssetRows = useMemo(() => {
        const idSet = new Set((selectedYourAssets || []).map((id) => String(id)));
        return (yourAssetsAllRows || []).filter((a) => idSet.has(String(a?._id)));
    }, [yourAssetsAllRows, selectedYourAssets]);

    const selectedYourAssetsBlockTransfer =
        (selectedYourAssetRows || []).some((asset) => !hasPositiveAssetValue(asset));

    const selectedOnLeaveYourAssetIds = useMemo(
        () =>
            selectedYourAssetRows
                .filter(
                    (asset) =>
                        isLeaveActive(asset) &&
                        String(asset?.assignedToType || '').toLowerCase() !== 'company',
                )
                .map((asset) => asset._id)
                .filter(Boolean),
        [selectedYourAssetRows],
    );

    const selectedAssignedYourAssetIds = useMemo(
        () =>
            selectedYourAssetRows
                .filter((a) => String(a?.status || '').trim() === 'Assigned' || isLeaveActive(a))
                .map((a) => a._id)
                .filter(Boolean),
        [selectedYourAssetRows],
    );

    const yourAssetsAssignedLeaveBulkSummary = useMemo(
        () => categorizeAssetsForBulkLeave(yourAssetsAllRows, selectedAssignedYourAssetIds),
        [yourAssetsAllRows, selectedAssignedYourAssetIds],
    );

    const yourAssetsAssignedReturnBulkSummary = useMemo(
        () => categorizeAssetsForBulkReturnOrEos(yourAssetsAllRows, selectedAssignedYourAssetIds),
        [yourAssetsAllRows, selectedAssignedYourAssetIds],
    );

    const companyAssetsLeaveBulkSummary = useMemo(
        () => categorizeAssetsForBulkLeave(companyAssetsForActiveTab, selectedCompanyAssets),
        [companyAssetsForActiveTab, selectedCompanyAssets],
    );

    const companyAssetsReturnBulkSummary = useMemo(
        () => categorizeAssetsForBulkReturnOrEos(companyAssetsForActiveTab, selectedCompanyAssets),
        [companyAssetsForActiveTab, selectedCompanyAssets],
    );

    const activeProfileBulkLeaveSummary =
        assetSubTab === 'Company Assets'
            ? companyAssetsLeaveBulkSummary
            : yourAssetsAssignedLeaveBulkSummary;

    const activeProfileBulkReturnSummary =
        assetSubTab === 'Company Assets'
            ? companyAssetsReturnBulkSummary
            : yourAssetsAssignedReturnBulkSummary;

    const withProfileHolder = useCallback(
        (asset) => {
            if (!asset || asset.assignedTo) return asset;
            if (!employee) return asset;
            return {
                ...asset,
                assignedTo: {
                    _id: employee._id,
                    firstName: employee.firstName,
                    lastName: employee.lastName,
                },
            };
        },
        [employee],
    );

    const profileActionSourceRows =
        assetSubTab === 'Company Assets' ? companyAssetsForActiveTab : yourAssetsAllRows;

    const profileAssignedRows = useMemo(
        () =>
            (profileActionSourceRows || []).filter(
                (asset) => String(asset?.status || '').trim() === 'Assigned',
            ),
        [profileActionSourceRows],
    );

    const profileLeaveAvailableAssets = useMemo(() => {
        const ids = profileAssignedRows.map((asset) => asset._id || asset.id).filter(Boolean);
        return categorizeAssetsForBulkLeave(profileAssignedRows, ids).leaveApply.map(withProfileHolder);
    }, [profileAssignedRows, withProfileHolder]);

    const profileReturnAvailableAssets = useMemo(() => {
        const ids = profileAssignedRows.map((asset) => asset._id || asset.id).filter(Boolean);
        return categorizeAssetsForBulkReturnOrEos(profileAssignedRows, ids).eligible.map(withProfileHolder);
    }, [profileAssignedRows, withProfileHolder]);

    const profileTransferAvailableAssets = useMemo(
        () => profileAssignedRows.filter((asset) => hasPositiveAssetValue(asset)),
        [profileAssignedRows],
    );

    const openProfileLeaveModal = useCallback(() => {
        const summary = activeProfileBulkLeaveSummary;
        if (!summary.canSubmitLeave) {
            toast({
                variant: 'destructive',
                title: 'Nothing to transfer',
                description:
                    summary.alreadyOnLeave.length > 0 && summary.leaveApply.length === 0
                        ? 'Selected assets are already on leave. Use Return or Loss & Damage from Parking.'
                        : 'No eligible assets for leave transfer.',
            });
            return;
        }
        const selectedIds = summary.leaveApply.map((a) => a._id || a.id).filter(Boolean);
        const available = profileLeaveAvailableAssets.length
            ? profileLeaveAvailableAssets
            : summary.leaveApply.map(withProfileHolder);
        setProfileTransferModal({
            isOpen: true,
            actionOption: 'Leave',
            assets: available,
            selectedIds,
        });
    }, [activeProfileBulkLeaveSummary, profileLeaveAvailableAssets, toast, withProfileHolder]);

    const openProfileEosModal = useCallback(() => {
        const summary = activeProfileBulkReturnSummary;
        if (!summary.canSubmit) {
            toast({
                variant: 'destructive',
                title: 'Nothing to submit',
                description:
                    summary.blocked.length > 0
                        ? 'Selected assets are on service or parking. Complete those first.'
                        : 'No eligible assets for end of services.',
            });
            return;
        }
        const selectedIds = summary.eligible.map((a) => a._id || a.id).filter(Boolean);
        const available = profileReturnAvailableAssets.length
            ? profileReturnAvailableAssets
            : summary.eligible.map(withProfileHolder);
        setProfileTransferModal({
            isOpen: true,
            actionOption: 'End of Services',
            assets: available,
            selectedIds,
        });
    }, [activeProfileBulkReturnSummary, profileReturnAvailableAssets, toast, withProfileHolder]);

    const openProfileTransferAsset = useCallback(() => {
        const assigned = (selectedYourAssetRows || []).filter(
            (a) => String(a?.status || '').trim() === 'Assigned',
        );
        if (assigned.length === 0) {
            toast({
                variant: 'destructive',
                title: 'No assets',
                description: 'Select at least one Assigned asset to transfer.',
            });
            return;
        }
        if (assigned.some((asset) => !hasPositiveAssetValue(asset))) {
            toast({
                variant: 'destructive',
                title: 'Transfer disabled',
                description: ZERO_ASSET_VALUE_TRANSFER_MESSAGE,
            });
            return;
        }
        const available = profileTransferAvailableAssets.length
            ? profileTransferAvailableAssets
            : assigned;
        if (available.length === 1) {
            setSelectedAssignAsset(available[0]);
            setShowAssignModal(true);
            return;
        }
        setProfileBulkReassignAssets(assigned);
        setProfileBulkReassignPool(available);
        setIsProfileBulkReassignOpen(true);
    }, [profileTransferAvailableAssets, selectedYourAssetRows, toast]);

    const openProfileCompanyTransferAsset = useCallback(() => {
        const idSet = new Set((selectedCompanyAssets || []).map((id) => String(id)));
        const selected = (companyAssetsForActiveTab || []).filter((a) =>
            idSet.has(String(a?._id || a?.id)),
        );
        if (selected.length === 0) {
            toast({
                variant: 'destructive',
                title: 'No assets',
                description: 'Select at least one company asset to transfer.',
            });
            return;
        }
        if (selected.some((asset) => !hasPositiveAssetValue(asset))) {
            toast({
                variant: 'destructive',
                title: 'Transfer disabled',
                description: ZERO_ASSET_VALUE_TRANSFER_MESSAGE,
            });
            return;
        }
        const available = profileTransferAvailableAssets.length
            ? profileTransferAvailableAssets
            : selected;
        if (available.length === 1) {
            setSelectedAssignAsset(available[0]);
            setShowAssignModal(true);
            return;
        }
        setProfileBulkReassignAssets(selected);
        setProfileBulkReassignPool(available);
        setIsProfileBulkReassignOpen(true);
    }, [profileTransferAvailableAssets, selectedCompanyAssets, companyAssetsForActiveTab, toast]);

    const openProfileReturnModal = useCallback(() => {
        const summary = activeProfileBulkReturnSummary;
        if (!summary.canSubmit) {
            toast({
                variant: 'destructive',
                title: 'Nothing to return',
                description:
                    summary.blocked.length > 0
                        ? 'On service and on leave / parking assets cannot use return here. Use On Service or Parking tabs.'
                        : 'No eligible assets selected for return.',
            });
            return;
        }
        const selectedIds = summary.eligible.map((a) => a._id || a.id).filter(Boolean);
        const available = profileReturnAvailableAssets.length
            ? profileReturnAvailableAssets
            : summary.eligible;
        setProfileReturnModal({
            isOpen: true,
            assets: available,
            selectedIds,
        });
    }, [activeProfileBulkReturnSummary, profileReturnAvailableAssets, toast]);

    // Flowchart-targeted employee should see Company Assets actions even without HR role.
    const canAccessCompanyAssets = useMemo(() => {
        const salAssetsView = accSalaryAssetsTab.view;
        if (!salAssetsView) return false;
        const isAdminViewer =
            isAdmin();
        const hasProfilePendingCompanyFallback = getFallbackOpenCompanyAssetsFromProfile().length > 0;
        if (isHR || isAdminViewer) return true;
        if (hasProfilePendingCompanyFallback) return true;
        const loggedInId = currentUser?.employeeObjectId?.toString();
        if (!loggedInId) return false;
        return (companyAssets || []).some((asset) => {
            const actionRequiredById = asset?.actionRequiredBy?._id?.toString?.() || asset?.actionRequiredBy?.toString?.();
            return actionRequiredById === loggedInId && hasOpenTargetApproval(asset);
        });
    }, [isHR, currentUser?.isAdmin, currentUser?.role, currentUser?.employeeObjectId, companyAssets, hasOpenTargetApproval, getFallbackOpenCompanyAssetsFromProfile, accSalaryAssetsTab.view]);

    useEffect(() => {
        if (assetSubTab !== 'Your Assets') setSelectedYourAssets([]);
    }, [assetSubTab]);

    useEffect(() => {
        if (assetSubTab !== 'Company Assets') setSelectedCompanyAssets([]);
    }, [assetSubTab]);

    useEffect(() => {
        if (assetSubTab !== 'Unassigned Assets') {
            setSelectedUnassignedAssets([]);
        }
    }, [assetSubTab]);

    useEffect(() => {
        let isMounted = true;
        if (employee?._id) {
            setLoadingPreviousAssets(true);
            axiosInstance.get(`/AssetItem/previous/${employee._id}`)
                .then(res => {
                    if (isMounted) setPreviousAssets(res.data.items || []);
                })
                .catch(err => {
                    console.error('Error fetching previous assets:', err);
                    if (isMounted) setPreviousAssets([]);
                })
                .finally(() => {
                    if (isMounted) setLoadingPreviousAssets(false);
                });
        } else {
            setPreviousAssets([]);
        }
        return () => { isMounted = false; };
    }, [employee?._id]);


    useEffect(() => {
        const validIds = new Set(toolsUnassignedAssets.map((a) => String(a?._id || a?.id)).filter(Boolean));
        setSelectedUnassignedAssets((prev) => pruneSelectionToValidIds(prev, validIds));
    }, [toolsUnassignedAssets]);

    useEffect(() => {
        const validIds = new Set(
            (companyAssetsForActiveTab || []).map((a) => String(a?._id || a?.id)).filter(Boolean)
        );
        setSelectedCompanyAssets((prev) => pruneSelectionToValidIds(prev, validIds));
    }, [companyAssetsForActiveTab]);

    useEffect(() => {
        const validIds = new Set(yourAssetsAllRows.map((a) => String(a?._id || a?.id)).filter(Boolean));
        setSelectedYourAssets((prev) => pruneSelectionToValidIds(prev, validIds));
    }, [yourAssetsAllRows]);

    const refetchAssetControllerUnassigned = useCallback(async () => {
        if (!employee?.employeeId) return;
        try {
            const probe = await axiosInstance
                .get(`/AssetItem/unassigned/controller/${employee.employeeId}`, {
                    params: { checkOnly: true },
                    skipToast: true,
                })
                .catch(() => null);
            if (!probe?.data?.isAuthorized) return;
            const res = await axiosInstance
                .get(`/AssetItem/unassigned/controller/${employee.employeeId}`, { skipToast: true })
                .catch(() => null);
            if (res?.status === 200) {
                setUnassignedAssets(res.data.items || []);
            }
            if (fetchEmployee) fetchEmployee();
        } catch {
            /* ignore */
        }
    }, [employee?.employeeId, fetchEmployee]);

    const filteredOnLeaveAssets = useMemo(() => {
        const activeLeave = filterOnLeaveFlagActiveAssets(onLeaveAssets).filter(isProfileToolsAsset);
        return selectedParkingEmployee
            ? activeLeave.filter(asset => {
                if (!asset.assignedTo) return false;
                const empId = asset.assignedTo._id || asset.assignedTo.id || asset.assignedTo.employeeId || asset.assignedTo;
                return empId.toString() === selectedParkingEmployee.toString();
            })
            : activeLeave;
    }, [onLeaveAssets, selectedParkingEmployee]);

    const onServiceActiveAssets = useMemo(
        () => filterOnServiceFlagActiveAssets(onServiceAssets).filter(isProfileToolsAsset),
        [onServiceAssets]
    );

    const assetsForActiveTabDownload = useMemo(() => {
        switch (assetSubTab) {
            case 'Your Assets':
                return yourAssetsAllRows;
            case 'Previous Assets':
                return toolsPreviousAssets;
            case 'Unassigned Assets':
                return toolsUnassignedAssets;
            case 'On Leave':
                return filteredOnLeaveAssets;
            case 'On Service':
                return onServiceActiveAssets;
            case 'Company Assets':
                return companyAssetsForActiveTab;
            default:
                return [];
        }
    }, [
        assetSubTab,
        yourAssetsAllRows,
        toolsPreviousAssets,
        toolsUnassignedAssets,
        filteredOnLeaveAssets,
        onServiceActiveAssets,
        companyAssetsForActiveTab,
    ]);

    const assetListDownloadScope = useMemo(() => {
        const scopeByTab = {
            'Your Assets': '',
            'Previous Assets': 'Previous',
            'Unassigned Assets': 'Unassigned',
            'On Leave': 'Parking',
            'On Service': 'OnService',
            'Company Assets': 'Company',
        };
        return scopeByTab[assetSubTab] || '';
    }, [assetSubTab]);

    const handleDownloadAssetList = useCallback(async () => {
        const employeeRecordId = employee?._id || employee?.id;
        if (!employeeRecordId) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: 'Employee record not found.',
            });
            return;
        }

        const assetIds = assetsForActiveTabDownload
            .map((asset) => asset?._id || asset?.id)
            .filter(Boolean);

        if (!assetIds.length) {
            toast({
                variant: 'destructive',
                title: 'No assets',
                description: 'There are no assets in this list to download.',
            });
            return;
        }

        try {
            setDownloadingAssetList(true);
            const response = await axiosInstance.get(`/Employee/${employeeRecordId}/asset-list/pdf`, {
                params: {
                    assetIds: assetIds.join(','),
                    ...(assetListDownloadScope ? { scope: assetListDownloadScope } : {}),
                },
                responseType: 'blob',
            });

            const safeId = String(employee?.employeeId || employeeRecordId).replace(/[^\w.-]+/g, '_');
            const suffix = assetListDownloadScope ? `-${assetListDownloadScope}` : '';
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `AssetList-${safeId}${suffix}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Asset list PDF download failed:', error);
            toast({
                variant: 'destructive',
                title: 'Download failed',
                description: error?.response?.data?.message || 'Could not generate asset list PDF.',
            });
        } finally {
            setDownloadingAssetList(false);
        }
    }, [
        employee?._id,
        employee?.id,
        employee?.employeeId,
        assetsForActiveTabDownload,
        assetListDownloadScope,
        toast,
    ]);

    const fetchHRCompanyAssetsForProfile = async (profileOwnerId) => {
        if (!profileOwnerId) return;
        const fetchId = ++hrCompanyAssetsFetchIdRef.current;
        setLoadingCompanyAssets(true);
        const fallbackProfileItems = getFallbackOpenCompanyAssetsFromProfile();
        const fallbackAssignedAllItems = await getProfilePendingCompanyAssetsFromAssignedAll(profileOwnerId);
        try {
            const res = await axiosInstance.get(`/AssetItem/company-assets/hr/${encodeURIComponent(profileOwnerId)}`);
            if (fetchId !== hrCompanyAssetsFetchIdRef.current) return;
            if (res.status === 200) {
                const items = res.data.items || [];
                setIsHR(!!res.data?.isHR);
                setCompanyAssets((prev) => {
                    if (items.length > 0) return items;
                    if (fallbackAssignedAllItems.length > 0) return fallbackAssignedAllItems;
                    if (fallbackProfileItems.length > 0) return fallbackProfileItems;
                    const hasOpenFromPrevious = (prev || []).some(hasOpenTargetApproval);
                    return hasOpenFromPrevious ? prev : items;
                });

                if (res.data.designatedCompanies && res.data.designatedCompanies.length > 0) {
                    setCompanies(res.data.designatedCompanies);
                } else {
                    const companyMap = new Map();
                    items.forEach(asset => {
                        if (asset.assignedCompany) {
                            const company = asset.assignedCompany;
                            const companyId = company._id || company.id || company;
                            if (companyId && !companyMap.has(companyId)) {
                                companyMap.set(companyId, {
                                    _id: companyId,
                                    id: companyId,
                                    name: company.name || 'Unknown Company',
                                    nickName: company.nickName || company.shortName || null
                                });
                            }
                        }
                    });
                    setCompanies(Array.from(companyMap.values()));
                }
            } else {
                setIsHR(false);
                setCompanyAssets((prev) => {
                    if (fallbackAssignedAllItems.length > 0) return fallbackAssignedAllItems;
                    if (fallbackProfileItems.length > 0) return fallbackProfileItems;
                    return (prev || []).some(hasOpenTargetApproval) ? prev : [];
                });
            }
        } catch {
            if (fetchId === hrCompanyAssetsFetchIdRef.current) {
                setIsHR(false);
                setCompanyAssets((prev) => {
                    if (fallbackAssignedAllItems.length > 0) return fallbackAssignedAllItems;
                    if (fallbackProfileItems.length > 0) return fallbackProfileItems;
                    return (prev || []).some(hasOpenTargetApproval) ? prev : [];
                });
            }
        } finally {
            if (fetchId === hrCompanyAssetsFetchIdRef.current) {
                setLoadingCompanyAssets(false);
            }
        }
    };

    const [expandedFineDocId, setExpandedFineDocId] = useState(null);
    const [expandedLoanDocId, setExpandedLoanDocId] = useState(null);
    const [allEmployeePayments, setAllEmployeePayments] = useState([]);
    const [selectedFinesForPayment, setSelectedFinesForPayment] = useState([]);
    const [fineFilterStartMonth, setFineFilterStartMonth] = useState('');
    const [fineFilterEndMonth, setFineFilterEndMonth] = useState('');
    const [fineCompanyRefundOpen, setFineCompanyRefundOpen] = useState(false);
    const [fineCompanyRefundFines, setFineCompanyRefundFines] = useState([]);
    const [loanCompanyRefundLoans, setLoanCompanyRefundLoans] = useState([]);
    const [finePayChoiceOpen, setFinePayChoiceOpen] = useState(false);
    const [finePayChoiceFine, setFinePayChoiceFine] = useState(null);
    const [fineVendorCreditOpen, setFineVendorCreditOpen] = useState(false);
    const [fineEmployeePayOpen, setFineEmployeePayOpen] = useState(false);
    const [loanPayChoiceOpen, setLoanPayChoiceOpen] = useState(false);
    const [loanPayChoiceLoan, setLoanPayChoiceLoan] = useState(null);
    const [loanEmployeePayOpen, setLoanEmployeePayOpen] = useState(false);

    useEffect(() => {
        const ref = profileBackHandlerRef;
        if (!ref) return undefined;
        ref.current = () => {
            if (loanEmployeePayOpen) {
                setLoanEmployeePayOpen(false);
                return true;
            }
            if (loanPayChoiceOpen) {
                setLoanPayChoiceOpen(false);
                setLoanPayChoiceLoan(null);
                return true;
            }
            if (fineEmployeePayOpen) {
                setFineEmployeePayOpen(false);
                return true;
            }
            if (fineVendorCreditOpen) {
                setFineVendorCreditOpen(false);
                return true;
            }
            if (finePayChoiceOpen) {
                setFinePayChoiceOpen(false);
                setFinePayChoiceFine(null);
                return true;
            }
            if (fineCompanyRefundOpen) {
                setFineCompanyRefundOpen(false);
                setFineCompanyRefundFines([]);
                setLoanCompanyRefundLoans([]);
                return true;
            }
            if (showCertificate && selectedCertificate) {
                setShowCertificate(false);
                setSelectedCertificate(null);
                return true;
            }
            if (showHistoryModal && selectedHistoryAsset) {
                setShowHistoryModal(false);
                setSelectedHistoryAsset(null);
                return true;
            }
            if (showReturnModal) {
                setShowReturnModal(false);
                setSelectedReturnAsset(null);
                return true;
            }
            if (showDamageModal) {
                setShowDamageModal(false);
                setSelectedDamageAsset(null);
                return true;
            }
            if (showAssignModal) {
                setShowAssignModal(false);
                setSelectedAssignAsset(null);
                return true;
            }
            if (showHandoverModal) {
                setShowHandoverModal(false);
                setSelectedHandoverAsset(null);
                return true;
            }
            if (confirmDialog?.isOpen) {
                setConfirmDialog({ isOpen: false, asset: null, action: null });
                return true;
            }
            if (onLeaveActionDialog?.isOpen) {
                setOnLeaveActionDialog({ isOpen: false, asset: null, action: null });
                return true;
            }
            if (profileTransferModal?.isOpen) {
                setProfileTransferModal({ isOpen: false, actionOption: 'Leave', assets: [], selectedIds: [] });
                return true;
            }
            if (profileReturnModal?.isOpen) {
                setProfileReturnModal({ isOpen: false, assets: [], selectedIds: [] });
                return true;
            }
            if (showYourAssetsReturnChoice) {
                setShowYourAssetsReturnChoice(false);
                return true;
            }
            if (pendingRespondConfirm?.isOpen) {
                setPendingRespondConfirm({ isOpen: false, action: null, mode: null });
                return true;
            }
            if (isBulkAssignModalOpen) {
                setIsBulkAssignModalOpen(false);
                return true;
            }
            if (isProfileBulkReassignOpen) {
                setIsProfileBulkReassignOpen(false);
                setProfileBulkReassignAssets([]);
                setProfileBulkReassignPool([]);
                return true;
            }
            if (selectedSalaryAction === 'Tools Asset') {
                if (selectedParkingEmployee) {
                    setSelectedParkingEmployee(null);
                    return true;
                }
                if (assetSubTab !== 'Your Assets') {
                    setAssetSubTab('Your Assets');
                    setSelectedCompanyTab(null);
                    return true;
                }
            }
            return false;
        };
        return () => {
            ref.current = null;
        };
    }, [
        profileBackHandlerRef,
        finePayChoiceOpen,
        fineVendorCreditOpen,
        fineEmployeePayOpen,
        fineCompanyRefundOpen,
        loanPayChoiceOpen,
        loanEmployeePayOpen,
        showCertificate,
        selectedCertificate,
        showHistoryModal,
        selectedHistoryAsset,
        showReturnModal,
        showDamageModal,
        showAssignModal,
        showHandoverModal,
        confirmDialog?.isOpen,
        onLeaveActionDialog?.isOpen,
        profileTransferModal?.isOpen,
        profileReturnModal?.isOpen,
        showYourAssetsReturnChoice,
        pendingRespondConfirm?.isOpen,
        isBulkAssignModalOpen,
        isProfileBulkReassignOpen,
        selectedSalaryAction,
        selectedParkingEmployee,
        assetSubTab,
    ]);


    const certificateRef = useRef(null);

    const executeRespondToAsset = async () => {
        const { asset, action } = confirmDialog;
        if (!asset || !action) return;

        try {
            setRespondingToAsset(asset._id);
            await axiosInstance.put(`/AssetItem/${asset._id}/respond`, {
                action: action,
                comments: ''
            });
            toast({
                title: "Success",
                description: `Asset assignment ${action === 'Accept' ? 'accepted' : 'rejected'} successfully.`
            });
            invalidateAssetPendingInbox('tools');
            if (fetchEmployee) fetchEmployee();
        } catch (error) {
            console.error('Error responding to asset:', error);
            toast({
                variant: "destructive",
                title: "Error",
                description: error.response?.data?.message || "Failed to respond to assignment"
            });
        } finally {
            setRespondingToAsset(null);
            setConfirmDialog({ isOpen: false, asset: null, action: null });
        }
    };

    // Check for Handover User (e.g. Manager who received notice request)
    const handoverTarget = employee?.noticeRequest?.submittedTo;
    const handoverUserId = typeof handoverTarget === 'object' ? handoverTarget?._id : handoverTarget;

    // Helpers for Asset Management permissions
    const loggedInEmployeeId = currentUser?.employeeObjectId; // EmployeeBasic ObjectId - used for actionRequiredBy comparison
    const isLoggedInAdmin = isAdmin();
    const isProfileOwner = loggedInEmployeeId === employee?._id;

    useEffect(() => {
        let cancelled = false;
        ensureAssetFlowchartRoleMeta()
            .then((meta) => {
                if (cancelled) return;
                setViewerIsAssetController(meta?.isAssetController === true || meta?.isAdmin === true);
            })
            .catch(() => {
                if (!cancelled) setViewerIsAssetController(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const selectedPendingYourAssets = useMemo(() => {
        return selectedYourAssetRows.filter((a) => {
            if (a?.pendingAction) return false;
            return String(a?.status || '').trim() === 'Pending';
        });
    }, [selectedYourAssetRows]);

    const showYourAssetsAssignedReturnActions = selectedAssignedYourAssetIds.length > 0;
    const showYourAssetsOnDutyAction = selectedOnLeaveYourAssetIds.length > 0;
    const canExtendParkingFromProfile = Boolean(viewerIsAssetController) || isLoggedInAdmin;
    const selectedOnLeaveYourAssetRows = selectedYourAssetRows.filter((asset) =>
        selectedOnLeaveYourAssetIds.some((id) => String(id) === String(asset._id || asset.id)),
    );
    const showYourAssetsParkOnReturnChoice =
        Boolean(isAssetController) && yourAssetsAssignedLeaveBulkSummary.canSubmitLeave;

    const showYourAssetsPendingRespondActions = selectedPendingYourAssets.length > 0;

    /** Mutual lock: selecting Assigned disables Pending checkboxes, and vice versa. */
    const yourAssetsSelectionLock = useMemo(() => {
        if (selectedAssignedYourAssetIds.length > 0) return 'assigned';
        const hasPendingSelected = selectedYourAssetRows.some(
            (a) => String(a?.status || '').trim() === 'Pending',
        );
        if (hasPendingSelected) return 'pending';
        return null;
    }, [selectedAssignedYourAssetIds, selectedYourAssetRows]);

    const yourAssetsAssignableRows = useMemo(
        () =>
            (yourAssetsAllRows || []).filter(
                (a) => String(a?.status || '').trim() === 'Assigned',
            ),
        [yourAssetsAllRows],
    );

    const yourAssetsPendingStatusRows = useMemo(
        () =>
            (yourAssetsAllRows || []).filter(
                (a) => String(a?.status || '').trim() === 'Pending',
            ),
        [yourAssetsAllRows],
    );

    const yourAssetsSelectAllTargetRows = useMemo(() => {
        if (yourAssetsSelectionLock === 'pending') return yourAssetsPendingStatusRows;
        if (yourAssetsSelectionLock === 'assigned') return yourAssetsAssignableRows;
        if (yourAssetsAssignableRows.length > 0) return yourAssetsAssignableRows;
        return yourAssetsPendingStatusRows;
    }, [
        yourAssetsSelectionLock,
        yourAssetsAssignableRows,
        yourAssetsPendingStatusRows,
    ]);

    const executeBulkPendingRespond = async (action) => {
        const ids = selectedPendingYourAssets.map((a) => a._id).filter(Boolean);
        if (!ids.length) {
            toast({
                variant: 'destructive',
                title: 'Nothing to process',
                description: 'No pending assignments require your approval.',
            });
            return;
        }
        setProcessingPendingRespond(true);
        try {
            const res = await axiosInstance.put('/AssetItem/bulk/respond', {
                assetIds: ids,
                action,
                comments: '',
            });
            toast({
                title: 'Success',
                description:
                    res.data?.message ||
                    `${action === 'Accept' ? 'Accepted' : 'Rejected'} ${ids.length} assignment(s).`,
            });
            invalidateAssetPendingInbox('tools');
            setSelectedYourAssets([]);
            setPendingRespondConfirm({ isOpen: false, action: null, mode: null });
            if (fetchEmployee) fetchEmployee();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description:
                    error.response?.data?.message ||
                    `Failed to ${String(action || '').toLowerCase()} assignment(s).`,
            });
        } finally {
            setProcessingPendingRespond(false);
        }
    };

    const canRunServiceOverdueCheck =
        isLoggedInAdmin || (isProfileOwner && isAssetController);
    const isManager = employee?.primaryReportee === loggedInEmployeeId || employee?.primaryReportee?._id === loggedInEmployeeId;
    const loginThrough = employee?.loginThrough;
    const hasLoginChannel =
        loginThrough?.portalApp === true || loginThrough?.web === true;
    const assigneeHasNoAccess = !employee?.companyEmail || !hasLoginChannel;
    const hasPendingControllerQueue = useMemo(() => {
        const all = [...(unassignedAssets || []), ...(onLeaveAssets || []), ...(onServiceAssets || [])];
        return all.some((asset) => hasOpenTargetApproval(asset));
    }, [unassignedAssets, onLeaveAssets, onServiceAssets, hasOpenTargetApproval]);

    // Asset Controller tabs:
    // - Visible for active controller role.
    // - Also kept visible for previous controller only while pending queue exists.
    const canManageParkingTab =
        !!isAssetController ||
        hasPendingControllerQueue;

    useEffect(() => {
        if (assetSubTab !== 'On Service' || !canRunServiceOverdueCheck || !employee?.employeeId) return;
        axiosInstance
            .post('/AssetItem/on-service/run-overdue-check', {}, { skipToast: true })
            .catch(() => { /* non-fatal */ });
    }, [assetSubTab, canRunServiceOverdueCheck, employee?.employeeId]);

    /** Profile bulk asset actions: gated by HRM Asset module (`hrm_asset`), same as the asset menu. */
    const canBulkAssetFromProfile =
        !!employee?._id &&
        accSalaryAssetsTab.view &&
        (accSalaryAssetsTab.edit ||
            (loggedInEmployeeId &&
                employee?._id &&
                String(loggedInEmployeeId) === String(employee._id)));

    const calculateEmployeeFineShare = (fine) => {
        if (!fine || !employeeId) return 0;
        return resolveEmployeeFinePayableAmount(fine, employeeId);
    };

    const getFinePaidAmount = (fine) => {
        if (!fine) return 0;
        const fineId = String(fine.fineId || '');
        const baseMatch = fineId.match(/^(VEGA-FINE-\d+)/i);
        const baseId = baseMatch ? baseMatch[1] : fineId;

        return allEmployeePayments
            .filter((p) => {
                if (!isPaymentCountableTowardPaid(p.status)) {
                    return false;
                }
                const ref = String(p.referenceId || '');
                const rel = String(p.relatedEntityId || '');
                if (fine._id && rel === String(fine._id)) return true;
                if (ref && fineId && ref === fineId) return true;
                if (baseId && ref && ref.toUpperCase().startsWith(`${baseId.toUpperCase()}-`)) return true;
                if (baseId && ref && ref.toUpperCase() === baseId.toUpperCase()) return true;
                return false;
            })
            .reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
    };

    const getFineBalance = (fine) => {
        const share = calculateEmployeeFineShare(fine);
        return Math.max(0, share - getFinePaidAmount(fine));
    };

    const getYearMonth = (val) => {
        if (!val) return 0;
        if (typeof val === 'string') {
            const parts = val.split(/[-/T ]/);
            if (parts.length >= 2) {
                const y = parseInt(parts[0], 10);
                const m = parseInt(parts[1], 10);
                if (y > 1000 && m >= 1 && m <= 12) return y * 100 + m;
            }
        }
        const d = new Date(val);
        if (Number.isNaN(d.getTime())) return 0;
        return d.getFullYear() * 100 + (d.getMonth() + 1);
    };

    const addMonthsToYM = (ym, months) => {
        if (ym <= 0) return 0;
        let y = Math.floor(ym / 100);
        let m = ym % 100;
        m += months;
        while (m > 12) { m -= 12; y += 1; }
        while (m < 1) { m += 12; y -= 1; }
        return y * 100 + m;
    };

    const getFineScheduleStartYM = (fine) => {
        const fromMonthStart = getYearMonth(fine.monthStart);
        if (fromMonthStart > 0) return fromMonthStart;
        return getYearMonth(fine.awardedDate || fine.fineDate || fine.createdAt);
    };

    const getFineScheduleMonths = (fine) => {
        const startYM = getFineScheduleStartYM(fine);
        const duration = Math.max(1, parseInt(fine.payableDuration, 10) || 1);
        if (startYM <= 0) return [];
        return Array.from({ length: duration }, (_, i) => addMonthsToYM(startYM, i));
    };

    const isFineMonthFilterActive = Boolean(fineFilterStartMonth || fineFilterEndMonth);
    const fineFilterStartYM = fineFilterStartMonth ? getYearMonth(`${fineFilterStartMonth}-01`) : 0;
    const fineFilterEndYM = fineFilterEndMonth ? getYearMonth(`${fineFilterEndMonth}-01`) : 0;
    const fineMonthFilterInvalid =
        isFineMonthFilterActive && fineFilterStartYM > 0 && fineFilterEndYM > 0 && fineFilterStartYM > fineFilterEndYM;

    const fineMatchesMonthFilter = (fine) => {
        if (!isFineMonthFilterActive) return true;
        if (fineMonthFilterInvalid) return false;
        const scheduleMonths = getFineScheduleMonths(fine);
        if (scheduleMonths.length === 0) return true;
        const start = fineFilterStartYM || scheduleMonths[0];
        const end = fineFilterEndYM || 999912;
        return scheduleMonths.some((ym) => ym >= start && ym <= end);
    };

    const getFineFilteredDueAmount = (fine) => {
        if (!fine) return 0;
        const share = calculateEmployeeFineShare(fine);
        const duration = Math.max(1, parseInt(fine.payableDuration, 10) || 1);
        const monthlyAmount = share / duration;
        if (!isFineMonthFilterActive || fineMonthFilterInvalid) return share;
        const scheduleMonths = getFineScheduleMonths(fine);
        const start = fineFilterStartYM || 0;
        const end = fineFilterEndYM || 999912;
        const monthsInRange = scheduleMonths.filter((ym) => ym >= start && ym <= end).length;
        return monthlyAmount * monthsInRange;
    };

    const getFineFilteredBalance = (fine) => {
        if (!fine) return 0;
        const share = calculateEmployeeFineShare(fine);
        const duration = Math.max(1, parseInt(fine.payableDuration, 10) || 1);
        const monthlyAmount = share / duration;
        if (!isFineMonthFilterActive || fineMonthFilterInvalid) return getFineBalance(fine);

        const scheduleMonths = getFineScheduleMonths(fine);
        const start = fineFilterStartYM || 0;
        const end = fineFilterEndYM || 999912;

        let remainingPaid = getFinePaidAmount(fine);
        let unpaidInRange = 0;

        scheduleMonths.forEach((ym) => {
            const paidThisMonth = Math.min(remainingPaid, monthlyAmount);
            remainingPaid = Math.max(0, remainingPaid - paidThisMonth);
            const monthUnpaid = Math.max(0, monthlyAmount - paidThisMonth);
            if (ym >= start && ym <= end) {
                unpaidInRange += monthUnpaid;
            }
        });

        return unpaidInRange;
    };

    const getFineFilteredPaidAmount = (fine) => {
        const dueInRange = getFineFilteredDueAmount(fine);
        const balanceInRange = getFineFilteredBalance(fine);
        return Math.max(0, dueInRange - balanceInRange);
    };

    const approvedFinesForTable = useMemo(
        () => (fines || []).filter((f) => ['Approved', 'Paid'].includes(f.fineStatus)),
        [fines]
    );

    const filteredFinesForTable = useMemo(
        () => approvedFinesForTable.filter((f) => fineMatchesMonthFilter(f)),
        [approvedFinesForTable, fineFilterStartMonth, fineFilterEndMonth]
    );

    const filteredFinesPeriodTotalDue = useMemo(
        () => filteredFinesForTable.reduce((sum, f) => sum + getFineFilteredDueAmount(f), 0),
        [filteredFinesForTable, allEmployeePayments, employeeId, fineFilterStartMonth, fineFilterEndMonth]
    );

    const filteredFinesPeriodTotalBalance = useMemo(
        () => filteredFinesForTable.reduce((sum, f) => sum + getFineFilteredBalance(f), 0),
        [filteredFinesForTable, allEmployeePayments, employeeId, fineFilterStartMonth, fineFilterEndMonth]
    );

    const payableFines = useMemo(
        () => filteredFinesForTable.filter((f) => getFineFilteredBalance(f) > 0.01),
        [filteredFinesForTable, allEmployeePayments, employeeId, fineFilterStartMonth, fineFilterEndMonth]
    );

    const selectedPayableFines = useMemo(
        () =>
            payableFines.filter((f) =>
                selectedFinesForPayment.includes(String(f.fineId || f._id))
            ),
        [payableFines, selectedFinesForPayment]
    );

    const selectedFinesTotalBalance = useMemo(
        () => selectedPayableFines.reduce((sum, f) => sum + getFineFilteredBalance(f), 0),
        [selectedPayableFines, allEmployeePayments, employeeId, fineFilterStartMonth, fineFilterEndMonth]
    );

    const startCompanyFineRefund = (finesToPay) => {
        const list = Array.isArray(finesToPay) ? finesToPay.filter(Boolean) : [];
        if (list.length === 0) {
            toast({
                variant: 'destructive',
                title: 'No fines selected',
                description: 'Select one or more fines with an outstanding balance to pay.',
            });
            return;
        }

        if (
            !list.every((f) =>
                canAccountsPayFineEmployeeShare(
                    f,
                    currentUser,
                    getFineFilteredBalance(f),
                    accountsFlowchartRows,
                ),
            )
        ) {
            toast({
                variant: 'destructive',
                title: 'Accounts only',
                description: 'Only Accounts can record company Expense Refunds from this profile.',
            });
            return;
        }

        setFineCompanyRefundFines(list);
        setLoanCompanyRefundLoans([]);
        setFineCompanyRefundOpen(true);
    };

    const startLoanCompanyRefund = (loansToPay) => {
        const list = Array.isArray(loansToPay) ? loansToPay.filter(Boolean) : [];
        if (list.length === 0) {
            toast({
                variant: 'destructive',
                title: 'No loan selected',
                description: 'Select a loan or advance with an outstanding repayment balance.',
            });
            return;
        }

        if (
            !list.every(
                (l) =>
                    canAccountsCollectLoanRepayment(l, currentUser) ||
                    (isAccountsUser && getLoanRepaymentBalance(l) > 0.01),
            )
        ) {
            toast({
                variant: 'destructive',
                title: 'Accounts only',
                description: 'Only Accounts can record loan/advance Expense Refunds from this profile.',
            });
            return;
        }

        setFineCompanyRefundFines([]);
        setLoanCompanyRefundLoans(list);
        setFineCompanyRefundOpen(true);
    };

    const openLoanPayChoice = (loan, e) => {
        e?.stopPropagation();
        if (!loan) return;
        if (
            !(
                canAccountsCollectLoanRepayment(loan, currentUser) ||
                (isAccountsUser && getLoanRepaymentBalance(loan) > 0.01)
            )
        ) {
            toast({
                variant: 'destructive',
                title: 'Accounts only',
                description: 'Only Accounts can record loan/advance payment from this profile.',
            });
            return;
        }
        setLoanPayChoiceLoan(loan);
        setLoanPayChoiceOpen(true);
    };

    const handlePaySelectedFines = () => {
        if (selectedPayableFines.length === 1) {
            openFinePayRefund(selectedPayableFines[0]);
            return;
        }
        startCompanyFineRefund(selectedPayableFines);
    };

    const toggleFinePaymentSelection = (fine, checked) => {
        const key = String(fine.fineId || fine._id);
        setSelectedFinesForPayment((prev) =>
            checked ? [...new Set([...prev, key])] : prev.filter((id) => id !== key)
        );
    };

    const openFineDetails = (fine, e) => {
        e?.stopPropagation();
        const fineRouteId = fine.fineId || fine._id;
        if (!fineRouteId) return;
        saveListReturnState(`${pathname}${typeof window !== 'undefined' ? window.location.search : ''}`);
        router.push(`/HRM/Fine/${encodeURIComponent(fineRouteId)}`);
    };

    const openFinePayRefund = (fine, e) => {
        e?.stopPropagation();
        if (!fine) return;
        if (
            !canAccountsPayFineEmployeeShare(
                fine,
                currentUser,
                getFineFilteredBalance(fine),
                accountsFlowchartRows,
            )
        ) {
            toast({
                variant: 'destructive',
                title: 'Accounts only',
                description: 'Only Accounts can record Expense Refund, Vendor Credit, or Employee Pay from this profile.',
            });
            return;
        }
        setFinePayChoiceFine(fine);
        setFinePayChoiceOpen(true);
    };

    const openRewardDetails = (reward, e) => {
        e?.stopPropagation();
        const rewardRouteId = reward?.rewardId || reward?._id;
        if (!rewardRouteId) return;
        saveListReturnState(`${pathname}${typeof window !== 'undefined' ? window.location.search : ''}`);
        router.push(`/HRM/Reward/rewrd.${encodeURIComponent(rewardRouteId)}`);
    };

    const openLoanAdvanceDetails = (loan, e) => {
        e?.stopPropagation();
        const mongoId = loan?._id || loan?.id;
        if (!mongoId) return;
        const typeSlug = String(loan?.type || 'Loan').replace(/\s+/g, '-');
        saveListReturnState(`${pathname}${typeof window !== 'undefined' ? window.location.search : ''}`);
        router.push(`/HRM/LoanAndAdvance/${typeSlug}-${mongoId}`);
    };

    const refreshEmployeePayments = () => {
        axiosInstance
            .get('/Payment', { params: { paidBy: employeeId } })
            .then((res) => {
                const pays = res.data?.payments || res.data || [];
                setAllEmployeePayments(Array.isArray(pays) ? pays : []);
            })
            .catch(() => { });
        if (fetchEmployee) fetchEmployee();
    };

    const normalizePaymentAttachmentForViewer = (attachment, fallbackName = 'Payment Attachment') => {
        if (!attachment) return null;

        if (typeof attachment === 'string' && attachment.trim()) {
            return {
                data: attachment,
                name: fallbackName,
                mimeType: 'application/pdf'
            };
        }

        const data = attachment.data || attachment.url || attachment.publicId || '';
        if (!data) return null;

        return {
            data,
            name: attachment.name || fallbackName,
            mimeType: attachment.mimeType || attachment.type || 'application/pdf'
        };
    };

    useEffect(() => {
        if (showReturnModal) {
            fetchEmployees();
            // Auto-select Handover User if exists
            if (handoverUserId) {
                setAssignmentData(prev => ({ ...prev, reassignTo: handoverUserId }));
            }
        }
    }, [showReturnModal, handoverUserId]);

    // Track if we've already handled the deep link to avoid re-opening
    const [deepLinkHandled, setDeepLinkHandled] = useState(false);

    useEffect(() => {
        if (!deepLinkHandled && searchParams && employee?.assets?.length > 0) {
            const assetIdParam = searchParams.get('assetId');
            if (assetIdParam) {
                // Find the asset in the employee's asset list to act on it
                // The dashboard 'requestId' matches the AssetItem._id
                const targetAsset = employee.assets.find(a =>
                    (a._id || a.id)?.toString() === assetIdParam
                );

                if (targetAsset && targetAsset.status === 'Pending') {
                    // Check if the current user can act on this asset
                    const canAct = (isProfileOwner || (isManager && (assigneeHasNoAccess || targetAsset.actionRequiredBy === loggedInEmployeeId)));

                    if (canAct) {
                        setRespondingToAsset(targetAsset._id || targetAsset.id);
                        setResponseComments('');
                        setDeepLinkHandled(true);
                    }
                }
            }

        }
    }, [searchParams, employee?.assets, deepLinkHandled, isProfileOwner, isManager, assigneeHasNoAccess, loggedInEmployeeId]);

    const [respStatus, setRespStatus] = useState('Active');

    useEffect(() => {
        if (employee && employee.employeeId) {
            const profileEmployeeChanged =
                previousProfileEmployeeIdRef.current !== employee.employeeId;
            previousProfileEmployeeIdRef.current = employee.employeeId;
            hrCompanyAssetsFetchIdRef.current += 1;
            if (profileEmployeeChanged) {
                setIsHR(false);
                setCompanyAssets(
                    (employee?.assets || []).filter((asset) => {
                        const isCompanyAsset =
                            String(asset?.assignedToType || '').toLowerCase() === 'company' || !!asset?.assignedCompany;
                        return isCompanyAsset && hasOpenTargetApproval(asset);
                    })
                );
                setSelectedCompanyTab(null);
                setAssetSubTab('Your Assets');
            }
            // Probe with checkOnly so non-AC profiles return 200 instead of 403 in the console.
            (async () => {
                try {
                    const probe = await axiosInstance
                        .get(`/AssetItem/unassigned/controller/${employee.employeeId}`, {
                            params: { checkOnly: true },
                            skipToast: true,
                        })
                        .catch(() => null);
                    const res =
                        probe?.data?.isAuthorized === true
                            ? await axiosInstance
                                .get(`/AssetItem/unassigned/controller/${employee.employeeId}`, {
                                    skipToast: true,
                                })
                                .catch(() => null)
                            : null;

                    if (res && res.status === 200) {
                        const controllerStatus = res.data.controllerStatus || 'Active';
                        const isActiveController = String(controllerStatus).toLowerCase() === 'active';
                        const unassignedItems = res.data.items || [];
                        setIsAssetController(isActiveController);
                        // Keep queues visible for previous controller/admin until target user finishes approval.
                        setUnassignedAssets((prev) => {
                            if (unassignedItems.length > 0) return unassignedItems;
                            return (prev || []).some(hasOpenTargetApproval) ? prev : [];
                        });
                        setRespStatus(controllerStatus);

                        // Also fetch On Leave assets for Asset Controllers
                        try {
                            const onLeaveRes = await axiosInstance.get(`/AssetItem/on-leave/controller/${employee.employeeId}`, {
                                skipToast: true
                            }).catch(() => null);

                            if (onLeaveRes && onLeaveRes.status === 200) {
                                const onLeaveItems = filterOnLeaveFlagActiveAssets(onLeaveRes.data.items || []);
                                setOnLeaveAssets((prev) => {
                                    if (onLeaveItems.length > 0) return onLeaveItems;
                                    return (prev || []).some(hasOpenTargetApproval) ? prev : [];
                                });
                            } else {
                                setOnLeaveAssets((prev) => ((prev || []).some(hasOpenTargetApproval) ? prev : []));
                            }
                        } catch {
                            setOnLeaveAssets((prev) => ((prev || []).some(hasOpenTargetApproval) ? prev : []));
                        }
                        try {
                            if (isActiveController && (isLoggedInAdmin || loggedInEmployeeId === employee?._id)) {
                                axiosInstance
                                    .post('/AssetItem/on-service/run-overdue-check', {}, { skipToast: true })
                                    .catch(() => { /* non-fatal */ });
                            }
                            const onServiceRes = await axiosInstance.get(`/AssetItem/on-service/controller/${employee.employeeId}`, {
                                skipToast: true
                            }).catch(() => null);
                            if (onServiceRes && onServiceRes.status === 200) {
                                setOnServiceAssets(filterOnServiceFlagActiveAssets(onServiceRes.data.items || []));
                            } else {
                                setOnServiceAssets([]);
                            }
                        } catch {
                            setOnServiceAssets([]);
                        }
                    } else {
                        // 403 or other error - user is not an asset controller (expected)
                        setIsAssetController(false);
                        setUnassignedAssets((prev) => ((prev || []).some(hasOpenTargetApproval) ? prev : []));
                        setOnLeaveAssets((prev) => ((prev || []).some(hasOpenTargetApproval) ? prev : []));
                        setOnServiceAssets([]);
                        setRespStatus('Active');
                    }
                } catch {
                    // Silently ignore - this is expected for non-controllers
                    setIsAssetController(false);
                    setUnassignedAssets((prev) => ((prev || []).some(hasOpenTargetApproval) ? prev : []));
                    setOnLeaveAssets((prev) => ((prev || []).some(hasOpenTargetApproval) ? prev : []));
                    setOnServiceAssets([]);
                    setRespStatus('Active');
                }
            })();

            // Fetch companies list for dynamic tabs
            axiosInstance.get('/Company')
                .then(res => {
                    const companiesList = res.data.companies || [];
                    setCompanies(companiesList);
                })
                .catch(err => {
                    console.error('Error fetching companies:', err);
                });

            // Check HR and fetch company assets ONLY for the profile being viewed.
            fetchHRCompanyAssetsForProfile(employee.employeeId);
            // Fetch all payments for this employee to show statuses in tables
            axiosInstance.get('/Payment', { params: { paidBy: employeeId } })
                .then(res => {
                    const pays = res.data.payments || (Array.isArray(res.data) ? res.data : []);
                    setAllEmployeePayments(pays);
                })
                .catch(err => console.error('Error fetching employee payments:', err));
        }
    }, [employee, currentUser, hasOpenTargetApproval]);

    useEffect(() => {
        if (!onAssetControllerSummaryChange) return;
        const unassignedTotalValue = (unassignedAssets || []).reduce(
            (sum, asset) => sum + (Number(asset?.assetValue) || 0),
            0,
        );
        onAssetControllerSummaryChange({
            isAssetController,
            unassignedTotalValue: isAssetController ? unassignedTotalValue : 0,
        });
    }, [isAssetController, unassignedAssets, onAssetControllerSummaryChange]);

    // When HR approves/rejects a company asset in the asset details page,
    // returning back to this HR profile page may keep component state stale.
    // Refetch when the browser tab becomes visible again.
    useEffect(() => {
        if (!canAccessCompanyAssets) return;
        if (selectedSalaryAction !== 'Tools Asset' || assetSubTab !== 'Company Assets') return;
        if (!employee?.employeeId) return;

        // Refetch on client-side navigation changes (e.g., returning from Asset details).
        fetchHRCompanyAssetsForProfile(employee.employeeId);

        // Also refetch when tab becomes visible again.
        const onVisibilityChange = () => {
            if (document.visibilityState !== 'visible') return;
            fetchHRCompanyAssetsForProfile(employee.employeeId);
        };

        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pathname, canAccessCompanyAssets, selectedSalaryAction, assetSubTab, employee?.employeeId]);

    useEffect(() => {
        setSelectedFinesForPayment([]);
        setFineFilterStartMonth('');
        setFineFilterEndMonth('');
    }, [employeeId]);

    useEffect(() => {
        setSelectedFinesForPayment((prev) =>
            prev.filter((id) => payableFines.some((f) => String(f.fineId || f._id) === id))
        );
    }, [fineFilterStartMonth, fineFilterEndMonth, payableFines]);

    useEffect(() => {
        if (selectedSalaryAction !== 'Fine' || !employeeId) return undefined;

        const refetchPayments = () => {
            axiosInstance
                .get('/Payment', { params: { paidBy: employeeId } })
                .then((res) => {
                    const pays = res.data.payments || (Array.isArray(res.data) ? res.data : []);
                    setAllEmployeePayments(pays);
                })
                .catch((err) => console.error('Error refreshing employee payments:', err));
        };

        refetchPayments();

        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') refetchPayments();
        };

        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, [selectedSalaryAction, employeeId, pathname]);

    // Removal of auto-selection to allow "All" options to persist

    const fetchEmployees = async () => {
        try {
            const response = await axiosInstance.get('/Employee', { params: { limit: 1000 } });
            const empList = response.data.employees || response.data || [];
            setEmployees(Array.isArray(empList) ? empList : []);
        } catch (error) {
            console.error('Failed to fetch employees:', error);
            toast({ variant: "destructive", title: "Error", description: "Failed to load employees" });
        }
    };


    const handleReportDamage = (asset) => {
        setSelectedDamageAsset(asset);
        setShowDamageModal(true);
    };

    const handleReturnAsset = (asset) => {
        if (!asset) return;
        setSelectedReturnAsset(asset);
        setAssignmentData({
            reassignTo: '',
            assignmentType: 'Permanent',
            assignedDays: ''
        });
        setShowReturnModal(true);
    };

    const refreshOnLeaveParkingList = async () => {
        if (fetchEmployee) fetchEmployee();
        const onLeaveRes = await axiosInstance
            .get(`/AssetItem/on-leave/controller/${employee.employeeId}`, { skipToast: true })
            .catch(() => null);
        if (onLeaveRes?.status === 200) {
            setOnLeaveAssets(filterOnLeaveFlagActiveAssets(onLeaveRes.data.items || []));
        }
    };

    const confirmParkingExtend = async ({ assetIds, extensionDays: days, extensionReason: reason }) => {
        const ids = (assetIds || []).map(String).filter(Boolean);
        if (!ids.length) return;
        setParkingExtendBusy(true);
        try {
            if (ids.length === 1) {
                await axiosInstance.put(`/AssetItem/${ids[0]}/on-leave-action`, {
                    action: 'Extend',
                    extensionDays: days,
                    extensionReason: reason,
                });
            } else {
                await axiosInstance.put('/AssetItem/bulk/on-leave-action', {
                    assetIds: ids,
                    action: 'Extend',
                    extensionDays: days,
                    extensionReason: reason,
                });
            }
            toast({
                title: 'Success',
                description: `Parking extended by ${days} day(s) for ${ids.length} asset(s). The assigned employee was emailed.`,
            });
            setParkingExtendModal({ isOpen: false, assets: [] });
            setSelectedOnLeaveAssets([]);
            setSelectedYourAssets([]);
            await refreshOnLeaveParkingList();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not extend parking',
                description: error.response?.data?.message || 'Extend failed.',
            });
        } finally {
            setParkingExtendBusy(false);
        }
    };

    const refreshYourAssetsOnDutyStatus = useCallback(async () => {
        const ownerId = employee?._id;
        if (!ownerId) {
            setYourAssetsOnDutyPendingId(null);
            setYourAssetsOnDutyCanApprove(false);
            return;
        }
        try {
            const res = await axiosInstance.get(
                `/AssetItem/owner-on-duty/status/${ownerId}`,
                { skipToast: true },
            );
            setYourAssetsOnDutyPendingId(res.data?.pendingAcRequestId || null);
            setYourAssetsOnDutyCanApprove(res.data?.canApproveAsAc === true);
        } catch {
            setYourAssetsOnDutyPendingId(null);
            setYourAssetsOnDutyCanApprove(false);
        }
    }, [employee?._id]);

    useEffect(() => {
        void refreshYourAssetsOnDutyStatus();
    }, [refreshYourAssetsOnDutyStatus, employee?.assets]);

    const requestYourAssetsOnDuty = async () => {
        const ids = selectedOnLeaveYourAssetIds.map((id) => String(id));
        if (!ids.length) {
            toast({
                variant: 'destructive',
                title: 'No on-leave assets selected',
                description: 'Select an asset that is on leave, then click On Duty.',
            });
            return;
        }
        setYourAssetsOnDutyBusy(true);
        try {
            const roleMeta = getCachedAssetFlowchartRoleMeta();
            const canApplyDirect =
                isLoggedInAdmin ||
                yourAssetsOnDutyCanApprove ||
                viewerIsAssetController ||
                roleMeta?.isAssetController === true ||
                roleMeta?.isAdmin === true;
            if (canApplyDirect) {
                const res = await axiosInstance.post('/AssetItem/owner-on-duty/apply-direct', {
                    triggerAssetId: ids[0],
                    assetIds: ids,
                });
                toast({
                    title: 'On Duty',
                    description: res.data?.message || 'Asset is now On Duty.',
                });
                setYourAssetsOnDutyPendingId(null);
                setSelectedYourAssets([]);
                await refreshYourAssetsOnDutyStatus();
                if (fetchEmployee) fetchEmployee();
                await refreshOnLeaveParkingList();
                return;
            }
            const res = await axiosInstance.post('/AssetItem/owner-on-duty/request-from-owner', {
                triggerAssetId: ids[0],
                assetIds: ids,
            });
            toast({
                title: res.data?.alreadyPending ? 'Already pending' : 'On Duty requested',
                description:
                    res.data?.message ||
                    'Request sent to the Asset Controller. Assets return to this user after they accept.',
            });
            setYourAssetsOnDutyPendingId(res.data?.dashboardActionId || yourAssetsOnDutyPendingId);
            await refreshYourAssetsOnDutyStatus();
            if (fetchEmployee) fetchEmployee();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Request failed',
                description: error.response?.data?.message || 'Could not send On Duty request.',
            });
        } finally {
            setYourAssetsOnDutyBusy(false);
        }
    };

    const acceptYourAssetsOnDuty = async () => {
        if (!yourAssetsOnDutyPendingId) return;
        setYourAssetsOnDutyBusy(true);
        try {
            const res = await axiosInstance.put('/AssetItem/owner-on-duty/respond-ac-request', {
                dashboardActionId: yourAssetsOnDutyPendingId,
                approve: true,
            });
            toast({
                title: 'On Duty approved',
                description: res.data?.message || 'Assets returned to this user from leave.',
            });
            setYourAssetsOnDutyPendingId(null);
            setSelectedYourAssets([]);
            await refreshYourAssetsOnDutyStatus();
            if (fetchEmployee) fetchEmployee();
            await refreshOnLeaveParkingList();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Approve failed',
                description: error.response?.data?.message || 'Could not approve On Duty.',
            });
        } finally {
            setYourAssetsOnDutyBusy(false);
        }
    };

    const executeParkingOnDutyAction = async (assetIds, { clearSelection = false } = {}) => {
        const ids = (assetIds || []).map((id) => String(id)).filter(Boolean);
        if (!ids.length) {
            toast({
                variant: 'destructive',
                title: 'No assets selected',
                description: 'Select at least one on-leave asset.',
            });
            return;
        }
        const processingKey = ids.length > 1 ? 'bulk-on-duty' : ids[0];
        setProcessingOnLeaveAction(processingKey);
        try {
            const res = await axiosInstance.put('/AssetItem/bulk/on-duty-from-leave', { assetIds: ids });
            const data = res.data || {};
            toast({
                title: 'On Duty processed',
                description:
                    data.message ||
                    (ids.length > 1
                        ? `${ids.length} asset(s) processed for On Duty.`
                        : 'Asset processed for On Duty.'),
            });
            if (clearSelection) setSelectedOnLeaveAssets([]);
            await refreshOnLeaveParkingList();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: error.response?.data?.message || 'Failed to process On Duty.',
            });
        } finally {
            setProcessingOnLeaveAction(null);
        }
    };

    const parkingAssetNeedsOwnerOnDutyApproval = (asset) => {
        if (!asset?.assignedTo) return false;
        return String(asset.assignedToType || 'Employee') !== 'Company';
    };

    const submitReturnAsset = async () => {
        if (!selectedReturnAsset) return;

        const returnMongoId = selectedReturnAsset._id || selectedReturnAsset.id;
        if (!returnMongoId) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: 'Invalid asset reference. Open the asset from the list and try again.'
            });
            return;
        }

        setIsReturning(true);
        try {
            const payload = {};
            if (assignmentData.reassignTo) {
                payload.reassignTo = assignmentData.reassignTo;
                payload.assignmentType = assignmentData.assignmentType;
                if (assignmentData.assignmentType === 'Temporary') {
                    payload.assignedDays = assignmentData.assignedDays;
                }
            }

            await axiosInstance.put(`/AssetItem/${returnMongoId}/return`, payload);
            toast({
                title: "Success",
                description: "Asset returned/reassigned successfully."
            });
            if (fetchEmployee) fetchEmployee();
            setShowReturnModal(false);
            setSelectedReturnAsset(null);
        } catch (error) {
            console.error("Error returning asset:", error);
            toast({
                variant: "destructive",
                title: "Error",
                description: error.response?.data?.message || "Failed to return asset."
            });
        } finally {
            setIsReturning(false);
        }
    };

    // Helper function for consistent Title Case
    const toTitleCase = (str) => {
        if (!str) return '';
        return str.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    };

    const handleDownloadCertificate = async () => {
        if (!isAdmin() && !accSalaryReward.download) {
            toast({
                variant: 'destructive',
                title: 'Permission denied',
                description: 'You do not have permission to download this certificate.',
            });
            return;
        }
        if (!certificateRef.current) return;

        try {
            // Collect all stylesheets for html2canvas to ensure fonts/styles are captured
            const styleSheets = Array.from(document.styleSheets);
            let safeCss = '';

            styleSheets.forEach(sheet => {
                try {
                    const rules = sheet.cssRules || [];
                    for (let rule of rules) {
                        let cssText = rule.cssText;
                        // Replace unsupported lab() or oklch() colors
                        cssText = cssText.replace(/lab\([^)]+\)/gi, '#000');
                        cssText = cssText.replace(/oklch\([^)]+\)/gi, '#000000ff');
                        safeCss += cssText + '\n';
                    }
                } catch (e) {
                    // Ignore cross-origin stylesheets
                }
            });

            const canvas = await html2canvas(certificateRef.current, {
                scale: 2, // Higher quality
                logging: false,
                useCORS: true,
                backgroundColor: '#ffffff',
                scrollY: -window.scrollY, // Fix for scrolling issues
                onclone: (clonedDoc) => {
                    // Inject sanitized CSS
                    const styleTag = clonedDoc.createElement('style');
                    styleTag.innerHTML = safeCss;
                    clonedDoc.head.appendChild(styleTag);
                }
            });

            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPDF('l', 'mm', 'a4'); // Landscape, A4
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = pdf.internal.pageSize.getHeight();

            pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
            pdf.save(`${selectedCertificate?.title || 'Certificate'}.pdf`);

            toast({
                title: "Success",
                description: "Certificate downloaded successfully"
            });
        } catch (error) {
            console.error('Error generating PDF:', error);
            toast({
                variant: "destructive",
                title: "Error",
                description: "Failed to download certificate"
            });
        }
    };

    // Helper to get Signer 1 Name with fallback to Primary Reportee
    const getSigner1Name = () => {
        if (selectedCertificate?.certSigner1Name && selectedCertificate.certSigner1Name !== 'Nivil Ali') {
            return selectedCertificate.certSigner1Name;
        }
        if (employee?.primaryReportee) {
            const rep = employee.primaryReportee;
            // Handle if populated object
            if (typeof rep === 'object' && rep.firstName) {
                return toTitleCase(`${rep.firstName} ${rep.lastName || ''}`);
            }
        }
        return 'Nivil Ali';
    };

    const getSigner1Title = () => {
        const PLACEHOLDER = 'Managing Director';
        const saved = selectedCertificate?.certSigner1Title;
        const rep = employee?.primaryReportee;
        if (typeof rep === 'object' && (rep.designation || rep.role)) {
            return rep.designation || rep.role;
        }
        if (saved && saved !== PLACEHOLDER) {
            return saved;
        }
        return PLACEHOLDER;
    };

    // Prepare salary history data
    let salaryHistoryData = employee?.salaryHistory || [];

    // Deduplicate salary history by month — prefer active entry, then latest fromDate
    if (Array.isArray(salaryHistoryData) && salaryHistoryData.length > 0) {
        const monthKey = (entry) => monthKeyFromDate(entry?.fromDate ?? entry?.month);

        const pickPreferredEntry = (current, candidate) => {
            if (!current) return candidate;
            const currentActive = !current.toDate;
            const candidateActive = !candidate.toDate;
            if (candidateActive && !currentActive) return candidate;
            if (currentActive && !candidateActive) return current;

            const currentFrom = current.fromDate ? new Date(current.fromDate).getTime() : 0;
            const candidateFrom = candidate.fromDate ? new Date(candidate.fromDate).getTime() : 0;
            return candidateFrom >= currentFrom ? candidate : current;
        };

        const bestByMonth = new Map();
        salaryHistoryData.forEach((entry) => {
            const key = monthKey(entry);
            if (!key) return;
            bestByMonth.set(key, pickPreferredEntry(bestByMonth.get(key), entry));
        });

        const seenMonths = new Set();
        salaryHistoryData = salaryHistoryData.filter((entry) => {
            const key = monthKey(entry);
            if (!key) return true;
            const preferred = bestByMonth.get(key);
            if (entry !== preferred) return false;
            if (seenMonths.has(key)) return false;
            seenMonths.add(key);
            return true;
        });

        salaryHistoryData = sortSalaryHistoryDesc(salaryHistoryData);
    }

    // Logic for injecting initial salary if missing has been removed to prevent duplicates.
    // The backend now guarantees creation of initial salary history.


    // Display salary history in insertion order (latest first, no sorting)

    // Helper to generate month sequence for fine duration boxes
    const getMonthSequence = (startMonth, duration, fineDate) => {
        const months = [
            'January', 'February', 'March', 'April', 'May', 'June',
            'July', 'August', 'September', 'October', 'November', 'December'
        ];

        let startIndex = -1;

        // 1. Determine Start Index
        if (startMonth) {
            // Check if YYYY-MM format (e.g., "2026-07")
            if (startMonth.match(/^\d{4}-\d{2}$/)) {
                startIndex = parseInt(startMonth.split('-')[1], 10) - 1; // 0-indexed
            } else {
                // Assume Month Name (e.g., "March")
                startIndex = months.findIndex(m => m.toLowerCase() === startMonth.toLowerCase());
            }
        }

        // 2. LOGIC: If explicit start set -> Use Duration. Else -> Next Month (1 box).
        if (startIndex !== -1) {
            // Valid explicit schedule found
            const count = duration && duration > 0 ? duration : 1;
            const sequence = [];
            for (let i = 0; i < count; i++) {
                const monthIndex = (startIndex + i) % 12;
                sequence.push(months[monthIndex]);
            }
            return sequence;
        }

        // Default Fallback: Next Month relative to fine date
        const date = fineDate ? new Date(fineDate) : new Date();
        const calculatedStartIndex = (date.getMonth() + 1) % 12;

        const count = duration && duration > 0 ? duration : 1;
        const sequence = [];
        for (let i = 0; i < count; i++) {
            const monthIndex = (calculatedStartIndex + i) % 12;
            sequence.push(months[monthIndex]);
        }
        return sequence;
    };

    const sortedHistory = selectedSalaryAction === 'Salary History'
        ? [...salaryHistoryData]
        : [];
    const totalItems = sortedHistory.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / salaryHistoryItemsPerPage));
    const startIndex = (salaryHistoryPage - 1) * salaryHistoryItemsPerPage;
    const endIndex = startIndex + salaryHistoryItemsPerPage;
    const currentPageData = sortedHistory.slice(startIndex, endIndex);

    // Generate page numbers
    const getPageNumbers = () => {
        const pages = [];
        for (let i = 1; i <= totalPages; i++) {
            pages.push(i);
        }
        if (pages.length === 0) {
            pages.push(1);
        }
        return pages;
    };

    const pageNumbers = getPageNumbers();

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <SalaryDetailsCard
                    id="salary"
                    employee={employee}
                    viewerCanSeePendingActivationQueue={viewerCanSeePendingActivationQueue}
                    hasSalaryDetails={hasSalaryDetails}
                    salaryValuesVisible={salaryValuesVisible}
                    onToggleSalaryValues={toggleSalaryValues}
                    onEdit={onOpenSalaryModal}
                    onIncrement={onIncrementSalary}
                    onViewOfferLetter={async () => {
                        const { offerLetter, entryId } = getActiveSalaryOfferLetter(employee);
                        const offerLetterSource = offerLetter
                            ? entryId
                                ? { type: 'salaryOfferLetter', docId: entryId }
                                : { type: 'offerLetter' }
                            : null;

                        if (!offerLetter) {
                            toast({
                                variant: "default",
                                title: "No salary letter found",
                                description: "No salary letter is available for this salary record."
                            });
                            return;
                        }

                        const offerLetterModuleId =
                            offerLetterSource?.type === 'salaryOfferLetter'
                                ? 'hrm_employees_view_salary'
                                : 'hrm_employees_view_salary';
                        const offerDl = crudAccess(offerLetterModuleId).download;

                        // Check if it's a Cloudinary URL or base64 data
                        const isCloudinaryUrl = offerLetter.url || (offerLetter.data && (offerLetter.data.startsWith('http://') || offerLetter.data.startsWith('https://')));
                        const documentData = offerLetter.url || offerLetter.data;

                        // If document is directly available (Cloudinary URL or base64), open immediately
                        if (documentData) {
                            if (isCloudinaryUrl) {
                                // Cloudinary URL - use directly (much faster!)
                                onViewDocument({
                                    data: documentData,
                                    name: offerLetter.name || 'Salary Letter.pdf',
                                    mimeType: offerLetter.mimeType || 'application/pdf',
                                    moduleId: offerLetterModuleId,
                                    allowDownload: offerDl,
                                });
                            } else {
                                // Base64 data - clean and use
                                let cleanData = documentData;
                                if (cleanData.includes(',')) {
                                    cleanData = cleanData.split(',')[1];
                                }

                                onViewDocument({
                                    data: cleanData,
                                    name: offerLetter.name || 'Salary Letter.pdf',
                                    mimeType: offerLetter.mimeType || 'application/pdf',
                                    moduleId: offerLetterModuleId,
                                    allowDownload: offerDl,
                                });
                            }
                        } else if (offerLetterSource && employeeId) {
                            // Open modal with loading state immediately
                            onViewDocument({
                                data: null, // Signal loading
                                name: offerLetter.name || 'Salary Letter.pdf',
                                mimeType: offerLetter.mimeType || 'application/pdf',
                                loading: true,
                                moduleId: offerLetterModuleId,
                                allowDownload: offerDl,
                            });

                            // Fetch in background
                            try {
                                const axiosInstance = (await import('@/utils/axios')).default;
                                const response = await axiosInstance.get(`/Employee/${employeeId}/document`, {
                                    params: offerLetterSource.docId
                                        ? { type: offerLetterSource.type, docId: offerLetterSource.docId }
                                        : { type: offerLetterSource.type }
                                });

                                if (response.data && response.data.data) {
                                    const isCloudinaryUrl = response.data.isCloudinaryUrl ||
                                        (response.data.data && (response.data.data.startsWith('http://') || response.data.data.startsWith('https://')));

                                    if (isCloudinaryUrl) {
                                        // Cloudinary URL - use directly
                                        onViewDocument({
                                            data: response.data.data,
                                            name: response.data.name || offerLetter.name || 'Salary Letter.pdf',
                                            mimeType: response.data.mimeType || offerLetter.mimeType || 'application/pdf',
                                            moduleId: offerLetterModuleId,
                                            allowDownload: offerDl,
                                        });
                                    } else {
                                        // Base64 data - clean and use
                                        let cleanData = response.data.data;
                                        if (cleanData.includes(',')) {
                                            cleanData = cleanData.split(',')[1];
                                        }

                                        onViewDocument({
                                            data: cleanData,
                                            name: response.data.name || offerLetter.name || 'Salary Letter.pdf',
                                            mimeType: response.data.mimeType || offerLetter.mimeType || 'application/pdf',
                                            moduleId: offerLetterModuleId,
                                            allowDownload: offerDl,
                                        });
                                    }
                                } else {
                                    onViewDocument(null); // Close modal
                                    toast({
                                        variant: "destructive",
                                        title: "Failed to load salary letter",
                                        description: "Unable to load the salary letter. Please try again."
                                    });
                                }
                            } catch (err) {
                                console.error('Error fetching salary letter:', err);
                                onViewDocument(null); // Close modal
                                toast({
                                    variant: "destructive",
                                    title: "Error fetching salary letter",
                                    description: "Please try again."
                                });
                            }
                        } else {
                            toast({
                                title: "Salary letter data not available",
                                description: "The salary letter data is not available."
                            });
                        }
                    }}
                    onDelete={onDeleteSalaryCard}
                />

                {hasBankRows ? (
                    <BankAccountCard
                        id="bank-details"
                        employee={employee}
                        viewerCanSeePendingActivationQueue={viewerCanSeePendingActivationQueue}
                        hasBankDetailsSection={hasBankDetailsSection}
                        salaryValuesVisible={salaryValuesVisible}
                        onToggleSalaryValues={toggleSalaryValues}
                        onEdit={onOpenBankModal}
                        onRenew={() => onOpenBankModal('update')}
                        onDelete={onDeleteBankCard}
                        onViewDocument={async () => {
                            if (!employee.bankAttachment) {
                                toast({
                                    title: "No bank attachment found",
                                    description: "No bank attachment is available."
                                });
                                return;
                            }

                            // Check if it's a Cloudinary URL or base64 data
                            const isCloudinaryUrl = employee.bankAttachment.url ||
                                (employee.bankAttachment.data && (employee.bankAttachment.data.startsWith('http://') || employee.bankAttachment.data.startsWith('https://')));
                            const documentData = employee.bankAttachment.url || employee.bankAttachment.data;

                            // If document is directly available (Cloudinary URL or base64), open immediately
                            if (documentData) {
                                if (isCloudinaryUrl) {
                                    // Cloudinary URL - use directly (much faster!)
                                    onViewDocument({
                                        data: documentData,
                                        name: employee.bankAttachment.name || 'Bank Attachment.pdf',
                                        mimeType: employee.bankAttachment.mimeType || 'application/pdf',
                                        moduleId: 'hrm_employees_view_bank',
                                        allowDownload: accViewBank.download,
                                    });
                                } else {
                                    // Base64 data - clean and use
                                    let cleanData = documentData;
                                    if (cleanData.includes(',')) {
                                        cleanData = cleanData.split(',')[1];
                                    }

                                    onViewDocument({
                                        data: cleanData,
                                        name: employee.bankAttachment.name || 'Bank Attachment.pdf',
                                        mimeType: employee.bankAttachment.mimeType || 'application/pdf',
                                        moduleId: 'hrm_employees_view_bank',
                                        allowDownload: accViewBank.download,
                                    });
                                }
                            } else if (employeeId) {
                                // Open modal with loading state immediately
                                onViewDocument({
                                    data: null, // Signal loading
                                    name: employee.bankAttachment.name || 'Bank Attachment.pdf',
                                    mimeType: employee.bankAttachment.mimeType || 'application/pdf',
                                    loading: true,
                                    moduleId: 'hrm_employees_view_bank',
                                    allowDownload: accViewBank.download,
                                });

                                // Fetch in background
                                try {
                                    const axiosInstance = (await import('@/utils/axios')).default;
                                    const response = await axiosInstance.get(`/Employee/${employeeId}/document`, {
                                        params: { type: 'bankAttachment' }
                                    });

                                    if (response.data && response.data.data) {
                                        const isCloudinaryUrl = response.data.isCloudinaryUrl ||
                                            (response.data.data && (response.data.data.startsWith('http://') || response.data.data.startsWith('https://')));

                                        if (isCloudinaryUrl) {
                                            // Cloudinary URL - use directly
                                            onViewDocument({
                                                data: response.data.data,
                                                name: response.data.name || employee.bankAttachment.name || 'Bank Attachment.pdf',
                                                mimeType: response.data.mimeType || employee.bankAttachment.mimeType || 'application/pdf',
                                                moduleId: 'hrm_employees_view_bank',
                                                allowDownload: accViewBank.download,
                                            });
                                        } else {
                                            // Base64 data - clean and use
                                            let cleanData = response.data.data;
                                            if (cleanData.includes(',')) {
                                                cleanData = cleanData.split(',')[1];
                                            }

                                            onViewDocument({
                                                data: cleanData,
                                                name: response.data.name || employee.bankAttachment.name || 'Bank Attachment.pdf',
                                                mimeType: response.data.mimeType || employee.bankAttachment.mimeType || 'application/pdf',
                                                moduleId: 'hrm_employees_view_bank',
                                                allowDownload: accViewBank.download,
                                            });
                                        }
                                    } else {
                                        onViewDocument(null); // Close modal
                                        toast({
                                            variant: "destructive",
                                            title: "Failed to load bank attachment",
                                            description: "Unable to load the bank attachment. Please try again."
                                        });
                                    }
                                } catch (err) {
                                    console.error('Error fetching bank attachment:', err);
                                    onViewDocument(null); // Close modal
                                    toast({
                                        variant: "destructive",
                                        title: "Error fetching bank attachment",
                                        description: "Please try again."
                                    });
                                }
                            }
                        }}
                    />
                ) : (
                    accViewBank.create && (
                        <div id="bank-details">
                            <button
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onOpenBankModal();
                                }}
                                style={{ width: '190px' }}
                                className="px-4 py-2.5 bg-teal-500 hover:bg-teal-600 text-white rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
                            >
                                Add Bank Details
                                <span className="text-sm leading-none font-bold">+</span>
                            </button>
                        </div>
                    )
                )}
            </div>

            {/* Action Buttons - Tab Style */}
            <div className="flex flex-wrap gap-3 mt-6">
                {SALARY_ACTION_ORDER.map((action) => {
                    if (!canSeeSalaryActionButton(action)) {
                        return null;
                    }
                    return (
                        <button
                            key={action}
                            onClick={() => {
                                selectSalaryAction(action);
                                setSalaryHistoryPage(1);
                            }}
                            className={`px-6 py-2 rounded-lg text-sm font-semibold transition-colors border-2 ${selectedSalaryAction === action
                                ? 'bg-blue-500 text-white border-blue-500 hover:bg-blue-600'
                                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:border-gray-400'
                                }`}
                        >
                            {action}
                        </button>
                    );
                })}
            </div>

            {/* Salary Action Card */}
            <div className="mt-6 bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-4">
                        <h3 className="text-xl font-semibold text-gray-800">{selectedSalaryAction}</h3>
                        {(selectedSalaryAction === 'Salary History' || selectedSalaryAction === 'Payroll History') && (
                            <SalaryPrivacyEye visible={salaryValuesVisible} onToggle={toggleSalaryValues} />
                        )}
                        {selectedSalaryAction === 'Fine' && (
                            <div className="flex flex-wrap items-end gap-3">
                                <div className="space-y-1">
                                    <label className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider text-slate-500">Start Month</label>
                                    <MonthYearPicker
                                        value={fineFilterStartMonth ? `${fineFilterStartMonth}-01` : undefined}
                                        onChange={(d) => d && setFineFilterStartMonth(d.slice(0, 7))}
                                        placeholder="From month"
                                        className="w-44 h-9 text-sm"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider text-slate-500">End Month</label>
                                    <MonthYearPicker
                                        value={fineFilterEndMonth ? `${fineFilterEndMonth}-01` : undefined}
                                        onChange={(d) => d && setFineFilterEndMonth(d.slice(0, 7))}
                                        placeholder="To month"
                                        className="w-44 h-9 text-sm"
                                    />
                                </div>
                                {isFineMonthFilterActive && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setFineFilterStartMonth('');
                                            setFineFilterEndMonth('');
                                        }}
                                        className="px-3 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg border border-slate-200"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>
                        )}
                        {selectedSalaryAction === 'Tools Asset' && (
                            <div className="flex bg-gray-100 p-1 rounded-lg">
                                {/* Everyone sees: Your Assets + Previous Assets */}
                                <button
                                    onClick={() => {
                                        setAssetSubTab('Your Assets');
                                        setSelectedCompanyTab(null);
                                    }}
                                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${assetSubTab === 'Your Assets' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                >
                                    Your Assets
                                </button>
                                <button
                                    onClick={() => {
                                        setAssetSubTab('Previous Assets');
                                        setSelectedCompanyTab(null);
                                    }}
                                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${assetSubTab === 'Previous Assets' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                >
                                    Previous Assets
                                </button>

                                {/* Asset Controllers also see: Unassigned Assets + Parking */}
                                {canManageParkingTab && (
                                    <>
                                        <button
                                            onClick={() => {
                                                setAssetSubTab('Unassigned Assets');
                                                setSelectedCompanyTab(null);
                                            }}
                                            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${assetSubTab === 'Unassigned Assets' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                        >
                                            Unassigned Assets
                                        </button>
                                        <button
                                            onClick={() => {
                                                setAssetSubTab('On Leave');
                                                setSelectedCompanyTab(null);
                                            }}
                                            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${assetSubTab === 'On Leave' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                        >
                                            Parking
                                        </button>
                                        <button
                                            onClick={() => {
                                                setAssetSubTab('On Service');
                                                setSelectedCompanyTab(null);
                                            }}
                                            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${assetSubTab === 'On Service' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                        >
                                            On Service
                                        </button>
                                    </>
                                )}
                                {/* Dynamic Employee Sub-tabs for Parking (On Leave) */}
                                {canManageParkingTab && assetSubTab === 'On Leave' && (
                                    <div className="flex items-center gap-2 ml-4 border-l border-gray-200 pl-4">
                                        {(() => {
                                            const employeeMap = new Map();
                                            filteredOnLeaveAssets.forEach(asset => {
                                                if (asset.assignedTo) {
                                                    const emp = asset.assignedTo;
                                                    const empId = emp._id || emp.id || emp.employeeId || emp;
                                                    if (empId && !employeeMap.has(empId)) {
                                                        employeeMap.set(empId, {
                                                            id: empId,
                                                            name: emp.firstName ? `${emp.firstName} ${emp.lastName}` : (emp.name || 'Unknown Employee'),
                                                            employeeId: emp.employeeId || '—'
                                                        });
                                                    }
                                                }
                                            });

                                            const employeeList = Array.from(employeeMap.values());
                                            if (employeeList.length === 0) return null;

                                            return (
                                                <>
                                                    <button
                                                        onClick={() => setSelectedParkingEmployee(null)}
                                                        className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${!selectedParkingEmployee
                                                            ? 'bg-blue-100 text-blue-700 border border-blue-300 shadow-sm'
                                                            : 'bg-gray-50 text-gray-600 hover:bg-gray-100 border border-gray-200'
                                                            }`}
                                                    >
                                                        All Employees
                                                    </button>
                                                    {employeeList.map(emp => {
                                                        const isSelected = selectedParkingEmployee === emp.id;
                                                        return (
                                                            <button
                                                                key={emp.id}
                                                                onClick={() => setSelectedParkingEmployee(emp.id)}
                                                                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${isSelected
                                                                    ? 'bg-blue-100 text-blue-700 border border-blue-300 shadow-sm'
                                                                    : 'bg-gray-50 text-gray-600 hover:bg-gray-100 border border-gray-200'
                                                                    }`}
                                                                title={emp.name}
                                                            >
                                                                {emp.name}
                                                            </button>
                                                        );
                                                    })}
                                                </>
                                            );
                                        })()}
                                    </div>
                                )}
                                {/* HR users: if not AC, they already get Your Assets above; all HR/Admins also get Company Assets condition below */}
                                {canAccessCompanyAssets && (
                                    <>
                                        <button
                                            onClick={() => {
                                                setAssetSubTab('Company Assets');
                                                if (!selectedCompanyTab && companies.length > 0) {
                                                    setSelectedCompanyTab(companies[0]._id || companies[0].id);
                                                } else if (!selectedCompanyTab && companyAssets.length > 0) {
                                                    const firstAssetWithCompany = companyAssets.find(a => a.assignedCompany);
                                                    if (firstAssetWithCompany?.assignedCompany) {
                                                        const company = firstAssetWithCompany.assignedCompany;
                                                        setSelectedCompanyTab(company._id || company.id || company);
                                                    }
                                                }
                                            }}
                                            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${assetSubTab === 'Company Assets' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                        >
                                            Company Assets
                                        </button>
                                    </>
                                )}
                                {/* Dynamic Company Sub-tabs - shown when Company Assets is selected */}
                                {canAccessCompanyAssets && assetSubTab === 'Company Assets' && (
                                    <div className="flex items-center gap-2 ml-4 border-l border-gray-200 pl-4">
                                        {(() => {
                                            // Get unique companies from assets
                                            const uniqueCompanies = [];
                                            const companyMap = new Map();

                                            companyAssets.forEach(asset => {
                                                if (asset.assignedCompany) {
                                                    const company = asset.assignedCompany;
                                                    const companyId = company._id || company.id || company;
                                                    if (companyId && !companyMap.has(companyId)) {
                                                        companyMap.set(companyId, {
                                                            id: companyId,
                                                            name: company.name || 'Unknown Company',
                                                            nickName: company.nickName || company.shortName || null
                                                        });
                                                    }
                                                }
                                            });

                                            // Also add companies from the companies list
                                            companies.forEach(company => {
                                                const companyId = company._id || company.id;
                                                if (companyId && !companyMap.has(companyId)) {
                                                    companyMap.set(companyId, {
                                                        id: companyId,
                                                        name: company.name || 'Unknown Company',
                                                        nickName: company.nickName || company.shortName || null
                                                    });
                                                }
                                            });

                                            const companyList = Array.from(companyMap.values());

                                            if (companyList.length === 0) return null;

                                            // Auto-select first company if none selected
                                            if (!selectedCompanyTab && companyList.length > 0) {
                                                setTimeout(() => setSelectedCompanyTab(companyList[0].id), 0);
                                            }

                                            return companyList.map(company => {
                                                const displayName = company.nickName || company.name;
                                                const isSelected = selectedCompanyTab === company.id;

                                                return (
                                                    <button
                                                        key={company.id}
                                                        onClick={() => setSelectedCompanyTab(company.id)}
                                                        className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${isSelected
                                                            ? 'bg-blue-100 text-blue-700 border border-blue-300 shadow-sm'
                                                            : 'bg-gray-50 text-gray-600 hover:bg-gray-100 border border-gray-200'
                                                            }`}
                                                        title={company.name !== displayName ? company.name : ''}
                                                    >
                                                        {displayName}
                                                    </button>
                                                );
                                            });
                                        })()}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-4">
                        {selectedSalaryAction === 'Tools Asset' && (
                            <button
                                type="button"
                                onClick={handleDownloadAssetList}
                                disabled={downloadingAssetList || assetsForActiveTabDownload.length === 0}
                                className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                <Download size={14} />
                                {downloadingAssetList ? 'Generating…' : 'Download Asset List'}
                            </button>
                        )}
                        {selectedSalaryAction === 'Tools Asset' && isAssetController && assetSubTab === 'On Leave' && selectedOnLeaveAssets.length > 0 && (
                            <div className="flex items-center gap-2 animate-in fade-in slide-in-from-right-2 duration-300">
                                <div className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 border border-blue-100 rounded-lg text-blue-600 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider shadow-sm">
                                    {selectedOnLeaveAssets.length} Selected
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (selectedOnLeaveAssets.length === 1) {
                                            const singleId = selectedOnLeaveAssets[0];
                                            const singleAsset = filteredOnLeaveAssets.find(
                                                (a) => String(a._id || a.id) === String(singleId)
                                            );
                                            if (!singleAsset) return;
                                            setExtensionReason('');
                                            setOnLeaveActionDialog({
                                                isOpen: true,
                                                asset: singleAsset,
                                                action: 'Return',
                                            });
                                            return;
                                        }
                                        setOnLeaveActionDialog({
                                            isOpen: true,
                                            asset: {
                                                _id: 'bulk',
                                                assetId: `${selectedOnLeaveAssets.length} Assets`,
                                            },
                                            action: 'ReturnBulk',
                                        });
                                    }}
                                    className="px-4 py-2 bg-blue-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-blue-700 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                >
                                    <Undo2 size={14} />
                                    {selectedOnLeaveAssets.length === 1 ? 'RETURN' : 'BULK RETURN'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setOnLeaveActionDialog({
                                            isOpen: true,
                                            asset: {
                                                _id: 'bulk',
                                                assetId: `${selectedOnLeaveAssets.length} Assets`,
                                            },
                                            action: 'OnDutyBulk',
                                        })
                                    }
                                    className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-emerald-700 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                >
                                    <CheckCircle2 size={14} />
                                    ON DUTY
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!isAssetController) return;
                                        const selected = filteredOnLeaveAssets.filter((asset) =>
                                            selectedOnLeaveAssets.some((id) => String(id) === String(asset._id || asset.id)),
                                        );
                                        if (!selected.length) return;
                                        setParkingExtendModal({ isOpen: true, assets: selected });
                                    }}
                                    className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                >
                                    <Clock size={14} />
                                    EXTEND
                                </button>
                            </div>
                        )}
                        {selectedSalaryAction === 'Tools Asset' && canManageParkingTab && assetSubTab === 'On Service' && selectedOnServiceAssets.length > 0 && (
                            <div className="flex items-center gap-2 animate-in fade-in slide-in-from-right-2 duration-300">
                                <div className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 border border-blue-100 rounded-lg text-blue-600 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider shadow-sm">
                                    {selectedOnServiceAssets.length} Selected
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setExtensionDays(1);
                                        setExtensionReason('');
                                        setOnLeaveActionDialog({
                                            isOpen: true,
                                            asset: { _id: 'bulk-service', assetId: `${selectedOnServiceAssets.length} Assets` },
                                            action: 'OnServiceExtendBulk'
                                        });
                                    }}
                                    className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                >
                                    <Clock size={14} />
                                    BULK EXTEND
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setOnLeaveActionDialog({
                                            isOpen: true,
                                            asset: { _id: 'bulk-service', assetId: `${selectedOnServiceAssets.length} Assets` },
                                            action: 'OnServiceReturnBulk'
                                        })
                                    }
                                    className="px-4 py-2 bg-blue-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-blue-700 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                >
                                    <Undo2 size={14} />
                                    BULK RETURN
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setOnLeaveActionDialog({
                                            isOpen: true,
                                            asset: { _id: 'bulk-service', assetId: `${selectedOnServiceAssets.length} Assets` },
                                            action: 'OnServiceLiveBulk'
                                        })
                                    }
                                    className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-emerald-700 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                >
                                    <CheckCircle2 size={14} />
                                    BULK LIVE
                                </button>
                            </div>
                        )}
                        {selectedSalaryAction === 'Tools Asset' &&
                            isAssetController &&
                            assetSubTab === 'Unassigned Assets' &&
                            assetControllerHasBulkAssignable &&
                            selectedUnassignedAssets.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setIsBulkAssignModalOpen(true)}
                                    className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-black hover:bg-blue-700 shadow-md flex items-center gap-2 active:scale-95 transition-all"
                                >
                                    <UserPlus size={16} />
                                    Assign Asset ({selectedUnassignedAssets.length})
                                </button>
                            )}
                        {selectedSalaryAction === 'Tools Asset' &&
                            assetSubTab === 'Your Assets' &&
                            selectedYourAssets.length > 0 && (
                                <div className="flex flex-wrap items-center gap-2 animate-in fade-in slide-in-from-right-2 duration-200">
                                    <div className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 border border-blue-100 rounded-lg text-blue-600 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider shadow-sm">
                                        {selectedYourAssets.length} Selected
                                    </div>
                                    {showYourAssetsAssignedReturnActions ? (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => setShowYourAssetsReturnChoice(true)}
                                                className="px-4 py-2 bg-amber-500 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-amber-600 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                            >
                                                <Undo2 size={14} />
                                                RETURN
                                            </button>
                                            <button
                                                type="button"
                                                onClick={openProfileTransferAsset}
                                                disabled={selectedYourAssetsBlockTransfer}
                                                title={
                                                    selectedYourAssetsBlockTransfer
                                                        ? ZERO_ASSET_VALUE_TRANSFER_MESSAGE
                                                        : undefined
                                                }
                                                className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                                            >
                                                <ArrowRightLeft size={14} />
                                                TRANSFER ASSET
                                            </button>
                                            {showYourAssetsOnDutyAction ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled={yourAssetsOnDutyBusy || (!!yourAssetsOnDutyPendingId && !yourAssetsOnDutyCanApprove)}
                                                        onClick={() => void requestYourAssetsOnDuty()}
                                                        className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-emerald-700 transition-all shadow-md flex items-center gap-2 active:scale-95 disabled:opacity-60"
                                                        title="Request Asset Controller to return this asset from leave"
                                                    >
                                                        <CheckCircle2 size={14} />
                                                        {yourAssetsOnDutyBusy
                                                            ? 'SENDING…'
                                                            : yourAssetsOnDutyCanApprove
                                                                ? 'ON DUTY'
                                                                : yourAssetsOnDutyPendingId
                                                                    ? 'ON DUTY (PENDING…)'
                                                                    : 'ON DUTY'}
                                                    </button>
                                                    {yourAssetsOnDutyCanApprove && yourAssetsOnDutyPendingId ? (
                                                        <button
                                                            type="button"
                                                            disabled={yourAssetsOnDutyBusy}
                                                            onClick={() => void acceptYourAssetsOnDuty()}
                                                            className="px-4 py-2 bg-sky-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-sky-700 transition-all shadow-md flex items-center gap-2 active:scale-95 disabled:opacity-60"
                                                        >
                                                            <CheckCircle2 size={14} />
                                                            ACCEPT ON DUTY
                                                        </button>
                                                    ) : null}
                                                </>
                                            ) : null}
                                            {canExtendParkingFromProfile && selectedOnLeaveYourAssetRows.length > 0 ? (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setParkingExtendModal({
                                                            isOpen: true,
                                                            assets: selectedOnLeaveYourAssetRows,
                                                        })
                                                    }
                                                    className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                                >
                                                    <Clock size={14} />
                                                    EXTEND
                                                </button>
                                            ) : null}
                                        </>
                                    ) : null}
                                    {showYourAssetsPendingRespondActions ? (
                                        <>
                                            <button
                                                type="button"
                                                disabled={processingPendingRespond}
                                                onClick={() =>
                                                    setPendingRespondConfirm({
                                                        isOpen: true,
                                                        action: 'Accept',
                                                        mode: 'selected',
                                                    })
                                                }
                                                className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-emerald-700 transition-all shadow-md flex items-center gap-2 active:scale-95 disabled:opacity-50"
                                            >
                                                <CheckCircle2 size={14} />
                                                ACCEPT ({selectedPendingYourAssets.length})
                                            </button>
                                            <button
                                                type="button"
                                                disabled={processingPendingRespond}
                                                onClick={() =>
                                                    setPendingRespondConfirm({
                                                        isOpen: true,
                                                        action: 'Reject',
                                                        mode: 'selected',
                                                    })
                                                }
                                                className="px-4 py-2 bg-rose-500 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-rose-600 transition-all shadow-md flex items-center gap-2 active:scale-95 disabled:opacity-50"
                                            >
                                                <XCircle size={14} />
                                                REJECT ({selectedPendingYourAssets.length})
                                            </button>
                                        </>
                                    ) : null}
                                    {!showYourAssetsAssignedReturnActions &&
                                        !showYourAssetsPendingRespondActions ? (
                                        <p className="text-[calc(10px*var(--erp-ui))] font-semibold text-slate-500">
                                            Select Assigned assets for Return, or Pending approvals for Accept/Reject.
                                        </p>
                                    ) : null}
                                </div>
                            )}
                        {selectedSalaryAction === 'Tools Asset' &&
                            assetSubTab === 'Company Assets' &&
                            canAccessCompanyAssets &&
                            selectedCompanyAssets.length > 0 && (
                                <div className="flex flex-wrap items-center gap-2 animate-in fade-in slide-in-from-right-2 duration-200">
                                    <div className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 border border-blue-100 rounded-lg text-blue-600 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider shadow-sm">
                                        {selectedCompanyAssets.length} Selected
                                    </div>
                                    <button
                                        type="button"
                                        onClick={openProfileReturnModal}
                                        className="px-4 py-2 bg-rose-500 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-rose-600 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                    >
                                        <Undo2 size={14} />
                                        BULK RETURN
                                    </button>
                                    <button
                                        type="button"
                                        onClick={openProfileCompanyTransferAsset}
                                        disabled={selectedCompanyAssetsBlockTransfer}
                                        title={
                                            selectedCompanyAssetsBlockTransfer
                                                ? ZERO_ASSET_VALUE_TRANSFER_MESSAGE
                                                : undefined
                                        }
                                        className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        <ArrowRightLeft size={14} />
                                        TRANSFER ASSET
                                    </button>
                                    <button
                                        type="button"
                                        onClick={openProfileLeaveModal}
                                        className="px-4 py-2 bg-amber-500 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-amber-600 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                    >
                                        <ArrowRightLeft size={14} />
                                        BULK TRANSFER
                                    </button>
                                    <button
                                        type="button"
                                        onClick={openProfileEosModal}
                                        className="px-4 py-2 bg-slate-700 text-white rounded-xl text-[calc(10px*var(--erp-ui))] font-black hover:bg-slate-800 transition-all shadow-md flex items-center gap-2 active:scale-95"
                                    >
                                        <PackageX size={14} />
                                        BULK END OF SERVICES
                                    </button>
                                </div>
                            )}
                        {selectedSalaryAction === 'Fine' &&
                            selectedPayableFines.length > 0 &&
                            isAccountsUser && (
                                <div className="flex flex-wrap items-center gap-2 animate-in fade-in slide-in-from-right-2 duration-200">
                                    {isFineMonthFilterActive && !fineMonthFilterInvalid && (
                                        <div className="flex items-center gap-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider shadow-sm">
                                            Period Total · AED {filteredFinesPeriodTotalBalance.toFixed(2)}
                                        </div>
                                    )}
                                    <div className="flex items-center gap-1 px-3 py-1.5 bg-emerald-50 border border-emerald-100 rounded-lg text-emerald-700 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider shadow-sm">
                                        {selectedPayableFines.length} Selected · AED {selectedFinesTotalBalance.toFixed(2)}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handlePaySelectedFines}
                                        className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-black hover:bg-emerald-700 shadow-md flex items-center gap-2 active:scale-95 transition-all"
                                    >
                                        <Wallet size={16} />
                                        Pay
                                    </button>
                                </div>
                            )}
                        {selectedSalaryAction === 'Salary History' && accSalaryHistory.view && (
                            <>
                                <div className="flex items-center gap-2">
                                    <span className="text-sm text-gray-600">Items per page</span>
                                    <select
                                        value={salaryHistoryItemsPerPage}
                                        onChange={(e) => {
                                            setSalaryHistoryItemsPerPage(Number(e.target.value));
                                            setSalaryHistoryPage(1);
                                        }}
                                        className="px-3 py-1 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        <option value={5}>5</option>
                                        <option value={10}>10</option>
                                        <option value={20}>20</option>
                                        <option value={50}>50</option>
                                    </select>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={() => setSalaryHistoryPage(prev => Math.max(1, prev - 1))}
                                        disabled={salaryHistoryPage === 1 || totalItems === 0}
                                        className={`px-3 py-1 rounded-lg text-sm bg-gray-200 text-blue-600 ${salaryHistoryPage === 1 || totalItems === 0 ? 'opacity-50 cursor-not-allowed' : 'hover:bg-gray-300'
                                            }`}
                                    >
                                        &lt;
                                    </button>
                                    {pageNumbers.map((pageNum) => (
                                        <button
                                            key={pageNum}
                                            onClick={() => setSalaryHistoryPage(pageNum)}
                                            disabled={totalItems === 0}
                                            className={`px-3 py-1 rounded-lg text-sm bg-white border border-gray-300 text-gray-700 ${totalItems === 0 ? 'opacity-50 cursor-not-allowed' : 'hover:bg-gray-50'}`}
                                        >
                                            {pageNum}
                                        </button>
                                    ))}
                                    <button
                                        onClick={() => setSalaryHistoryPage(prev => Math.min(totalPages, prev + 1))}
                                        disabled={salaryHistoryPage === totalPages || totalItems === 0 || totalItems <= salaryHistoryItemsPerPage}
                                        className={`px-3 py-1 rounded-lg text-sm bg-gray-200 text-blue-600 ${salaryHistoryPage === totalPages || totalItems === 0 || totalItems <= salaryHistoryItemsPerPage
                                            ? 'opacity-50 cursor-not-allowed'
                                            : 'hover:bg-gray-300'
                                            }`}
                                    >
                                        &gt;
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {selectedSalaryAction === 'Fine' && isFineMonthFilterActive && (
                    <div className={`mb-4 px-3 py-2 rounded-lg text-xs font-semibold ${fineMonthFilterInvalid ? 'bg-rose-50 text-rose-700 border border-rose-100' : 'bg-blue-50 text-blue-700 border border-blue-100'}`}>
                        {fineMonthFilterInvalid
                            ? 'End month must be on or after start month.'
                            : `Showing ${filteredFinesForTable.length} fine(s) with installments in this period · Due AED ${filteredFinesPeriodTotalDue.toFixed(2)} · Outstanding AED ${filteredFinesPeriodTotalBalance.toFixed(2)}`}
                    </div>
                )}

                {selectedSalaryAction === 'Payroll History' ? (
                    <EmployeePayrollHistoryPanel
                        employee={employee}
                        salaryValuesVisible={salaryValuesVisible}
                    />
                ) : (selectedSalaryAction === 'Vehicle' || selectedSalaryAction === 'Utility Bills') ? (
                    <EmployeeSalaryVehicleUtilityPanel
                        mode={selectedSalaryAction}
                        employee={employee}
                        assets={yourAssetsAllRows}
                        formatDate={formatDate}
                        currentUser={currentUser}
                        accountsFlowchartRows={accountsFlowchartRows}
                        onUtilityRefundSuccess={() => {
                            if (fetchEmployee) fetchEmployee();
                        }}
                    />
                ) : (
                    <div className="overflow-x-auto w-full max-w-full">
                        <table className="w-full min-w-0 table-auto">
                            <thead>
                                <tr className="border-b border-gray-200">
                                    {selectedSalaryAction === 'Salary History' && (
                                        <>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">From Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">To Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Basic Salary</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Other Allowance</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Home Rent Allowance</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Vehicle Allowance</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Fuel Allowance</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Total Salary</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Salary Letter</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Actions</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Rewards' && (
                                        <>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Month</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Description</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Amount</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Payment</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Pay</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Attachment</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Fine' && (
                                        <>
                                            <th className="py-3 px-4 text-left w-10">
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                                                    title="Select all payable fines"
                                                    checked={
                                                        payableFines.length > 0 &&
                                                        payableFines.every((f) =>
                                                            selectedFinesForPayment.includes(String(f.fineId || f._id))
                                                        )
                                                    }
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedFinesForPayment(
                                                                payableFines.map((f) => String(f.fineId || f._id))
                                                            );
                                                        } else {
                                                            setSelectedFinesForPayment([]);
                                                        }
                                                    }}
                                                />
                                            </th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Fine ID</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Individual Amount</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Paid Amount</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Balance</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Payment</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Payment Schedule</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Document</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Pay</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700 w-12">Link</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'NCR' && (
                                        <>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Month</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Description</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                        </>
                                    )}
                                    {['Loans', 'Advance'].includes(selectedSalaryAction) && (
                                        <>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Total Amount</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Deduction</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Payment</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Payment Schedule</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Pay</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Document</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'CTC' && (
                                        <>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Year</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Basic</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Allowances</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Total CTC</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Tools Asset' && assetSubTab === 'Your Assets' && (
                                        <>
                                            <th className="py-3 px-4 text-left w-10">
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 disabled:opacity-40 disabled:cursor-not-allowed"
                                                    title={
                                                        yourAssetsSelectionLock === 'pending'
                                                            ? 'Select all Pending assets'
                                                            : yourAssetsSelectionLock === 'assigned'
                                                                ? 'Select all Assigned assets'
                                                                : 'Select all Assigned (or Pending if none Assigned)'
                                                    }
                                                    disabled={yourAssetsSelectAllTargetRows.length === 0}
                                                    checked={
                                                        yourAssetsSelectAllTargetRows.length > 0 &&
                                                        yourAssetsSelectAllTargetRows.every((a) =>
                                                            selectedYourAssets.some(
                                                                (sid) => String(sid) === String(a._id),
                                                            ),
                                                        )
                                                    }
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedYourAssets(
                                                                yourAssetsSelectAllTargetRows
                                                                    .map((a) => a._id)
                                                                    .filter(Boolean),
                                                            );
                                                        } else {
                                                            setSelectedYourAssets([]);
                                                        }
                                                    }}
                                                />
                                            </th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset Name</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset ID</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Value (AED)</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Assigned Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Attachment</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Tools Asset' && assetSubTab === 'Previous Assets' && (
                                        <>
                                            <th className="py-3 px-4 text-left w-10"></th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset Name</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset ID</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type / Category</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Value (AED)</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Current Assignee</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700"></th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Tools Asset' && isAssetController && assetSubTab === 'Unassigned Assets' && (
                                        <>
                                            <th className="py-3 px-4 text-left w-10">
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                    title="Select all assets in this list"
                                                    checked={
                                                        toolsUnassignedAssets.length > 0 &&
                                                        selectedUnassignedAssets.length === toolsUnassignedAssets.length
                                                    }
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedUnassignedAssets(
                                                                toolsUnassignedAssets
                                                                    .map((a) => a?._id || a?.id)
                                                                    .filter(Boolean)
                                                            );
                                                        } else {
                                                            setSelectedUnassignedAssets([]);
                                                        }
                                                    }}
                                                />
                                            </th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset Name</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset ID</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type / Category</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Value (AED)</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Action</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700"></th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Tools Asset' && canManageParkingTab && assetSubTab === 'On Leave' && (
                                        <>
                                            <th className="py-3 px-4 text-left w-10">
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                    checked={filteredOnLeaveAssets.length > 0 && selectedOnLeaveAssets.length === filteredOnLeaveAssets.length}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedOnLeaveAssets(filteredOnLeaveAssets.map(a => a._id));
                                                        } else {
                                                            setSelectedOnLeaveAssets([]);
                                                        }
                                                    }}
                                                />
                                            </th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset Name</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset ID</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type / Category</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Value (AED)</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Assigned To</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Remaining Days</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Action</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Tools Asset' && canManageParkingTab && assetSubTab === 'On Service' && (
                                        <>
                                            <th className="py-3 px-4 text-left w-10">
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                    checked={onServiceActiveAssets.length > 0 && selectedOnServiceAssets.length === onServiceActiveAssets.length}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedOnServiceAssets(onServiceActiveAssets.map((a) => a._id || a.id).filter(Boolean));
                                                        } else {
                                                            setSelectedOnServiceAssets([]);
                                                        }
                                                    }}
                                                />
                                            </th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset Name</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset ID</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type / Category</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Value (AED)</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Assigned To</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Remaining Days</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Action</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Tools Asset' && canAccessCompanyAssets && assetSubTab === 'Company Assets' && (
                                        <>
                                            <th className="py-3 px-4 text-left w-10">
                                                <input
                                                    type="checkbox"
                                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                    title="Select all company assets in this list"
                                                    checked={
                                                        companyAssetsForActiveTab.length > 0 &&
                                                        companyAssetsForActiveTab.every((a) =>
                                                            selectedCompanyAssets.some(
                                                                (sid) => String(sid) === String(a._id || a.id)
                                                            )
                                                        )
                                                    }
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedCompanyAssets(
                                                                companyAssetsForActiveTab
                                                                    .map((a) => a._id || a.id)
                                                                    .filter(Boolean)
                                                            );
                                                        } else {
                                                            setSelectedCompanyAssets([]);
                                                        }
                                                    }}
                                                />
                                            </th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset Name</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Asset ID</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type / Category</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Value (AED)</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Purchase Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Attachment</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Action</th>
                                        </>
                                    )}
                                    {selectedSalaryAction === 'Certificate' && (
                                        <>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Type</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Issued By</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Description</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Issued To</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Issue Date</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Expiry</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Status</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Source</th>
                                            <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Action</th>
                                        </>
                                    )}
                                </tr>
                            </thead>
                            <tbody>
                                {selectedSalaryAction === 'Salary History' && (
                                    currentPageData.length > 0 ? (
                                        currentPageData.map((entry, index) => {
                                            const actualIndex = startIndex + index;
                                            return (
                                                <tr key={actualIndex} className="border-b border-gray-100 hover:bg-gray-50">
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        {formatSalaryMonthYear(entry.fromDate) || '—'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        {salaryHistoryToDateLabel(entry)}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">{salaryHistoryMoney(entry.basic)}</td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">{salaryHistoryMoney(entry.otherAllowance)}</td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">{salaryHistoryMoney(entry.houseRentAllowance)}</td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">{salaryHistoryMoney(entry.vehicleAllowance)}</td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">{salaryHistoryMoney((() => {
                                                        if (entry.fuelAllowance !== undefined && entry.fuelAllowance !== null) {
                                                            return entry.fuelAllowance;
                                                        }
                                                        return entry.additionalAllowances?.find(a => a.type?.toLowerCase().includes('fuel'))?.amount || 0;
                                                    })())}</td>
                                                    <td className="py-3 px-4 text-sm font-semibold text-gray-500">{salaryHistoryMoney((() => {
                                                        const basic = entry.basic || 0;
                                                        const hra = entry.houseRentAllowance || 0;
                                                        const vehicle = entry.vehicleAllowance || 0;
                                                        const other = entry.otherAllowance || 0;
                                                        const fuel = entry.fuelAllowance !== undefined && entry.fuelAllowance !== null
                                                            ? entry.fuelAllowance
                                                            : (entry.additionalAllowances?.find(a => a.type?.toLowerCase().includes('fuel'))?.amount || 0);
                                                        return basic + hra + vehicle + fuel + other;
                                                    })())}</td>
                                                    <td className="py-3 px-4 text-sm">
                                                        {(() => {
                                                            const hasOfferLetter = !!(entry.offerLetter &&
                                                                (entry.offerLetter.url || entry.offerLetter.data));

                                                            if (!hasOfferLetter) {
                                                                return <span className="text-gray-400">—</span>;
                                                            }

                                                            const offerLetterName = entry.offerLetter?.name || 'Salary Letter.pdf';

                                                            return (
                                                                <button
                                                                    onClick={async (e) => {
                                                                        e.preventDefault();
                                                                        e.stopPropagation();

                                                                        const offerLetter = entry.offerLetter;

                                                                        if (!offerLetter) {
                                                                            toast({
                                                                                title: "No salary letter found",
                                                                                description: "No salary letter is available for this salary record."
                                                                            });
                                                                            return;
                                                                        }

                                                                        const documentData = offerLetter.url || offerLetter.data;

                                                                        if (documentData) {
                                                                            const isCloudinaryUrl = offerLetter.url ||
                                                                                (offerLetter.data && (offerLetter.data.startsWith('http://') || offerLetter.data.startsWith('https://')));

                                                                            if (isCloudinaryUrl) {
                                                                                onViewDocument({
                                                                                    data: documentData,
                                                                                    name: offerLetterName,
                                                                                    mimeType: offerLetter.mimeType || 'application/pdf',
                                                                                    moduleId: 'hrm_employees_view_salary',
                                                                                    allowDownload: accSalaryHistory.download,
                                                                                });
                                                                            } else {
                                                                                let cleanData = documentData;
                                                                                if (cleanData.includes(',')) {
                                                                                    cleanData = cleanData.split(',')[1];
                                                                                }
                                                                                onViewDocument({
                                                                                    data: cleanData,
                                                                                    name: offerLetterName,
                                                                                    mimeType: offerLetter.mimeType || 'application/pdf',
                                                                                    moduleId: 'hrm_employees_view_salary',
                                                                                    allowDownload: accSalaryHistory.download,
                                                                                });
                                                                            }
                                                                        } else {
                                                                            if (entry._id && employeeId) {
                                                                                try {
                                                                                    const axiosInstance = (await import('@/utils/axios')).default;
                                                                                    const response = await axiosInstance.get(`/Employee/${employeeId}/document`, {
                                                                                        params: { type: 'salaryOfferLetter', docId: entry._id }
                                                                                    });

                                                                                    if (response.data && response.data.data) {
                                                                                        const isCloudinaryUrl = response.data.isCloudinaryUrl ||
                                                                                            (response.data.data && (response.data.data.startsWith('http://') || response.data.data.startsWith('https://')));

                                                                                        if (isCloudinaryUrl) {
                                                                                            onViewDocument({
                                                                                                data: response.data.data,
                                                                                                name: response.data.name || offerLetterName,
                                                                                                mimeType: response.data.mimeType || offerLetter.mimeType || 'application/pdf',
                                                                                                moduleId: 'hrm_employees_view_salary',
                                                                                                allowDownload: accSalaryHistory.download,
                                                                                            });
                                                                                        } else {
                                                                                            let cleanData = response.data.data;
                                                                                            if (cleanData.includes(',')) {
                                                                                                cleanData = cleanData.split(',')[1];
                                                                                            }
                                                                                            onViewDocument({
                                                                                                data: cleanData,
                                                                                                name: response.data.name || offerLetterName,
                                                                                                mimeType: response.data.mimeType || offerLetter.mimeType || 'application/pdf',
                                                                                                moduleId: 'hrm_employees_view_salary',
                                                                                                allowDownload: accSalaryHistory.download,
                                                                                            });
                                                                                        }
                                                                                    } else {
                                                                                        toast({
                                                                                            variant: "destructive",
                                                                                            title: "Failed to load salary letter",
                                                                                            description: "Unable to load the salary letter."
                                                                                        });
                                                                                    }
                                                                                } catch (err) {
                                                                                    if (err.response?.status === 404) {
                                                                                        toast({
                                                                                            variant: "destructive",
                                                                                            title: "Salary letter not found",
                                                                                            description: "No salary letter is available for this salary record."
                                                                                        });
                                                                                    } else {
                                                                                        toast({
                                                                                            variant: "destructive",
                                                                                            title: "Error loading salary letter",
                                                                                            description: "Please try again."
                                                                                        });
                                                                                    }
                                                                                }
                                                                            } else {
                                                                                toast({
                                                                                    variant: "destructive",
                                                                                    title: "Salary letter data not available",
                                                                                    description: "The salary letter data is not available."
                                                                                });
                                                                            }
                                                                        }
                                                                    }}
                                                                    className="text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1.5 font-medium"
                                                                    title="View Salary Letter"
                                                                >
                                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                                                        <polyline points="14 2 14 8 20 8"></polyline>
                                                                        <line x1="16" y1="13" x2="8" y2="13"></line>
                                                                        <line x1="16" y1="17" x2="8" y2="17"></line>
                                                                        <polyline points="10 9 9 9 8 9"></polyline>
                                                                    </svg>
                                                                    <span className="truncate max-w-[150px]" title={offerLetterName}>
                                                                        {offerLetterName}
                                                                    </span>
                                                                </button>
                                                            );
                                                        })()}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm">
                                                        <div className="flex items-center gap-2">
                                                            {accSalaryHistory.edit && (
                                                                <button
                                                                    onClick={() => {
                                                                        const entryToEdit = sortedHistory[actualIndex];
                                                                        if (onEditSalary) {
                                                                            onEditSalary(entryToEdit, actualIndex);
                                                                        }
                                                                    }}
                                                                    className="text-blue-600 hover:text-blue-700"
                                                                    title="Edit"
                                                                >
                                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                                                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                                                                    </svg>
                                                                </button>
                                                            )}
                                                            {canDeleteSalaryHistory &&
                                                                sortedHistory.length > 1 &&
                                                                !isOldestSalaryHistoryEntry(entry, salaryHistoryData) && (
                                                                    <button
                                                                        onClick={() => onDeleteSalary(actualIndex, sortedHistory)}
                                                                        className="text-red-600 hover:text-red-700"
                                                                        title="Delete"
                                                                    >
                                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                            <polyline points="3 6 5 6 21 6"></polyline>
                                                                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                                                        </svg>
                                                                    </button>
                                                                )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    ) : (
                                        <tr>
                                            <td colSpan={11} className="py-16 text-center text-gray-400 text-sm">
                                                No Salary History
                                            </td>
                                        </tr>
                                    )
                                )}

                                {selectedSalaryAction === 'Fine' && (
                                    filteredFinesForTable.length > 0 ? (
                                        filteredFinesForTable.map((fine, index) => {
                                            const individualShare = isFineMonthFilterActive
                                                ? getFineFilteredDueAmount(fine)
                                                : calculateEmployeeFineShare(fine);
                                            const fineKey = String(fine.fineId || fine._id);
                                            const invoiceReceipts = getFinePaymentsForDocuments(
                                                fine,
                                                allEmployeePayments,
                                            );
                                            const fineDocCount = invoiceReceipts.length;
                                            const isDocExpanded = expandedFineDocId === fineKey;

                                            const relatedPayments = allEmployeePayments.filter(p =>
                                                (p.referenceId === fine.fineId || p.relatedEntityId === fine._id) &&
                                                isPaymentCountableTowardPaid(p.status)
                                            );
                                            const pendingFinePayments = allEmployeePayments.filter(p =>
                                                (p.referenceId === fine.fineId || p.relatedEntityId === fine._id) &&
                                                !isPaymentCountableTowardPaid(p.status) &&
                                                shouldShowPaymentInHistory(p.status)
                                            );

                                            const paidAmount = isFineMonthFilterActive
                                                ? getFineFilteredPaidAmount(fine)
                                                : relatedPayments.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
                                            const balance = isFineMonthFilterActive
                                                ? getFineFilteredBalance(fine)
                                                : Math.max(0, calculateEmployeeFineShare(fine) - relatedPayments.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0));
                                            const scheduleMonthsYM = getFineScheduleMonths(fine);
                                            const filterStart = fineFilterStartYM || 0;
                                            const filterEnd = fineFilterEndYM || 999912;
                                            const isGroup = (fine.assignedEmployees || []).filter(
                                                (e) => e.employeeId && !['VEGA-HR-0000', 'VEGA_INTERNAL'].includes(e.employeeId)
                                            ).length > 1;
                                            const canSelectForPay = balance > 0.01;
                                            const isSelectedForPay = selectedFinesForPayment.includes(fineKey);
                                            const statusLabel = formatFineProfileStatus(fine);
                                            const paymentLabel = formatFineProfilePaymentLabel(fine, balance);
                                            const canPayCompany = canAccountsPayFineEmployeeShare(
                                                fine,
                                                currentUser,
                                                balance,
                                                accountsFlowchartRows,
                                            );

                                            return (
                                                <React.Fragment key={fine._id || index}>
                                                    <tr
                                                        data-nav-href={
                                                            fine.fineId || fine._id
                                                                ? `/HRM/Fine/${encodeURIComponent(fine.fineId || fine._id)}`
                                                                : undefined
                                                        }
                                                        onClick={(e) => openFineDetails(fine, e)}
                                                        className={`border-b border-gray-100 hover:bg-gray-50 cursor-pointer transition-colors ${isDocExpanded ? 'bg-emerald-50/30' : ''}`}
                                                    >
                                                        <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="checkbox"
                                                                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 disabled:opacity-40"
                                                                disabled={!canSelectForPay}
                                                                checked={isSelectedForPay}
                                                                title={canSelectForPay ? 'Select for payment' : 'Fully paid'}
                                                                onChange={(e) => toggleFinePaymentSelection(fine, e.target.checked)}
                                                            />
                                                        </td>
                                                        <td className="py-3 px-4 text-sm font-bold text-gray-700">
                                                            <div className="flex items-center gap-2">
                                                                {fine.fineId || '—'}
                                                                {pendingFinePayments.length > 0 ? (
                                                                    <span className={`px-2 py-0.5 rounded-full text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-tight ${getPaymentStatusBadgeClass('Processing')}`}>
                                                                        {pendingFinePayments.length} Pending
                                                                    </span>
                                                                ) : null}
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm">
                                                            <span className={`px-2 py-0.5 rounded-full text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-tight ${isGroup ? 'bg-purple-100 text-purple-700' : 'bg-indigo-100 text-indigo-700'}`}>
                                                                {isGroup ? 'Group' : 'Individual'}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm font-black text-gray-700">
                                                            AED {individualShare.toFixed(2)}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm font-black text-emerald-600">
                                                            AED {paidAmount.toFixed(2)}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm font-black text-rose-600">
                                                            AED {balance.toFixed(2)}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm font-medium text-gray-700">
                                                            {statusLabel}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm">
                                                            <span
                                                                className={
                                                                    paymentLabel === 'Paid'
                                                                        ? 'font-medium text-green-700'
                                                                        : paymentLabel === 'Not Paid'
                                                                            ? 'font-medium text-amber-700'
                                                                            : 'text-gray-500'
                                                                }
                                                            >
                                                                {paymentLabel}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            <div className="flex flex-wrap gap-1">
                                                                {(() => {
                                                                    const monthLabels = getMonthSequence(fine.monthStart, fine.payableDuration, fine.createdAt || fine.fineDate);
                                                                    const monthlyAmount = fine.payableDuration > 0 ? (calculateEmployeeFineShare(fine) / fine.payableDuration) : calculateEmployeeFineShare(fine);

                                                                    // Simple month-matching logic consistent with PaymentReceipt
                                                                    let remainingPays = [...relatedPayments].sort((a, b) => new Date(a.paymentDate || a.createdAt) - new Date(b.paymentDate || b.createdAt));

                                                                    return monthLabels.map((m, idx) => {
                                                                        const monthYM = scheduleMonthsYM[idx];
                                                                        const inFilterRange = !isFineMonthFilterActive || fineMonthFilterInvalid
                                                                            || (monthYM && monthYM >= filterStart && monthYM <= filterEnd);
                                                                        let currentPaid = 0;
                                                                        while (remainingPays.length > 0 && currentPaid < (monthlyAmount - 0.01)) {
                                                                            const p = remainingPays[0];
                                                                            const pAmt = parseFloat(p.amount || 0);
                                                                            const needed = monthlyAmount - currentPaid;
                                                                            if (pAmt <= (needed + 0.01)) {
                                                                                currentPaid += pAmt;
                                                                                remainingPays.shift();
                                                                            } else {
                                                                                currentPaid = monthlyAmount;
                                                                                remainingPays[0] = { ...p, amount: pAmt - needed };
                                                                                break;
                                                                            }
                                                                        }
                                                                        const isPaid = currentPaid >= (monthlyAmount - 0.5);

                                                                        return (
                                                                            <span
                                                                                key={idx}
                                                                                className={`px-1.5 py-0.5 text-[calc(9px*var(--erp-ui))] font-black uppercase tracking-tighter rounded border ${!inFilterRange
                                                                                    ? 'bg-gray-50 text-gray-400 border-gray-200 opacity-60'
                                                                                    : isPaid
                                                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                                                                    }`}
                                                                                title={isPaid ? 'Paid' : `AED ${currentPaid.toFixed(0)} / ${monthlyAmount.toFixed(0)}`}
                                                                            >
                                                                                {m.substring(0, 3)}
                                                                            </span>
                                                                        );
                                                                    });
                                                                })()}
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                            <LoanDocumentExpandButton
                                                                receiptCount={fineDocCount}
                                                                isExpanded={isDocExpanded}
                                                                disabled={fineDocCount === 0}
                                                                onToggle={() => {
                                                                    setExpandedFineDocId((prev) =>
                                                                        prev === fineKey ? null : fineKey,
                                                                    );
                                                                }}
                                                            />
                                                        </td>
                                                        <td className="py-3 px-4 text-sm" onClick={(e) => e.stopPropagation()}>
                                                            {paymentLabel === 'Not Paid' && canPayCompany ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => openFinePayRefund(fine, e)}
                                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider shadow-sm active:scale-95 transition-all"
                                                                    title="Pay — Expense Refund, Vendor Credit, or Employee Pay"
                                                                >
                                                                    <Wallet size={14} />
                                                                    Pay
                                                                </button>
                                                            ) : (
                                                                <span className="text-gray-400 text-xs">—</span>
                                                            )}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm" onClick={(e) => e.stopPropagation()}>
                                                            <button
                                                                type="button"
                                                                data-nav-href={
                                                                    fine.fineId || fine._id
                                                                        ? `/HRM/Fine/${encodeURIComponent(fine.fineId || fine._id)}`
                                                                        : undefined
                                                                }
                                                                onClick={(e) => openFineDetails(fine, e)}
                                                                className="text-blue-600 hover:text-blue-800 p-1.5 rounded-lg hover:bg-blue-50 transition-colors"
                                                                title="Open fine details"
                                                            >
                                                                <ExternalLink size={16} />
                                                            </button>
                                                        </td>
                                                    </tr>
                                                    {isDocExpanded ? (
                                                        <tr>
                                                            <td colSpan={12} className="bg-gray-50/50 p-4">
                                                                <LoanPaymentReceiptsExpandPanel
                                                                    receipts={invoiceReceipts}
                                                                    title="Payment receipts"
                                                                    emptyMessage="No payment receipts yet"
                                                                    onPaymentsChanged={refreshEmployeePayments}
                                                                    moduleId="hrm_fine"
                                                                    allowDownload={accSalaryFines?.download}
                                                                    onViewDocument={onViewDocument}
                                                                />
                                                            </td>
                                                        </tr>
                                                    ) : null}
                                                </React.Fragment>
                                            );
                                        })
                                    ) : (
                                        <tr>
                                            <td colSpan={12} className="py-16 text-center text-gray-400 text-sm">
                                                {isFineMonthFilterActive
                                                    ? (fineMonthFilterInvalid ? 'Invalid month range' : 'No fines in selected month range')
                                                    : 'No Fines to display'}
                                            </td>
                                        </tr>
                                    )
                                )}

                                {selectedSalaryAction === 'Rewards' && (
                                    (() => {
                                        const profileRewards = (rewards || []).filter(isRewardVisibleOnEmployeeProfile);
                                        return profileRewards.length > 0 ? (
                                            profileRewards.map((reward, index) => {
                                                const paymentLabel = formatRewardPaymentLabel(reward);
                                                const statusLabel = formatRewardStatusLabel(
                                                    reward.rewardStatus,
                                                    reward.rewardType,
                                                );
                                                return (
                                                    <tr
                                                        key={reward._id || index}
                                                        data-nav-href={
                                                            reward?.rewardId || reward?._id
                                                                ? `/HRM/Reward/rewrd.${encodeURIComponent(reward.rewardId || reward._id)}`
                                                                : undefined
                                                        }
                                                        onClick={(e) => openRewardDetails(reward, e)}
                                                        className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer transition-colors"
                                                    >
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {reward.awardedDate ? formatDate(reward.awardedDate) : '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {reward.awardedDate ? new Date(reward.awardedDate).toLocaleString('default', { month: 'long' }) : '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {reward.title || reward.description || '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            AED {reward.amount?.toFixed(2) || '0.00'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-700 font-medium">
                                                            {statusLabel}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm">
                                                            <span
                                                                className={
                                                                    paymentLabel === 'Paid'
                                                                        ? 'font-medium text-green-700'
                                                                        : paymentLabel === 'Not Paid'
                                                                            ? 'font-medium text-amber-700'
                                                                            : 'text-gray-500'
                                                                }
                                                            >
                                                                {paymentLabel}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm" onClick={(e) => e.stopPropagation()}>
                                                            {canAccountsPayCashReward(reward, currentUser) &&
                                                                isRewardPaymentEligible(reward) ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const prefill = buildRewardPaymentPrefill(reward, {
                                                                            returnTo: `${pathname}${typeof window !== 'undefined' ? window.location.search : ''}`,
                                                                        });
                                                                        if (!prefill) return;
                                                                        sessionStorage.setItem(
                                                                            'rewardPaymentPrefill',
                                                                            JSON.stringify(prefill),
                                                                        );
                                                                        router.push('/Accounts/Payments?addRewardPay=1');
                                                                    }}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wide hover:bg-emerald-700"
                                                                >
                                                                    <Wallet size={12} />
                                                                    Pay
                                                                </button>
                                                            ) : (
                                                                <span className="text-gray-400">—</span>
                                                            )}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedCertificate(reward);
                                                                    setShowCertificate(true);
                                                                }}
                                                                className="flex items-center gap-1.5 text-blue-600 hover:text-blue-700 font-medium transition-colors p-1.5 hover:bg-blue-50 rounded-lg"
                                                            >
                                                                <FileText size={16} />
                                                                <span className="text-xs">View certificate</span>
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        ) : (
                                            <tr>
                                                <td colSpan={8} className="py-16 text-center text-gray-400 text-sm">
                                                    No Rewards to display
                                                </td>
                                            </tr>
                                        );
                                    })()
                                )}

                                {/* Handling other tabs that are not yet implemented with data */}
                                {selectedSalaryAction === 'Loans' && (
                                    (() => {
                                        const actualLoans = (loans || []).filter(
                                            (l) =>
                                                (l.type || 'Loan') === 'Loan' &&
                                                isLoanVisibleOnEmployeeProfile(l),
                                        );
                                        const refreshLoanPayments = () => {
                                            axiosInstance
                                                .get('/Payment', { params: { paidBy: employeeId } })
                                                .then((res) => {
                                                    const pays = res.data?.payments || res.data || [];
                                                    setAllEmployeePayments(Array.isArray(pays) ? pays : []);
                                                })
                                                .catch(() => { });
                                            if (fetchEmployee) fetchEmployee();
                                        };
                                        return actualLoans.length > 0 ? (
                                            actualLoans.map((loan, index) => {
                                                const statusLabel = formatLoanProfileStatus(loan);
                                                const paymentLabel = formatLoanProfilePaymentLabel(loan);
                                                const canPay =
                                                    paymentLabel === 'Not Paid' &&
                                                    (canAccountsCollectLoanRepayment(loan, currentUser) ||
                                                        isAccountsUser);
                                                const loanKey = String(loan._id || loan.id || index);
                                                const isDocExpanded = expandedLoanDocId === loanKey;
                                                const receiptCount = getLoanRepaymentPaymentsForDocuments(
                                                    loan,
                                                    allEmployeePayments,
                                                ).length;
                                                const requestDoc = normalizePaymentAttachmentForViewer(
                                                    loan.attachment,
                                                    loan.loanId || 'Loan-attachment',
                                                );
                                                return (
                                                    <React.Fragment key={loan._id || index}>
                                                        <tr
                                                            data-nav-href={
                                                                loan._id || loan.id
                                                                    ? `/HRM/LoanAndAdvance/${String(loan.type || 'Loan').replace(/\s+/g, '-')}-${loan._id || loan.id}`
                                                                    : undefined
                                                            }
                                                            className={`border-b border-gray-100 hover:bg-gray-50 cursor-pointer ${isDocExpanded ? 'bg-emerald-50/30' : ''}`}
                                                            onClick={(e) => openLoanAdvanceDetails(loan, e)}
                                                        >
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                {loan.loanId || 'Loan'}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                {loan.createdAt ? formatDate(loan.createdAt) : (loan.appliedDate ? formatDate(loan.appliedDate) : '—')}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                AED {Number(loan.amount || 0).toFixed(2)}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                AED {loan.duration ? (Number(loan.amount || 0) / loan.duration).toFixed(2) : '0.00'}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm font-medium text-gray-700">
                                                                {statusLabel}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm">
                                                                <span className={paymentLabel === 'Paid' || paymentLabel === 'Paid Employee' ? 'font-medium text-green-700' : paymentLabel === 'Not Paid' ? 'font-medium text-amber-700' : 'text-gray-500'}>
                                                                    {paymentLabel}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                <div className="flex flex-wrap gap-1.5">
                                                                    {renderLoanAdvanceScheduleChips(loan, allEmployeePayments)}
                                                                </div>
                                                            </td>
                                                            <td className="py-3 px-4 text-sm" onClick={(e) => e.stopPropagation()}>
                                                                {canPay ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openLoanPayChoice(loan)}
                                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wide hover:bg-emerald-700"
                                                                        title="Collect loan repayment — Expense Refund or Employee Pay"
                                                                    >
                                                                        <Wallet size={12} />
                                                                        Pay
                                                                    </button>
                                                                ) : (
                                                                    <span className="text-gray-400">—</span>
                                                                )}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                                <LoanDocumentExpandButton
                                                                    receiptCount={receiptCount + (requestDoc ? 1 : 0)}
                                                                    isExpanded={isDocExpanded}
                                                                    disabled={receiptCount === 0 && !requestDoc}
                                                                    onToggle={() =>
                                                                        setExpandedLoanDocId((prev) =>
                                                                            prev === loanKey ? null : loanKey,
                                                                        )
                                                                    }
                                                                />
                                                            </td>
                                                        </tr>
                                                        {isDocExpanded ? (
                                                            <tr>
                                                                <td colSpan={9} className="bg-gray-50/50 p-4">
                                                                    <LoanPaymentReceiptsExpandPanel
                                                                        loan={loan}
                                                                        payments={allEmployeePayments}
                                                                        requestAttachment={requestDoc}
                                                                        onViewRequestAttachment={() => {
                                                                            if (!requestDoc) return;
                                                                            onViewDocument({
                                                                                ...requestDoc,
                                                                                moduleId: 'hrm_loan',
                                                                                allowDownload: accSalaryLoans.download,
                                                                            });
                                                                        }}
                                                                        onPaymentsChanged={refreshLoanPayments}
                                                                        moduleId="hrm_loan"
                                                                        allowDownload={accSalaryLoans.download}
                                                                        onViewDocument={onViewDocument}
                                                                    />
                                                                </td>
                                                            </tr>
                                                        ) : null}
                                                    </React.Fragment>
                                                );
                                            })
                                        ) : (
                                            <tr>
                                                <td colSpan={9} className="py-16 text-center text-gray-400 text-sm">
                                                    No Loans to display
                                                </td>
                                            </tr>
                                        );
                                    })()
                                )}

                                {selectedSalaryAction === 'Advance' && (
                                    (() => {
                                        const advances = (loans || []).filter(
                                            (l) => l.type === 'Advance' && isLoanVisibleOnEmployeeProfile(l),
                                        );
                                        const refreshLoanPayments = () => {
                                            axiosInstance
                                                .get('/Payment', { params: { paidBy: employeeId } })
                                                .then((res) => {
                                                    const pays = res.data?.payments || res.data || [];
                                                    setAllEmployeePayments(Array.isArray(pays) ? pays : []);
                                                })
                                                .catch(() => { });
                                            if (fetchEmployee) fetchEmployee();
                                        };
                                        return advances.length > 0 ? (
                                            advances.map((advance, index) => {
                                                const statusLabel = formatLoanProfileStatus(advance);
                                                const paymentLabel = formatLoanProfilePaymentLabel(advance);
                                                const canPay =
                                                    paymentLabel === 'Not Paid' &&
                                                    (canAccountsCollectLoanRepayment(advance, currentUser) ||
                                                        isAccountsUser);
                                                const loanKey = `adv-${String(advance._id || advance.id || index)}`;
                                                const isDocExpanded = expandedLoanDocId === loanKey;
                                                const receiptCount = getLoanRepaymentPaymentsForDocuments(
                                                    advance,
                                                    allEmployeePayments,
                                                ).length;
                                                const requestDoc = normalizePaymentAttachmentForViewer(
                                                    advance.attachment,
                                                    advance.loanId || 'Advance-attachment',
                                                );
                                                return (
                                                    <React.Fragment key={advance._id || index}>
                                                        <tr
                                                            data-nav-href={
                                                                advance._id || advance.id
                                                                    ? `/HRM/LoanAndAdvance/Advance-${advance._id || advance.id}`
                                                                    : undefined
                                                            }
                                                            className={`border-b border-gray-100 hover:bg-gray-50 cursor-pointer ${isDocExpanded ? 'bg-emerald-50/30' : ''}`}
                                                            onClick={(e) => openLoanAdvanceDetails(advance, e)}
                                                        >
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                {advance.loanId || 'Advance'}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                {advance.createdAt ? formatDate(advance.createdAt) : (advance.appliedDate ? formatDate(advance.appliedDate) : '—')}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                AED {Number(advance.amount || 0).toFixed(2)}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                AED {advance.duration ? (Number(advance.amount || 0) / advance.duration).toFixed(2) : '0.00'}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm font-medium text-gray-700">
                                                                {statusLabel}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm">
                                                                <span className={paymentLabel === 'Paid' || paymentLabel === 'Paid Employee' ? 'font-medium text-green-700' : paymentLabel === 'Not Paid' ? 'font-medium text-amber-700' : 'text-gray-500'}>
                                                                    {paymentLabel}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500">
                                                                <div className="flex flex-wrap gap-1.5">
                                                                    {renderLoanAdvanceScheduleChips(advance, allEmployeePayments)}
                                                                </div>
                                                            </td>
                                                            <td className="py-3 px-4 text-sm" onClick={(e) => e.stopPropagation()}>
                                                                {canPay ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openLoanPayChoice(advance)}
                                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wide hover:bg-emerald-700"
                                                                        title="Collect advance repayment — Expense Refund or Employee Pay"
                                                                    >
                                                                        <Wallet size={12} />
                                                                        Pay
                                                                    </button>
                                                                ) : (
                                                                    <span className="text-gray-400">—</span>
                                                                )}
                                                            </td>
                                                            <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                                <LoanDocumentExpandButton
                                                                    receiptCount={receiptCount + (requestDoc ? 1 : 0)}
                                                                    isExpanded={isDocExpanded}
                                                                    disabled={receiptCount === 0 && !requestDoc}
                                                                    onToggle={() =>
                                                                        setExpandedLoanDocId((prev) =>
                                                                            prev === loanKey ? null : loanKey,
                                                                        )
                                                                    }
                                                                />
                                                            </td>
                                                        </tr>
                                                        {isDocExpanded ? (
                                                            <tr>
                                                                <td colSpan={9} className="bg-gray-50/50 p-4">
                                                                    <LoanPaymentReceiptsExpandPanel
                                                                        loan={advance}
                                                                        payments={allEmployeePayments}
                                                                        requestAttachment={requestDoc}
                                                                        onViewRequestAttachment={() => {
                                                                            if (!requestDoc) return;
                                                                            onViewDocument({
                                                                                ...requestDoc,
                                                                                moduleId: 'hrm_loan',
                                                                                allowDownload: accSalaryAdvance.download,
                                                                            });
                                                                        }}
                                                                        onPaymentsChanged={refreshLoanPayments}
                                                                        moduleId="hrm_loan"
                                                                        allowDownload={accSalaryAdvance.download}
                                                                        onViewDocument={onViewDocument}
                                                                    />
                                                                </td>
                                                            </tr>
                                                        ) : null}
                                                    </React.Fragment>
                                                );
                                            })
                                        ) : (
                                            <tr>
                                                <td colSpan={9} className="py-16 text-center text-gray-400 text-sm">
                                                    No Advances to display
                                                </td>
                                            </tr>
                                        );
                                    })()
                                )}

                                {selectedSalaryAction === 'NCR' && (
                                    <tr>
                                        <td colSpan={4} className="py-16 text-center text-gray-400 text-sm">
                                            No NCR Records Found
                                        </td>
                                    </tr>
                                )}

                                {selectedSalaryAction === 'CTC' && (
                                    <tr>
                                        <td colSpan={4} className="py-16 text-center text-gray-400 text-sm">
                                            No CTC History Found
                                        </td>
                                    </tr>
                                )}

                                {selectedSalaryAction === 'Tools Asset' && assetSubTab === 'Your Assets' && (
                                    (() => {
                                        const assetsList = yourAssetsAllRows;

                                        if (assetsList.length === 0) {
                                            return (
                                                <tr>
                                                    <td
                                                        colSpan={8}
                                                        className="py-16 text-center text-gray-400 text-sm"
                                                    >
                                                        No tools assigned
                                                    </td>
                                                </tr>
                                            );
                                        }

                                        return assetsList.map((asset, index) => {
                                            const rowSelected = selectedYourAssets.some(
                                                (sid) => String(sid) === String(asset._id)
                                            );
                                            const rowStatus = String(asset?.status || '').trim();
                                            const rowSelectionGroup =
                                                rowStatus === 'Assigned'
                                                    ? 'assigned'
                                                    : rowStatus === 'Pending'
                                                        ? 'pending'
                                                        : null;
                                            const rowCheckboxDisabled =
                                                !!yourAssetsSelectionLock &&
                                                rowSelectionGroup !== yourAssetsSelectionLock;

                                            return (
                                                <tr
                                                    key={asset._id || index}
                                                    className={`border-b border-gray-100 hover:bg-gray-50 group cursor-pointer transition-colors ${canBulkAssetFromProfile && rowSelected ? 'bg-blue-50/50' : ''}`}
                                                    {...navHrefProps(assetHrefFromProfile(asset))}
                                                    onClick={() => openAssetDetailFromProfile(asset)}
                                                >
                                                    <td className="py-3 px-4 w-10" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="checkbox"
                                                            className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 disabled:opacity-30 disabled:cursor-not-allowed"
                                                            title={
                                                                rowCheckboxDisabled
                                                                    ? yourAssetsSelectionLock === 'pending'
                                                                        ? 'Assigned assets are disabled while Pending is selected'
                                                                        : 'Pending assets are disabled while Assigned is selected'
                                                                    : 'Select Assigned assets for Return, or Pending approvals for Accept/Reject'
                                                            }
                                                            checked={rowSelected}
                                                            disabled={rowCheckboxDisabled}
                                                            onChange={(e) => {
                                                                const id = asset._id;
                                                                if (e.target.checked) {
                                                                    if (rowCheckboxDisabled) return;
                                                                    // Keep selection locked to one status group
                                                                    if (
                                                                        rowSelectionGroup === 'pending' ||
                                                                        rowSelectionGroup === 'assigned'
                                                                    ) {
                                                                        setSelectedYourAssets((prev) => {
                                                                            const prevRows = (yourAssetsAllRows || []).filter(
                                                                                (a) =>
                                                                                    prev.some(
                                                                                        (p) =>
                                                                                            String(p) === String(a._id),
                                                                                    ),
                                                                            );
                                                                            const mixed =
                                                                                prevRows.length > 0 &&
                                                                                prevRows.some(
                                                                                    (a) =>
                                                                                        String(a?.status || '').trim() !==
                                                                                        (rowSelectionGroup === 'pending'
                                                                                            ? 'Pending'
                                                                                            : 'Assigned'),
                                                                                );
                                                                            const nextBase = mixed ? [] : prev;
                                                                            return nextBase.some(
                                                                                (p) => String(p) === String(id),
                                                                            )
                                                                                ? nextBase
                                                                                : [...nextBase, id];
                                                                        });
                                                                    } else {
                                                                        setSelectedYourAssets((prev) =>
                                                                            prev.some((p) => String(p) === String(id))
                                                                                ? prev
                                                                                : [...prev, id],
                                                                        );
                                                                    }
                                                                } else {
                                                                    setSelectedYourAssets((prev) =>
                                                                        prev.filter((p) => String(p) !== String(id))
                                                                    );
                                                                }
                                                            }}
                                                        />
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500 font-medium">
                                                        <div className="flex flex-col">
                                                            <span className="text-slate-900 font-bold">{asset.name || '—'}</span>
                                                            {/* Assignment meta labels intentionally removed from asset-name cell */}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        {asset.assetId || '—'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        <span>{asset.typeId?.name || asset.typeId || '—'}</span>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        AED {asset.assetValue ? Number(asset.assetValue).toFixed(2) : '0.00'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        {asset.status === 'Returned' ? formatDate(asset.updatedAt) :
                                                            (asset.assignedDate ? formatDate(asset.assignedDate) :
                                                                (asset.updatedAt ? formatDate(asset.updatedAt) : '—'))}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm">
                                                        <span
                                                            className={`px-2.5 py-1 rounded-full text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider ${getAssetStatusBadgeClass(asset.status)}`}
                                                        >
                                                            {(() => {
                                                                const statusStr = String(asset.status || '');
                                                                let assigneeStr = '';
                                                                if (asset.assignedTo && typeof asset.assignedTo === 'object') {
                                                                    const first = asset.assignedTo.firstName || '';
                                                                    const last = asset.assignedTo.lastName || '';
                                                                    assigneeStr = first && last
                                                                        ? `${first} ${last.charAt(0).toUpperCase()}.`
                                                                        : first || last;
                                                                }
                                                                if (statusStr === 'Assigned' || isServiceActive(asset) || isLeaveActive(asset)) {
                                                                    return formatAssetAssignmentStatusLine(asset, assigneeStr);
                                                                }
                                                                if (isServiceOperationalStatus(statusStr)) {
                                                                    return formatOnServiceStatusLine(asset, assigneeStr);
                                                                }
                                                                if (hasActiveParkingContext(asset) || statusStr.toLowerCase() === 'on leave') {
                                                                    return formatOnLeaveStatusLine(asset, assigneeStr);
                                                                }
                                                                return asset.status || 'Assigned';
                                                            })()}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                onClick={() => {
                                                                    setSelectedHandoverAsset(asset);
                                                                    setShowHandoverModal(true);
                                                                }}
                                                                className="text-indigo-600 hover:text-indigo-700 transition-colors p-1 hover:bg-indigo-50 rounded"
                                                                title="View Handover Form"
                                                            >
                                                                <ClipboardList size={18} />
                                                            </button>
                                                            {(asset.file || asset.handoverForm) && (
                                                                <button
                                                                    onClick={() => onViewDocument({
                                                                        data: asset.file || asset.handoverForm,
                                                                        name: `HandoverForm_${asset.assetId}.pdf`,
                                                                        mimeType: 'application/pdf',
                                                                        moduleId: 'hrm_asset',
                                                                        allowDownload: accSalaryAssetsTab.download,
                                                                    })}
                                                                    className="text-blue-600 hover:text-blue-700 transition-colors p-1 hover:bg-blue-50 rounded"
                                                                    title="View Signed Document"
                                                                >
                                                                    <FileText size={18} />
                                                                </button>
                                                            )}
                                                            {asset.invoiceFile && (
                                                                <button
                                                                    onClick={() => onViewDocument({
                                                                        data: asset.invoiceFile,
                                                                        name: `Invoice_${asset.assetId}.pdf`,
                                                                        mimeType: 'application/pdf',
                                                                        moduleId: 'hrm_asset',
                                                                        allowDownload: accSalaryAssetsTab.download,
                                                                    })}
                                                                    className="text-green-600 hover:text-green-700 transition-colors p-1 hover:bg-green-50 rounded"
                                                                    title="View Invoice"
                                                                >
                                                                    <Download size={18} />
                                                                </button>
                                                            )}
                                                            {!asset.handoverForm && !asset.file && !asset.invoiceFile && !asset && '—'}
                                                            {userIsPendingAssetActionApprover(asset, {
                                                                employeeObjectId: loggedInEmployeeId,
                                                                employeeId: currentUser?.employeeId,
                                                                isAdmin: isLoggedInAdmin,
                                                                isAssetController: Boolean(viewerIsAssetController),
                                                            }) ? (
                                                                <button
                                                                    type="button"
                                                                    {...navHrefProps(assetHrefFromProfile(asset, 'authAction=true'))}
                                                                    onClick={() => openAssetDetailFromProfile(asset, 'authAction=true')}
                                                                    className="px-3 py-1 bg-amber-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-amber-600 transition-all shadow-sm flex items-center gap-1"
                                                                >
                                                                    <CheckCircle2 size={12} />
                                                                    APPROVE
                                                                </button>
                                                            ) : null}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        });
                                    })())}

                                {/* Previous Assets Section */}
                                {selectedSalaryAction === 'Tools Asset' && assetSubTab === 'Previous Assets' && (
                                    <React.Fragment>
                                        {(() => {
                                            if (loadingPreviousAssets) {
                                                return (
                                                    <tr>
                                                        <td colSpan={8} className="py-8 text-center text-gray-400 text-sm">
                                                            Loading Previous Assets...
                                                        </td>
                                                    </tr>
                                                );
                                            }

                                            if (!toolsPreviousAssets || toolsPreviousAssets.length === 0) {
                                                return (
                                                    <tr>
                                                        <td colSpan={8} className="py-8 text-center text-gray-400 text-sm">
                                                            No Previous Tools Found
                                                        </td>
                                                    </tr>
                                                );
                                            }

                                            return toolsPreviousAssets.map((asset, index) => (
                                                <tr
                                                    key={asset._id || index}
                                                    className="border-b border-gray-100 hover:bg-gray-50 group cursor-pointer transition-colors"
                                                    {...navHrefProps(assetHrefFromProfile(asset))}
                                                    onClick={() => openAssetDetailFromProfile(asset)}
                                                >
                                                    <td className="py-3 px-4 w-10"></td>
                                                    <td className="py-3 px-4 text-sm text-slate-900 font-bold">
                                                        {asset.name || '—'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        {asset.assetId || '—'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        <div className="flex flex-col">
                                                            <span>{asset.typeId?.name || asset.typeId?.type || '—'}</span>
                                                            <span className="text-xs text-gray-400">{asset.categoryId?.name || asset.categoryId?.category || ''}</span>
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        AED {asset.assetValue ? Number(asset.assetValue).toFixed(2) : '0.00'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm">
                                                        <span className={`px-2.5 py-1 rounded-full text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider ${asset.status === 'Returned' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'}`}>
                                                            {asset.status || 'Unassigned'}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        {(() => {
                                                            if (asset.assignedTo && typeof asset.assignedTo === 'object') {
                                                                const fullName = `${asset.assignedTo.firstName || ''} ${asset.assignedTo.lastName || ''}`.trim() || 'Employee';
                                                                const empCode = asset.assignedTo.employeeId ? ` (${asset.assignedTo.employeeId})` : '';
                                                                return <span className="font-medium text-blue-600">{fullName}{empCode}</span>;
                                                            }
                                                            if (asset.assignedCompany && typeof asset.assignedCompany === 'object') {
                                                                const companyName =
                                                                    asset.assignedCompany.nickName ||
                                                                    asset.assignedCompany.shortName ||
                                                                    asset.assignedCompany.name ||
                                                                    'Company';
                                                                const companyCode = asset.assignedCompany.companyId ? ` (${asset.assignedCompany.companyId})` : '';
                                                                return <span className="font-medium text-emerald-600">{companyName}{companyCode}</span>;
                                                            }
                                                            return <span className="text-gray-400">Unassigned</span>;
                                                        })()}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                        <div className="flex items-center gap-2">
                                                        </div>
                                                    </td>
                                                </tr>
                                            ));
                                        })()}
                                    </React.Fragment>
                                )}


                                {/* Unassigned Assets Section - for Asset Controllers */}
                                {selectedSalaryAction === 'Tools Asset' && isAssetController && assetSubTab === 'Unassigned Assets' && (
                                    <React.Fragment>
                                        {(() => {
                                            const pool = toolsUnassignedAssets.filter((asset) =>
                                                isPoolAssignableAssetStatus(asset?.status),
                                            );

                                            if (!pool.length) {
                                                return (
                                                    <tr>
                                                        <td colSpan={8} className="py-8 text-center text-gray-400 text-sm">
                                                            No Unassigned Assets Found
                                                        </td>
                                                    </tr>
                                                );
                                            }
                                            return pool.map((asset, index) => (
                                                <tr
                                                    key={asset._id || index}
                                                    className={`border-b border-gray-100 hover:bg-gray-50 group cursor-pointer transition-colors ${selectedUnassignedAssets.includes(asset._id || asset.id) ? 'bg-blue-50/40' : ''}`}
                                                    {...navHrefProps(assetHrefFromProfile(asset))}
                                                    onClick={() => openAssetDetailFromProfile(asset)}
                                                >
                                                    <td className="py-3 px-4 w-10" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="checkbox"
                                                            className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                            checked={selectedUnassignedAssets.includes(asset._id || asset.id)}
                                                            onChange={(e) => {
                                                                const rowId = asset._id || asset.id;
                                                                if (!rowId) return;
                                                                if (e.target.checked) {
                                                                    setSelectedUnassignedAssets((prev) => [...new Set([...prev, rowId])]);
                                                                } else {
                                                                    setSelectedUnassignedAssets((prev) => prev.filter((id) => String(id) !== String(rowId)));
                                                                }
                                                            }}
                                                        />
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-slate-900 font-bold">
                                                        {asset.name || '—'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        {asset.assetId || '—'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        <div className="flex flex-col">
                                                            <span>{asset.typeId?.name || asset.typeId?.type || '—'}</span>
                                                            <span className="text-xs text-gray-400">{asset.categoryId?.name || asset.categoryId?.category || ''}</span>
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">
                                                        AED {asset.assetValue ? Number(asset.assetValue).toFixed(2) : '0.00'}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm">
                                                        <span className={`px-2.5 py-1 rounded-full text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider ${getAssetStatusBadgeClass(asset.status, asset)}`}>
                                                            {formatAssetAssignmentStatusLine(asset, '')}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                        <div className="flex items-center gap-2">
                                                            {isPoolAssignableAssetStatus(asset?.status) ? (
                                                                <button
                                                                    onClick={() => {
                                                                        setSelectedAssignAsset(asset);
                                                                        setShowAssignModal(true);
                                                                    }}
                                                                    className="text-blue-500 hover:text-blue-700 transition-colors p-1.5 hover:bg-blue-50 rounded-lg"
                                                                    title="Assign Asset"
                                                                >
                                                                    <UserPlus size={18} />
                                                                </button>
                                                            ) : null}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4 text-sm text-gray-500">—</td>
                                                </tr>
                                            ));
                                        })()}
                                    </React.Fragment>
                                )}

                                {/* On Leave Assets Section - for Asset Controllers */}
                                {selectedSalaryAction === 'Tools Asset' && isAssetController && assetSubTab === 'On Leave' && (
                                    <React.Fragment>
                                        {(() => {
                                            if (!filteredOnLeaveAssets || filteredOnLeaveAssets.length === 0) {
                                                return (
                                                    <tr>
                                                        <td colSpan={7} className="py-8 text-center text-gray-400 text-sm italic">
                                                            {selectedParkingEmployee ? 'No assets found for selected employee' : 'No On Leave Assets Found'}
                                                        </td>
                                                    </tr>
                                                );
                                            }

                                            return filteredOnLeaveAssets.map((asset, index) => {
                                                const assignedObj = asset.assignedTo;
                                                const assignedEmpId = assignedObj?._id || assignedObj?.id || assignedObj;
                                                const canManageThisParkingAsset =
                                                    isLoggedInAdmin ||
                                                    isAssetController ||
                                                    (isProfileOwner && assignedEmpId && String(assignedEmpId) === String(loggedInEmployeeId));

                                                return (
                                                    <tr
                                                        key={asset._id || index}
                                                        className={`border-b border-gray-100 hover:bg-gray-50 group cursor-pointer transition-colors ${selectedOnLeaveAssets.includes(asset._id) ? 'bg-blue-50/50' : ''}`}
                                                        {...navHrefProps(assetHrefFromProfile(asset))}
                                                        onClick={() => openAssetDetailFromProfile(asset)}
                                                    >
                                                        <td className="py-3 px-4 w-10" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="checkbox"
                                                                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                                checked={selectedOnLeaveAssets.includes(asset._id)}
                                                                disabled={!(isAssetController || isLoggedInAdmin)}
                                                                onChange={(e) => {
                                                                    if (e.target.checked) {
                                                                        setSelectedOnLeaveAssets(prev => [...prev, asset._id]);
                                                                    } else {
                                                                        setSelectedOnLeaveAssets(prev => prev.filter(id => id !== asset._id));
                                                                    }
                                                                }}
                                                            />
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-slate-900 font-bold">
                                                            {asset.name || '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {asset.assetId || '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            <div className="flex flex-col">
                                                                <span>{asset.typeId?.name || asset.typeId?.type || '—'}</span>
                                                                <span className="text-xs text-gray-400">{asset.categoryId?.name || asset.categoryId?.category || ''}</span>
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            AED {asset.assetValue ? Number(asset.assetValue).toFixed(2) : '0.00'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {(() => {
                                                                // Handle both populated object and ObjectId string
                                                                const assignedToObj = asset.assignedTo;
                                                                if (assignedToObj && typeof assignedToObj === 'object' && assignedToObj.firstName) {
                                                                    return (
                                                                        <div className="flex flex-col">
                                                                            <span className="font-medium">{assignedToObj.firstName} {assignedToObj.lastName}</span>
                                                                            <span className="text-xs text-gray-400">{assignedToObj.employeeId}</span>
                                                                        </div>
                                                                    );
                                                                } else if (assignedToObj) {
                                                                    // If it's an ObjectId, we might need to fetch it, but for now show the ID
                                                                    return <span className="text-xs text-gray-400">Employee ID: {assignedToObj.toString().substring(0, 8)}...</span>;
                                                                }
                                                                return '—';
                                                            })()}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm">
                                                            {(() => {
                                                                let end = asset.onLeaveEndDate;
                                                                if (!end && asset.onLeaveStartDate && asset.onLeaveDuration) {
                                                                    const start = new Date(asset.onLeaveStartDate);
                                                                    end = new Date(start);
                                                                    end.setDate(start.getDate() + parseInt(asset.onLeaveDuration));
                                                                }

                                                                if (!end) return <span className="text-gray-400">—</span>;

                                                                const today = new Date();
                                                                today.setHours(0, 0, 0, 0);
                                                                const target = new Date(end);
                                                                target.setHours(0, 0, 0, 0);

                                                                const diffTime = target - today;
                                                                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                                                                if (diffDays > 0) {
                                                                    return (
                                                                        <div className="flex flex-col">
                                                                            <div className="flex items-center gap-1.5">
                                                                                <span className="text-emerald-600 font-black text-xs uppercase tracking-tight">{diffDays} Days Left</span>
                                                                                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                                            </div>
                                                                            <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 font-bold uppercase tracking-tight mt-0.5">End: {formatDate(end)}</span>
                                                                        </div>
                                                                    );
                                                                }
                                                                if (diffDays === 0) {
                                                                    return (
                                                                        <div className="flex flex-col">
                                                                            <span className="text-amber-600 font-black uppercase tracking-tight text-xs flex items-center gap-1.5">
                                                                                Expires Today
                                                                                <div className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                                                            </span>
                                                                            <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 font-bold uppercase tracking-tight mt-0.5">{formatDate(end)}</span>
                                                                        </div>
                                                                    );
                                                                }
                                                                return (
                                                                    <div className="flex flex-col">
                                                                        <div className="flex items-center gap-1.5">
                                                                            <span className="text-rose-600 font-black text-xs uppercase tracking-tight">{Math.abs(diffDays)} Days Overdue</span>
                                                                            <AlertTriangle size={10} className="text-rose-500" />
                                                                        </div>
                                                                        <span className="text-[calc(10px*var(--erp-ui))] text-rose-400 font-bold uppercase tracking-tight mt-0.5">Expired: {formatDate(end)}</span>
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <button
                                                                    onClick={() => {
                                                                        setExtensionReason('');
                                                                        setOnLeaveActionDialog({ isOpen: true, asset, action: 'Return' });
                                                                    }}
                                                                    disabled={!canManageThisParkingAsset || processingOnLeaveAction === asset._id}
                                                                    className="px-3 py-1.5 bg-blue-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-blue-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                                                                    title="Return Asset (Status: Unassigned)"
                                                                >
                                                                    <Undo2 size={12} />
                                                                    Return
                                                                </button>
                                                                <button
                                                                    onClick={() =>
                                                                        setOnLeaveActionDialog({
                                                                            isOpen: true,
                                                                            asset,
                                                                            action: 'OnDuty',
                                                                        })
                                                                    }
                                                                    disabled={!canManageThisParkingAsset || processingOnLeaveAction === asset._id}
                                                                    className="px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-emerald-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                                                                    title={
                                                                        parkingAssetNeedsOwnerOnDutyApproval(asset)
                                                                            ? 'On Duty — assignee confirmation required'
                                                                            : 'On Duty — apply immediately (unassigned)'
                                                                    }
                                                                >
                                                                    <CheckCircle2 size={12} />
                                                                    On Duty
                                                                </button>
                                                                <button
                                                                    onClick={() => {
                                                                        if (!isAssetController) return;
                                                                        setParkingExtendModal({ isOpen: true, assets: [asset] });
                                                                    }}
                                                                    disabled={!canManageThisParkingAsset || processingOnLeaveAction === asset._id}
                                                                    className="px-3 py-1.5 bg-indigo-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                                                                    title="Extend parking"
                                                                >
                                                                    <Clock size={12} />
                                                                    Extend
                                                                </button>
                                                                <button
                                                                    onClick={() => handleReportDamage(asset)}
                                                                    disabled={!canManageThisParkingAsset || processingOnLeaveAction === asset._id}
                                                                    className="px-3 py-1.5 bg-rose-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-rose-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                                                                    title="Report Loss & Damage"
                                                                >
                                                                    <X size={12} />
                                                                    Loss &amp; Damage
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )
                                            });
                                        })()}
                                    </React.Fragment>
                                )}

                                {/* On Service Assets Section - for Asset Controllers */}
                                {selectedSalaryAction === 'Tools Asset' && canManageParkingTab && assetSubTab === 'On Service' && (
                                    <React.Fragment>
                                        {(() => {
                                            if (!onServiceActiveAssets || onServiceActiveAssets.length === 0) {
                                                return (
                                                    <tr>
                                                        <td colSpan={8} className="py-8 text-center text-gray-400 text-sm italic">
                                                            No On Service Assets Found
                                                        </td>
                                                    </tr>
                                                );
                                            }

                                            return onServiceActiveAssets.map((asset, index) => {
                                                const assignedObj = asset.assignedTo;
                                                const assignedEmpId = assignedObj?._id || assignedObj?.id || assignedObj;
                                                const canManageThisServiceAsset =
                                                    isLoggedInAdmin ||
                                                    isAssetController ||
                                                    (isProfileOwner && assignedEmpId && String(assignedEmpId) === String(loggedInEmployeeId));
                                                const rowId = asset._id || asset.id;
                                                const latestService = Array.isArray(asset.services) && asset.services.length
                                                    ? asset.services[asset.services.length - 1]
                                                    : null;
                                                const expiry = latestService?.expiryDate ? new Date(latestService.expiryDate) : null;
                                                const now = new Date();
                                                now.setHours(0, 0, 0, 0);
                                                const target = expiry ? new Date(expiry) : null;
                                                if (target) target.setHours(0, 0, 0, 0);
                                                const remainingDays = target ? Math.ceil((target - now) / (1000 * 60 * 60 * 24)) : null;
                                                return (
                                                    <tr
                                                        key={rowId || index}
                                                        className={`border-b border-gray-100 hover:bg-gray-50 group cursor-pointer transition-colors ${selectedOnServiceAssets.includes(rowId) ? 'bg-blue-50/50' : ''}`}
                                                        {...navHrefProps(assetHrefFromProfile(asset))}
                                                        onClick={() => openAssetDetailFromProfile(asset)}
                                                    >
                                                        <td className="py-3 px-4 w-10" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="checkbox"
                                                                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                                checked={selectedOnServiceAssets.includes(rowId)}
                                                                disabled={!(isAssetController || isLoggedInAdmin)}
                                                                onChange={(e) => {
                                                                    if (!rowId) return;
                                                                    if (e.target.checked) {
                                                                        setSelectedOnServiceAssets((prev) => [...prev, rowId]);
                                                                    } else {
                                                                        setSelectedOnServiceAssets((prev) => prev.filter((id) => String(id) !== String(rowId)));
                                                                    }
                                                                }}
                                                            />
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-slate-900 font-bold">{asset.name || '—'}</td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">{asset.assetId || '—'}</td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            <div className="flex flex-col">
                                                                <span>{asset.typeId?.name || asset.typeId?.type || '—'}</span>
                                                                <span className="text-xs text-gray-400">{asset.categoryId?.name || asset.categoryId?.category || ''}</span>
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">AED {asset.assetValue ? Number(asset.assetValue).toFixed(2) : '0.00'}</td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {assignedObj?.firstName
                                                                ? `${assignedObj.firstName} ${assignedObj.lastName} (${assignedObj.employeeId || '—'})`
                                                                : '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {remainingDays == null ? (
                                                                '—'
                                                            ) : remainingDays > 0 ? (
                                                                <span className="text-emerald-600 font-black text-xs uppercase tracking-tight">{remainingDays} Days Left</span>
                                                            ) : remainingDays === 0 ? (
                                                                <span className="text-amber-600 font-black text-xs uppercase tracking-tight">Expires Today</span>
                                                            ) : (
                                                                <span className="text-rose-600 font-black text-xs uppercase tracking-tight">{Math.abs(remainingDays)} Days Overdue</span>
                                                            )}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <button
                                                                    onClick={() => {
                                                                        setExtensionReason('');
                                                                        setOnLeaveActionDialog({ isOpen: true, asset, action: 'OnServiceReturn' });
                                                                    }}
                                                                    disabled={!canManageThisServiceAsset || processingOnLeaveAction === asset._id}
                                                                    className="px-3 py-1.5 bg-blue-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-blue-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                                                                >
                                                                    <Undo2 size={12} />
                                                                    Return
                                                                </button>
                                                                <button
                                                                    onClick={() => {
                                                                        setExtensionDays(1);
                                                                        setExtensionReason('');
                                                                        setOnLeaveActionDialog({ isOpen: true, asset, action: 'OnServiceExtend' });
                                                                    }}
                                                                    disabled={!canManageThisServiceAsset || processingOnLeaveAction === asset._id}
                                                                    className="px-3 py-1.5 bg-indigo-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-indigo-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                                                                >
                                                                    <Clock size={12} />
                                                                    Extend
                                                                </button>
                                                                <button
                                                                    onClick={() => {
                                                                        setOnLeaveActionDialog({ isOpen: true, asset, action: 'OnServiceLive' });
                                                                    }}
                                                                    disabled={!canManageThisServiceAsset || processingOnLeaveAction === asset._id}
                                                                    className="px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-emerald-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                                                                >
                                                                    <CheckCircle2 size={12} />
                                                                    Live
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            });
                                        })()}
                                    </React.Fragment>
                                )}

                                {selectedSalaryAction === 'Tools Asset' && canAccessCompanyAssets && assetSubTab === 'Company Assets' && (
                                    <React.Fragment>
                                        {loadingCompanyAssets ? (
                                            <tr>
                                                <td colSpan={9} className="py-16 text-center text-gray-400 text-sm">
                                                    <div className="flex flex-col items-center gap-2">
                                                        <div className="w-10 h-10 border-4 border-blue-100 border-t-blue-500 rounded-full animate-spin"></div>
                                                        <span>Loading company assets...</span>
                                                    </div>
                                                </td>
                                            </tr>
                                        ) : !companyAssets || companyAssets.length === 0 ? (
                                            <tr>
                                                <td colSpan={9} className="py-16 text-center text-gray-400 text-sm italic">
                                                    No Company Assets Found
                                                </td>
                                            </tr>
                                        ) : (
                                            (() => {
                                                // Filter assets by selected company tab
                                                const filteredAssets = companyAssetsForActiveTab;

                                                if (filteredAssets.length === 0) {
                                                    return (
                                                        <tr>
                                                            <td colSpan={9} className="py-16 text-center text-gray-400 text-sm italic">
                                                                {selectedCompanyTab ? 'No assets found for selected company' : 'No Company Assets Found'}
                                                            </td>
                                                        </tr>
                                                    );
                                                }

                                                return filteredAssets.map((asset, index) => (
                                                    <tr
                                                        key={asset._id || index}
                                                        className={`border-b border-gray-100 hover:bg-gray-50 group cursor-pointer transition-colors ${selectedCompanyAssets.some((sid) => String(sid) === String(asset._id || asset.id)) ? 'bg-blue-50/40' : ''}`}
                                                        {...navHrefProps(assetHrefFromProfile(asset))}
                                                        onClick={() => openAssetDetailFromProfile(asset)}
                                                    >
                                                        <td className="py-3 px-4 w-10" onClick={(e) => e.stopPropagation()}>
                                                            <input
                                                                type="checkbox"
                                                                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                                                                checked={selectedCompanyAssets.some(
                                                                    (sid) => String(sid) === String(asset._id || asset.id)
                                                                )}
                                                                onChange={(e) => {
                                                                    const rowId = asset._id || asset.id;
                                                                    if (!rowId) return;
                                                                    if (e.target.checked) {
                                                                        setSelectedCompanyAssets((prev) => [...new Set([...prev, rowId])]);
                                                                    } else {
                                                                        setSelectedCompanyAssets((prev) => prev.filter((id) => String(id) !== String(rowId)));
                                                                    }
                                                                }}
                                                            />
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500 font-medium">
                                                            <div className="flex flex-col gap-1">
                                                                <span className="text-slate-900 font-bold">{asset.name || '—'}</span>
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {asset.assetId || '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            <div className="flex flex-col">
                                                                <span>{asset.typeId?.name || asset.typeId || '—'}</span>
                                                                <span className="text-xs text-gray-400">{asset.categoryId?.name || asset.categoryId || ''}</span>
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            AED {asset.assetValue ? Number(asset.assetValue).toFixed(2) : '0.00'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500">
                                                            {asset.purchaseDate ? formatDate(asset.purchaseDate) : '—'}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm">
                                                            <span className={`px-2.5 py-1 rounded-full text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wider ${asset.status === 'Assigned' ? 'bg-indigo-100 text-indigo-700' :
                                                                asset.status === 'Pending' ? 'bg-amber-100 text-amber-700' :
                                                                    'bg-emerald-100 text-emerald-700'
                                                                }`}>
                                                                {asset.status || 'Assigned'}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                            <div className="flex items-center gap-2">
                                                                <button
                                                                    {...navHrefProps(assetHrefFromProfile(asset))}
                                                                    onClick={() => openAssetDetailFromProfile(asset)}
                                                                    className="text-blue-500 hover:text-blue-700 transition-colors p-1.5 hover:bg-blue-50 rounded-lg"
                                                                    title="View Details"
                                                                >
                                                                    <Monitor size={18} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                            <div className="flex items-center gap-2">
                                                                {(() => {
                                                                    // Helper function to extract ID from actionRequiredBy (handles ObjectId, string, or populated object)
                                                                    const getActionRequiredById = (actionRequiredBy) => {
                                                                        if (!actionRequiredBy) return null;
                                                                        if (typeof actionRequiredBy === 'object' && actionRequiredBy._id) {
                                                                            return actionRequiredBy._id.toString();
                                                                        }
                                                                        return actionRequiredBy.toString();
                                                                    };

                                                                    const actionRequiredById = getActionRequiredById(asset.actionRequiredBy);
                                                                    const loggedInId = loggedInEmployeeId?.toString();

                                                                    // Show button ONLY if status is Pending AND actionRequiredBy matches logged-in EmployeeBasic ObjectId
                                                                    // Also check if user is HR from flowchart
                                                                    const shouldShowButton = asset.status === 'Pending' &&
                                                                        actionRequiredById &&
                                                                        loggedInId &&
                                                                        actionRequiredById === loggedInId;

                                                                    return shouldShowButton ? (
                                                                        <button
                                                                            {...navHrefProps(assetHrefFromProfile(asset, 'authAction=true'))}
                                                                            onClick={() => openAssetDetailFromProfile(asset, 'authAction=true')}
                                                                            className="px-3 py-1 bg-amber-500 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black hover:bg-amber-600 transition-all shadow-sm flex items-center gap-1"
                                                                        >
                                                                            <CheckCircle2 size={12} />
                                                                            REVIEW APPROVAL
                                                                        </button>
                                                                    ) : '—';
                                                                })()}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ));
                                            })()
                                        )}
                                    </React.Fragment>
                                )}

                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Certificate Modal */}
            {
                showCertificate && selectedCertificate && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                        {/* Font Import for Certificate */}
                        <style jsx global>{`
                        @import url('https://fonts.googleapis.com/css2?family=Great+Vibes&family=Playfair+Display:ital,wght@0,400;0,700;1,400;1,700&family=Montserrat:wght@300;400;500;600&display=swap');
                    `}</style>

                        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[95dvh] flex flex-col overflow-hidden">
                            {/* Modal Header */}
                            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-50/50">
                                <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                                    <Award className="text-amber-500" size={20} />
                                    Reward Certificate
                                </h3>
                                <div className="flex items-center gap-3">
                                    {(isAdmin() || accSalaryReward.download) && (
                                        <button
                                            onClick={handleDownloadCertificate}
                                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
                                        >
                                            <Download size={16} />
                                            Download PDF
                                        </button>
                                    )}
                                    <button
                                        onClick={() => setShowCertificate(false)}
                                        className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                                    >
                                        <X size={20} />
                                    </button>
                                </div>
                            </div>

                            {/* Modal Body - Scrollable */}
                            <div className="flex-1 overflow-auto p-8 bg-gray-100 flex items-center justify-center">
                                {/* Certificate Reference Div for PDF Generation - Exact Replica of Reward Details Page */}
                                <div
                                    ref={certificateRef}
                                    id="certificate-container"
                                    className="bg-white relative w-[900px] h-[636px] shadow-2xl overflow-hidden flex flex-col justify-between shrink-0"
                                >
                                    <div className="absolute inset-0 z-0">
                                        <img
                                            src="/assets/certificate-bg-new.png"
                                            alt="Certificate Background"
                                            className="w-full h-full object-fill"
                                            crossOrigin="anonymous"
                                        />
                                    </div>

                                    <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-24 pt-20 pb-0 text-center">
                                        <h1 className="text-5xl font-semibold text-[#1a2e35] tracking-[0.1em] mb-2 uppercase font-sans" style={{ fontFamily: '"Montserrat", sans-serif' }}>
                                            {selectedCertificate.certHeader || 'Certificate'}
                                        </h1>
                                        <h2 className="text-2xl text-[#1a2e35] font-normal mb-4 tracking-wide" style={{ fontFamily: '"Montserrat", sans-serif' }}>
                                            {selectedCertificate.certSubHeader || 'Of Appreciation'}
                                        </h2>
                                        <p className="text-xs text-black uppercase tracking-widest mb-4" style={{ fontFamily: '"Montserrat", sans-serif' }}>
                                            {selectedCertificate.certPresentationText || 'This certificate is presented to'}
                                        </p>
                                        <div className="mb-6 w-full">
                                            <h3 className="text-5xl text-[#1a2e35] font-normal" style={{ fontFamily: '"Great Vibes", cursive' }}>
                                                {toTitleCase(selectedCertificate.employeeName || (employee ? `${employee.firstName} ${employee.lastName}` : ''))}
                                            </h3>
                                        </div>
                                        <div className="max-w-xl mx-auto space-y-3">
                                            <p className="text-base text-gray-600 leading-relaxed px-4" style={{ fontFamily: '"Montserrat", sans-serif' }}>
                                                {selectedCertificate.title || ''}
                                            </p>
                                            <div className="mt-2 space-y-1">
                                                {selectedCertificate.rewardType === 'Gift' && selectedCertificate.giftName && (
                                                    <p className="text-lg font-medium text-[#1a2e35]" style={{ fontFamily: '"Montserrat", sans-serif' }}>Gift: {selectedCertificate.giftName}</p>
                                                )}
                                                {/* Logic for amount if needed, though usually hidden on generic certs unless specific */}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="relative z-20 flex items-end justify-between px-36 pb-28 w-full">
                                        <div className="text-center">
                                            <p className="text-lg font-semibold text-[#1a2e35] mb-1" style={{ fontFamily: '"Playfair Display", serif' }}>
                                                {getSigner1Name()}
                                            </p>
                                            <p className="text-lg font-medium uppercase tracking-wider text-[#1a2e35]" style={{ fontFamily: '"Playfair Display", serif' }}>
                                                {getSigner1Title()}
                                            </p>
                                        </div>
                                        <div className="flex items-center justify-center -mb-4">
                                            <img src="/assets/certificate-logo-v2.png" alt="Company Seal" className="w-60 h-32 object-contain" crossOrigin="anonymous" />
                                        </div>
                                        <div className="text-center">
                                            <p className="text-lg font-semibold text-[#1a2e35] mb-1" style={{ fontFamily: '"Playfair Display", serif' }}>
                                                {selectedCertificate.certSigner2Name || 'Raseel Muhammad'}
                                            </p>
                                            <p className="text-lg uppercase tracking-wider text-[#1a2e35]" style={{ fontFamily: '"Playfair Display", serif' }}>
                                                {selectedCertificate.certSigner2Title || 'CEO'}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Return Asset Modal */}
            {
                showReturnModal && selectedReturnAsset && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                        <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-gray-100 flex flex-col justify-between">
                            {/* Header */}
                            <div className="flex items-center justify-between p-6 border-b border-gray-50 bg-gray-50/30">
                                <div className="flex items-center gap-3">
                                    <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-lg shadow-amber-100">
                                        <Undo2 size={24} strokeWidth={2.5} />
                                    </div>
                                    <div>
                                        <h2 className="text-xl font-black text-slate-900 uppercase tracking-widest">Return Asset</h2>
                                        <p className="text-[calc(10px*var(--erp-ui))] font-bold text-slate-400 uppercase tracking-widest">
                                            Asset: {selectedReturnAsset.assetId} - {selectedReturnAsset.name}
                                        </p>
                                    </div>
                                </div>
                                <button onClick={() => setShowReturnModal(false)} className="p-3 text-slate-400 hover:text-slate-900 hover:bg-slate-50 rounded-2xl transition-all">
                                    <X size={24} />
                                </button>
                            </div>

                            {/* Body */}
                            <div className="p-8 space-y-8 max-h-[70dvh] overflow-y-auto">
                                {/* Asset Info Summary */}
                                <div className="grid grid-cols-2 gap-6 p-6 bg-slate-50/50 rounded-[24px] border border-slate-100">
                                    <div className="space-y-2">
                                        <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest block pl-1">Asset Type</label>
                                        <div className="px-5 py-3 bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-700 uppercase tracking-tight shadow-sm min-h-[48px] flex items-center">
                                            {selectedReturnAsset.typeId?.name || selectedReturnAsset.typeId || '-'}
                                        </div>
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest block pl-1">Category</label>
                                        <div className="px-5 py-3 bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-700 uppercase tracking-tight shadow-sm min-h-[48px] flex items-center">
                                            {selectedReturnAsset.categoryId?.name || selectedReturnAsset.categoryId || '-'}
                                        </div>
                                    </div>
                                </div>

                                {/* Return Action Info */}
                                <div className="bg-blue-50 border border-blue-100 rounded-[24px] p-6 space-y-2">
                                    <label className="text-[calc(10px*var(--erp-ui))] font-black text-blue-500 uppercase tracking-widest block pl-1">
                                        Returning To
                                    </label>
                                    <div className="flex items-center gap-4">
                                        <div className="w-12 h-12 rounded-xl bg-blue-200 text-blue-700 flex items-center justify-center shadow-sm">
                                            <User size={24} />
                                        </div>
                                        <div>
                                            <p className="text-sm font-bold text-slate-800">
                                                {handoverTarget
                                                    ? `${handoverTarget.firstName} ${handoverTarget.lastName} (Handover User)`
                                                    : (selectedReturnAsset.assignedBy?.firstName
                                                        ? `${selectedReturnAsset.assignedBy.firstName} ${selectedReturnAsset.assignedBy.lastName} (Original Issuer)`
                                                        : "Asset Store / Admin")}
                                            </p>
                                            <p className="text-[calc(11px*var(--erp-ui))] text-slate-500 font-medium mt-0.5">
                                                {handoverTarget
                                                    ? "Asset will be handed over to the designated successor."
                                                    : "Asset will be returned to the store or original issuer."}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Footer */}
                            <div className="p-8 bg-slate-50/50 border-t border-slate-100 flex gap-4">
                                <button
                                    onClick={() => setShowReturnModal(false)}
                                    className="flex-1 px-6 py-4 bg-white border border-slate-200 rounded-2xl text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-500 hover:bg-white hover:border-slate-300 transition-all active:scale-95"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={submitReturnAsset}
                                    disabled={isReturning}
                                    className="flex-[2] px-6 py-4 bg-amber-500 text-white rounded-2xl text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-[0.2em] shadow-xl shadow-amber-200 hover:bg-amber-600 transition-all disabled:opacity-50 flex items-center justify-center gap-3 active:scale-95"
                                >
                                    {isReturning ? (
                                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                                    ) : (
                                        <>
                                            <ArrowRightLeft size={18} strokeWidth={2.5} />
                                            Confirm
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Loss & Damage Modal */}
            <AddLossDamageModal
                isOpen={showDamageModal}
                onClose={() => {
                    setShowDamageModal(false);
                    setSelectedDamageAsset(null);
                }}
                onSuccess={() => {
                    // Refresh data - fetchEmployee will refresh all tabs including Assets and Fines
                    if (fetchEmployee) fetchEmployee();
                    setShowDamageModal(false);
                    setSelectedDamageAsset(null);
                }}
                employees={[employee]} // Pass current employee as the only option
                initialData={selectedDamageAsset ? {
                    assetId: selectedDamageAsset.assetId,
                    employeeId: employee.employeeId,
                    assignedEmployees: [{ employeeId: employee.employeeId }],
                    fineAmount: selectedDamageAsset.assetValue
                } : null}
            />

            {
                showAssignModal && selectedAssignAsset && (
                    <AssignAssetModal
                        isOpen={showAssignModal}
                        onClose={() => {
                            setShowAssignModal(false);
                            setSelectedAssignAsset(null);
                        }}
                        asset={selectedAssignAsset}
                        onUpdate={fetchEmployee}
                    />
                )
            }

            <AssetCheckboxAssignModal
                isOpen={isBulkAssignModalOpen}
                onClose={() => setIsBulkAssignModalOpen(false)}
                selectedAssets={(unassignedAssets || []).filter((a) =>
                    selectedUnassignedAssets.some((id) => String(id) === String(a._id || a.id))
                )}
                onUpdate={() => {
                    setSelectedUnassignedAssets([]);
                    refetchAssetControllerUnassigned();
                }}
            />

            <BulkAssignAssetModal
                isOpen={isProfileBulkReassignOpen}
                mode="reassign"
                sourceHolderLabel={
                    profileBulkReassignAssets[0]?.assignedCompany?.name ||
                    profileBulkReassignAssets[0]?.assignedCompany?.nickName ||
                    (employee
                        ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim() ||
                        employee.employeeId ||
                        'Current holder'
                        : 'Current holder')
                }
                onClose={() => {
                    setIsProfileBulkReassignOpen(false);
                    setProfileBulkReassignAssets([]);
                    setProfileBulkReassignPool([]);
                }}
                selectedAssets={profileBulkReassignAssets}
                allAvailableAssets={
                    profileBulkReassignPool.length
                        ? profileBulkReassignPool
                        : profileBulkReassignAssets
                }
                onUpdate={() => {
                    setIsProfileBulkReassignOpen(false);
                    setProfileBulkReassignAssets([]);
                    setProfileBulkReassignPool([]);
                    setSelectedYourAssets([]);
                    setSelectedCompanyAssets([]);
                    if (fetchEmployee) fetchEmployee();
                }}
            />

            {/* Asset History Modal */}
            {
                showHistoryModal && selectedHistoryAsset && (
                    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                        <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-gray-100 flex flex-col max-h-[90dvh]">
                            {/* Header */}
                            <div className="flex items-center justify-between p-6 border-b border-gray-50 bg-gray-50/30">
                                <div className="flex items-center gap-3">
                                    <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-100">
                                        <History size={24} strokeWidth={2.5} />
                                    </div>
                                    <div>
                                        <h2 className="text-xl font-black text-slate-900 uppercase tracking-widest">Asset History</h2>
                                        <p className="text-[calc(10px*var(--erp-ui))] font-bold text-slate-400 uppercase tracking-widest">
                                            ID: {selectedHistoryAsset.assetId} - {selectedHistoryAsset.name}
                                        </p>
                                    </div>
                                </div>
                                <button onClick={() => setShowHistoryModal(false)} className="p-3 text-slate-400 hover:text-slate-900 hover:bg-slate-50 rounded-2xl transition-all">
                                    <X size={24} />
                                </button>
                            </div>

                            {/* Body */}
                            <div className="p-8 overflow-y-auto flex-1 bg-slate-50/30">
                                {loadingHistory ? (
                                    <div className="flex flex-col items-center justify-center py-20 gap-4">
                                        <div className="w-10 h-10 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin"></div>
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Loading history...</p>
                                    </div>
                                ) : assetHistory.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-20 text-center">
                                        <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-4 text-slate-300">
                                            <History size={32} />
                                        </div>
                                        <p className="text-sm font-bold text-slate-400">No history records found for this asset.</p>
                                    </div>
                                ) : (
                                    <div className="space-y-6">
                                        {assetHistory.map((entry, idx) => (
                                            <div key={idx} className="relative pl-10">
                                                {/* Timeline Line */}
                                                {idx !== assetHistory.length - 1 && (
                                                    <div className="absolute left-[19px] top-10 bottom-[-24px] w-0.5 bg-slate-200"></div>
                                                )}

                                                {/* Timeline Node */}
                                                <div className={`absolute left-0 top-1 w-10 h-10 rounded-xl flex items-center justify-center shadow-sm z-10 ${entry.action?.toLowerCase().includes('assign') ? 'bg-indigo-600 text-white' :
                                                    entry.action?.toLowerCase().includes('accept') ? 'bg-emerald-500 text-white' :
                                                        entry.action?.toLowerCase().includes('return') ? 'bg-amber-500 text-white' :
                                                            entry.action?.toLowerCase().includes('reject') ? 'bg-rose-500 text-white' :
                                                                'bg-slate-600 text-white'
                                                    }`}>
                                                    {entry.action?.toLowerCase().includes('assign') ? <UserPlus size={20} /> :
                                                        entry.action?.toLowerCase().includes('accept') ? <CheckCircle2 size={20} /> :
                                                            entry.action?.toLowerCase().includes('return') ? <ArrowRightLeft size={20} /> :
                                                                entry.action?.toLowerCase().includes('reject') ? <XCircle size={20} /> :
                                                                    <Clock size={20} />}
                                                </div>

                                                {/* Content Card */}
                                                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:border-blue-200 transition-all">
                                                    <div className="flex items-center justify-between mb-2">
                                                        <span className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-400">
                                                            {formatDate(entry.createdAt)}
                                                        </span>
                                                        <span className={`px-2 py-0.5 rounded text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest ${entry.action?.toLowerCase().includes('assign') ? 'bg-indigo-50 text-indigo-600' :
                                                            entry.action?.toLowerCase().includes('accept') ? 'bg-emerald-50 text-emerald-600' :
                                                                entry.action?.toLowerCase().includes('return') ? 'bg-amber-50 text-amber-600' :
                                                                    entry.action?.toLowerCase().includes('reject') ? 'bg-rose-50 text-rose-600' :
                                                                        'bg-slate-50 text-slate-600'
                                                            }`}>
                                                            {entry.action}
                                                        </span>
                                                    </div>
                                                    <h4 className="text-sm font-bold text-slate-800 mb-1">
                                                        {entry.message}
                                                    </h4>
                                                    {entry.performedBy && (
                                                        <p className="text-[calc(11px*var(--erp-ui))] text-slate-500 font-medium flex items-center gap-1.5">
                                                            <User size={12} className="text-slate-400" />
                                                            By: <span className="text-slate-700 font-bold">{entry.performedBy.firstName} {entry.performedBy.lastName}</span>
                                                        </p>
                                                    )}
                                                    {entry.comments && (
                                                        <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-slate-100 italic text-xs text-slate-600">
                                                            &ldquo;{entry.comments}&rdquo;
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Footer */}
                            <div className="p-6 bg-slate-50/50 border-t border-slate-100 flex justify-end">
                                <button
                                    onClick={() => setShowHistoryModal(false)}
                                    className="px-8 py-3 bg-white border border-slate-200 rounded-xl text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 hover:border-slate-300 transition-all active:scale-95"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }
            {/* Handover Form Modal */}
            <HandoverFormModal
                isOpen={showHandoverModal}
                onClose={() => {
                    setShowHandoverModal(false);
                    setSelectedHandoverAsset(null);
                }}
                asset={selectedHandoverAsset}
                employee={employee}
            />

            {/* Confirmation Dialog */}
            <AlertDialog open={confirmDialog.isOpen} onOpenChange={(open) => !open && setConfirmDialog({ ...confirmDialog, isOpen: false })}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                        <div className="text-sm text-gray-800">
                            Are you sure you want to {confirmDialog.action === 'Accept' ? 'accept' : 'reject'} this asset assignment?
                            {confirmDialog.action === 'Accept' && " By accepting, you acknowledge receipt and responsibility for this asset."}
                        </div>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                executeRespondToAsset();
                            }}
                            className={confirmDialog.action === 'Accept' ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-rose-600 hover:bg-rose-700 text-white"}
                        >
                            {confirmDialog.action === 'Accept' ? 'Accept' : 'Reject'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>


            {/* On Leave Action Confirmation Dialog */}
            <AlertDialog open={onLeaveActionDialog.isOpen} onOpenChange={(open) => !open && setOnLeaveActionDialog({ isOpen: false, asset: null, action: null })}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {onLeaveActionDialog.action === 'TransferBulk'
                                ? 'Bulk parking transfer'
                                : onLeaveActionDialog.action === 'OnServiceExtendBulk'
                                    ? 'Bulk Extend Service Duration'
                                    : onLeaveActionDialog.action === 'OnServiceReturnBulk'
                                        ? 'Bulk Return From Service'
                                        : onLeaveActionDialog.action === 'OnServiceLiveBulk'
                                            ? 'Bulk Live'
                                            : onLeaveActionDialog.action === 'OnServiceExtend'
                                                ? 'Extend Service Duration'
                                                : onLeaveActionDialog.action === 'OnServiceLive'
                                                    ? 'Mark Asset Live'
                                                    : onLeaveActionDialog.action === 'OnDutyBulk'
                                                        ? 'Bulk set to On Duty'
                                                        : onLeaveActionDialog.action === 'Extend' || onLeaveActionDialog.action === 'ExtendBulk'
                                                            ? 'Extend Parking Duration'
                                                            : onLeaveActionDialog.action === 'Return' || onLeaveActionDialog.action === 'ReturnBulk' || onLeaveActionDialog.action === 'OnServiceReturn'
                                                                ? 'Return Asset'
                                                                : 'Set Asset to On Duty'}
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="text-sm text-gray-800">
                                {onLeaveActionDialog.action === 'TransferBulk' ? (
                                    <div className="space-y-4">
                                        <p className="text-sm text-slate-600">
                                            Apply a <strong>Leave / parking</strong> transfer for{' '}
                                            <strong>{selectedOnLeaveAssets.length}</strong> selected asset(s). This sends the same{' '}
                                            <strong>Leave</strong> request as the asset transfer flow (with duration in days), in one
                                            bulk call.
                                        </p>
                                        <div className="flex items-center gap-3 p-4 bg-amber-50 border border-amber-100 rounded-2xl">
                                            <div className="flex-1">
                                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-amber-700 uppercase tracking-widest block mb-2">
                                                    Parking duration (days, 1–30)
                                                </label>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    max={30}
                                                    value={bulkParkingTransferDuration}
                                                    onChange={(e) => {
                                                        const raw = e.target.value;
                                                        if (raw === '') {
                                                            setBulkParkingTransferDuration('');
                                                            return;
                                                        }
                                                        const v = parseInt(raw, 10);
                                                        if (Number.isNaN(v)) return;
                                                        setBulkParkingTransferDuration(String(Math.min(30, Math.max(1, v))));
                                                    }}
                                                    className="w-full px-4 py-2 border border-amber-200 rounded-xl text-sm font-bold text-slate-700 bg-white shadow-sm focus:ring-2 focus:ring-amber-500 outline-none"
                                                />
                                            </div>
                                            <div className="w-10 h-10 rounded-xl bg-white border border-amber-100 flex items-center justify-center text-amber-700 font-black shadow-sm mt-5 text-xs">
                                                {bulkParkingTransferDuration ? `${bulkParkingTransferDuration}d` : '—'}
                                            </div>
                                        </div>
                                        <p className="text-[calc(10px*var(--erp-ui))] text-gray-500 italic">
                                            Asset Controller requests are processed like a normal transfer; duration must be between 1 and 30
                                            days.
                                        </p>
                                        {bulkParkingTransferDuration ? (
                                            <p className="text-sm font-medium text-amber-800">
                                                Expiration will be:{' '}
                                                {calculateBusinessExpiryMidnight(
                                                    parseInt(String(bulkParkingTransferDuration), 10),
                                                ).toLocaleString()}
                                            </p>
                                        ) : null}
                                    </div>
                                ) : onLeaveActionDialog.action === 'OnServiceExtend' || onLeaveActionDialog.action === 'OnServiceExtendBulk' ? (
                                    <div className="space-y-4">
                                        <p>
                                            Extend service duration for <strong>{onLeaveActionDialog.asset?.assetId}</strong> by how many days?
                                        </p>
                                        <div className="flex items-center gap-3 p-4 bg-indigo-50 border border-indigo-100 rounded-2xl">
                                            <div className="flex-1">
                                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-indigo-400 uppercase tracking-widest block mb-2">Extension Days (1-30)</label>
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="30"
                                                    value={extensionDays}
                                                    onChange={(e) => {
                                                        const val = parseInt(e.target.value);
                                                        if (!isNaN(val)) setExtensionDays(Math.min(30, Math.max(1, val)));
                                                    }}
                                                    className="w-full px-4 py-2 border border-indigo-200 rounded-xl text-sm font-bold text-slate-700 bg-white shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                                />
                                            </div>
                                            <div className="w-10 h-10 rounded-xl bg-white border border-indigo-100 flex items-center justify-center text-indigo-600 font-black shadow-sm mt-5">
                                                +{extensionDays}d
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-[calc(10px*var(--erp-ui))] font-black text-indigo-400 uppercase tracking-widest block mb-2">Reason (required)</label>
                                            <textarea
                                                value={extensionReason}
                                                onChange={(e) => setExtensionReason(e.target.value)}
                                                rows={3}
                                                className="w-full px-3 py-2 border border-indigo-200 rounded-xl text-sm bg-white shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                                placeholder="Enter extension reason"
                                            />
                                        </div>
                                    </div>
                                ) : onLeaveActionDialog.action === 'Extend' || onLeaveActionDialog.action === 'ExtendBulk' ? (
                                    <div className="space-y-4">
                                        <p>
                                            How many DAYS would you like to EXTEND the parking for asset <strong>{onLeaveActionDialog.asset?.assetId}</strong>?
                                        </p>
                                        <div className="flex items-center gap-3 p-4 bg-indigo-50 border border-indigo-100 rounded-2xl">
                                            <div className="flex-1">
                                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-indigo-400 uppercase tracking-widest block mb-2">Extension Days (Max 10)</label>
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="10"
                                                    value={extensionDays}
                                                    onChange={(e) => {
                                                        const val = parseInt(e.target.value);
                                                        if (!isNaN(val)) setExtensionDays(Math.min(10, Math.max(1, val)));
                                                    }}
                                                    className="w-full px-4 py-2 border border-indigo-200 rounded-xl text-sm font-bold text-slate-700 bg-white shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                                />
                                            </div>
                                            <div className="w-10 h-10 rounded-xl bg-white border border-indigo-100 flex items-center justify-center text-indigo-600 font-black shadow-sm mt-5">
                                                +{extensionDays}d
                                            </div>
                                        </div>
                                        <p className="text-[calc(10px*var(--erp-ui))] text-gray-500 italic">
                                            The asset&apos;s end date will be extended by {extensionDays} days from its current end date.
                                        </p>
                                        <div>
                                            <label className="text-[calc(10px*var(--erp-ui))] font-black text-indigo-400 uppercase tracking-widest block mb-2">Reason (required)</label>
                                            <textarea
                                                value={extensionReason}
                                                onChange={(e) => setExtensionReason(e.target.value)}
                                                rows={3}
                                                className="w-full px-3 py-2 border border-indigo-200 rounded-xl text-sm bg-white shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                                placeholder="Enter extension reason"
                                            />
                                        </div>
                                    </div>
                                ) : (onLeaveActionDialog.action === 'Return' || onLeaveActionDialog.action === 'ReturnBulk' || onLeaveActionDialog.action === 'OnServiceReturn' || onLeaveActionDialog.action === 'OnServiceReturnBulk' || onLeaveActionDialog.action === 'OnServiceLive' || onLeaveActionDialog.action === 'OnServiceLiveBulk') ? (
                                    <>
                                        Are you sure you want to RETURN <strong>{onLeaveActionDialog.asset?.assetId}</strong>?
                                        <br /><br />
                                        {(onLeaveActionDialog.action || '').includes('OnService')
                                            ? <>{(onLeaveActionDialog.action || '').includes('Live')
                                                ? 'This will mark selected service asset(s) as Live. If an asset was parked before service, it returns to On Leave; otherwise it goes back to Assigned/Unassigned.'
                                                : 'This will return selected asset(s) from service. Parked assets return to On Leave; others go to Assigned/Unassigned.'}</>
                                            : <>This will mark the selected asset(s) as <strong>Unassigned</strong> and they will appear in the Unassigned Assets section.</>}
                                    </>
                                ) : (
                                    <>
                                        Are you sure you want to set <strong>{onLeaveActionDialog.asset?.assetId}</strong> to <strong>ON DUTY</strong>?
                                        <br /><br />
                                        {onLeaveActionDialog.action === 'OnDutyBulk' ? (
                                            <>
                                                <strong>Assigned</strong> assets will be sent to the assignee for confirmation (email + notification).
                                                <strong> Unassigned</strong> assets will be set On Duty immediately.
                                            </>
                                        ) : parkingAssetNeedsOwnerOnDutyApproval(onLeaveActionDialog.asset) ? (
                                            <>
                                                This asset is <strong>assigned</strong>. The assignee will receive email and a dashboard task to confirm On Duty.
                                            </>
                                        ) : (
                                            <>
                                                This <strong>unassigned</strong> asset will be set On Duty immediately and removed from parking.
                                            </>
                                        )}
                                    </>
                                )}
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={async (e) => {
                                e.preventDefault();
                                const { asset, action } = onLeaveActionDialog;
                                if (!asset) return;

                                if (action === 'TransferBulk') {
                                    const d = parseInt(String(bulkParkingTransferDuration || '').trim(), 10);
                                    if (!Number.isInteger(d) || d < 1 || d > 30) {
                                        toast({
                                            variant: 'destructive',
                                            title: 'Invalid duration',
                                            description: 'Enter a parking duration between 1 and 30 days.'
                                        });
                                        return;
                                    }
                                    if (!selectedOnLeaveAssets.length) return;
                                    try {
                                        setProcessingOnLeaveAction(asset._id);
                                        const reasonText = `Leave duration: ${d} days`;
                                        await axiosInstance.put('/AssetItem/bulk/request-action', {
                                            assetIds: selectedOnLeaveAssets.map((id) => String(id)),
                                            actionType: 'Leave',
                                            reason: reasonText,
                                            duration: d,
                                            leaveDuration: d
                                        });
                                        toast({
                                            title: 'Success',
                                            description: `Leave / parking transfer submitted for ${selectedOnLeaveAssets.length} asset(s).`
                                        });
                                        setSelectedOnLeaveAssets([]);
                                        if (fetchEmployee) fetchEmployee();
                                        const onLeaveRes = await axiosInstance
                                            .get(`/AssetItem/on-leave/controller/${employee.employeeId}`, { skipToast: true })
                                            .catch(() => null);
                                        if (onLeaveRes?.status === 200) {
                                            setOnLeaveAssets(filterOnLeaveFlagActiveAssets(onLeaveRes.data.items || []));
                                        }
                                        setOnLeaveActionDialog({ isOpen: false, asset: null, action: null });
                                    } catch (error) {
                                        console.error('Bulk parking transfer failed:', error);
                                        toast({
                                            variant: 'destructive',
                                            title: 'Error',
                                            description: error.response?.data?.message || 'Bulk transfer failed.'
                                        });
                                    } finally {
                                        setProcessingOnLeaveAction(null);
                                    }
                                    return;
                                }

                                if (action === 'OnServiceExtendBulk' || action === 'OnServiceReturnBulk' || action === 'OnServiceLiveBulk') {
                                    const assetIdsToProcess = selectedOnServiceAssets;
                                    if (!assetIdsToProcess.length) return;
                                    const reason = String(extensionReason || '').trim();
                                    if (action === 'OnServiceExtendBulk' && !reason) {
                                        toast({
                                            variant: 'destructive',
                                            title: 'Reason required',
                                            description: 'Please enter extension reason.'
                                        });
                                        return;
                                    }
                                    try {
                                        setProcessingOnLeaveAction(asset._id);
                                        await axiosInstance.put('/AssetItem/bulk/on-service-action', {
                                            assetIds: assetIdsToProcess,
                                            action: action === 'OnServiceReturnBulk' ? 'Return' : action === 'OnServiceLiveBulk' ? 'Live' : 'Extend',
                                            extensionDays: action === 'OnServiceExtendBulk' ? extensionDays : undefined,
                                            extensionReason: action === 'OnServiceExtendBulk' ? reason : undefined
                                        });
                                        toast({
                                            title: 'Success',
                                            description: action === 'OnServiceReturnBulk'
                                                ? `Returned ${assetIdsToProcess.length} on-service asset(s).`
                                                : action === 'OnServiceLiveBulk'
                                                    ? `Marked ${assetIdsToProcess.length} on-service asset(s) as Live.`
                                                    : `Extended ${assetIdsToProcess.length} on-service asset(s) by ${extensionDays} day(s).`
                                        });
                                        setSelectedOnServiceAssets([]);
                                        const onServiceRes = await axiosInstance.get(`/AssetItem/on-service/controller/${employee.employeeId}`, {
                                            skipToast: true
                                        }).catch(() => null);
                                        if (onServiceRes?.status === 200) {
                                            setOnServiceAssets(filterOnServiceFlagActiveAssets(onServiceRes.data.items || []));
                                        }
                                        setOnLeaveActionDialog({ isOpen: false, asset: null, action: null });
                                    } catch (error) {
                                        toast({
                                            variant: 'destructive',
                                            title: 'Error',
                                            description: error.response?.data?.message || 'Bulk On Service action failed.'
                                        });
                                    } finally {
                                        setProcessingOnLeaveAction(null);
                                    }
                                    return;
                                }

                                if (action === 'OnServiceExtend' || action === 'OnServiceReturn' || action === 'OnServiceLive') {
                                    const reason = String(extensionReason || '').trim();
                                    if (action === 'OnServiceExtend' && !reason) {
                                        toast({
                                            variant: 'destructive',
                                            title: 'Reason required',
                                            description: 'Please enter extension reason.'
                                        });
                                        return;
                                    }
                                    try {
                                        setProcessingOnLeaveAction(asset._id);
                                        await axiosInstance.put(`/AssetItem/${asset._id}/on-service-action`, {
                                            action: action === 'OnServiceReturn' ? 'Return' : action === 'OnServiceLive' ? 'Live' : 'Extend',
                                            extensionDays: action === 'OnServiceExtend' ? extensionDays : undefined,
                                            extensionReason: action === 'OnServiceExtend' ? reason : undefined
                                        });
                                        toast({
                                            title: 'Success',
                                            description: action === 'OnServiceReturn'
                                                ? `Asset ${asset.assetId} returned from service.`
                                                : action === 'OnServiceLive'
                                                    ? `Asset ${asset.assetId} marked as Live.`
                                                    : `Asset ${asset.assetId} service duration extended by ${extensionDays} day(s).`
                                        });
                                        const onServiceRes = await axiosInstance.get(`/AssetItem/on-service/controller/${employee.employeeId}`, {
                                            skipToast: true
                                        }).catch(() => null);
                                        if (onServiceRes?.status === 200) {
                                            setOnServiceAssets(filterOnServiceFlagActiveAssets(onServiceRes.data.items || []));
                                        }
                                        setOnLeaveActionDialog({ isOpen: false, asset: null, action: null });
                                    } catch (error) {
                                        toast({
                                            variant: 'destructive',
                                            title: 'Error',
                                            description: error.response?.data?.message || 'On Service action failed.'
                                        });
                                    } finally {
                                        setProcessingOnLeaveAction(null);
                                    }
                                    return;
                                }

                                if (action === 'OnDuty' || action === 'OnDutyBulk') {
                                    setOnLeaveActionDialog({ isOpen: false, asset: null, action: null });
                                    const ids =
                                        action === 'OnDutyBulk'
                                            ? selectedOnLeaveAssets
                                            : [asset?._id || asset?.id].filter(Boolean);
                                    await executeParkingOnDutyAction(ids, {
                                        clearSelection: action === 'OnDutyBulk',
                                    });
                                    return;
                                }

                                const isBulk = action === 'ReturnBulk' || action === 'ExtendBulk';
                                const assetIdsToProcess = isBulk ? selectedOnLeaveAssets : [asset._id];
                                const reason = String(extensionReason || '').trim();
                                if ((action === 'Extend' || action === 'ExtendBulk') && !reason) {
                                    toast({
                                        variant: 'destructive',
                                        title: 'Reason required',
                                        description: 'Please enter extension reason.'
                                    });
                                    return;
                                }

                                try {
                                    setProcessingOnLeaveAction(asset._id);

                                    if (isBulk) {
                                        await axiosInstance.put(`/AssetItem/bulk/on-leave-action`, {
                                            assetIds: assetIdsToProcess,
                                            action: action === 'ExtendBulk' ? 'Extend' : 'Return',
                                            extensionDays: action === 'ExtendBulk' ? extensionDays : undefined,
                                            extensionReason: action === 'ExtendBulk' ? reason : undefined,
                                        });
                                    } else {
                                        await axiosInstance.put(`/AssetItem/${asset._id}/on-leave-action`, {
                                            action: action === 'Return' ? 'Return' : 'Extend',
                                            extensionDays: action === 'Extend' ? extensionDays : undefined,
                                            extensionReason: action === 'Extend' ? reason : undefined,
                                        });
                                    }

                                    toast({
                                        title: "Success",
                                        description: action.includes('Return')
                                            ? `${isBulk ? `${assetIdsToProcess.length} assets have` : `Asset ${asset.assetId} has`} been returned and marked as Unassigned.`
                                            : `Asset ${asset.assetId} parking duration has been extended by ${extensionDays} days.`,
                                    });

                                    // Reset selection if bulk was successful
                                    if (isBulk) setSelectedOnLeaveAssets([]);

                                    // Refresh data
                                    if (fetchEmployee) fetchEmployee();
                                    // Refresh on-leave assets
                                    const onLeaveRes = await axiosInstance.get(`/AssetItem/on-leave/controller/${employee.employeeId}`, {
                                        skipToast: true
                                    }).catch(() => null);
                                    if (onLeaveRes && onLeaveRes.status === 200) {
                                        setOnLeaveAssets(filterOnLeaveFlagActiveAssets(onLeaveRes.data.items || []));
                                    }
                                    setOnLeaveActionDialog({ isOpen: false, asset: null, action: null });
                                } catch (error) {
                                    console.error(`Error ${action === 'Return' ? 'returning' : (action === 'Extend' ? 'extending' : 'setting on duty')} on-leave asset:`, error);
                                    toast({
                                        variant: "destructive",
                                        title: "Error",
                                        description: error.response?.data?.message || `Failed to process action`
                                    });
                                } finally {
                                    setProcessingOnLeaveAction(null);
                                }
                            }}
                            disabled={processingOnLeaveAction === onLeaveActionDialog.asset?._id}
                            className={
                                onLeaveActionDialog.action === 'TransferBulk'
                                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                                    : onLeaveActionDialog.action === 'OnServiceExtend' || onLeaveActionDialog.action === 'OnServiceExtendBulk'
                                        ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                        : onLeaveActionDialog.action === 'OnServiceLive' || onLeaveActionDialog.action === 'OnServiceLiveBulk'
                                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                            : (onLeaveActionDialog.action || '').includes('Return')
                                                ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                                : onLeaveActionDialog.action === 'Extend' || onLeaveActionDialog.action === 'ExtendBulk'
                                                    ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }
                        >
                            {processingOnLeaveAction === onLeaveActionDialog.asset?._id
                                ? 'Processing...'
                                : onLeaveActionDialog.action === 'TransferBulk'
                                    ? 'Submit transfer'
                                    : onLeaveActionDialog.action === 'OnServiceExtend' || onLeaveActionDialog.action === 'OnServiceExtendBulk'
                                        ? 'Extend'
                                        : onLeaveActionDialog.action === 'OnServiceLive' || onLeaveActionDialog.action === 'OnServiceLiveBulk'
                                            ? 'Live'
                                            : (onLeaveActionDialog.action || '').includes('Return')
                                                ? 'Return'
                                                : onLeaveActionDialog.action === 'Extend' || onLeaveActionDialog.action === 'ExtendBulk'
                                                    ? 'Extend'
                                                    : 'Set to On Duty'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <ParkingExtendModal
                isOpen={parkingExtendModal.isOpen}
                onClose={() => setParkingExtendModal({ isOpen: false, assets: [] })}
                onConfirm={confirmParkingExtend}
                showModeChoice={false}
                currentAsset={parkingExtendModal.assets[0] || null}
                initialAssets={parkingExtendModal.assets}
                submitting={parkingExtendBusy}
            />

            <AssetHeaderChoiceModal
                isOpen={showYourAssetsReturnChoice}
                onClose={() => setShowYourAssetsReturnChoice(false)}
                title="Return"
                subtitle={showYourAssetsParkOnReturnChoice ? 'Park the asset, or return it to the asset controller' : 'Return to asset controller'}
                options={[
                    ...(showYourAssetsParkOnReturnChoice ? [{
                        key: 'leave',
                        label: 'Annual Leave',
                        displayLabel: 'Park asset',
                        onClick: openProfileLeaveModal,
                    }] : []),
                    {
                        key: 'others',
                        label: 'Return to asset controller',
                        displayLabel: 'Return to asset controller',
                        onClick: openProfileReturnModal,
                    },
                ]}
            />

            <TransferAssetModal
                isOpen={profileTransferModal.isOpen}
                onClose={() =>
                    setProfileTransferModal({
                        isOpen: false,
                        actionOption: 'Leave',
                        assets: [],
                        selectedIds: [],
                    })
                }
                asset={
                    profileTransferModal.assets.find((asset) =>
                        (profileTransferModal.selectedIds || []).some(
                            (id) => String(id) === String(asset._id || asset.id),
                        ),
                    ) ||
                    profileTransferModal.assets[0] ||
                    null
                }
                presetAssets={profileTransferModal.assets}
                initialSelectedAssetIds={profileTransferModal.selectedIds}
                initialActionOption={profileTransferModal.actionOption}
                initialTransferMode={
                    profileTransferModal.assets.length > 1 ? 'bulk' : 'individual'
                }
                hideModeToggle={profileTransferModal.assets.length > 1}
                lockActionOption
                isAssetController={Boolean(viewerIsAssetController || isAssetController)}
                isAssignedUser={Boolean(
                    loggedInEmployeeId &&
                    employee?._id &&
                    String(loggedInEmployeeId) === String(employee._id),
                )}
                onUpdate={() => {
                    setSelectedYourAssets([]);
                    setSelectedCompanyAssets([]);
                    if (fetchEmployee) fetchEmployee();
                }}
            />

            <ReturnAssetModal
                isOpen={profileReturnModal.isOpen}
                onClose={() => setProfileReturnModal({ isOpen: false, assets: [], selectedIds: [] })}
                asset={
                    profileReturnModal.assets.find((asset) =>
                        (profileReturnModal.selectedIds || []).some(
                            (id) => String(id) === String(asset._id || asset.id),
                        ),
                    ) ||
                    profileReturnModal.assets[0] ||
                    null
                }
                presetAssets={profileReturnModal.assets}
                initialSelectedAssetIds={profileReturnModal.selectedIds}
                hideModeToggle={profileReturnModal.assets.length > 1}
                canUseBulkReturnUi={Boolean(
                    loggedInEmployeeId &&
                    employee?._id &&
                    String(loggedInEmployeeId) === String(employee._id),
                )}
                handoverTarget={
                    typeof handoverTarget === 'object' ? handoverTarget : null
                }
                isAssigneeSelf={Boolean(
                    loggedInEmployeeId &&
                    employee?._id &&
                    String(loggedInEmployeeId) === String(employee._id),
                )}
                isAssetController={Boolean(viewerIsAssetController || isAssetController)}
                headerTitle="Return to asset controller"
                onUpdate={() => {
                    setSelectedYourAssets([]);
                    setSelectedCompanyAssets([]);
                    if (fetchEmployee) fetchEmployee();
                }}
            />

            <AlertDialog
                open={pendingRespondConfirm.isOpen}
                onOpenChange={(open) =>
                    !open && setPendingRespondConfirm({ isOpen: false, action: null, mode: null })
                }
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {pendingRespondConfirm.action === 'Accept' ? 'Accept' : 'Reject'}{' '}
                            selected pending assignment(s)?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {pendingRespondConfirm.action === 'Accept' ? (
                                <>
                                    Accepted assets will show status <strong>Assigned</strong> for this
                                    employee.
                                </>
                            ) : (
                                <>
                                    Rejected assets return to the previous employee when applicable, or
                                    become <strong>Unassigned</strong>.
                                </>
                            )}{' '}
                            This will process{' '}
                            <strong>{selectedPendingYourAssets.length}</strong> asset(s).
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={processingPendingRespond}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={processingPendingRespond}
                            className={
                                pendingRespondConfirm.action === 'Accept'
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    : 'bg-rose-600 hover:bg-rose-700 text-white'
                            }
                            onClick={async (e) => {
                                e.preventDefault();
                                await executeBulkPendingRespond(pendingRespondConfirm.action);
                            }}
                        >
                            {processingPendingRespond
                                ? 'Processing…'
                                : pendingRespondConfirm.action === 'Accept'
                                    ? 'Confirm Accept'
                                    : 'Confirm Reject'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <FinePayChoiceModal
                isOpen={finePayChoiceOpen}
                fineId={finePayChoiceFine?.fineId || ''}
                showEmployeePay
                employeePayLabel="Employee Pay"
                employeePayHint="Salary or cash. Marks Paid Employee. Emails the receipt to the employee. No Zoho entry."
                onClose={() => {
                    setFinePayChoiceOpen(false);
                    setFinePayChoiceFine(null);
                }}
                onExpenseRefund={() => {
                    const selected = finePayChoiceFine;
                    setFinePayChoiceOpen(false);
                    setFinePayChoiceFine(null);
                    if (selected) startCompanyFineRefund([selected]);
                }}
                onVendorCredit={() => {
                    setFinePayChoiceOpen(false);
                    setFineVendorCreditOpen(true);
                }}
                onEmployeePay={() => {
                    setFinePayChoiceOpen(false);
                    setFineEmployeePayOpen(true);
                }}
            />

            <FineEmployeePayModal
                isOpen={fineEmployeePayOpen}
                fine={finePayChoiceFine}
                employeeId={employeeId}
                onClose={() => {
                    setFineEmployeePayOpen(false);
                    setFinePayChoiceFine(null);
                }}
                onSuccess={() => {
                    setFineEmployeePayOpen(false);
                    setFinePayChoiceFine(null);
                    setSelectedFinesForPayment([]);
                    refreshEmployeePayments();
                }}
            />

            <FinePayChoiceModal
                isOpen={loanPayChoiceOpen}
                title={String(loanPayChoiceLoan?.type || '').trim() === 'Advance' ? 'Pay Advance' : 'Pay Loan'}
                fineId={loanPayChoiceLoan?.loanId || ''}
                showVendorCredit={false}
                showEmployeePay
                employeePayLabel="Employee Pay"
                employeePayHint="Salary or cash. Marks Paid Employee. Emails the receipt to the employee. No Zoho entry."
                onClose={() => {
                    setLoanPayChoiceOpen(false);
                    setLoanPayChoiceLoan(null);
                }}
                onExpenseRefund={() => {
                    const selected = loanPayChoiceLoan;
                    setLoanPayChoiceOpen(false);
                    if (selected) startLoanCompanyRefund([selected]);
                }}
                onEmployeePay={() => {
                    setLoanPayChoiceOpen(false);
                    setLoanEmployeePayOpen(true);
                }}
            />

            <LoanEmployeePayModal
                isOpen={loanEmployeePayOpen}
                loan={loanPayChoiceLoan}
                employeeId={employeeId}
                employee={employee}
                onClose={() => {
                    setLoanEmployeePayOpen(false);
                    setLoanPayChoiceLoan(null);
                }}
                onSuccess={() => {
                    setLoanEmployeePayOpen(false);
                    setLoanPayChoiceLoan(null);
                    refreshEmployeePayments();
                }}
            />

            <FineVendorCreditModal
                isOpen={fineVendorCreditOpen}
                fine={finePayChoiceFine}
                employeeId={employeeId}
                getFineBalance={getFineFilteredBalance}
                onClose={() => {
                    setFineVendorCreditOpen(false);
                    setFinePayChoiceFine(null);
                }}
                onSuccess={() => {
                    setFineVendorCreditOpen(false);
                    setFinePayChoiceFine(null);
                    setSelectedFinesForPayment([]);
                    refreshEmployeePayments();
                }}
            />

            <FineCompanyRefundModal
                isOpen={fineCompanyRefundOpen}
                employee={employee}
                employeeId={employeeId}
                fines={fineCompanyRefundFines}
                loans={loanCompanyRefundLoans}
                getFineBalance={getFineFilteredBalance}
                getLoanBalance={getLoanRepaymentBalance}
                onClose={() => {
                    setFineCompanyRefundOpen(false);
                    setFineCompanyRefundFines([]);
                    setLoanCompanyRefundLoans([]);
                }}
                onSuccess={() => {
                    setFineCompanyRefundOpen(false);
                    setFineCompanyRefundFines([]);
                    setLoanCompanyRefundLoans([]);
                    setSelectedFinesForPayment([]);
                    refreshEmployeePayments();
                }}
            />
        </div >
    );
}



