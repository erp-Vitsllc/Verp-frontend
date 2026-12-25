import {
    buildCompanyDocumentExpiryPath,
    resolveCompanyExpiryTabFromExtra1,
} from '@/utils/expiryNotificationFallbacks';
import {
    buildCompanyActivationIncompletePath,
    COMPANY_ACTIVATION_INCOMPLETE_TYPE,
} from '@/utils/companyActivationIncompleteNotifications';
import {
    buildEmployeeProfileIncompletePath,
    PROFILE_INCOMPLETE_TYPE,
} from '@/utils/employeeProfileIncompleteNotifications';
import {
    buildCompanyPathWithFocus,
    buildEmployeePathWithFocus,
    extractNotificationLabelText,
    resolveCompanyFocusCardFromText,
    resolveCompanyOwnerDocFocusCard,
} from '@/utils/notificationFocusNavigation';
import { shortenUrlsForDisplay } from '@/utils/shortenUrlsForDisplay';
import { buildAssetNotificationPath, buildVehicleDetailPath, parseAssetNotificationMeta, resolveVehicleExpiryFocusFromLabel, resolveVehicleExpiryTabFromLabel } from '@/utils/assetNotificationRouting';
import { buildFineNotificationPath } from '@/utils/fineNotificationRouting';
import { buildRewardNotificationPath } from '@/utils/rewardNotificationRouting';
import { buildLoanNotificationPath } from '@/utils/loanNotificationRouting';
import { buildEmployeeHubDashboardPath, isEmployeeHubRequestItem } from '@/utils/employeeHubRequest';
import {
    buildLeaveDashboardNotificationPath,
    isLeaveDashboardNotification,
} from '@/app/HRM/Leave/utils/leaveNotificationRouting';
import { attendanceRequestMarkHref } from '@/app/HRM/Attendance/utils/markAttendanceHref';
import { notificationModulePendingPath } from '@/utils/notificationPendingSectionPath';

/** Subtitle after "Requester •" in My Requests modals when `extra1` is empty (e.g. notice without reason). */
export function myRequestNotificationSecondaryText(item) {
    if (!item || typeof item !== 'object') return '';
    const e1 = String(item.extra1 || '').trim();
    if (e1) return shortenUrlsForDisplay(e1);
    // if (String(item.type || '').trim() === 'Notice Request') {
    //     const e2 = String(item.extra2 || '').trim();
    //     if (e2) return shortenUrlsForDisplay(`Notice period: ${e2}`);
    //     return 'Open your profile to view this notice request.';
    // }
    return shortenUrlsForDisplay('');
}

const extractExpiryReminderLabel = (extra1 = '') => {
    const raw = String(extra1 || '').trim();
    const prefix = 'Expiry follow-up required:';
    const withoutPrefix = raw.toLowerCase().startsWith(prefix.toLowerCase())
        ? raw.slice(prefix.length).trim()
        : raw;
    return withoutPrefix.replace(/\s*\(Exp:\s*[^)]+\)\s*$/i, '').trim();
};

export const resolveEmployeeExpiryTabFromExtra1 = (extra1 = '') => {
    const label = extractExpiryReminderLabel(extra1).toLowerCase();
    if (label.includes('contract')) return 'work-details';

    // Basic-details document cards
    const basicCardExpiryLabels = [
        'passport',
        'visit visa',
        'employment visa',
        'spouse visa',
        'emirates id',
        'labour card',
        'medical insurance',
        'driving license',
    ];
    if (basicCardExpiryLabels.some((x) => label.includes(x))) return 'basic';

    const openDocs =
        label.includes('document with expiry') ||
        label.includes('document with expires') ||
        label.includes('document expiry date') ||
        label.includes('document with expiry date') ||
        label.includes('ejari') ||
        label.includes('moa') ||
        label.includes('memo');
    if (openDocs) return 'documents';

    if (
        label.includes('passport') ||
        label.includes('visa') ||
        label.includes('emirates') ||
        label.includes('labour') ||
        label.includes('medical') ||
        label.includes('driving')
    ) {
        return 'basic';
    }
    if (label.includes('document') || label.includes('insurance')) return 'documents';
    // Any remaining expiry item is treated as document-card expiry by default.
    return 'documents';
};

const resolveEmployeeTabFromText = (text = '') => {
    const t = String(text || '').toLowerCase();
    if (!t) return { tab: 'basic' };

    if (t.includes('certificate')) return { tab: 'salary', salaryAction: 'Certificate' };

    // Explicit document-expiry style phrases should always open Documents.
    if (
        t.includes('document with expiry') ||
        t.includes('document with expires') ||
        t.includes('document expiry date') ||
        t.includes('document with expiry date')
    ) {
        return { tab: 'documents' };
    }

    if (
        t.includes('salary') ||
        t.includes('bank') ||
        t.includes('iban') ||
        t.includes('swift') ||
        t.includes('account number') ||
        t.includes('account name')
    ) {
        return { tab: 'salary' };
    }

    if (t.includes('education')) return { tab: 'personal', subTab: 'education' };
    if (t.includes('experience')) return { tab: 'personal', subTab: 'experience' };
    if (t.includes('personal') || t.includes('emergency contact') || t.includes('address'))
        return { tab: 'personal', subTab: 'personal-info' };

    if (
        t.includes('passport') ||
        t.includes('visa') ||
        t.includes('emirates') ||
        t.includes('labour') ||
        t.includes('medical') ||
        t.includes('driving') ||
        t.includes('basic details') ||
        t.includes('basic detail')
    ) {
        return { tab: 'basic' };
    }

    if (
        t.includes('document') ||
        t.includes('moa') ||
        t.includes('memo') ||
        t.includes('insurance') ||
        t.includes('ejari')
    ) {
        return { tab: 'documents' };
    }

    if (t.includes('training')) return { tab: 'training' };
    if (t.includes('work')) return { tab: 'work-details' };
    return { tab: 'basic' };
};

const parseMeta = (extra3) => {
    if (!extra3) return null;
    try {
        return typeof extra3 === 'string' ? JSON.parse(extra3) : extra3;
    } catch {
        return null;
    }
};

/** Lowercase label text from "Not renew pending: …" plus meta.label for routing. */
const extractCompanyNotRenewLabelText = (item, meta) => {
    const raw = String(item?.extra1 || '').trim();
    const lower = raw.toLowerCase();
    let stripped = lower;
    for (const prefix of ['not renew pending:', 'not renew rejected:']) {
        if (lower.startsWith(prefix)) {
            stripped = lower.slice(prefix.length).trim();
            break;
        }
    }
    const fromMeta = String(meta?.label || '').trim().toLowerCase();
    return `${stripped} ${fromMeta}`.trim();
};

const buildEmployeeNotRenewPath = (item, meta) => {
    const empKey = item.targetEmployeeId || item.id;
    if (!empKey) return '';
    const kind = String(meta?.kind || '').trim();
    const labelText = `${item?.extra1 || ''} ${meta?.label || ''}`;
    const labelForFocus = meta?.label || labelText;
    if (kind === 'manualDocument') {
        return buildEmployeePathWithFocus(
            `/emp/${encodeURIComponent(String(empKey))}?tab=documents&docStatusTab=live`,
            labelForFocus,
        );
    }
    if (kind === 'visa') {
        return buildEmployeePathWithFocus(`/emp/${encodeURIComponent(String(empKey))}?tab=basic`, 'Visa');
    }
    if (kind === 'passport' || kind === 'emiratesId' || kind === 'labourCard' || kind === 'medicalInsurance' || kind === 'drivingLicense') {
        const kindLabel =
            kind === 'passport'
                ? 'Passport'
                : kind === 'emiratesId'
                  ? 'Emirates ID'
                  : kind === 'labourCard'
                    ? 'Labour Card'
                    : kind === 'medicalInsurance'
                      ? 'Medical Insurance'
                      : 'Driving License';
        return buildEmployeePathWithFocus(`/emp/${encodeURIComponent(String(empKey))}?tab=basic`, kindLabel);
    }
    if (
        labelText.includes('passport') ||
        labelText.includes('visa') ||
        labelText.includes('emirates') ||
        labelText.includes('labour') ||
        labelText.includes('medical') ||
        labelText.includes('driving')
    ) {
        return buildEmployeePathWithFocus(`/emp/${encodeURIComponent(String(empKey))}?tab=basic`, labelForFocus);
    }
    if (
        labelText.includes('document with expiry') ||
        labelText.includes('moa') ||
        labelText.includes('memo') ||
        labelText.includes('document')
    ) {
        return buildEmployeePathWithFocus(
            `/emp/${encodeURIComponent(String(empKey))}?tab=documents&docStatusTab=live`,
            labelForFocus,
        );
    }
    return buildEmployeePathWithFocus(
        `/emp/${encodeURIComponent(String(empKey))}?tab=documents&docStatusTab=live`,
        labelForFocus,
    );
};

const buildCompanyNotRenewPath = (item, meta) => {
    if (meta?.companyLink) {
        try {
            const link = String(meta.companyLink).trim();
            if (link.startsWith('/Company/')) return link;
            const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
            const u = new URL(link, base);
            if (u.pathname.startsWith('/Company/')) {
                return `${u.pathname}${u.search}`;
            }
        } catch {
            /* fall through to kind/label routing */
        }
    }

    const companyKey = item.targetEmployeeId || item.id;
    if (!companyKey) return '';
    const kind = String(meta?.kind || '').trim();
    const labelText = extractCompanyNotRenewLabelText(item, meta);
    const docStatusQuery = labelText.includes('memo')
        ? '&docStatusTab=memo'
        : labelText.includes('certificate')
            ? '&docStatusTab=certificate'
            : '';

    if (kind === 'ownerDoc') {
        const ownerIdx = Number.isInteger(meta?.ownerIndex) && meta.ownerIndex >= 0 ? meta.ownerIndex : null;
        const focusCard = resolveCompanyOwnerDocFocusCard(meta?.docKey);
        let path = `/Company/${encodeURIComponent(String(companyKey))}?tab=owner`;
        return buildCompanyPathWithFocus(path, { focusCard, ownerTab: ownerIdx });
    }
    if (kind === 'tradeLicense' || kind === 'establishmentCard') {
        const focusCard = kind === 'tradeLicense' ? 'tradeLicense' : 'establishmentCard';
        return buildCompanyPathWithFocus(
            `/Company/${encodeURIComponent(String(companyKey))}?tab=basic`,
            { focusCard },
        );
    }
    // User-requested mapping: Ejari follows company basic details; documents/insurance go to Documents tab.
    if (kind === 'ejari') {
        return buildCompanyPathWithFocus(
            `/Company/${encodeURIComponent(String(companyKey))}?tab=basic`,
            { focusCard: 'ejari' },
        );
    }
    if (kind === 'document' || kind === 'insurance') {
        return `/Company/${encodeURIComponent(String(companyKey))}?tab=others${docStatusQuery}`;
    }
    if (
        labelText.includes('trade license') ||
        labelText.includes('establishment card')
    ) {
        const focusCard = labelText.includes('trade license') ? 'tradeLicense' : 'establishmentCard';
        return buildCompanyPathWithFocus(
            `/Company/${encodeURIComponent(String(companyKey))}?tab=basic`,
            { focusCard },
        );
    }
    if (
        labelText.includes('passport') ||
        labelText.includes('visa') ||
        labelText.includes('emirates') ||
        labelText.includes('labour') ||
        labelText.includes('medical') ||
        labelText.includes('driving')
    ) {
        const focusCard = resolveCompanyFocusCardFromText(labelText);
        return buildCompanyPathWithFocus(
            `/Company/${encodeURIComponent(String(companyKey))}?tab=owner`,
            { focusCard },
        );
    }
    if (labelText.includes('ejari')) {
        return buildCompanyPathWithFocus(
            `/Company/${encodeURIComponent(String(companyKey))}?tab=basic`,
            { focusCard: 'ejari' },
        );
    }
    if (
        labelText.includes('document with expiry') ||
        labelText.includes('moa') ||
        labelText.includes('memo') ||
        labelText.includes('ejari') ||
        labelText.includes('insurance')
    ) {
        return `/Company/${encodeURIComponent(String(companyKey))}?tab=others${docStatusQuery}`;
    }
    return `/Company/${encodeURIComponent(String(companyKey))}?tab=others${docStatusQuery}`;
};

/**
 * Returns exact destination path for a dashboard notification item.
 * Falls back to /dashboard request focus when no specific detail route exists.
 */
export const buildDashboardNotificationPath = (item) => {
    if (!item || typeof item !== 'object') return '';
    const earlyMeta = parseMeta(item.extra3);
    const sickStatus = String(earlyMeta?.requestedStatusKey || item.requestedStatusKey || '').trim();
    const sickText = `${item.extra2 || ''} ${item.message || ''}`.toLowerCase();
    if (sickStatus === 'sick_leave' || sickText.includes('sick leave')) {
        const day = [earlyMeta?.date, earlyMeta?.from, item.leaveRequestFromDate, item.date, item.extra1, item.extra2]
            .map((value) => {
                const match = String(value || '').match(/\d{4}-\d{2}-\d{2}/);
                return match ? match[0] : '';
            })
            .find(Boolean);
        return attendanceRequestMarkHref({
            date: day || '',
            staffType: earlyMeta?.staffType || item.staffType || 'office',
            attendanceId: earlyMeta?.attendanceId || item.requestObjectId || item.id || item.dashboardActionId || '',
            employeeId: earlyMeta?.employeeMongoId || item.employeeMongoId || item.subjectMongoId || item.targetEmployeeId || '',
            kind: 'leave',
            type: 'Attendance Leave Request',
        });
    }
    if (isLeaveDashboardNotification(item)) {
        return buildLeaveDashboardNotificationPath(item);
    }
    if (isEmployeeHubRequestItem(item)) {
        return buildEmployeeHubDashboardPath(item);
    }
    const typeRaw = String(item.type || item.requestType || '').trim();
    const type = typeRaw.toLowerCase();

    if (typeRaw === 'Task Manager') {
        const modulePath = notificationModulePendingPath(item);
        if (modulePath) return modulePath;
        const meta = parseMeta(item.extra3);
        if (String(meta?.module || '').trim().toLowerCase() === 'general') return '/task-manager';
        return '';
    }

    if (typeRaw === 'Inventory Bill Draft') {
        const meta = parseMeta(item.extra3);
        const path = String(meta?.path || '').trim();
        if (path.startsWith('/inventory/')) return path;
        const id = item.id || item.requestId;
        return id ? `/inventory/bills?bill=${encodeURIComponent(id)}` : '/inventory/bills';
    }

    if (typeRaw === 'Work Order Project' || typeRaw === 'Work Order Checklist' || typeRaw === 'Work Order LPO' || typeRaw === 'Work Order LPO Attachment' || typeRaw === 'Work Order LPO Approval' || typeRaw === 'Work Order Actual BOQ' || typeRaw === 'Work Order Actual BOQ Update' || typeRaw === 'Work Order MR' || typeRaw === 'Work Order MOM' || /^Work Order MR \d+$/.test(typeRaw)) {
        const meta = parseMeta(item.extra3);
        const path = String(meta?.path || '').trim();
        if (path.startsWith('/production/work-order')) return path;
        return '/production/work-order';
    }

    if (item.type === 'Document Expiry Reminder') {
        if (!item.id) return '';
        return buildCompanyDocumentExpiryPath(item.id, item.extra1, item.extra3);
    }

    if (item.type === COMPANY_ACTIVATION_INCOMPLETE_TYPE) {
        if (!item.id) return '';
        return buildCompanyActivationIncompletePath(item.id, item.extra3);
    }

    if (item.type === PROFILE_INCOMPLETE_TYPE) {
        const empKey = item.targetEmployeeId || item.id;
        if (!empKey) return '';
        return buildEmployeeProfileIncompletePath(empKey, item.extra3);
    }

    if (item.type === 'Card Deleted Progress') {
        const meta = parseMeta(item.extra3);
        const entityType = String(meta?.entityType || '').toLowerCase();
        const entityKey = meta?.entityDisplayId || item.targetEmployeeId || item.subjectName;
        if (!entityKey) return '';
        if (entityType === 'company') {
            const focusCard = resolveCompanyFocusCardFromText(
                [meta?.cardKey, item.extra1, item.extra2].filter(Boolean).join(' '),
            );
            return buildCompanyPathWithFocus(`/Company/${encodeURIComponent(String(entityKey))}`, {
                focusCard: focusCard || 'basicDetails',
            });
        }
        const textParts = [meta?.cardKey, item.extra1, item.extra2].filter(Boolean).join(' ');
        const match = resolveEmployeeTabFromText(textParts);
        let path = `/emp/${encodeURIComponent(String(entityKey))}?tab=${encodeURIComponent(match.tab)}`;
        if (match.subTab) path += `&subTab=${encodeURIComponent(match.subTab)}`;
        return buildEmployeePathWithFocus(path, textParts);
    }

    if (item.type === 'Employee Document Expiry Reminder') {
        const empKey = item.targetEmployeeId || item.id;
        if (!empKey) return '';
        const tab = resolveEmployeeExpiryTabFromExtra1(item.extra1);
        let path = `/emp/${encodeURIComponent(String(empKey))}?tab=${encodeURIComponent(tab)}`;
        if (tab === 'documents') {
            path += '&docStatusTab=live';
        }
        return buildEmployeePathWithFocus(path, extractNotificationLabelText(item.extra1));
    }

    if (type === 'profile hr submit reminder') {
        const meta = parseMeta(item.extra3);
        if (String(meta?.entityKind || '').toLowerCase() === 'company') {
            const companyKey = meta?.companyMongoId || item.id;
            if (!companyKey) return '';
            return buildCompanyPathWithFocus(`/Company/${encodeURIComponent(String(companyKey))}`, {
                focusCard: 'basicDetails',
            });
        }
        const empKey = meta?.employeeId || item.targetEmployeeId;
        if (!empKey) return '';
        return buildEmployeePathWithFocus(
            `/emp/${encodeURIComponent(String(empKey))}?tab=basic`,
            item.extra2 || '',
        );
    }

    if (type.includes('company activation')) {
        const companyKey = item.targetEmployeeId || item.extra2 || item.id;
        if (!companyKey) return '';
        const focusCard = resolveCompanyFocusCardFromText(
            [item.extra1, item.extra2, item.type].filter(Boolean).join(' '),
        );
        return buildCompanyPathWithFocus(`/Company/${encodeURIComponent(String(companyKey))}`, {
            focusCard: focusCard || 'basicDetails',
        });
    }

    if (type.includes('employee document not renew')) {
        const meta = parseMeta(item.extra3);
        return buildEmployeeNotRenewPath(item, meta);
    }

    if (type.includes('company document not renew')) {
        const meta = parseMeta(item.extra3);
        return buildCompanyNotRenewPath(item, meta);
    }

    if (type.includes('profile')) {
        const empKey = item.targetEmployeeId || item.extra1 || item.id;
        if (!empKey) return '';
        const textParts = [
            item.extra1 || '',
            item.extra2 || '',
            typeof item.extra3 === 'string' ? item.extra3 : JSON.stringify(item.extra3 || {}),
            item.type || '',
        ].join(' ');
        const match = resolveEmployeeTabFromText(textParts);
        let path = `/emp/${encodeURIComponent(String(empKey))}?tab=${encodeURIComponent(match.tab)}`;
        if (match.subTab) path += `&subTab=${encodeURIComponent(match.subTab)}`;
        if (match.salaryAction) path += `&salaryAction=${encodeURIComponent(match.salaryAction)}`;
        return buildEmployeePathWithFocus(path, textParts);
    }

    if (type.includes('probation')) {
        const empKey = item.targetEmployeeId || item.id;
        return empKey ? `/emp/${encodeURIComponent(String(empKey))}?tab=work-details` : '';
    }

    if (type.includes('left user')) {
        const empKey = item.targetEmployeeId || item.subjectEmployeeId || item.id;
        return empKey
            ? `/emp/${encodeURIComponent(String(empKey))}?tab=work&subTab=work-details`
            : '';
    }

    if (type.includes('notice')) {
        const empKey = item.targetEmployeeId || item.employeeId || item.id;
        return empKey ? `/emp/${encodeURIComponent(String(empKey))}?tab=work-details` : '';
    }

    if (type.includes('loan') || type === 'advance' || type.includes('loan/advance') || type.includes('loan and advance')) {
        return buildLoanNotificationPath(item) || '';
    }
    if (typeRaw === 'Salary Enrollment' || type.includes('salary enrollment')) {
        const meta = parseMeta(item.extra3);
        const employeeId =
            meta?.employeeId ||
            item.subjectEmployeeId ||
            item.targetEmployeeId ||
            '';
        if (employeeId) return `/HRM/Salary/enroll/${encodeURIComponent(employeeId)}`;
        return '/HRM/Salary';
    }
    if (typeRaw === 'Salary DMF Approval' || type.includes('salary dmf')) {
        const meta = parseMeta(item.extra3);
        if (meta?.href) return meta.href;
        if (meta?.monthKey) return `/HRM/Salary/${encodeURIComponent(meta.monthKey)}`;
        const employeeId =
            meta?.employeeId ||
            item.subjectEmployeeId ||
            item.targetEmployeeId ||
            '';
        if (employeeId) return `/HRM/Salary/enroll/${encodeURIComponent(employeeId)}`;
        return '/HRM/Salary';
    }
    if (
        type.includes('attendance leave') ||
        type.includes('attendance') ||
        type.includes('flexible ot') ||
        type.includes('hour approval')
    ) {
        let meta = {};
        try {
            meta =
                typeof item.extra3 === 'string' && item.extra3
                    ? JSON.parse(item.extra3)
                    : item.extra3 && typeof item.extra3 === 'object'
                      ? item.extra3
                      : {};
        } catch {
            meta = {};
        }
        const dateKey = (value) => {
            const match = String(value || '').match(/\d{4}-\d{2}-\d{2}/);
            return match ? match[0] : '';
        };
        const nextDay =
            meta.confirmNextDay === true || item.confirmNextDay === true
                ? dateKey(meta.targetDate || item.targetDate)
                : '';
        const day =
            nextDay ||
            [
                meta.date,
                meta.from,
                item.leaveRequestFromDate,
                item.date,
                item.extra1,
                item.extra2,
                item.message,
            ]
                .map(dateKey)
                .find(Boolean);
        return attendanceRequestMarkHref({
            date: day || '',
            staffType: meta.staffType || item.staffType || 'office',
            attendanceId:
                meta.attendanceId ||
                item.requestObjectId ||
                item.id ||
                item.dashboardActionId ||
                '',
            employeeId:
                meta.employeeMongoId ||
                item.employeeMongoId ||
                item.subjectMongoId ||
                item.targetEmployeeId ||
                '',
            kind: meta.leaveRequestKind || meta.kind || item.leaveRequestKind || '',
            type: typeRaw,
        });
    }
    if (type.includes('reward')) {
        const path = buildRewardNotificationPath(item);
        return path || '';
    }
    if (type.includes('fine')) {
        const path = buildFineNotificationPath(item);
        return path || '';
    }

    if (type.includes('utility bill payment') || type.includes('utility entry status')) {
        const path = buildAssetNotificationPath(item);
        if (path) return path;
        return '/HRM/Asset/UtilityBills';
    }

    if (type.includes('responsibility')) return '/Settings/FlowChart';
    if (type.includes('payment')) return '/Accounts/Payments';

    if (type.includes('vehicle document expiry')) {
        const vehicleId = item.id || item.requestId;
        if (!vehicleId) return '';
        const meta = parseAssetNotificationMeta(item.extra3);
        const label = String(item.extra1 || '').replace(/^Expiry follow-up required:\s*/i, '').replace(/\s*\(Exp:[^)]+\)\s*$/i, '').trim();
        const tab = meta?.vehicleTab || resolveVehicleExpiryTabFromLabel(label);
        const focusCard = meta?.focusCard || resolveVehicleExpiryFocusFromLabel(label);
        return buildVehicleDetailPath(vehicleId, { tab, focusCard });
    }

    if (
        type.includes('vehicle service request') ||
        type.includes('vehicle profile activation') ||
        type.includes('vehicle profile edit') ||
        type.includes('vehicle profile incomplete') ||
        type.includes('vehicle handover images missing') ||
        type.includes('vehicle assignment photo review') ||
        type.includes('vehicle inspection') ||
        type.includes('vehicle mortgage') ||
        type.includes('vehicle disposition')
    ) {
        const path = buildAssetNotificationPath(item);
        if (path) return path;
    }

    if (type.startsWith('asset') || typeRaw === 'Asset Overdue') {
        const path = buildAssetNotificationPath(item);
        if (path) return path;
    }

    const requestId = item.actionId || item.id;
    if (!requestId) return '';
    const scope = item.scope === 'outgoing' ? 'outgoing' : 'incoming';
    return `/dashboard?scope=${scope}&requestId=${encodeURIComponent(String(requestId))}`;
};

/** HRM dashboard document-expiry modal → employee profile (same tab + scroll target as bell notifications). */
export function buildEmployeeProfilePathForExpiryDoc(empKey, documentLabel = '') {
    if (!empKey) return '';
    const label = String(documentLabel || 'Document').trim();
    const syntheticExtra1 = `Expiry follow-up required: ${label} (Exp: 01.01.2030)`;
    const tab = resolveEmployeeExpiryTabFromExtra1(syntheticExtra1);
    let path = `/emp/${encodeURIComponent(String(empKey))}?tab=${encodeURIComponent(tab)}`;
    if (tab === 'documents') {
        path += '&docStatusTab=live';
    }
    return buildEmployeePathWithFocus(path, label);
}

/** Company list → profile from a document-expiry modal row (`compId`, `name`, `date`, optional `ownerTabIndex`). */
export function buildCompanyExpiryModalRowPath(doc) {
    if (!doc || doc.compId == null || doc.compId === '') return '';
    const name = String(doc.name || '').trim() || 'Document';
    const dt = doc.date ? new Date(doc.date) : null;
    const exp =
        dt && !Number.isNaN(dt.getTime())
            ? dt.toLocaleDateString('en-GB')
            : new Date().toLocaleDateString('en-GB');
    const extra1 = `Expiry follow-up required: ${name} (Exp: ${exp})`;
    let extra3 = null;
    if (Number.isInteger(doc.ownerTabIndex) && doc.ownerTabIndex >= 0) {
        extra3 = JSON.stringify({ ownerTabIndex: doc.ownerTabIndex });
    }
    return buildCompanyDocumentExpiryPath(String(doc.compId), extra1, extra3);
}

export { resolveCompanyExpiryTabFromExtra1 };
