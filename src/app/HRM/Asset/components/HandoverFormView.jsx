'use client';

import React, { useEffect, useState } from 'react';

const NAVY = '#12324d';
const TEAL = '#1a9bb0';
const MUTED = '#64748b';
const CARD_BG = '#f4f7fa';
const LINE = '#e2e8f0';
const FONT = 'Arial, Helvetica, sans-serif';

/**
 * Tools Asset Handover Form — print/PDF presentation layer only.
 * Props and data derivation stay the same for existing ERP flows.
 */
const HandoverFormView = React.forwardRef(({ asset, assets = [], employee, isPrint = false, overrideDate = null }, ref) => {
    const displayAssets = assets.length > 0 ? assets : (asset ? [asset] : []);

    if (displayAssets.length === 0) return null;

    const primaryAsset = displayAssets[0];

    const isCompanyAllocation =
        String(primaryAsset.assignedToType || '').toLowerCase() === 'company' && primaryAsset.assignedCompany;
    const companyObj =
        primaryAsset.assignedCompany && typeof primaryAsset.assignedCompany === 'object'
            ? primaryAsset.assignedCompany
            : null;
    const companyDisplayName = companyObj?.name || '';

    const handoverByName = primaryAsset.assignedBy
        ? `${primaryAsset.assignedBy.firstName || ''} ${primaryAsset.assignedBy.lastName || ''}`.trim() || 'HR Department'
        : 'HR Department';

    const assignedEmp = (primaryAsset.assignedTo && typeof primaryAsset.assignedTo === 'object')
        ? {
            ...primaryAsset.assignedTo,
            ...(employee ? { signature: employee.signature || primaryAsset.assignedTo?.signature } : {}),
        }
        : (employee || {});

    const assigneeName = isCompanyAllocation
        ? companyDisplayName || 'Not recorded'
        : `${assignedEmp.firstName || ''} ${assignedEmp.lastName || ''}`.trim() || 'Not recorded';

    const employeeCode = isCompanyAllocation
        ? companyObj?.companyId || 'Not recorded'
        : assignedEmp.employeeId || 'Not recorded';

    const hodName = (() => {
        if (isCompanyAllocation) return 'Not recorded';
        const hod = assignedEmp.primaryReportee || assignedEmp.reportingAuthority;
        if (!hod) return 'Not recorded';
        if (typeof hod === 'object' && (hod.firstName || hod.lastName)) {
            return `${hod.firstName || ''} ${hod.lastName || ''}`.trim() || 'Not recorded';
        }
        return 'Not recorded';
    })();

    const department = isCompanyAllocation
        ? 'Not recorded'
        : (assignedEmp.department && String(assignedEmp.department).trim()) || 'Not recorded';

    const formatShortDate = (date) => {
        if (!date) return 'Not recorded';
        const parsed = new Date(date);
        if (Number.isNaN(parsed.getTime())) return 'Not recorded';
        return parsed.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
        });
    };

    const formatHeaderDate = (date) => {
        const parsed = date ? new Date(date) : new Date();
        if (Number.isNaN(parsed.getTime())) return '';
        return parsed
            .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
            .toUpperCase();
    };

    const formatPrice = (value) => {
        const n = Number(value);
        if (!Number.isFinite(n)) return '—';
        return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    };

    const formatAed = (value) => {
        const n = Number(value);
        if (!Number.isFinite(n)) return 'AED —';
        return `AED ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    };

    const getSignatureUrl = (sig) => {
        if (!sig) return null;

        let url = null;
        if (typeof sig === 'string') {
            url = sig;
        } else if (typeof sig === 'object') {
            url = sig.url || sig.data || sig.path ||
                (typeof sig.signature === 'string' ? sig.signature : (sig.signature?.url || sig.signature?.data)) ||
                null;
        }

        if (!url || typeof url !== 'string' || url === 'undefined' || url === 'null' || url.includes('[object Object]')) return null;

        if (url.startsWith('data:')) return url;
        if (url.startsWith('http')) return url;

        let normalizedPath = url.startsWith('/') ? url : `/${url}`;
        const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api').replace('/api', '');
        const isUpload = normalizedPath.includes('uploads') || normalizedPath.includes('signatures');

        if (isUpload || !normalizedPath.startsWith('/assets')) {
            return `${apiBase}${normalizedPath}`.replace(/([^:]\/)\/+/g, '$1');
        }

        return normalizedPath;
    };

    const attachedAccessories = displayAssets.flatMap((assetRow) =>
        (assetRow.accessories || [])
            .filter((acc) => acc.status === 'Attached' || !acc.status)
            .map((acc, localIdx) => ({
                ...acc,
                parentAssetId: assetRow.assetId,
                suffix: String.fromCharCode(65 + localIdx),
            })),
    );

    const assetsTotal = displayAssets.reduce((sum, item) => sum + (Number(item.assetValue) || 0), 0);
    const accessoriesTotal = attachedAccessories.reduce((sum, acc) => sum + (Number(acc.amount) || 0), 0);
    const handoverGrandTotal = assetsTotal + accessoriesTotal;

    const [generatedAt, setGeneratedAt] = useState(null);
    useEffect(() => {
        setGeneratedAt(new Date());
    }, []);
    const handoverDateValue =
        overrideDate ||
        primaryAsset.assignedDate ||
        primaryAsset.pendingActionDetails?.toolsAssignmentAck?.requestedAt ||
        null;

    const handoverBySigUrl = getSignatureUrl(
        primaryAsset.assignedBy?.signature || primaryAsset.assignedBy,
    );
    const receivedSigUrl = getSignatureUrl(
        isCompanyAllocation
            ? primaryAsset.acceptedBy?.signature
            : assignedEmp.signature,
    );
    const accepted = primaryAsset.acceptanceStatus === 'Accepted';
    const headerId = displayAssets.length === 1
        ? (primaryAsset.assetId || '—')
        : `${displayAssets.length} assets`;
    const assetCountLabel = `${displayAssets.length} main asset${displayAssets.length === 1 ? '' : 's'} + ${attachedAccessories.length} accessor${attachedAccessories.length === 1 ? 'y' : 'ies'}`;

    const cardStyle = {
        background: CARD_BG,
        border: `1px solid ${LINE}`,
        borderRadius: '8px',
        padding: '10px 12px',
    };

    const thStyle = {
        padding: '8px 10px',
        textAlign: 'left',
        fontWeight: 700,
        color: '#ffffff',
        fontSize: '12px',
    };

    const tdStyle = {
        padding: '9px 10px',
        borderBottom: `1px solid ${LINE}`,
        color: NAVY,
        fontSize: '12px',
        verticalAlign: 'top',
    };

    const signatureCard = (title, name, signatureUrl, pendingLabel) => (
        <div style={{ flex: 1, border: `1px solid ${LINE}`, borderRadius: '8px', padding: '12px 14px', minHeight: '88px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: NAVY }}>{title}</div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: NAVY, marginTop: '6px' }}>{name || '—'}</div>
            {signatureUrl ? (
                <img
                    src={signatureUrl}
                    alt=""
                    style={{ maxHeight: '48px', maxWidth: '180px', objectFit: 'contain', display: 'block', marginTop: '10px' }}
                />
            ) : (
                <div style={{ marginTop: '18px', fontSize: '11px', color: MUTED }}>{pendingLabel}</div>
            )}
        </div>
    );

    return (
        <div
            ref={ref}
            id="handover-form-main"
            className={`vega-asset-handover-root ${isPrint ? '' : 'shadow-sm border border-gray-200 mx-auto bg-white'}`}
            style={{
                boxSizing: 'border-box',
                width: '210mm',
                maxWidth: '100%',
                margin: '0 auto',
                padding: '12mm 14mm',
                fontFamily: FONT,
                color: NAVY,
                background: '#ffffff',
            }}
        >
            <style>{`
                @page { size: A4 portrait; margin: 0; }
                .vega-asset-handover-root, .vega-asset-handover-root * {
                    font-family: ${FONT} !important;
                    box-sizing: border-box;
                    -webkit-print-color-adjust: exact;
                    print-color-adjust: exact;
                }
            `}</style>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px' }}>
                <img
                    src="/assets/vega-handover-logo.png"
                    alt="VEGA"
                    style={{ height: '42px', width: 'auto', display: 'block' }}
                />
                <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: NAVY, letterSpacing: '0.02em' }}>
                        VEGA DIGITAL IT SOLUTIONS LLC
                    </div>
                    <div style={{ fontSize: '11px', color: MUTED, marginTop: '2px' }}>Asset management / VeRP</div>
                </div>
            </div>
            <div style={{ height: '3px', background: TEAL, margin: '12px 0 16px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', marginBottom: '8px' }}>
                <div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: NAVY, lineHeight: 1.15 }}>Asset handover form</div>
                    <div style={{ fontSize: '12px', color: MUTED, marginTop: '4px' }}>Assignment and employee acknowledgement</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: TEAL }}>{formatHeaderDate(handoverDateValue)}</div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: NAVY, marginTop: '4px' }}>{headerId}</div>
                </div>
            </div>

            <SectionTitle title={isCompanyAllocation ? 'Company & handover details' : 'Employee & handover details'} first />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <DetailCard label={isCompanyAllocation ? 'Company name' : 'Employee name'} value={assigneeName} style={cardStyle} />
                <DetailCard label="Handover by" value={handoverByName} style={cardStyle} />
                <DetailCard label={isCompanyAllocation ? 'Company ID' : 'Employee code'} value={employeeCode} style={cardStyle} />
                <DetailCard label="Handover date" value={formatShortDate(handoverDateValue)} style={cardStyle} />
                <DetailCard label="HOD name" value={hodName} style={cardStyle} />
                <DetailCard label="Department" value={department} style={cardStyle} />
            </div>

            <SectionTitle title="Assets handed over" />
            <p style={{ margin: '0 0 10px 0', fontSize: '12px', color: MUTED }}>
                {isCompanyAllocation
                    ? `Please find the below assets allocated to ${assigneeName}.`
                    : 'Please find the below assets handed over to you to carry out your assignment.'}
            </p>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                    <tr style={{ background: NAVY }}>
                        <th style={{ ...thStyle, width: '36px' }}>No.</th>
                        <th style={thStyle}>Item / accessory</th>
                        <th style={thStyle}>Asset ID</th>
                        <th style={{ ...thStyle, textAlign: 'center', width: '44px' }}>Qty</th>
                        <th style={{ ...thStyle, textAlign: 'right', width: '88px' }}>Price (AED)</th>
                        <th style={{ ...thStyle, width: '88px' }}>Remarks</th>
                    </tr>
                </thead>
                <tbody>
                    {displayAssets.map((item, idx) => (
                        <tr key={item._id?.toString() || item.assetId || `asset-${idx}`}>
                            <td style={tdStyle}>{idx + 1}</td>
                            <td style={tdStyle}>{item.name || '—'}</td>
                            <td style={{ ...tdStyle, color: TEAL, fontWeight: 700, whiteSpace: 'nowrap' }}>{item.assetId || '—'}</td>
                            <td style={{ ...tdStyle, textAlign: 'center' }}>{item.quantity || 1}</td>
                            <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatPrice(item.assetValue)}</td>
                            <td style={tdStyle}>Core Asset</td>
                        </tr>
                    ))}
                </tbody>
            </table>

            <SectionTitle title="Attached accessories" />
            {attachedAccessories.length === 0 ? (
                <p style={{ margin: 0, padding: '10px 12px', border: `1px solid ${LINE}`, borderRadius: '8px', color: MUTED, fontSize: '12px' }}>
                    No accessories attached
                </p>
            ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                        <tr style={{ background: NAVY }}>
                            <th style={{ ...thStyle, width: '36px' }}>No.</th>
                            <th style={thStyle}>Item / accessory</th>
                            <th style={thStyle}>Asset ID</th>
                            <th style={{ ...thStyle, textAlign: 'center', width: '44px' }}>Qty</th>
                            <th style={{ ...thStyle, textAlign: 'right', width: '88px' }}>Price (AED)</th>
                            <th style={{ ...thStyle, width: '88px' }}>Remarks</th>
                        </tr>
                    </thead>
                    <tbody>
                        {attachedAccessories.map((acc, idx) => (
                            <tr key={acc._id?.toString() || acc.accessoryId || `acc-${idx}`}>
                                <td style={tdStyle}>{idx + 1}</td>
                                <td style={tdStyle}>{acc.name || '—'}</td>
                                <td style={{ ...tdStyle, color: TEAL, fontWeight: 700, whiteSpace: 'nowrap' }}>
                                    {acc.accessoryId || `${acc.parentAssetId}${acc.suffix}`}
                                </td>
                                <td style={{ ...tdStyle, textAlign: 'center' }}>1</td>
                                <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatPrice(acc.amount)}</td>
                                <td style={tdStyle}>Included</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}

            <div style={{
                marginTop: '14px',
                background: CARD_BG,
                border: `1px solid ${LINE}`,
                borderRadius: '8px',
                padding: '12px 14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
            }}
            >
                <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.04em', color: NAVY }}>TOTAL ASSET VALUE</div>
                    <div style={{ fontSize: '11px', color: MUTED, marginTop: '3px' }}>{assetCountLabel}</div>
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: TEAL }}>{formatAed(handoverGrandTotal)}</div>
            </div>

            <SectionTitle title="Acknowledgement & declaration" />
            <p style={{ margin: 0, fontSize: '12px', lineHeight: 1.55, color: NAVY }}>
                {isCompanyAllocation
                    ? `${assigneeName} acknowledges receipt of the above-mentioned asset(s) allocated for company use, subject to company policy on care, loss, and damage of company property.`
                    : `I, ${assigneeName}, acknowledge receipt of the above-mentioned asset(s) for use in the course of my assignment with the company, subject to company policy on care, loss, and damage of company property.`}
            </p>

            <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
                {signatureCard('Handover by', handoverByName, handoverBySigUrl, 'Signature recorded on original')}
                {signatureCard(
                    'Received and acknowledged',
                    assigneeName,
                    accepted ? receivedSigUrl : null,
                    accepted ? 'Signature recorded on original' : 'Signature pending',
                )}
            </div>

            <div style={{
                marginTop: '14px',
                paddingTop: '8px',
                borderTop: `1px solid ${LINE}`,
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '10px',
                color: MUTED,
            }}
            >
                <div>
                    <div>
                        Source generated: {generatedAt
                            ? generatedAt.toLocaleString('en-GB', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                            })
                            : '—'} | Handover date: {formatShortDate(handoverDateValue)}
                    </div>
                    <div>Original signed record remains authoritative.</div>
                </div>
                <div>1 / 1</div>
            </div>
        </div>
    );
});

function SectionTitle({ title, first = false }) {
    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: `${first ? '10px' : '14px'} 0 8px 0` }}>
            <span style={{ display: 'inline-block', width: '4px', height: '16px', background: TEAL, borderRadius: '2px' }} />
            <span style={{ fontSize: '15px', fontWeight: 700, color: NAVY }}>{title}</span>
        </div>
    );
}

function DetailCard({ label, value, style }) {
    return (
        <div style={style}>
            <div style={{ fontSize: '11px', color: MUTED, margin: '0 0 4px 0' }}>{label}</div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: NAVY }}>{value}</div>
        </div>
    );
}

HandoverFormView.displayName = 'HandoverFormView';

export default HandoverFormView;
