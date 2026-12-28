'use client';

import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { FileText, Download, Edit2, RotateCcw, Trash2, Plus, Upload, Ban, Bell } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { crudAccess, getUserPermissions, isAdmin as isAdminUser } from '@/utils/permissions';
import { canShowEmployeeRenewNotRenew, canDeleteEmployeeCard, canDeleteEmployeeOldDocumentRow } from '@/utils/employeeActivationSections';
import { isEmployeeLeftUser } from '@/utils/employeeWorkStatus';
import { EMPLOYEE_DOCUMENTS_LIVE_GRANULAR_IDS } from '@/constants/hrmModulePermissions';
import {
    getActiveSalaryHistoryEntry,
    getActiveSalaryOfferLetter,
    getEffectiveSalaryFields,
} from '../../utils/salaryDisplay';
import {
    formatSalaryHistoryPeriodLabel,
    formatSalaryMonthYear,
    sortSalaryHistoryDesc,
} from '@/utils/salaryHistoryUtils';

const SECTIONS = {
    BASIC: 'Basic Details',
    BANK: 'Bank Details',
    BANK_SALARY: 'Bank & Salary Details',
    PERSONAL: 'Education Certificate',
    EXPERIENCE: 'Experience',
    SALARY: 'Salary',
    LABOUR: 'Labour Card',
    OTHER: 'Other Documents',
    DOC_EXPIRY: 'Document With Expiry',
    DOC_NO_EXPIRY: 'Document Without Expiry'
};

const SECTION_ORDER = [
    SECTIONS.BASIC,
    SECTIONS.BANK_SALARY,
    SECTIONS.BANK,
    SECTIONS.PERSONAL,
    SECTIONS.EXPERIENCE,
    SECTIONS.SALARY,
    SECTIONS.LABOUR,
    SECTIONS.OTHER,
    SECTIONS.DOC_EXPIRY,
    SECTIONS.DOC_NO_EXPIRY
];

const formatDate = (date) => {
    if (!date) return '—';
    try {
        const d = new Date(date);
        if (isNaN(d.getTime())) return '—';
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch (e) { return '—'; }
};

const isExpired = (expiryDate) => {
    if (!expiryDate) return false;
    try {
        const exp = new Date(expiryDate);
        exp.setHours(23, 59, 59, 999);
        return exp < new Date();
    } catch (e) { return false; }
};

/** Normalize cost from API / form (number, string, or legacy keys). */
const normalizeStoredCost = (doc) => {
    if (!doc || typeof doc !== 'object') return null;
    const raw = doc.cost ?? doc.Cost ?? doc.value;
    if (raw === null || raw === undefined || raw === '') return null;
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
};

const formatDocumentCost = (cost) => {
    if (cost === null || cost === undefined || cost === '') return '-';
    const n = typeof cost === 'number' ? cost : Number(String(cost).replace(/,/g, ''));
    if (!Number.isFinite(n)) return '-';
    return `${n.toLocaleString()} AED`;
};

const isLabourCardSalaryType = (type) => {
    const t = String(type || '').toLowerCase().trim();
    return t === 'labour card salary' || t.includes('labour card salary');
};

/** Live/current salary — Salary tab only, not Documents → Live. */
const isLiveSalaryDocumentType = (type) => {
    const t = String(type || '').toLowerCase().trim();
    return (
        t === 'current salary' ||
        t.includes('salary increment letter') ||
        t.includes('current salary')
    );
};

/** Archived previous salary after increment — Documents → Old only. */
const isArchivedPreviousSalaryType = (type) => {
    const t = String(type || '').toLowerCase().trim();
    return (
        t.startsWith('previous salary') ||
        t.startsWith('salary (') ||
        t.startsWith('salary attachment (') ||
        t.includes('salary offer letter')
    );
};

const isArchivedPreviousSalaryRecord = (doc = {}) =>
    isArchivedPreviousSalaryType(doc?.type);

/** Offer-letter-only archive row (no period/amounts) — duplicate of the main Previous Salary row after first increment. */
const isRedundantOfferLetterSalaryArchive = (doc = {}) => {
    const t = String(doc?.type || '').toLowerCase();
    if (!t.includes('offer letter')) return false;
    const hasSalaryAmount =
        Number(doc.basicSalary) > 0 ||
        Number(doc.totalSalary) > 0 ||
        Number(doc.houseRentAllowance) > 0 ||
        Number(doc.otherAllowance) > 0;
    const hasPeriod = Boolean(doc.fromDate || doc.issueDate || doc.toDate || doc.expiryDate);
    return !hasSalaryAmount && !hasPeriod;
};

const archivedSalaryRowHasFile = (row = {}) => {
    const doc = row?.document;
    if (!doc) return false;
    if (typeof doc === 'string') return doc.startsWith('http') || doc.length > 20;
    return Boolean(
        (typeof doc.url === 'string' && doc.url.trim()) ||
            (typeof doc.data === 'string' && doc.data.trim()) ||
            doc.publicId,
    );
};

const mergeRedundantOfferLetterSalaryArchives = (rows) => {
    const orphanLetters = rows.filter(
        (doc) => isRedundantOfferLetterSalaryArchive(doc) && archivedSalaryRowHasFile(doc),
    );
    const merged = rows.map((doc) => {
        if (isRedundantOfferLetterSalaryArchive(doc)) return doc;
        if (!isArchivedPreviousSalaryType(doc?.type)) return doc;
        if (archivedSalaryRowHasFile(doc)) return doc;
        const letter = orphanLetters.find((row) => archivedSalaryRowHasFile(row))?.document;
        return letter ? { ...doc, document: letter } : doc;
    });
    return merged.filter((doc) => !isRedundantOfferLetterSalaryArchive(doc));
};

const isEmployeeArchivedOldRow = (doc) => {
    const reason = String(doc?.archiveReason || '');
    if (reason === 'Replaced' || reason === 'Not Renewed') return true;
    const t = String(doc?.type || '').toLowerCase();
    const d = String(doc?.description || '').toLowerCase();
    return t.includes('previous') || d.includes('not renew');
};

/** Profile cards shown under Basic Details on Live and Old Documents tabs. */
const isBasicDetailsCardDocType = (type) => {
    const t = String(type || '').toLowerCase();
    return (
        t.includes('passport') ||
        t.includes('visa') ||
        t.includes('emirates') ||
        t.includes('ejari') ||
        t.includes('labour') ||
        t.includes('medical') ||
        t.includes('driving')
    );
};

const parseArchivedSalaryComponents = (doc = {}) => {
    if (doc.basicSalary != null || doc.totalSalary != null) return doc;
    const description = String(doc.description || '');
    if (!description) return doc;
    const pick = (label) => {
        const match = description.match(new RegExp(`${label}:\\s*([^,|]+)`, 'i'));
        if (!match) return null;
        const n = Number(String(match[1]).trim());
        return Number.isFinite(n) ? n : null;
    };
    return {
        ...doc,
        basicSalary: pick('Basic'),
        houseRentAllowance: pick('HRA'),
        vehicleAllowance: pick('Vehicle'),
        fuelAllowance: pick('Fuel'),
        otherAllowance: pick('Other'),
        totalSalary: pick('Total'),
    };
};

const sumSalaryComponents = (row = {}) => {
    const parts = [
        row.basicSalary ?? row.basic,
        row.houseRentAllowance,
        row.vehicleAllowance,
        row.fuelAllowance,
        row.otherAllowance,
    ];
    const total = parts.reduce((sum, value) => sum + (Number(value) || 0), 0);
    if (total > 0) return total;
    const explicit = row.totalSalary ?? row.currentSalary;
    return explicit !== null && explicit !== undefined && explicit !== '' ? Number(explicit) : 0;
};

/** Dedupe archived rows vs closed salaryHistory periods. */
const closedSalaryHistoryArchiveKey = (entry) => {
    const from = entry?.fromDate || entry?.issueDate;
    const to = entry?.toDate || entry?.expiryDate;
    const total = entry?.totalSalary ?? entry?.currentSalary ?? sumSalaryComponents(entry);
    const fromKey = from && !Number.isNaN(new Date(from).getTime())
        ? new Date(from).toISOString().slice(0, 10)
        : '';
    const toKey = to && !Number.isNaN(new Date(to).getTime())
        ? new Date(to).toISOString().slice(0, 10)
        : '';
    return `${fromKey}|${toKey}|${total}`;
};

/** Closed salary history rows belong on Old Documents even when not yet copied to oldDocuments[]. */
const sortOldDocumentSalaryRows = (rows = []) => {
    return [...rows]
        .map((row, index) => ({ row, index }))
        .sort((a, b) => {
            const aIsSalary =
                a.row.section === SECTIONS.SALARY || isArchivedPreviousSalaryType(a.row?.type);
            const bIsSalary =
                b.row.section === SECTIONS.SALARY || isArchivedPreviousSalaryType(b.row?.type);
            if (aIsSalary && bIsSalary) {
                const ta = parseDate(a.row.fromDate || a.row.issueDate)?.getTime() ?? 0;
                const tb = parseDate(b.row.fromDate || b.row.issueDate)?.getTime() ?? 0;
                return tb - ta || a.index - b.index;
            }
            return a.index - b.index;
        })
        .map(({ row }) => row);
};

const parseDate = (value) => {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
};

const buildOldSalaryRowsFromClosedHistory = (employee) => {
    const history = Array.isArray(employee?.salaryHistory) ? employee.salaryHistory : [];
    return sortSalaryHistoryDesc(history.filter((entry) => entry?.toDate)).map((entry) => {
            const period = formatSalaryHistoryPeriodLabel(entry);
            const offerLetter = entry?.offerLetter || entry?.attachment || null;
            const vehicleAllowance =
                entry.vehicleAllowance ??
                entry.additionalAllowances?.find((a) => a.type?.toLowerCase().includes('vehicle'))?.amount ??
                null;
            const fuelAllowance =
                entry.fuelAllowance ??
                entry.additionalAllowances?.find((a) => a.type?.toLowerCase().includes('fuel'))?.amount ??
                null;
            return {
                type: `Previous Salary (${period})`,
                description: `Basic: ${entry.basic ?? 0}, HRA: ${entry.houseRentAllowance ?? 0}, Vehicle: ${vehicleAllowance ?? 0}, Fuel: ${fuelAllowance ?? 0}, Other: ${entry.otherAllowance ?? 0}, Total: ${entry.totalSalary ?? 0}`,
                fromDate: entry.fromDate || null,
                toDate: entry.toDate || null,
                issueDate: entry.fromDate || null,
                expiryDate: entry.toDate || null,
                basicSalary: entry.basic ?? null,
                houseRentAllowance: entry.houseRentAllowance ?? null,
                vehicleAllowance,
                fuelAllowance,
                otherAllowance: entry.otherAllowance ?? null,
                totalSalary: entry.totalSalary ?? null,
                currentSalary: entry.totalSalary ?? null,
                document: offerLetter,
                section: SECTIONS.SALARY,
                isSystem: true,
                isArchived: true,
                isFromSalaryHistory: true,
                salaryHistoryId: entry._id || null,
                deleteTarget: {
                    kind: 'closedSalaryHistory',
                    salaryHistoryId: entry._id || null,
                    fromDate: entry.fromDate || null,
                    toDate: entry.toDate || null,
                },
            };
        });
};

/** Manual Add Document rows: only With Expiry / Without Expiry. Salary/labour stay in their own tables. */
const resolveManualDocumentSection = (doc) => {
    if (isLabourCardSalaryType(doc?.type)) return SECTIONS.LABOUR;
    if (isArchivedPreviousSalaryType(doc?.type) || isLiveSalaryDocumentType(doc?.type)) {
        return SECTIONS.SALARY;
    }
    if (doc?.expiryDate) return SECTIONS.DOC_EXPIRY;
    return SECTIONS.DOC_NO_EXPIRY;
};

const documentDisplayName = (doc) => {
    const name = String(doc?.documentName || '').trim();
    return name || '—';
};

/** Old Documents tab: group archived rows into Basic / Salary / Bank / Documents with expiry. */
const resolveArchivedOldDocumentSection = (doc, lowerType) => {
    if (isArchivedPreviousSalaryType(lowerType)) return SECTIONS.SALARY;
    if (lowerType.includes('bank')) return SECTIONS.BANK;
    if (isBasicDetailsCardDocType(lowerType)) return SECTIONS.BASIC;
    if (lowerType.includes('signature')) return SECTIONS.OTHER;
    if (doc?.expiryDate || lowerType.includes('with expiry')) return SECTIONS.DOC_EXPIRY;
    return SECTIONS.DOC_NO_EXPIRY;
};

const findPendingManualNotRenew = (doc, emp) => {
    const list = emp?.pendingNotRenewRequests || [];
    return (
        list.find((p) => {
            if (p.status !== 'pending' || p.kind !== 'manualDocument') return false;
            const id = doc.manualDocItemId;
            if (id && p.documentItemId && String(p.documentItemId) === String(id)) return true;
            return typeof doc.index === 'number' && typeof p.documentIndex === 'number' && p.documentIndex === doc.index;
        }) || null
    );
};

export default function DocumentsTab({
    employee,
    onOpenDocumentModal,
    onRenewDocument,
    onNotRenewDocument,
    onOpenLabourCardModal,
    onOpenLabourRow,
    onViewDocument,
    onEditDocument,
    onDeleteDocument,
    formatDate: formatDateProp,
    viewerIsDesignatedFlowchartHr = false,
    viewerCanSeePendingActivationQueue = false,
    canApprovePendingNotRenew = false,
    empHrRespondSubmitting = false,
    onHrApproveEmpManualNotRenew,
    onHrRejectEmpManualNotRenewOpen,
    documentsTabBackRef,
    canEdit: canEditProp = true,
    canCreate: canCreateProp = true,
}) {
    const searchParams = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();
    const ROWS_PER_SECTION = 10;
    const [sectionPages, setSectionPages] = useState({});
    const [sectionExpanded, setSectionExpanded] = useState({});
    const [expiryTasks, setExpiryTasks] = useState([]);

    const accDocLive = crudAccess('hrm_employees_view_documents_live');
    const accDocOld = crudAccess('hrm_employees_view_documents_old');
    const accDocParent = crudAccess('hrm_employees_view_documents');
    const accEmployeeView = crudAccess('hrm_employees_view');
    const canDocLive = isAdminUser() || accDocLive.view || accDocParent.view || accEmployeeView.view;
    const canDocOld = isAdminUser() || accDocOld.view || accDocParent.view || accEmployeeView.view;

    const userPerm = getUserPermissions();
    const useGranularDocExpiry = EMPLOYEE_DOCUMENTS_LIVE_GRANULAR_IDS.some((id) => userPerm[id] != null);

    /** Single source of truth: URL + access (avoids setState-in-effect lint). */
    const docStatusTab = useMemo(() => {
        const raw = String(searchParams?.get('docStatusTab') || '').trim().toLowerCase();
        let tab = raw === 'old' || raw === 'live' ? raw : 'live';
        if (canDocLive && !canDocOld) return 'live';
        if (!canDocLive && canDocOld) return 'old';
        if (tab === 'old' && !canDocOld) return 'live';
        if (tab === 'live' && !canDocLive) return 'old';
        return tab;
    }, [searchParams, canDocLive, canDocOld]);

    useEffect(() => {
        const employeeId = String(employee?._id || '').trim();
        const employeeCode = String(employee?.employeeId || '').trim();
        if (!employeeId && !employeeCode) {
            setExpiryTasks([]);
            return undefined;
        }
        let cancelled = false;
        axiosInstance.get('/Employee/task-manager/expiry-tasks', {
            params: { employeeId, employeeCode },
            skipToast: true,
        }).then((res) => {
            if (!cancelled) setExpiryTasks(Array.isArray(res.data?.tasks) ? res.data.tasks : []);
        }).catch(() => {
            if (!cancelled) setExpiryTasks([]);
        });
        return () => {
            cancelled = true;
        };
    }, [employee?._id, employee?.employeeId]);

    const expiryTaskForDoc = (doc) => {
        const type = String(doc?.type || '').trim().toLowerCase();
        if (!type) return null;
        return expiryTasks.find((task) => {
            const label = String(task.label || '').toLowerCase();
            return label.includes(type) || type.split(/\s+/).some((part) => part.length > 3 && label.includes(part));
        }) || null;
    };

    const renderExpiryTaskBell = (doc) => {
        if (docStatusTab !== 'live') return null;
        const task = expiryTaskForDoc(doc);
        if (!task?.actionId) return null;
        return (
            <button
                type="button"
                title={task.taskNumber ? `Open task ${task.taskNumber}` : 'Open expiry task'}
                onClick={() => router.push(`/task-manager/${encodeURIComponent(task.actionId)}`)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-amber-50 text-amber-700 hover:bg-amber-100"
            >
                <Bell size={14} />
            </button>
        );
    };

    useEffect(() => {
        const ref = documentsTabBackRef;
        if (!ref) return undefined;
        ref.current = () => {
            if (docStatusTab !== 'old') return false;
            if (typeof window !== 'undefined') {
                const q = new URLSearchParams(window.location.search);
                q.delete('docStatusTab');
                const s = q.toString();
                router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
            }
            return true;
        };
        return () => {
            ref.current = null;
        };
    }, [documentsTabBackRef, docStatusTab, pathname, router]);

    const employeeDocRowAllowed = useCallback(
        (doc) => {
            if (isAdminUser()) return true;

            // Old Documents: single permission gate — show all archived sections together.
            if (docStatusTab === 'old') {
                return canDocOld;
            }

            const v = crudAccess;
            const section = doc.section || SECTIONS.OTHER;
            const tabAccess = accDocLive.view;

            if (useGranularDocExpiry) {
                if (section === SECTIONS.DOC_EXPIRY) return v('hrm_employees_view_documents_live_with_expiry').view;
                if (section === SECTIONS.DOC_NO_EXPIRY) return v('hrm_employees_view_documents_live_without_expiry').view;
            }

            if (section === SECTIONS.BANK || section === SECTIONS.BANK_SALARY) {
                const t = String(doc.type || '').toLowerCase();
                if (isArchivedPreviousSalaryType(t)) {
                    return v('hrm_employees_view_salary').view;
                }
                return v('hrm_employees_view_bank').view;
            }
            if (section === SECTIONS.SALARY || isArchivedPreviousSalaryType(doc.type)) {
                return v('hrm_employees_view_salary').view;
            }
            if (section === SECTIONS.PERSONAL) return v('hrm_employees_view_education').view;
            if (section === SECTIONS.EXPERIENCE) return v('hrm_employees_view_experience').view;
            if (section === SECTIONS.DOC_EXPIRY || section === SECTIONS.DOC_NO_EXPIRY) return tabAccess;
            if (section === SECTIONS.OTHER) {
                const t = String(doc.type || '').toLowerCase();
                if (t.includes('signature')) return v('hrm_employees_view_work').view;
                return tabAccess;
            }
            if (section === SECTIONS.BASIC) {
                const t = String(doc.type || '').toLowerCase();
                if (t.includes('passport')) return v('hrm_employees_view_passport').view;
                if (t.includes('visa')) return v('hrm_employees_view_visa').view;
                if (t.includes('emirates')) return v('hrm_employees_view_emirates_id').view;
                if (t.includes('labour contract')) return v('hrm_employees_view_labour_card').view;
                if (t.includes('labour')) return v('hrm_employees_view_labour_card').view;
                if (t.includes('medical')) return v('hrm_employees_view_medical_insurance').view;
                if (t.includes('driving')) return v('hrm_employees_view_driving_license').view;
                return v('hrm_employees_view_basic').view;
            }
            return tabAccess;
        },
        [docStatusTab, accDocLive.view, accDocOld.view, canDocOld, useGranularDocExpiry],
    );

    const safeFormatDate = (date) => {
        if (formatDateProp) return formatDateProp(date);
        return formatDate(date);
    };

    const docRowId = (doc) => String(doc?._id || doc?.id || '').trim();
    const shortId = (id) => {
        const s = String(id || '').trim();
        if (!s) return '';
        if (s.length <= 10) return s;
        return `${s.slice(0, 6)}…${s.slice(-4)}`;
    };

    const hasDoc = (doc) => {
        if (!doc) return false;
        if (typeof doc === 'string') {
            const s = doc.trim();
            return s.startsWith('http') || s.startsWith('data:') || s.length > 20;
        }
        // Name alone is not a file — require real storage / inline payload
        return !!(doc.url || doc.data || doc.publicId || doc.base64);
    };

    /** Match Basic Details cards: show Live Documents rows when card fields exist, even if attachment is missing. */
    const systemCardHasLiveDetails = (details) => {
        if (!details || typeof details !== 'object') return false;
        return Boolean(
            String(details.number || '').trim() ||
                String(details.idNumber || '').trim() ||
                String(details.provider || '').trim() ||
                details.issueDate ||
                details.expiryDate ||
                details.startDate ||
                details.lastUpdated,
        );
    };

    const getDocObj = (doc, name, typeOverride) => {
        if (!doc) return null;
        const label = typeOverride || name || 'Document';
        const isSignatureDoc = String(label).toLowerCase().includes('signature');
        if (typeof doc === 'string') {
            const fileName = name || 'Document';
            const ext = fileName.split('.').pop().toLowerCase();
            let mime = 'application/pdf';
            if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) mime = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
            return {
                name: fileName,
                data: doc,
                url: doc,
                mimeType: mime,
                type: label,
                ...(isSignatureDoc ? { moduleId: 'hrm_employees_view_work' } : {}),
            };
        }
        let storageKey =
            doc.publicId ||
            (typeof doc.url === 'string' && doc.url.trim() && !doc.url.startsWith('http') ? doc.url.trim() : null);
        // Recover durable key from signed/http storage URLs when publicId was never stored
        if (!storageKey && typeof doc.url === 'string' && doc.url.startsWith('http')) {
            const u = doc.url;
            for (const folder of [
                'employee-documents',
                'company-documents',
                'profile-pictures',
                'signatures',
                'employee-profiles',
                'employee-signatures',
                'asset-documents',
                'asset-invoices',
                'rewards',
                'fines',
                'loans',
            ]) {
                const idx = u.indexOf(folder);
                if (idx !== -1) {
                    try {
                        storageKey = decodeURIComponent(u.substring(idx).split('?')[0]);
                    } catch {
                        storageKey = u.substring(idx).split('?')[0];
                    }
                    break;
                }
            }
        }
        return {
            name: name || doc.name || 'Document',
            data: doc.data || doc.url,
            url: doc.url || doc.data || storageKey,
            publicId: storageKey || doc.publicId,
            mimeType: doc.mimeType || (isSignatureDoc ? 'image/png' : 'application/pdf'),
            type: label,
            ...(isSignatureDoc ? { moduleId: 'hrm_employees_view_work' } : {}),
        };
    };

    // Build flat document list with section and expiry info
    const allDocs = useMemo(() => {
        if (!employee) return [];
        const docs = [];

        const checkIsQueued = (sectionName) => {
            if (!viewerCanSeePendingActivationQueue) return false;
            return (employee?.pendingReactivationChanges || []).some(
                (change) => String(change?.section || '').toLowerCase() === String(sectionName).toLowerCase(),
            );
        };

        const add = (doc, section, sectionNameForQueuedCheck = null) => {
            if (!doc) return;
            const exp = doc.expiryDate;
            const expired = isExpired(exp);
            const isQueued = sectionNameForQueuedCheck ? checkIsQueued(sectionNameForQueuedCheck) : (doc.isQueued || false);
            docs.push({
                ...doc,
                section,
                expired,
                isQueued,
                issueDate: doc.issueDate || doc.startDate,
                cost: normalizeStoredCost(doc)
            });
        };

        // Basic Details — same visibility as Basic tab cards (fields OR attachment)
        if (systemCardHasLiveDetails(employee.passportDetails) || hasDoc(employee.passportDetails?.document)) {
            add({ type: 'Passport', description: employee.passportDetails?.number, expiryDate: employee.passportDetails?.expiryDate, issueDate: employee.passportDetails?.issueDate, document: employee.passportDetails?.document || null, isSystem: true, deleteTarget: { kind: 'passport' } }, SECTIONS.BASIC, 'Passport');
        }
        if (employee.visaDetails) {
            ['visit', 'employment', 'spouse'].forEach(t => {
                const v = employee.visaDetails[t];
                if (systemCardHasLiveDetails(v) || hasDoc(v?.document)) {
                    add({ type: `${t.charAt(0).toUpperCase() + t.slice(1)} Visa`, description: v?.number, expiryDate: v?.expiryDate, issueDate: v?.issueDate, document: v?.document || null, isSystem: true, deleteTarget: { kind: 'visa', visaType: t } }, SECTIONS.BASIC, 'Visa');
                }
            });
        }
        if (systemCardHasLiveDetails(employee.emiratesIdDetails) || hasDoc(employee.emiratesIdDetails?.document)) {
            add({ type: 'Emirates ID', description: employee.emiratesIdDetails?.number, expiryDate: employee.emiratesIdDetails?.expiryDate, issueDate: employee.emiratesIdDetails?.issueDate, document: employee.emiratesIdDetails?.document || null, isSystem: true, deleteTarget: { kind: 'emirates' } }, SECTIONS.BASIC, 'EmiratesId');
        }
        if (systemCardHasLiveDetails(employee.medicalInsuranceDetails) || hasDoc(employee.medicalInsuranceDetails?.document)) {
            add({ type: 'Medical Insurance', description: employee.medicalInsuranceDetails?.provider, expiryDate: employee.medicalInsuranceDetails?.expiryDate, issueDate: employee.medicalInsuranceDetails?.issueDate, document: employee.medicalInsuranceDetails?.document || null, isSystem: true, deleteTarget: { kind: 'medicalInsurance' } }, SECTIONS.BASIC, 'MedicalInsurance');
        }
        if (systemCardHasLiveDetails(employee.drivingLicenceDetails) || hasDoc(employee.drivingLicenceDetails?.document)) {
            add({ type: 'Driving License', description: employee.drivingLicenceDetails?.number, expiryDate: employee.drivingLicenceDetails?.expiryDate, issueDate: employee.drivingLicenceDetails?.issueDate, document: employee.drivingLicenceDetails?.document || null, isSystem: true, deleteTarget: { kind: 'drivingLicense' } }, SECTIONS.BASIC, 'DrivingLicense');
        }

        // Personal Information
        (employee.educationDetails || []).forEach((edu, i) => {
            add({
                type: 'Education Certificate',
                description: `${edu.universityOrBoard || edu.collegeOrInstitute || 'University'} • ${edu.course || 'Course'} • ${edu.completedYear || ''}`,
                issueDate: edu.completedYear ? `${edu.completedYear}-01-01` : '',
                university: edu.universityOrBoard || edu.collegeOrInstitute || '',
                course: edu.course || '',
                year: edu.completedYear || '',
                document: edu.certificate || null,
                isSystem: true,
                deleteTarget: edu?._id || edu?.id ? { kind: 'education', educationId: edu?._id || edu?.id } : null
            }, SECTIONS.PERSONAL);
        });
        (employee.experienceDetails || []).forEach((exp, i) => {
            add({
                type: 'Experience',
                description: `${exp.company || ''} • ${exp.designation || ''}`.trim(),
                issueDate: exp.startDate,
                expiryDate: exp.endDate,
                experienceType: exp.company || exp.type || '',
                designation: exp.designation || exp.destination || '',
                startDate: exp.startDate || '',
                endDate: exp.endDate || '',
                document: exp.certificate || null,
                isSystem: true,
                deleteTarget: exp?._id || exp?.id ? { kind: 'experience', experienceId: exp?._id || exp?.id } : null
            }, SECTIONS.EXPERIENCE);
        });
        if (hasDoc(employee.signature)) add({ type: 'Digital Signature', issueDate: employee.signature?.signedAt, document: employee.signature, isSystem: true, deleteTarget: { kind: 'signature' } }, SECTIONS.OTHER, 'Signature');

        if (systemCardHasLiveDetails(employee.labourCardDetails) || hasDoc(employee.labourCardDetails?.document)) {
            add({
                type: 'Labour Card',
                description: employee.labourCardDetails?.number,
                expiryDate: employee.labourCardDetails?.expiryDate,
                issueDate: employee.labourCardDetails?.issueDate || employee.labourCardDetails?.lastUpdated,
                document: employee.labourCardDetails?.document || null,
                isSystem: true,
                deleteTarget: { kind: 'labourCard' }
            }, SECTIONS.BASIC, 'LabourCard');
        }
        if (hasDoc(employee.labourCardDetails?.labourContractAttachment)) {
            add({
                type: 'Labour Contract',
                description: employee.labourCardDetails?.number,
                expiryDate: employee.labourCardDetails?.expiryDate,
                issueDate: employee.labourCardDetails?.issueDate || employee.labourCardDetails?.lastUpdated,
                document: employee.labourCardDetails.labourContractAttachment,
                isSystem: true,
                deleteTarget: { kind: 'labourCard' }
            }, SECTIONS.BASIC);
        }

        const hasBankDetails =
            Boolean(String(employee.bankName || employee.bank || '').trim()) ||
            Boolean(String(employee.accountNumber || employee.bankAccountNumber || employee.ibanNumber || '').trim());
        if (hasDoc(employee.bankAttachment) || hasBankDetails) {
            add({
                type: 'Bank Details',
                bankName: employee.bankName || employee.bank || '',
                accountNumber: employee.accountNumber || employee.bankAccountNumber || employee.ibanNumber || '',
                issueDate: employee.updatedAt || employee.createdAt,
                document: employee.bankAttachment,
                isSystem: true,
                deleteTarget: { kind: 'bank' }
            }, SECTIONS.BANK, 'BankDetails');
        }

        const activeSalaryEntry = getActiveSalaryHistoryEntry(employee);
        const salaryFields = getEffectiveSalaryFields(employee);
        const { offerLetter: activeOfferLetter } = getActiveSalaryOfferLetter(employee);
        const salaryLetter = activeOfferLetter || activeSalaryEntry?.offerLetter || activeSalaryEntry?.attachment || null;
        const salaryHasData =
            (Number(salaryFields.basic) || 0) > 0 ||
            (Number(salaryFields.houseRentAllowance) || 0) > 0 ||
            (Number(salaryFields.otherAllowance) || 0) > 0 ||
            (Number(activeSalaryEntry?.totalSalary) || 0) > 0 ||
            hasDoc(salaryLetter);
        if (salaryHasData) {
            add({
                type: 'Current Salary',
                fromDate: activeSalaryEntry?.fromDate || null,
                toDate: activeSalaryEntry?.toDate || null,
                basicSalary: salaryFields.basic ?? activeSalaryEntry?.basic ?? null,
                houseRentAllowance: salaryFields.houseRentAllowance ?? activeSalaryEntry?.houseRentAllowance ?? null,
                vehicleAllowance: salaryFields.vehicleAllowance ?? activeSalaryEntry?.vehicleAllowance ?? null,
                fuelAllowance: salaryFields.fuelAllowance ?? activeSalaryEntry?.fuelAllowance ?? null,
                otherAllowance: salaryFields.otherAllowance ?? activeSalaryEntry?.otherAllowance ?? null,
                totalSalary: activeSalaryEntry?.totalSalary ?? sumSalaryComponents({
                    basicSalary: salaryFields.basic,
                    houseRentAllowance: salaryFields.houseRentAllowance,
                    vehicleAllowance: salaryFields.vehicleAllowance,
                    fuelAllowance: salaryFields.fuelAllowance,
                    otherAllowance: salaryFields.otherAllowance,
                }),
                currentSalary: activeSalaryEntry?.totalSalary ?? sumSalaryComponents({
                    basicSalary: salaryFields.basic,
                    houseRentAllowance: salaryFields.houseRentAllowance,
                    vehicleAllowance: salaryFields.vehicleAllowance,
                    fuelAllowance: salaryFields.fuelAllowance,
                    otherAllowance: salaryFields.otherAllowance,
                }),
                document: salaryLetter,
                isSystem: true,
                deleteTarget: { kind: 'salary' }
            }, SECTIONS.SALARY, 'Salary');
        }

        // Manual Documents. Basic Details identity files stay on that tab only.
        (employee.documents || []).forEach((doc, index) => {
            if (doc?.outsideUaeIdentity === true) return;
            const hasLabourSalaryAmounts =
                isLabourCardSalaryType(doc.type) &&
                [doc.basicSalary, doc.houseRentAllowance, doc.vehicleAllowance, doc.fuelAllowance, doc.otherAllowance, doc.totalSalary]
                    .some((value) => value !== null && value !== undefined && value !== '');
            if (hasDoc(doc.document) || hasLabourSalaryAmounts) {
                if (isLabourCardSalaryType(doc.type)) {
                    docs.push({
                        ...doc,
                        index,
                        type: doc.type || 'Labour Card Salary',
                        description: doc.description || doc.discription || '',
                        issueDate: doc.issueDate || doc.createdAt,
                        expiryDate: doc.expiryDate,
                        cost: normalizeStoredCost(doc),
                        document: doc.document,
                        isSystem: false,
                        isQueued: false,
                        section: SECTIONS.LABOUR,
                        expired: isExpired(doc.expiryDate)
                    });
                    return;
                }
                if (isArchivedPreviousSalaryType(doc.type)) return;
                if (isLiveSalaryDocumentType(doc.type)) {
                    docs.push({
                        ...doc,
                        index,
                        type: doc.type || 'Salary Document',
                        documentName: doc.documentName || '',
                        description: doc.description || doc.discription || '',
                        issueDate: doc.issueDate || doc.createdAt,
                        expiryDate: doc.expiryDate,
                        cost: normalizeStoredCost(doc),
                        document: doc.document,
                        isSystem: false,
                        isQueued: false,
                        section: SECTIONS.SALARY,
                        expired: isExpired(doc.expiryDate)
                    });
                    return;
                }
                const section = resolveManualDocumentSection(doc);
                const expired = isExpired(doc.expiryDate);
                docs.push({
                    ...doc,
                    index,
                    type: doc.type || 'Document',
                    documentName: doc.documentName || '',
                    description: doc.description || doc.discription || '',
                    issueDate: doc.issueDate || doc.createdAt,
                    expiryDate: doc.expiryDate,
                    cost: normalizeStoredCost(doc),
                    document: doc.document,
                    isSystem: false,
                    isQueued: false,
                    section,
                    expired
                });
            }
        });

        // Queued (pending HR activation) document adds should still be visible in Documents tab.
        const queuedDocAdds =
            viewerCanSeePendingActivationQueue && Array.isArray(employee.pendingReactivationChanges)
            ? employee.pendingReactivationChanges.filter((c) => {
                if (!c || typeof c !== 'object') return false;
                const section = String(c.section || '').toLowerCase();
                const changeType = String(c.changeType || '').toLowerCase();
                return section === 'documents' && changeType === 'add' && c.proposedData && hasDoc(c.proposedData.document);
            })
            : [];

        queuedDocAdds.forEach((change) => {
            const doc = change.proposedData || {};
            if (doc?.outsideUaeIdentity === true) return;
            const section = resolveManualDocumentSection(doc);
            const expired = isExpired(doc.expiryDate);
            docs.push({
                ...doc,
                type: doc.type || 'Document',
                documentName: doc.documentName || '',
                description: doc.description || '',
                issueDate: doc.issueDate || doc.createdAt,
                expiryDate: doc.expiryDate,
                cost: normalizeStoredCost(doc),
                document: doc.document,
                isSystem: false,
                isQueued: true,
                section,
                expired
            });
        });

        return docs;


    }, [employee, viewerCanSeePendingActivationQueue]);

    const { liveDocs, oldDocs } = useMemo(() => {
        const isOldRecord = (doc) => {
            if (!doc) return false;
            if (isLiveSalaryDocumentType(doc.type)) return false;
            const t = String(doc.type || '').toLowerCase();
            const d = String(doc.description || '').toLowerCase();
            return t.includes('previous') || d.includes('previous') || d.includes('not renew');
        };

        const live = allDocs.filter(
            (doc) => !isOldRecord(doc) && !isArchivedPreviousSalaryType(doc.type),
        );

        // Old tab: archived docs + previous salary rows after increment
        const archived = (employee?.oldDocuments || []).filter((doc) => {
            if (isLabourCardSalaryType(doc?.type)) return false;
            if (isArchivedPreviousSalaryRecord(doc)) return true;
            if (isLiveSalaryDocumentType(doc?.type)) return false;
            if (isEmployeeArchivedOldRow(doc)) return true;
            return hasDoc(doc?.document);
        });
        const oldFromArchived = archived.map((doc, index) => {
            const lowerType = (doc.type || '').toLowerCase();
            const section = resolveArchivedOldDocumentSection(doc, lowerType);
            const salaryParsed = isArchivedPreviousSalaryType(lowerType)
                ? parseArchivedSalaryComponents(doc)
                : doc;

            const description = String(doc.description || '');
            const bankFromDescription =
                description.match(/(?:^|\|)\s*Bank:\s*([^|]+)/i)?.[1]?.trim() || '';
            const accountFromDescription =
                description.match(/(?:^|\|)\s*(?:A\/C|Account(?:\s*No)?):\s*([^|]+)/i)?.[1]?.trim() || '';

            return {
                ...salaryParsed,
                document: doc.document ?? salaryParsed.document ?? null,
                index: typeof doc.index === 'number' ? doc.index : index,
                section,
                isSystem: isArchivedPreviousSalaryType(lowerType) || lowerType.includes('signature'),
                isArchived: true,
                basicSalary: doc.basicSalary ?? null,
                houseRentAllowance: doc.houseRentAllowance ?? null,
                vehicleAllowance: doc.vehicleAllowance ?? null,
                fuelAllowance: doc.fuelAllowance ?? null,
                otherAllowance: doc.otherAllowance ?? null,
                totalSalary: doc.totalSalary ?? doc.currentSalary ?? sumSalaryComponents(doc),
                currentSalary: doc.totalSalary ?? doc.currentSalary ?? sumSalaryComponents(doc),
                fromDate: doc.issueDate || doc.fromDate || null,
                toDate: doc.expiryDate || doc.toDate || null,
                deleteTarget: { kind: 'archived_old', oldIndex: index, oldDocumentId: doc?._id || doc?.id || null },
                bankName: doc.bankName || bankFromDescription || '',
                accountNumber: doc.accountNumber || accountFromDescription || '',
                issueDate: doc.issueDate || doc.fromDate || doc.startDate || null,
                description: doc.archiveReason ? `${doc.description || ''}${doc.description ? ' • ' : ''}${doc.archiveReason}` : doc.description
            };
        });

        const oldFromAdditional = allDocs
            .filter((doc) => isOldRecord(doc))
            .map((doc) => ({
                ...doc,
                isArchived: true,
                deleteTarget: { kind: 'additional_old', docIndex: doc.index, docId: doc?._id || doc?.id || null }
            }));

        const archivedSalaryKeys = new Set(
            oldFromArchived
                .filter((doc) => isArchivedPreviousSalaryType(doc?.type))
                .map((doc) => closedSalaryHistoryArchiveKey(doc)),
        );
        const oldFromSalaryHistory = buildOldSalaryRowsFromClosedHistory(employee).filter(
            (row) => !archivedSalaryKeys.has(closedSalaryHistoryArchiveKey(row)),
        );

        const old = sortOldDocumentSalaryRows(
            mergeRedundantOfferLetterSalaryArchives([
                ...oldFromArchived,
                ...oldFromAdditional,
                ...oldFromSalaryHistory,
            ]),
        );

        return { liveDocs: live, oldDocs: old };
    }, [allDocs, employee]);

    const docsToShow = useMemo(() => {
        const base = docStatusTab === 'live' ? liveDocs : oldDocs;
        if (docStatusTab === 'live') {
            return base.filter((d) => !isArchivedPreviousSalaryType(d.type));
        }
        // Old tab: only expiry-classified manual docs belong here; "without expiry" lives on Live only.
        return base.filter((d) => (d.section || SECTIONS.OTHER) !== SECTIONS.DOC_NO_EXPIRY);
    }, [docStatusTab, liveDocs, oldDocs]);

    const groupedBySection = useMemo(() => {
        const groups = {};
        SECTION_ORDER.forEach(s => { groups[s] = []; });
        docsToShow.forEach(d => {
            if (!employeeDocRowAllowed(d)) return;
            const s = d.section || SECTIONS.OTHER;
            if (!groups[s]) {
                if (!groups[SECTIONS.OTHER]) groups[SECTIONS.OTHER] = [];
                groups[SECTIONS.OTHER].push(d);
                return;
            }
            groups[s].push(d);
        });
        return Object.entries(groups).filter(([_, list]) => list.length > 0);
    }, [docsToShow, employeeDocRowAllowed]);

    /** Renewal / edit / delete only for users with Live and/or Old document edit (or admin). */
    const permissionCanEdit = isAdminUser() || accDocLive.edit || accDocOld.edit;
    const canEdit = !isEmployeeLeftUser(employee) && Boolean(canEditProp) && permissionCanEdit;
    const canCreateDocs = !isEmployeeLeftUser(employee) && Boolean(canCreateProp) && permissionCanEdit;
    const canShowRenewNotRenew = useMemo(
        () => canShowEmployeeRenewNotRenew(employee),
        [employee?.profileStatus, employee?.profileApprovalStatus],
    );
    const accSalary = crudAccess('hrm_employees_view_salary');
    const hasDocDeletePermission = isAdminUser() || accDocLive.delete || accDocOld.delete;
    const canDeleteOnProfile = useMemo(
        () => canDeleteEmployeeCard(employee, hasDocDeletePermission),
        [employee, hasDocDeletePermission],
    );
    const canManageManualDoc = (doc) => canEdit && !doc.isSystem && !doc.isArchived && typeof doc.index === 'number';
    const hasDeleteTarget = (doc) =>
        typeof doc?.index === 'number' ||
        !!(doc?.deleteTarget && typeof doc.deleteTarget === 'object');
    const canDeleteDoc = (doc) => {
        if (!hasDeleteTarget(doc)) return false;
        const isSalaryHistoryRow =
            doc?.isFromSalaryHistory === true ||
            doc?.deleteTarget?.kind === 'closedSalaryHistory' ||
            isArchivedPreviousSalaryType(doc?.type);
        const isOldRow =
            docStatusTab === 'old' ||
            doc?.deleteTarget?.kind === 'archived_old' ||
            doc?.deleteTarget?.kind === 'additional_old' ||
            isSalaryHistoryRow;
        if (isOldRow) {
            return canDeleteEmployeeOldDocumentRow(employee, {
                isSuperUser: isAdminUser(),
                hasOldDocDelete: accDocOld.delete,
                hasSalaryDelete: accSalary.delete,
                isSalaryHistoryRow,
            });
        }
        return canDeleteOnProfile && hasDocDeletePermission;
    };
    const deleteArgForDoc = (doc) => {
        // If a document has a structured delete target (system docs, archived docs, oldDocuments),
        // the page-level handler needs the full object to route the correct API call.
        if (doc?.deleteTarget?.kind) return doc;
        return typeof doc?.index === 'number' ? doc.index : doc;
    };

    const renderDocTable = (docs, title, colorClass = 'bg-blue-50 text-blue-600', renderOpts = {}) => {
        const { tableKeySuffix = '', hideMainTitle = false, subCaption = null } = renderOpts;
        const sectionKey = `${docStatusTab}:${title}${tableKeySuffix}`;
        const totalRows = docs.length;
        const isExpanded = !!sectionExpanded[sectionKey];
        const totalPages = Math.max(1, Math.ceil(totalRows / ROWS_PER_SECTION));
        const currentPage = Math.min(sectionPages[sectionKey] || 1, totalPages);
        const startIndex = (currentPage - 1) * ROWS_PER_SECTION;
        const pagedRows = isExpanded ? docs : docs.slice(startIndex, startIndex + ROWS_PER_SECTION);
        const renderSectionExpandToggle = () => (
            <button
                type="button"
                onClick={() => {
                    setSectionExpanded((prev) => ({ ...prev, [sectionKey]: !isExpanded }));
                    setSectionPages((prev) => ({ ...prev, [sectionKey]: 1 }));
                }}
                className="px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-[calc(11px*var(--erp-ui))] font-semibold text-blue-700 hover:bg-blue-100 transition-colors"
            >
                {isExpanded ? 'Paginated View' : 'Expand All'}
            </button>
        );
        const renderSectionControls = () => (
            <div className="flex items-center justify-center gap-2 border-t border-gray-100 bg-gray-50/40 px-4 py-2">
                {!isExpanded && totalRows > ROWS_PER_SECTION && (
                    <>
                        <button
                            type="button"
                            onClick={() => setSectionPages((prev) => ({ ...prev, [sectionKey]: Math.max(1, currentPage - 1) }))}
                            disabled={currentPage <= 1}
                            className="h-8 min-w-[64px] rounded-md border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-50 transition-colors"
                        >
                            Prev
                        </button>
                        <span className="h-8 min-w-[108px] inline-flex items-center justify-center rounded-md border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-600 shadow-sm">
                            Page {currentPage} / {totalPages}
                        </span>
                        <button
                            type="button"
                            onClick={() => setSectionPages((prev) => ({ ...prev, [sectionKey]: Math.min(totalPages, currentPage + 1) }))}
                            disabled={currentPage >= totalPages}
                            className="h-8 min-w-[64px] rounded-md border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-50 transition-colors"
                        >
                            Next
                        </button>
                    </>
                )}
            </div>
        );

        const renderHeading = (barClass) => (
            <>
                {subCaption ? (
                    <p className="text-[calc(11px*var(--erp-ui))] font-black text-gray-500 uppercase tracking-widest mb-2 px-0.5">{subCaption}</p>
                ) : null}
                {!hideMainTitle ? (
                    <div className="flex items-center gap-3 mb-4">
                        <div className={`h-4 w-1 rounded-full ${barClass}`}></div>
                        <h4 className="text-lg font-bold text-gray-800">{title}</h4>
                    </div>
                ) : null}
            </>
        );

        if (!docs || docs.length === 0) {
            if (hideMainTitle) return null;
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-blue-500')}
                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/40 py-8 px-6 text-sm text-gray-500">
                        No data available in this section.
                    </div>
                </div>
            );
        }
        if (title === SECTIONS.BASIC) {
            const showExpiryColBasic = docs.some((d) => d.expiryDate != null && String(d.expiryDate).trim() !== '');
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-blue-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Document Type</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Issue Date</th>
                                    {showExpiryColBasic && (
                                        <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Expiry Date</th>
                                    )}
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {pagedRows.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    const rowColor = docStatusTab === 'old' ? 'bg-white text-gray-600' : (doc.color || colorClass);
                                    return (
                                        <tr key={`${doc.type}-${idx}`} id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined} className={`transition-colors group ${docStatusTab === 'old' ? 'hover:bg-gray-50' : 'hover:bg-blue-50/30'}`}>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${rowColor}`}>
                                                        <FileText size={20} />
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-semibold text-gray-700 text-sm">{doc.type}</span>
                                                            {renderExpiryTaskBell(doc)}
                                                            {doc.isQueued && docStatusTab === 'live' && (
                                                                <span
                                                                    className="inline-flex items-center justify-center w-4 h-4 bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold rounded-full cursor-help animate-pulse"
                                                                    title="waiting for hr approval"
                                                                >
                                                                    !
                                                                </span>
                                                            )}
                                                        </div>
                                                        {docStatusTab === 'old' && docRowId(doc) ? (
                                                            <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 font-mono">
                                                                ID: {shortId(docRowId(doc))}
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-sm font-medium text-gray-600">{safeFormatDate(doc.issueDate || doc.startDate)}</td>
                                            {showExpiryColBasic && (
                                                <td
                                                    className={`px-6 py-4 text-sm font-medium ${
                                                        docStatusTab === 'live' && doc.expired ? 'text-red-600' : 'text-gray-600'
                                                    }`}
                                                >
                                                    {safeFormatDate(doc.expiryDate)}
                                                </td>
                                            )}
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {hasAttachment ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewDocument(getDocObj(docForView, doc.type, doc.type))}
                                                            className={`p-2 rounded-lg transition-colors ${docStatusTab === 'old' ? 'text-gray-600 hover:bg-gray-50' : 'text-blue-600 hover:bg-blue-50'}`}
                                                            title="Download / view attachment"
                                                        >
                                                            <Download size={16} />
                                                        </button>
                                                    ) : (
                                                        <span className="text-gray-300 text-sm">—</span>
                                                    )}
                                                    {canDeleteDoc(doc) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="Delete"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderSectionControls()}
                </div>
            );
        }
        if (title === SECTIONS.LABOUR) {
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-cyan-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Basic</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">House Rent Allowance</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Vehicle Allowance</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Fuel Allowance</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Other Allowance</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Total Salary</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {pagedRows.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    const formatAmount = (value) => value !== null && value !== undefined && value !== '' ? `${Number(value).toLocaleString()} AED` : '-';
                                    const rowClickable = canEdit && typeof onOpenLabourRow === 'function';
                                    return (
                                        <tr
                                            key={`${doc.type}-${idx}`}
                                            id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined}
                                            className={`${docStatusTab === 'old' ? 'hover:bg-gray-50' : 'hover:bg-cyan-50/20'} transition-colors group ${rowClickable && docStatusTab === 'live' ? 'cursor-pointer' : ''}`}
                                            onClick={(e) => {
                                                if (!rowClickable || docStatusTab === 'old') return;
                                                if (e.target.closest('button')) return;
                                                onOpenLabourRow(doc);
                                            }}
                                        >
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.basicSalary)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.houseRentAllowance)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.vehicleAllowance)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.fuelAllowance)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.otherAllowance)}</td>
                                            <td className="px-4 py-3 text-sm font-medium text-gray-700">{formatAmount(doc.totalSalary)}</td>
                                            <td className="px-4 py-3 text-right">
                                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {hasAttachment && (
                                                        <button
                                                            type="button"
                                                            onClick={(ev) => {
                                                                ev.stopPropagation();
                                                                onViewDocument(getDocObj(docForView, doc.type, doc.type));
                                                            }}
                                                            className={`p-2 rounded-lg transition-colors ${docStatusTab === 'old' ? 'text-gray-600 hover:bg-gray-50' : 'text-blue-600 hover:bg-blue-50'}`}
                                                            title="Download / view attachment"
                                                        >
                                                            <Download size={16} />
                                                        </button>
                                                    )}
                                                    {((docStatusTab === 'live' && canManageManualDoc(doc)) || canDeleteDoc(doc)) && (
                                                        <>
                                                            {canManageManualDoc(doc) && canShowRenewNotRenew && !!doc.expiryDate && (
                                                                <button
                                                                    type="button"
                                                                    onClick={(ev) => {
                                                                        ev.stopPropagation();
                                                                        onRenewDocument(doc);
                                                                    }}
                                                                    className="p-2 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                                                                    title="Renew document"
                                                                >
                                                                    <RotateCcw size={16} />
                                                                </button>
                                                            )}
                                                            {canManageManualDoc(doc) && <button type="button" onClick={(ev) => { ev.stopPropagation(); onEditDocument(doc.index); }} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Edit"><Edit2 size={16} /></button>}
                                                            {canDeleteDoc(doc) && <button
                                                                type="button"
                                                                onClick={(ev) => {
                                                                    ev.stopPropagation();
                                                                    onDeleteDocument(deleteArgForDoc(doc));
                                                                }}
                                                                className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                                title="Delete"
                                                            >
                                                                <Trash2 size={16} />
                                                            </button>}
                                                        </>
                                                    )}
                                                    {doc.isSystem && <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 italic font-medium px-2 py-1 bg-gray-50 rounded">System Doc</span>}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderSectionControls()}
                </div>
            );
        }
        if (title === SECTIONS.SALARY) {
            const showToDate = docStatusTab === 'old';
            const formatAmount = (value) =>
                value !== null && value !== undefined && value !== '' ? `${Number(value).toLocaleString()} AED` : '-';
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-emerald-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">From Date</th>
                                    {showToDate && (
                                        <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">To Date</th>
                                    )}
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Basic</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">House Rent</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Vehicle</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Fuel</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Other</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Total Salary</th>
                                    <th className="px-4 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {pagedRows.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    return (
                                        <tr key={`${doc.type}-${idx}`} className={`${docStatusTab === 'old' ? 'hover:bg-gray-50' : 'hover:bg-emerald-50/20'} transition-colors group`}>
                                            <td className="px-4 py-3 text-sm text-gray-700">
                                                {formatSalaryMonthYear(doc.fromDate || doc.issueDate) || '—'}
                                            </td>
                                            {showToDate && (
                                                <td className="px-4 py-3 text-sm text-gray-700">
                                                    {formatSalaryMonthYear(doc.toDate || doc.expiryDate) || '—'}
                                                </td>
                                            )}
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.basicSalary)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.houseRentAllowance)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.vehicleAllowance)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.fuelAllowance)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-700">{formatAmount(doc.otherAllowance)}</td>
                                            <td className="px-4 py-3 text-sm font-medium text-gray-700">{formatAmount(doc.totalSalary ?? doc.currentSalary)}</td>
                                            <td className="px-4 py-3 text-right">
                                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {doc.isQueued && docStatusTab === 'live' && (
                                                        <span
                                                            className="inline-flex items-center justify-center w-4 h-4 bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold rounded-full cursor-help animate-pulse"
                                                            title="waiting for hr approval"
                                                        >
                                                            !
                                                        </span>
                                                    )}
                                                    {hasAttachment ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewDocument(getDocObj(docForView, doc.type, doc.type))}
                                                            className={`p-2 rounded-lg transition-colors ${docStatusTab === 'old' ? 'text-gray-600 hover:bg-gray-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                                                            title="Download / view salary letter"
                                                        >
                                                            <Download size={16} />
                                                        </button>
                                                    ) : (
                                                        <span className="text-gray-300 text-sm">—</span>
                                                    )}
                                                    {canDeleteDoc(doc) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="Delete"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderSectionControls()}
                </div>
            );
        }
        if (title === SECTIONS.BANK || title === SECTIONS.BANK_SALARY) {
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-violet-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Bank Name</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Account No</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {pagedRows.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    return (
                                        <tr key={`${doc.type}-${idx}`} id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined} className={`${docStatusTab === 'old' ? 'hover:bg-gray-50' : 'hover:bg-violet-50/20'} transition-colors group`}>
                                            <td className="px-6 py-4 text-sm text-gray-700">{doc.bankName || doc.type || '-'}</td>
                                            <td className="px-6 py-4 text-sm text-gray-700">{doc.accountNumber || doc.description || '-'}</td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {hasAttachment ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewDocument(getDocObj(docForView, doc.type, doc.type))}
                                                            className={`p-2 rounded-lg transition-colors ${docStatusTab === 'old' ? 'text-gray-600 hover:bg-gray-50' : 'text-blue-600 hover:bg-blue-50'}`}
                                                            title="Download / view attachment"
                                                        >
                                                            <Download size={16} />
                                                        </button>
                                                    ) : (
                                                        <span className="text-gray-300 text-sm">—</span>
                                                    )}
                                                    {canDeleteDoc(doc) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="Delete"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderSectionControls()}
                </div>
            );
        }
        if (title === SECTIONS.DOC_EXPIRY) {
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-red-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Document Type</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Document Name</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Issue Date</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Expiry</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Cost</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {pagedRows.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    const pendingManual = docStatusTab === 'live' ? findPendingManualNotRenew(doc, employee) : null;
                                    const canMutateManual = canManageManualDoc(doc) && !pendingManual && docStatusTab === 'live';
                                    const canRenewNotRenewManual = canMutateManual && canShowRenewNotRenew;
                                    const expiredRowClass =
                                        docStatusTab === 'old'
                                            ? 'hover:bg-gray-50'
                                            : (docStatusTab === 'live' && doc.expired
                                                ? 'bg-red-50/70 hover:bg-red-100/70'
                                                : 'hover:bg-red-50/20');
                                    return (
                                        <tr key={`${doc.type}-${idx}`} id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined} className={`${expiredRowClass} transition-colors group`}>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-medium text-gray-700">{doc.type}</span>
                                                        {renderExpiryTaskBell(doc)}
                                                        {doc.isQueued && docStatusTab === 'live' && (
                                                            <span
                                                                className="inline-flex items-center justify-center w-4 h-4 bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold rounded-full cursor-help animate-pulse"
                                                                title="waiting for hr approval"
                                                            >
                                                                !
                                                            </span>
                                                        )}
                                                    </div>
                                                    {docStatusTab === 'old' && docRowId(doc) ? (
                                                        <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 font-mono">
                                                            ID: {shortId(docRowId(doc))}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-sm text-gray-700">{documentDisplayName(doc)}</td>
                                            <td className="px-6 py-4 text-sm text-gray-600">{safeFormatDate(doc.issueDate)}</td>
                                            <td
                                                className={`px-6 py-4 text-sm ${
                                                    docStatusTab === 'live' && doc.expired ? 'text-red-600 font-semibold' : 'text-gray-600'
                                                }`}
                                            >
                                                {safeFormatDate(doc.expiryDate)}
                                            </td>
                                            <td className="px-6 py-4 text-sm font-medium text-gray-700">{formatDocumentCost(doc.cost)}</td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex flex-col items-end gap-2 max-w-[20rem] ml-auto">
                                                    <div className="flex flex-wrap items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                        {hasAttachment && (
                                                            <button
                                                                type="button"
                                                                onClick={() => onViewDocument(getDocObj(docForView, doc.documentName || doc.type, doc.type))}
                                                                className={`p-2 rounded-lg transition-colors ${docStatusTab === 'old' ? 'text-gray-600 hover:bg-gray-50' : 'text-blue-600 hover:bg-blue-50'}`}
                                                                title="Download / view attachment"
                                                            >
                                                                <Download size={16} />
                                                            </button>
                                                        )}
                                                        {((docStatusTab === 'live' && canManageManualDoc(doc)) || canDeleteDoc(doc)) && (
                                                            <>
                                                                {canRenewNotRenewManual && !!doc.expiryDate && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onRenewDocument(doc)}
                                                                        className="p-2 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                                                                        title="Renew document"
                                                                    >
                                                                        <RotateCcw size={16} />
                                                                    </button>
                                                                )}
                                                                {docStatusTab === 'live' &&
                                                                    canRenewNotRenewManual &&
                                                                    !!doc.expiryDate &&
                                                                    typeof onNotRenewDocument === 'function' && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => onNotRenewDocument(doc)}
                                                                            className="p-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                                                                            title="Not renew document"
                                                                        >
                                                                            <Ban size={16} />
                                                                        </button>
                                                                    )}
                                                                {canMutateManual && <button type="button" onClick={() => onEditDocument(doc.index)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Edit"><Edit2 size={16} /></button>}
                                                                {canDeleteDoc(doc) && !pendingManual && <button
                                                                    type="button"
                                                                    onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                                    title="Delete"
                                                                >
                                                                    <Trash2 size={16} />
                                                                </button>}
                                                            </>
                                                        )}
                                                    </div>
                                                    {docStatusTab === 'live' && canShowRenewNotRenew && pendingManual && (
                                                        <div className="w-full rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-left text-[calc(11px*var(--erp-ui))] text-amber-950 shadow-sm space-y-2">
                                                            <div className="flex items-center gap-2 font-semibold text-amber-900">
                                                                <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                                                                Pending HR approval
                                                            </div>
                                                            {pendingManual.reason ? (
                                                                <p className="text-[calc(10px*var(--erp-ui))] leading-snug text-amber-900/80 line-clamp-3">{pendingManual.reason}</p>
                                                            ) : null}
                                                            {pendingManual.supportingAttachmentUrl ? (
                                                                <a
                                                                    href={pendingManual.supportingAttachmentUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="text-[calc(10px*var(--erp-ui))] font-semibold text-amber-800 underline underline-offset-2 hover:text-amber-950"
                                                                >
                                                                    Supporting attachment
                                                                </a>
                                                            ) : null}
                                                            {canApprovePendingNotRenew && pendingManual.requestId && (
                                                                <div className="flex flex-wrap gap-2 pt-1">
                                                                    <button
                                                                        type="button"
                                                                        disabled={empHrRespondSubmitting}
                                                                        onClick={() => typeof onHrApproveEmpManualNotRenew === 'function' && onHrApproveEmpManualNotRenew(pendingManual.requestId)}
                                                                        className="px-2 py-1 rounded-md bg-green-700 text-white text-[calc(10px*var(--erp-ui))] font-bold hover:bg-green-800 disabled:opacity-50"
                                                                    >
                                                                        Approve
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={empHrRespondSubmitting}
                                                                        onClick={() => typeof onHrRejectEmpManualNotRenewOpen === 'function' && onHrRejectEmpManualNotRenewOpen(pendingManual.requestId)}
                                                                        className="px-2 py-1 rounded-md border border-rose-300 bg-white text-rose-700 text-[calc(10px*var(--erp-ui))] font-bold hover:bg-rose-50 disabled:opacity-50"
                                                                    >
                                                                        Reject
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderSectionControls()}
                </div>
            );
        }
        if (title === SECTIONS.DOC_NO_EXPIRY) {
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-indigo-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Document Type</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Document Name</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Issue Date</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Cost</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {pagedRows.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    return (
                                        <tr key={`${doc.type}-${idx}`} id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined} className="hover:bg-indigo-50/20 transition-colors group">
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-medium text-gray-700">{doc.type}</span>
                                                        {doc.isQueued && (
                                                            <span
                                                                className="inline-flex items-center justify-center w-4 h-4 bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold rounded-full cursor-help animate-pulse"
                                                                title="waiting for hr approval"
                                                            >
                                                                !
                                                            </span>
                                                        )}
                                                    </div>
                                                    {docStatusTab === 'old' && docRowId(doc) ? (
                                                        <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 font-mono">
                                                            ID: {shortId(docRowId(doc))}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-sm text-gray-700">{documentDisplayName(doc)}</td>
                                            <td className="px-6 py-4 text-sm text-gray-600">{safeFormatDate(doc.issueDate)}</td>
                                            <td className="px-6 py-4 text-sm font-semibold text-emerald-600">{formatDocumentCost(doc.cost)}</td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {hasAttachment && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewDocument(getDocObj(docForView, doc.documentName || doc.type, doc.type))}
                                                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                                            title="Download / view attachment"
                                                        >
                                                            <Download size={16} />
                                                        </button>
                                                    )}
                                                    {((docStatusTab === 'live' && canManageManualDoc(doc)) || canDeleteDoc(doc)) && (
                                                        <>
                                                            {canManageManualDoc(doc) && <button type="button" onClick={() => onEditDocument(doc.index)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Edit / add expiry"><Edit2 size={16} /></button>}
                                                            {canDeleteDoc(doc) && <button
                                                                type="button"
                                                                onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                                className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                                title="Delete"
                                                            >
                                                                <Trash2 size={16} />
                                                            </button>}
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderSectionControls()}
                </div>
            );
        }
        if (title === SECTIONS.PERSONAL) {
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-amber-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">University</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Course</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Year</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {pagedRows.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    const parts = String(doc.description || '').split('•').map((p) => p.trim());
                                    const university = doc.university || parts[0] || '-';
                                    const course = doc.course || parts[1] || '-';
                                    const year = doc.year || parts[2] || '-';
                                    return (
                                        <tr key={`${doc.type}-${idx}`} id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined} className="hover:bg-amber-50/20 transition-colors group">
                                            <td className="px-6 py-4 text-sm text-gray-700">{university}</td>
                                            <td className="px-6 py-4 text-sm text-gray-700">{course}</td>
                                            <td className="px-6 py-4 text-sm text-gray-600">{year}</td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {hasAttachment ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewDocument(getDocObj(docForView, doc.type, doc.type))}
                                                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                                            title="Download / view attachment"
                                                        >
                                                            <Download size={16} />
                                                        </button>
                                                    ) : <span className="text-gray-300 text-sm">—</span>}
                                                    {canDeleteDoc(doc) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="Delete"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {renderSectionControls()}
                </div>
            );
        }
        if (title === SECTIONS.EXPERIENCE) {
            return (
                <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                    {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-slate-500')}
                    <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                        <table className="w-full text-left">
                            <thead className="bg-gray-50/50 border-b border-gray-100">
                                <tr>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Type</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Designation</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Start Date</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">End Date</th>
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {docs.map((doc, idx) => {
                                    const docForView = doc.document;
                                    const hasAttachment = hasDoc(docForView);
                                    const parts = String(doc.description || '').split('•').map((p) => p.trim());
                                    const type = doc.experienceType || parts[0] || '-';
                                    const designation = doc.designation || parts[1] || '-';
                                    return (
                                        <tr key={`${doc.type}-${idx}`} id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined} className="hover:bg-slate-50/50 transition-colors group">
                                            <td className="px-6 py-4 text-sm text-gray-700">{type}</td>
                                            <td className="px-6 py-4 text-sm text-gray-700">{designation}</td>
                                            <td className="px-6 py-4 text-sm text-gray-600">{safeFormatDate(doc.startDate || doc.issueDate)}</td>
                                            <td className="px-6 py-4 text-sm text-gray-600">{safeFormatDate(doc.endDate || doc.expiryDate)}</td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {hasAttachment ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewDocument(getDocObj(docForView, doc.type, doc.type))}
                                                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                                            title="Download / view attachment"
                                                        >
                                                            <Download size={16} />
                                                        </button>
                                                    ) : <span className="text-gray-300 text-sm">—</span>}
                                                    {canDeleteDoc(doc) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="Delete"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            );
        }
        const showExpiryColOther = docs.some((d) => d.expiryDate != null && String(d.expiryDate).trim() !== '');
        return (
            <div className="mb-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
                {renderHeading(docStatusTab === 'old' ? 'bg-gray-400' : 'bg-blue-500')}
                <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm bg-white">
                    <table className="w-full text-left">
                        <thead className="bg-gray-50/50 border-b border-gray-100">
                            <tr>
                                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Document Type</th>
                                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Issue Date</th>
                                {showExpiryColOther && (
                                    <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Expiry Date</th>
                                )}
                                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider">Cost</th>
                                <th className="px-6 py-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">{renderSectionExpandToggle()}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {pagedRows.map((doc, idx) => {
                                const docForView = doc.document;
                                const hasAttachment = hasDoc(docForView);
                                const rowColor = docStatusTab === 'old' ? 'bg-white text-gray-600' : (doc.color || colorClass);
                                const expiredRowClass =
                                    docStatusTab === 'old'
                                        ? 'hover:bg-gray-50'
                                        : (docStatusTab === 'live' && doc.expired
                                            ? 'bg-red-50/70 hover:bg-red-100/70'
                                            : 'hover:bg-blue-50/30');
                                return (
                                    <tr key={`${doc.type}-${idx}`} id={doc.type ? `doc-${doc.type.toLowerCase().replace(/\s+/g, '-')}` : undefined} className={`${expiredRowClass} transition-colors group`}>
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${rowColor}`}>
                                                    <FileText size={20} />
                                                </div>
                                                <div className="flex flex-col">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-semibold text-gray-700 text-sm">{doc.type}</span>
                                                        {doc.isQueued && docStatusTab === 'live' && (
                                                            <span
                                                                className="inline-flex items-center justify-center w-4 h-4 bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold rounded-full cursor-help animate-pulse"
                                                                title="waiting for hr approval"
                                                            >
                                                                !
                                                            </span>
                                                        )}
                                                    </div>
                                                    {doc.description && <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 font-medium uppercase tracking-tighter">{doc.description}</span>}
                                                    {docStatusTab === 'old' && docRowId(doc) ? (
                                                        <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 font-mono">
                                                            ID: {shortId(docRowId(doc))}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-sm font-medium text-gray-600">{safeFormatDate(doc.issueDate || doc.startDate)}</td>
                                        {showExpiryColOther && (
                                            <td
                                                className={`px-6 py-4 text-sm font-medium ${
                                                    docStatusTab === 'live' && doc.expired ? 'text-red-600' : 'text-gray-600'
                                                }`}
                                            >
                                                {safeFormatDate(doc.expiryDate)}
                                            </td>
                                        )}
                                        <td className="px-6 py-4 text-sm font-medium text-gray-700">{formatDocumentCost(doc.cost)}</td>
                                        <td className="px-6 py-4 text-right">
                                            <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                {hasAttachment && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onViewDocument(getDocObj(docForView, doc.type, doc.type))}
                                                        className={`p-2 rounded-lg transition-colors ${docStatusTab === 'old' ? 'text-gray-600 hover:bg-gray-50' : 'text-blue-600 hover:bg-blue-50'}`}
                                                        title="Download / view attachment"
                                                    >
                                                        <Download size={16} />
                                                    </button>
                                                )}
                                                {((docStatusTab === 'live' && canManageManualDoc(doc)) || canDeleteDoc(doc)) && (
                                                    <>
                                                        {canManageManualDoc(doc) && canShowRenewNotRenew && !!doc.expiryDate && (
                                                            <button
                                                                type="button"
                                                                onClick={() => onRenewDocument(doc)}
                                                                className="p-2 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                                                                title="Renew document"
                                                            >
                                                                <RotateCcw size={16} />
                                                            </button>
                                                        )}
                                                        {canManageManualDoc(doc) && <button type="button" onClick={() => onEditDocument(doc.index)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Edit"><Edit2 size={16} /></button>}
                                                        {canDeleteDoc(doc) && <button
                                                            type="button"
                                                            onClick={() => onDeleteDocument(deleteArgForDoc(doc))}
                                                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="Delete"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>}
                                                    </>
                                                )}
                                                {doc.isSystem && <span className="text-[calc(10px*var(--erp-ui))] text-gray-400 italic font-medium px-2 py-1 bg-gray-50 rounded">System Doc</span>}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                {renderSectionControls()}
            </div>
        );
    };

    const sectionColors = {
        [SECTIONS.BASIC]: 'bg-blue-50 text-blue-600',
        [SECTIONS.BANK]: 'bg-violet-50 text-violet-600',
        [SECTIONS.BANK_SALARY]: 'bg-violet-50 text-violet-600',
        [SECTIONS.PERSONAL]: 'bg-amber-50 text-amber-600',
        [SECTIONS.EXPERIENCE]: 'bg-slate-50 text-slate-600',
        [SECTIONS.SALARY]: 'bg-emerald-50 text-emerald-600',
        [SECTIONS.LABOUR]: 'bg-cyan-50 text-cyan-600',
        [SECTIONS.DOC_EXPIRY]: 'bg-red-50 text-red-600',
        [SECTIONS.DOC_NO_EXPIRY]: 'bg-indigo-50 text-indigo-600',
        [SECTIONS.OTHER]: 'bg-gray-50 text-gray-600'
    };

    if (!canDocLive && !canDocOld) {
        return (
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8 animate-in fade-in duration-500 min-h-[400px] flex items-center justify-center text-gray-500 text-sm">
                You do not have permission to view employee documents.
            </div>
        );
    }

    return (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8 animate-in fade-in duration-500 min-h-[400px]">
            <div className="flex flex-col gap-6 mb-8">
                <div className="flex items-center justify-between">
                    <h3 className="text-xl font-semibold text-gray-800">Documents</h3>
                    {docStatusTab === 'live' && canCreateDocs && onOpenDocumentModal && (
                        <button
                            type="button"
                            onClick={() => onOpenDocumentModal()}
                            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 shadow-sm transition-all"
                        >
                            <Plus size={16} /> Add Document
                        </button>
                    )}
                </div>

                <div role="tablist" className="flex items-center gap-6 border-b border-gray-100">
                    {canDocLive && (
                    <button
                        onClick={() => {
                            if (typeof window !== 'undefined') {
                                const q = new URLSearchParams(window.location.search);
                                q.delete('docStatusTab');
                                const s = q.toString();
                                router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
                            }
                        }}
                        className={`pb-3 px-4 text-xs font-bold uppercase tracking-wider transition-all relative ${docStatusTab === 'live' ? 'text-blue-600 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-blue-600' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                        Live Documents
                    </button>
                    )}
                    {canDocOld && (
                    <button
                        onClick={() => {
                            if (typeof window !== 'undefined') {
                                const q = new URLSearchParams(window.location.search);
                                q.set('docStatusTab', 'old');
                                router.replace(`${pathname}?${q.toString()}`, { scroll: false });
                            }
                        }}
                        className={`pb-3 px-4 text-xs font-bold uppercase tracking-wider transition-all relative ${docStatusTab === 'old' ? 'text-gray-800 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-gray-400' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                        Old Documents
                    </button>
                    )}
                </div>
            </div>

            <div className="space-y-2">
                {groupedBySection.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-6 py-14 text-center text-sm text-gray-500">
                        {docStatusTab === 'old'
                            ? 'No old documents yet. Previous passports, visas, salary letters, and other replaced files will appear here after renewal or salary increment.'
                            : 'No live documents to display.'}
                    </div>
                ) : (
                    groupedBySection.map(([section, docs]) => {
                        const color = sectionColors[section] || 'bg-gray-50 text-gray-600';
                        return (
                            <div key={section}>
                                {renderDocTable(docs, section, color)}
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}
