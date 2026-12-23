import { parseVehicleServiceRemark, vehicleServiceTypeKey } from '../components/vehicleServiceUtils';

const ATTACHMENT_CATEGORIES = [
    { id: 'initiate', title: 'Initiate Service' },
    { id: 'admin', title: 'Vehicle Admin Review' },
    { id: 'schedule', title: 'Vehicle Service Schedule' },
    { id: 'complete', title: 'Complete Vehicle Service' },
    { id: 'payment', title: 'Accounts & Payment' },
];

function asText(value) {
    return String(value || '').trim();
}

function fileUrl(value) {
    if (!value) return '';
    if (typeof value === 'string') return value.trim();
    return asText(value.url || value.publicId || value.key || value.fileUrl || value.href);
}

function fileName(value, fallback = '') {
    if (!value || typeof value === 'string') return fallback;
    return asText(value.name || value.fileName) || fallback;
}

function fileMime(value) {
    if (!value || typeof value === 'string') return '';
    return asText(value.mime || value.mimeType);
}

function isAccidentRepair(service, remark) {
    const type = vehicleServiceTypeKey(service) || asText(remark.serviceType);
    return type === 'Accident Repair';
}

function scheduleWasSaved(remark) {
    return Boolean(
        remark.garageSubmittedByName ||
        remark.garageSubmittedAt ||
        remark.serviceScheduleCompletedAt ||
        remark.oilServiceScheduledAt,
    );
}

/**
 * Documents attached to a vehicle service, grouped by the workflow step that added them.
 */
export function buildVehicleServiceAttachmentGroups(service) {
    if (!service) return [];
    const remark = parseVehicleServiceRemark(service) || {};
    const accident = isAccidentRepair(service, remark);
    const buckets = Object.fromEntries(ATTACHMENT_CATEGORIES.map((category) => [category.id, []]));
    const seenByCategory = Object.fromEntries(ATTACHMENT_CATEGORIES.map((category) => [category.id, new Set()]));

    const add = (categoryId, { id, url, name, mime }) => {
        const href = asText(url);
        const fileLabel = asText(name);
        if (!href && !fileLabel) return;
        const dedupe = href || `${categoryId}:${fileLabel}`;
        const seen = seenByCategory[categoryId];
        if (seen.has(dedupe)) return;
        seen.add(dedupe);
        buckets[categoryId].push({
            id: id || dedupe,
            url: href,
            name: fileLabel,
            mime: asText(mime),
        });
    };

    const addList = (categoryId, list, prefix) => {
        (Array.isArray(list) ? list : []).forEach((row, index) => {
            add(categoryId, {
                id: `${prefix}-${index}`,
                url: fileUrl(row),
                name: fileName(row),
                mime: fileMime(row),
            });
        });
    };

    addList('initiate', remark.supportingFiles || service.supportingFiles, 'initiate-file');
    addList('initiate', remark.photos, 'initiate-photo');
    addList('initiate', service.photos, 'service-photo');

    if (accident) {
        add('admin', {
            id: 'police-report',
            url: service.attachment,
            name: remark.policeReportName || remark.attachmentName,
        });
        add('admin', {
            id: 'accident-quote-2',
            url: service.quotation2,
            name: remark.quotation2Name || remark.claimReportName,
        });
        add('admin', {
            id: 'police-fine',
            url: service.quotation3,
            name: remark.quotation3Name,
        });
        add('admin', {
            id: 'accident-other',
            url: remark.tireConditionUrl || service.tireCondition,
            name: remark.tireConditionName,
        });
        addList('admin', remark.accidentImages, 'accident-photo');
        addList('admin', remark.accidentGarageQuotes, 'garage-quote');
    } else {
        add('admin', {
            id: 'quote-q1',
            url: service.attachment,
            name: remark.attachmentName || remark.quotation1Name,
        });
        add('admin', {
            id: 'quote-q2',
            url: service.quotation2,
            name: remark.quotation2Name,
        });
        add('admin', {
            id: 'quote-q3',
            url: service.quotation3,
            name: remark.quotation3Name,
        });
        addList('admin', remark.extraQuotations, 'extra-quote');
        addList('admin', remark.bodyWorkImages, 'admin-photo');
        add('admin', {
            id: 'tire-condition',
            url: remark.tireConditionUrl || service.tireCondition,
            name: remark.tireConditionName,
        });
    }

    const scheduleUrl = remark.garageAttachmentUrl || remark.garageBillAttachmentUrl;
    const invoiceUrl =
        service.shopInvoice ||
        remark.garageInvoiceUrl ||
        remark.shopInvoiceUrl;
    if (scheduleUrl && scheduleWasSaved(remark)) {
        add('schedule', {
            id: 'schedule-document',
            url: scheduleUrl,
            name: remark.garageAttachmentName || remark.garageBillAttachmentName,
        });
    }

    add('complete', {
        id: 'garage-invoice',
        url: invoiceUrl || (!scheduleWasSaved(remark) ? scheduleUrl : ''),
        name: remark.garageInvoiceName || remark.shopInvoiceName,
    });
    add('complete', {
        id: 'service-report',
        url: service.serviceCompletionReport || remark.garageReportUrl,
        name: remark.garageReportName || remark.serviceReportName,
    });
    add('complete', {
        id: 'other-document',
        url: service.invoice || remark.returnOtherDocUrl,
        name: remark.returnOtherDocName,
    });
    addList('complete', remark.returnOtherDocs, 'return-other');
    addList('complete', remark.newConditionImages, 'condition-photo');

    addList('payment', remark.paymentToGarageAttachments, 'payment-to-garage');
    (Array.isArray(remark.zohoBills) ? remark.zohoBills : []).forEach((row, index) => {
        add('payment', {
            id: `zoho-bill-${row?.id || index}`,
            url: row?.garageAttachmentUrl || row?.garageBillAttachmentUrl,
            name: row?.garageAttachmentName,
        });
    });

    return ATTACHMENT_CATEGORIES
        .map((category) => ({
            ...category,
            items: buckets[category.id],
        }))
        .filter((category) => category.items.length);
}

/** Flat list kept for any caller that still reads every service attachment. */
export function buildVehicleServiceAttachmentRows(service) {
    return buildVehicleServiceAttachmentGroups(service).flatMap((group) =>
        group.items.map((item) => ({
            ...item,
            label: group.title,
        })),
    );
}
