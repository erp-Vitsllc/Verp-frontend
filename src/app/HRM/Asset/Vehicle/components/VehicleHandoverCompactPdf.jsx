'use client';

import {
    PDF_COMPACT_CLASS,
    PDF_COMPACT_FONT_FAMILY,
    PDF_COMPACT_LOGO_URL,
    PDF_COMPACT_TEAL,
} from '../utils/vehicleHandoverFormPdfConstants';
import { VEHICLE_HANDOVER_POLICY_BLOCKS } from '../utils/vehicleHandoverPdfPolicyBlocks';
import VehicleHandoverPdfAssessmentPhoto from './VehicleHandoverPdfAssessmentPhoto';

const IMPORTANT_NOTE =
    'Please be advised that if evidence of any scratches or damages is not provided during the handover process, and such damages are not recorded in our previous handover history, the current damages will be attributed to your responsibility. Therefore, we strongly recommend updating the vehicle condition thoroughly during the handover. Ensure a smooth and transparent vehicle handover or takeover process, please provide photos of the car from all sides, both exterior and interior, at the time of handover. Kindly mark all relevant details in the vehicle condition report.';

const ACKNOWLEDGEMENT =
    'By signing below, I acknowledge that I have read, understood, and agree to comply with the terms and conditions outlined in the policy. I confirm that I have received the vehicle in the condition described above. I accept full responsibility for any additional damage that is not recorded in this handover report.';

function displayValue(value, fallback = '—') {
    const text = String(value ?? '').trim();
    if (!text || text === '—' || text === '-') return fallback;
    return text;
}

function getSignatureUrl(sig) {
    if (!sig) return null;

    let url = null;
    if (typeof sig === 'string') {
        url = sig;
    } else if (typeof sig === 'object') {
        url =
            sig.url ||
            sig.data ||
            sig.path ||
            sig.publicId ||
            (typeof sig.signature === 'string'
                ? sig.signature
                : sig.signature?.url || sig.signature?.data || sig.signature?.path || sig.signature?.publicId) ||
            (typeof sig.actorSignature === 'string'
                ? sig.actorSignature
                : sig.actorSignature?.url ||
                  sig.actorSignature?.data ||
                  sig.actorSignature?.path ||
                  sig.actorSignature?.publicId) ||
            null;
    }

    if (!url || typeof url !== 'string' || url === 'undefined' || url === 'null' || url.includes('[object Object]')) {
        return null;
    }

    if (url.startsWith('data:') || url.startsWith('http')) return url;

    const normalizedPath = url.startsWith('/') ? url : `/${url}`;
    const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api').replace('/api', '');
    const isUpload =
        normalizedPath.includes('uploads') ||
        normalizedPath.includes('signatures') ||
        normalizedPath.includes('employee');

    if (isUpload || !normalizedPath.startsWith('/assets')) {
        if (!normalizedPath.includes('uploads') && !normalizedPath.startsWith('/storage')) {
            const key = url.replace(/^\//, '');
            const storageBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');
            return `${storageBase}/storage/file?key=${encodeURIComponent(key)}`;
        }
        return `${apiBase}${normalizedPath}`.replace(/([^:]\/)\/+/g, '$1');
    }

    return normalizedPath;
}

function CompactStyles() {
    return (
        <style jsx global>{`
            .${PDF_COMPACT_CLASS} {
                font-family: ${PDF_COMPACT_FONT_FAMILY} !important;
                color: #1f2937 !important;
                height: 100%;
                display: flex;
                flex-direction: column;
            }
            .${PDF_COMPACT_CLASS} * {
                font-family: ${PDF_COMPACT_FONT_FAMILY} !important;
            }
            .${PDF_COMPACT_CLASS} h1 {
                font-size: 16.5pt !important;
                line-height: 1.15 !important;
                font-weight: 700 !important;
                color: #0f172a !important;
            }
            .${PDF_COMPACT_CLASS} p,
            .${PDF_COMPACT_CLASS} span {
                color: inherit;
            }
            .vh-compact-card {
                border: 1px solid #e5e7eb;
                border-radius: 6px;
                background: #f8fafc;
                padding: 5px 7px;
                min-width: 0;
            }
            .vh-compact-label {
                display: block;
                font-size: 7.5pt !important;
                line-height: 1.2 !important;
                color: #6b7280 !important;
                font-weight: 500 !important;
            }
            .vh-compact-value {
                display: block;
                margin-top: 1px;
                font-size: 9pt !important;
                line-height: 1.25 !important;
                color: #111827 !important;
                font-weight: 700 !important;
                word-break: break-word;
            }
            .vh-compact-section {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 8px 0 6px;
                font-size: 11pt !important;
                line-height: 1.2 !important;
                font-weight: 700 !important;
                color: #111827 !important;
            }
            .vh-compact-policy,
            .vh-compact-policy p {
                font-size: 8pt !important;
                line-height: 1.28 !important;
                color: #1f2937 !important;
            }
            .vh-compact-note,
            .vh-compact-note span {
                font-size: 7.5pt !important;
                line-height: 1.3 !important;
                color: #334155 !important;
            }
            .vh-compact-meta {
                font-size: 8pt !important;
                line-height: 1.25 !important;
                color: #475569 !important;
            }
            .vh-compact-company {
                font-size: 8.5pt !important;
                line-height: 1.25 !important;
                font-weight: 700 !important;
                color: #1e293b !important;
            }
            .vh-compact-small {
                font-size: 7.5pt !important;
                line-height: 1.25 !important;
            }
            .vh-compact-footer,
            .vh-compact-footer p {
                font-size: 7.5pt !important;
                line-height: 1.25 !important;
                color: #475569 !important;
            }
            .vh-compact-page-no {
                font-size: 8.5pt !important;
                font-weight: 700 !important;
                color: #1e293b !important;
            }
            .vh-compact-section::before {
                content: '';
                width: 3px;
                height: 14px;
                border-radius: 2px;
                background: ${PDF_COMPACT_TEAL};
                flex-shrink: 0;
            }
        `}</style>
    );
}

function CompactHeader({ assetNo, plate, title, subtitle }) {
    return (
        <div className="shrink-0">
            <div className="flex items-start justify-between gap-3">
                <img
                    src={PDF_COMPACT_LOGO_URL}
                    alt="VEGA"
                    className="h-[42px] w-auto object-contain object-left"
                />
                <div className="text-right">
                    <p className="vh-compact-company uppercase tracking-wide">
                        VEGA DIGITAL IT SOLUTIONS LLC
                    </p>
                    <p className="vh-compact-meta mt-0.5">
                        {displayValue(assetNo)} | {displayValue(plate)}
                    </p>
                </div>
            </div>
            <div className="mt-1.5 h-[2px] w-full" style={{ background: PDF_COMPACT_TEAL }} />
            <h1 className="mt-2 text-[16.5pt] font-bold leading-tight text-slate-900">{title}</h1>
            <p className="vh-compact-meta mt-0.5">{subtitle}</p>
        </div>
    );
}

function CompactFooter({ pageNumber }) {
    return (
        <div className="vh-compact-footer mt-auto shrink-0 pt-2">
            <div className="flex items-end justify-between gap-3 border-t border-slate-200 pt-1.5">
                <div>
                    <p>+971 4 340 99 88 | hello@vitsllc.com | www.vitsllc.com</p>
                    <p>Damascus Street, Qusais, Al Mansoor Building, 4th Floor, Office 406, Dubai, UAE</p>
                </div>
                <p className="vh-compact-page-no">{pageNumber} / 2</p>
            </div>
        </div>
    );
}

function DetailCard({ label, value, className = '' }) {
    return (
        <div className={`vh-compact-card ${className}`}>
            <span className="vh-compact-label">{label}</span>
            <span className="vh-compact-value">{displayValue(value)}</span>
        </div>
    );
}

function SignatureBlock({ title, name, date, time, signature }) {
    const sigUrl = getSignatureUrl(signature);
    const stamp = [displayValue(date, ''), displayValue(time, '')].filter(Boolean).join(' | ');

    return (
        <div className="vh-compact-card min-h-[78px]">
            <p className="vh-compact-small font-bold text-slate-800">{title}</p>
            <p className="vh-compact-small mt-1 font-semibold leading-snug text-slate-900">{displayValue(name)}</p>
            {stamp ? <p className="vh-compact-small mt-0.5 text-slate-500">{stamp}</p> : null}
            <div className="mt-1 flex h-[28px] items-end">
                {sigUrl ? (
                    <img
                        src={sigUrl}
                        alt={`${title} signature`}
                        className="max-h-[28px] max-w-full object-contain object-left"
                    />
                ) : (
                    <span className="vh-compact-small text-slate-400">Signature</span>
                )}
            </div>
        </div>
    );
}

export function VehicleHandoverCompactPage1({ headerTable, accessories = [] }) {
    const modelBrand = [displayValue(headerTable.model, ''), displayValue(headerTable.brand, '')]
        .filter(Boolean)
        .join(' / ');

    return (
        <div className={PDF_COMPACT_CLASS}>
            <CompactStyles />
            <CompactHeader
                assetNo={headerTable.assetNo}
                plate={headerTable.vehicleNo}
                title="Vehicle handover & usage policy"
                subtitle={`Vehicle assignment record | Handover date: ${displayValue(headerTable.handoverDate)}`}
            />

            <p className="vh-compact-section">Vehicle and assignment details</p>
            <div className="grid grid-cols-3 gap-1.5">
                <DetailCard label="Vehicle No" value={headerTable.vehicleNo} />
                <DetailCard label="Model / Brand" value={modelBrand} />
                <DetailCard label="Year" value={headerTable.year} />
                <DetailCard label="Asset No" value={headerTable.assetNo} />
                <DetailCard label="Registration expiry" value={headerTable.regExpiry} />
                <DetailCard label="Warranty" value={headerTable.warranty} />
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <DetailCard label="Handover by" value={headerTable.handoverBy} />
                <DetailCard label="Handover to" value={headerTable.handoverTo} />
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                <DetailCard label="Current KM" value={headerTable.currentKm || headerTable.currentUsage} />
                <DetailCard label="Vehicle value" value={headerTable.vehicleValue} />
                <DetailCard
                    label="Driving license age"
                    value={displayValue(headerTable.drivingLicenseAge, 'Not recorded')}
                />
                <DetailCard label="Insurance by" value={headerTable.insuranceBy} />
                <DetailCard label="Insurance expiry" value={headerTable.insuranceExpiry} />
                <DetailCard label="Handover date" value={headerTable.handoverDate} />
            </div>

            <p className="vh-compact-section">Vehicle usage policy</p>
            <div className="vh-compact-policy space-y-[3px]">
                {VEHICLE_HANDOVER_POLICY_BLOCKS.map((block) =>
                    block.type === 'paragraph' ? (
                        <p key={block.id}>{block.text}</p>
                    ) : (
                        <p key={block.id}>
                            <span className="font-bold">{block.heading}</span>
                            {block.text}
                        </p>
                    ),
                )}
            </div>

            <p className="vh-compact-section">Vehicle accessories by receiver</p>
            <div className="grid grid-cols-5 gap-1.5">
                {accessories.map((row) => {
                    const status = row.present === true ? 'Yes' : row.present === false ? 'No' : '—';
                    const comment = String(row.comment || '').trim();
                    return (
                        <div key={row.key} className="vh-compact-card">
                            <p className="vh-compact-small font-bold leading-tight text-slate-900">
                                {row.label} {status}
                            </p>
                            <p className="vh-compact-small mt-0.5 text-slate-500">Comment: {comment || '—'}</p>
                            {row.present === true && row.photo ? (
                                <VehicleHandoverPdfAssessmentPhoto
                                    photo={row.photo}
                                    label={row.label}
                                    heightClass="h-[42px]"
                                />
                            ) : null}
                        </div>
                    );
                })}
            </div>

            <CompactFooter pageNumber={1} />
        </div>
    );
}

export function VehicleHandoverCompactPage2({
    headerTable,
    bodyViews = [],
    additionalInfo = '',
    receiver,
    officeUse,
}) {
    return (
        <div className={PDF_COMPACT_CLASS}>
            <CompactStyles />
            <CompactHeader
                assetNo={headerTable.assetNo}
                plate={headerTable.vehicleNo}
                title="Vehicle condition & acknowledgement"
                subtitle="Original inspection photographs | Handover approval record"
            />

            <p className="vh-compact-section">Vehicle inspection photos</p>
            <div className="grid grid-cols-3 gap-1.5">
                {bodyViews.map((view) => {
                    const comment = String(view?.comment || '').trim();
                    return (
                        <div key={view.key} className="vh-compact-card">
                            <p className="vh-compact-small font-bold text-slate-900">{view.label}</p>
                            <VehicleHandoverPdfAssessmentPhoto
                                photo={view?.photo}
                                label={view.label}
                                heightClass="h-[68px]"
                            />
                            <p className="vh-compact-small mt-0.5 text-slate-500">Comment: {comment || '—'}</p>
                        </div>
                    );
                })}
            </div>

            <p className="vh-compact-section">Additional vehicle information</p>
            <p className="vh-compact-policy">{displayValue(additionalInfo)}</p>

            <p className="vh-compact-note mt-1.5">
                <span className="font-bold">Important Note: </span>
                {IMPORTANT_NOTE}
            </p>
            <p className="vh-compact-note mt-1">
                <span className="font-bold">Acknowledgement: </span>
                {ACKNOWLEDGEMENT}
            </p>

            <p className="vh-compact-section">Handover and office approval record</p>
            <div className="grid grid-cols-3 gap-1.5">
                <SignatureBlock
                    title="Hand Over To / Receiver"
                    name={receiver?.name}
                    date={receiver?.date}
                    time={receiver?.time}
                    signature={receiver?.signature || receiver?.person?.signature}
                />
                <SignatureBlock
                    title="Prepared By"
                    name={officeUse?.preparedBy?.name}
                    date={officeUse?.preparedBy?.date}
                    time={officeUse?.preparedBy?.time}
                    signature={officeUse?.preparedBy?.signature}
                />
                <SignatureBlock
                    title="HR Approval"
                    name={officeUse?.hr?.name}
                    date={officeUse?.hr?.date}
                    time={officeUse?.hr?.time}
                    signature={officeUse?.hr?.signature}
                />
            </div>

            <CompactFooter pageNumber={2} />
        </div>
    );
}
