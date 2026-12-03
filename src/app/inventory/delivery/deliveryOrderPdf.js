import { jsPDF } from 'jspdf';

const NAVY = [16, 52, 112];
const BLUE = [37, 99, 196];
const INK = [15, 23, 42];
const LABEL = [100, 116, 139];
const LINE = [186, 198, 214];
const HEAD = [241, 245, 249];
const WHITE = [255, 255, 255];

const PAGE_H = 297;
const LEFT = 12;
const RIGHT = 198;
const WIDTH = RIGHT - LEFT;
const BOTTOM = 12;
const ROW_H = 8;

const LOGO_URL = '/assets/certificate-logo-v2.png';
const LOGO_RATIO = 287 / 423;

let logoDataUrl;

function loadDeliveryLogo() {
    if (!logoDataUrl) {
        logoDataUrl = fetch(LOGO_URL)
            .then((response) => {
                if (!response.ok) throw new Error('Could not load the company logo.');
                return response.blob();
            })
            .then((blob) => new Promise((resolve, reject) => {
                const url = URL.createObjectURL(blob);
                const image = new Image();
                image.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = image.naturalWidth || image.width;
                    canvas.height = image.naturalHeight || image.height;
                    const context = canvas.getContext('2d');
                    context.fillStyle = '#ffffff';
                    context.fillRect(0, 0, canvas.width, canvas.height);
                    context.drawImage(image, 0, 0);
                    URL.revokeObjectURL(url);
                    resolve(canvas.toDataURL('image/png'));
                };
                image.onerror = () => {
                    URL.revokeObjectURL(url);
                    reject(new Error('Could not load the company logo.'));
                };
                image.src = url;
            }))
            .catch((error) => {
                logoDataUrl = null;
                throw error;
            });
    }
    return logoDataUrl;
}

const COLS = [
    { key: 'sl', label: 'SL', width: 14 },
    { key: 'material', label: 'Material Description', width: 86 },
    { key: 'model', label: 'Model No.', width: 40 },
    { key: 'qty', label: 'Qty', width: 22 },
    { key: 'unit', label: 'Unit', width: 24 },
];

function clean(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function fileToken(value) {
    const token = clean(value).replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    return token || 'Draft';
}

function parseDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    const date = match
        ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
        : (value ? new Date(value) : null);
    if (!date || Number.isNaN(date.getTime())) return null;
    return date;
}

function formatLongDate(value) {
    const date = parseDate(value);
    if (!date) return '';
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
}

function formatShortDate(value) {
    const date = parseDate(value);
    if (!date) return '';
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function sameName(left, right) {
    return clean(left).toLowerCase() === clean(right).toLowerCase();
}

function quantityText(line) {
    const value = Number(line?.quantity);
    if (!Number.isFinite(value) || value <= 0) return '';
    return Number.isInteger(value) ? String(value) : String(value);
}

function materialText(line) {
    const name = clean(line.itemName);
    const description = clean(line.description);
    if (name && description && description !== name) return `${name} — ${description}`;
    return name || description;
}

function signerBlock(name, date, signature) {
    return {
        name: clean(name),
        date: formatShortDate(date),
        signature: clean(signature),
    };
}

function buildDocument(source) {
    const form = source?.form || {};
    const lines = (form.lines || [])
        .map((line) => ({
            material: materialText(line),
            model: clean(line.modelNumber),
            qty: quantityText(line),
            unit: clean(line.unit),
        }))
        .filter((line) => line.material || line.qty)
        .map((line, index) => ({
            ...line,
            sl: String(index + 1).padStart(2, '0'),
        }));
    const preparedName = clean(source?.createdByName);
    const approvedName = clean(source?.approverName);
    const samePerson = preparedName && approvedName && sameName(preparedName, approvedName);
    const preparedSignature = clean(source?.preparedSignature);
    const approvedSignature = clean(source?.approvedSignature) || (samePerson ? preparedSignature : '');
    const prepared = signerBlock(preparedName, source?.createdAt, preparedSignature);
    const approved = signerBlock(
        approvedName || (samePerson ? preparedName : ''),
        source?.approvedAt || (samePerson ? source?.createdAt : ''),
        approvedSignature,
    );
    return {
        deliveryNo: clean(source?.deliveryNo),
        doDate: formatLongDate(form.doDate) || formatLongDate(source?.createdAt),
        projectName: clean(form.projectName),
        workOrderNo: clean(source?.workOrderNo),
        customerName: clean(source?.customerName),
        contactPersonName: clean(form.contactPersonName),
        deliveryAddress: clean(form.deliveryAddress),
        contactNumber: clean(form.contactNumber),
        note: clean(form.note),
        deliveredByName: clean(source?.deliveredByName),
        prepared,
        approved,
        received: signerBlock(source?.customerName, '', ''),
        lines,
        fileNo: fileToken(source?.deliveryNo || 'Draft'),
    };
}

function wrapped(pdf, text, width, size) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(size);
    const value = text || '';
    return value ? pdf.splitTextToSize(value, width) : [''];
}

function paintText(pdf, lines, x, y, size, style, color) {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
    pdf.setTextColor(...color);
    lines.forEach((line, index) => {
        pdf.text(line, x, y + index * (size * 0.42));
    });
    return lines.length * (size * 0.42);
}

function bar(pdf, x, y, width, title) {
    pdf.setFillColor(...NAVY);
    pdf.rect(x, y, width, 7, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...WHITE);
    pdf.text(title, x + 2.4, y + 4.7);
    return y + 7;
}

function fieldHeight(lines) {
    return 3.2 + Math.max(lines.length, 1) * 3.8 + 2.2;
}

function drawField(pdf, x, y, width, label, lines) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(...LABEL);
    pdf.text(label, x, y + 3.2);
    paintText(pdf, lines, x, y + 7.2, 9, 'bold', INK);
    return fieldHeight(lines);
}

function drawHeader(pdf, logo) {
    const logoH = 24;
    const logoW = logoH / LOGO_RATIO;
    const top = 8;
    if (logo) {
        pdf.addImage(logo, 'PNG', LEFT, top, logoW, logoH, 'vega-logo', 'FAST');
    } else {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(16);
        pdf.setTextColor(...NAVY);
        pdf.text('VEGA DIGITAL', LEFT, top + 8);
        pdf.setFontSize(9);
        pdf.setTextColor(...BLUE);
        pdf.text('IT SOLUTIONS LLC', LEFT, top + 13);
    }
    const titleY = top + logoH / 2 - 1;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.setTextColor(...NAVY);
    pdf.text('DELIVERY NOTE', RIGHT, titleY, { align: 'right' });
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(...BLUE);
    pdf.text('Original Copy', RIGHT, titleY + 5, { align: 'right' });
    return top + logoH + 4;
}

function drawDetails(pdf, y, doc) {
    const gap = 4;
    const colW = (WIDTH - gap) / 2;
    const rightX = LEFT + colW + gap;
    const pad = 3;
    const inner = colW - pad * 2;
    const leftFields = [
        ['Client Name', wrapped(pdf, doc.customerName, inner, 9).slice(0, 2)],
        ['Delivery Address', wrapped(pdf, doc.deliveryAddress, inner, 9).slice(0, 3)],
        ['Client Contact Person', wrapped(pdf, doc.contactPersonName, inner, 9).slice(0, 2)],
        ['Client Contact Number', wrapped(pdf, doc.contactNumber, inner, 9).slice(0, 2)],
    ];
    const rightFields = [
        ['Delivery Number', wrapped(pdf, doc.deliveryNo, inner, 9).slice(0, 2)],
        ['Delivery Date', wrapped(pdf, doc.doDate, inner, 9).slice(0, 2)],
        ['Project Name', wrapped(pdf, doc.projectName, inner, 9).slice(0, 2)],
        ['Work Order / LPO Reference', wrapped(pdf, doc.workOrderNo, inner, 9).slice(0, 2)],
    ];
    const leftH = leftFields.reduce((sum, field) => sum + fieldHeight(field[1]), 4);
    const rightH = rightFields.reduce((sum, field) => sum + fieldHeight(field[1]), 4);
    const bodyH = Math.max(leftH, rightH);
    const top = y;
    bar(pdf, LEFT, y, colW, 'CLIENT & DELIVERY DETAILS');
    bar(pdf, rightX, y, colW, 'DELIVERY INFORMATION');
    y += 7;
    pdf.setDrawColor(...LINE);
    pdf.setLineWidth(0.3);
    pdf.rect(LEFT, y, colW, bodyH, 'S');
    pdf.rect(rightX, y, colW, bodyH, 'S');
    let cursor = y + 2;
    leftFields.forEach(([label, lines]) => {
        cursor += drawField(pdf, LEFT + pad, cursor, inner, label, lines);
    });
    cursor = y + 2;
    rightFields.forEach(([label, lines]) => {
        cursor += drawField(pdf, rightX + pad, cursor, inner, label, lines);
    });
    return top + 7 + bodyH + 5;
}

function columnX(index) {
    let x = LEFT;
    for (let i = 0; i < index; i += 1) x += COLS[i].width;
    return x;
}

function drawTableHeader(pdf, y) {
    pdf.setFillColor(...HEAD);
    pdf.rect(LEFT, y, WIDTH, 7, 'F');
    pdf.setDrawColor(...LINE);
    pdf.setLineWidth(0.25);
    pdf.rect(LEFT, y, WIDTH, 7, 'S');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...NAVY);
    COLS.forEach((column, index) => {
        const x = columnX(index);
        pdf.text(column.label, x + 2, y + 4.6);
        if (index > 0) pdf.line(x, y, x, y + 7);
    });
    return y + 7;
}

function drawMaterialRow(pdf, y, line) {
    const materialW = COLS[1].width - 4;
    const modelW = COLS[2].width - 4;
    const material = wrapped(pdf, line.material, materialW, 8).slice(0, 2);
    const model = wrapped(pdf, line.model, modelW, 8).slice(0, 2);
    const height = Math.max(ROW_H, 3 + Math.max(material.length, model.length) * 3.6);
    pdf.setDrawColor(...LINE);
    pdf.setLineWidth(0.2);
    pdf.rect(LEFT, y, WIDTH, height, 'S');
    COLS.forEach((column, index) => {
        if (index > 0) pdf.line(columnX(index), y, columnX(index), y + height);
    });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...INK);
    const mid = y + height / 2 + 1.2;
    pdf.text(line.sl, LEFT + 2, mid);
    paintText(pdf, material, columnX(1) + 2, y + 4.4, 8, 'normal', INK);
    paintText(pdf, model, columnX(2) + 2, y + 4.4, 8, 'normal', INK);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...INK);
    pdf.text(line.qty || '', columnX(3) + 2, mid);
    pdf.text(line.unit || '', columnX(4) + 2, mid);
    return height;
}

function drawRemarks(pdf, y, doc) {
    const lines = wrapped(pdf, doc.note, WIDTH - 6, 8).slice(0, 4);
    const height = Math.max(16, 8 + lines.length * 3.6);
    const top = bar(pdf, LEFT, y, WIDTH, 'Remarks / Delivery Instructions');
    pdf.setDrawColor(...LINE);
    pdf.rect(LEFT, top, WIDTH, height, 'S');
    if (doc.note) paintText(pdf, lines, LEFT + 3, top + 5, 8, 'normal', INK);
    return top + height + 4;
}

function drawDeliveredBy(pdf, y, doc) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(...NAVY);
    pdf.text('Delivered By', LEFT, y + 4);
    const colW = (WIDTH - 8) / 2;
    const fields = [
        ['Delivered Person Name', doc.deliveredByName],
        ['Delivered Person Contact Number', ''],
    ];
    fields.forEach(([label, value], index) => {
        const x = LEFT + index * (colW + 8);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.5);
        pdf.setTextColor(...LABEL);
        pdf.text(label, x, y + 10);
        pdf.setDrawColor(...LINE);
        pdf.setLineWidth(0.25);
        pdf.line(x, y + 16, x + colW, y + 16);
        if (value) {
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(9);
            pdf.setTextColor(...INK);
            pdf.text(value, x, y + 14.5);
        }
    });
    return y + 22;
}

function drawAcknowledgement(pdf, y) {
    const text = 'Acknowledgement: The above materials have been received in the stated quantities, subject to any remarks recorded on this delivery note.';
    const lines = wrapped(pdf, text, WIDTH, 7.5);
    paintText(pdf, lines, LEFT, y + 3, 7.5, 'italic', LABEL);
    return y + 4 + lines.length * 3.4;
}

function imageKind(dataUrl) {
    const value = String(dataUrl || '').toLowerCase();
    if (value.includes('image/jpeg') || value.includes('image/jpg')) return 'JPEG';
    if (value.includes('image/webp')) return 'WEBP';
    return 'PNG';
}

function drawSignRow(pdf, x, y, width, person, { nameOnly = false } = {}) {
    const baseline = y + 4.2;
    const date = nameOnly ? '' : clean(person?.date);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    const dateW = date ? pdf.getTextWidth(date) + 1.2 : 0;
    const signW = nameOnly ? 0 : 14;
    const gap = 1.4;
    const nameLimit = Math.max(18, width - dateW - signW - gap * (nameOnly ? 0 : 2));
    pdf.setFontSize(7);
    pdf.setTextColor(...LABEL);
    pdf.text('Name:', x, baseline);
    const labelW = pdf.getTextWidth('Name:') + 1.2;
    const name = wrapped(pdf, person?.name, Math.max(8, nameLimit - labelW), 7).slice(0, 1)[0] || '';
    if (name) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7);
        pdf.setTextColor(...INK);
        pdf.text(name, x + labelW, baseline);
    }
    if (nameOnly) return;
    const signX = x + nameLimit + gap;
    if (person?.signature) {
        try {
            pdf.addImage(person.signature, imageKind(person.signature), signX, y - 0.8, signW, 6.5);
        } catch {
            pdf.setDrawColor(...LINE);
            pdf.line(signX, baseline + 0.6, signX + signW, baseline + 0.6);
        }
    } else {
        pdf.setDrawColor(...LINE);
        pdf.line(signX, baseline + 0.6, signX + signW, baseline + 0.6);
    }
    if (date) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6.5);
        pdf.setTextColor(...INK);
        pdf.text(date, x + width, baseline, { align: 'right' });
    }
}

function drawSignatures(pdf, y, doc) {
    const gap = 3;
    const boxW = (WIDTH - gap * 2) / 3;
    const boxH = 16;
    const blocks = [
        ['Prepared By', doc.prepared, false],
        ['Approved By', doc.approved, false],
        ['Received By', doc.received, true],
    ];
    blocks.forEach(([title, person, nameOnly], index) => {
        const x = LEFT + index * (boxW + gap);
        pdf.setDrawColor(...LINE);
        pdf.setLineWidth(0.3);
        pdf.rect(x, y, boxW, boxH, 'S');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(...NAVY);
        pdf.text(title, x + 2, y + 4.6);
        drawSignRow(pdf, x + 2, y + 8, boxW - 4, person, { nameOnly });
    });
    return y + boxH;
}

export async function downloadDeliveryOrderPdf(source, options = {}) {
    const doc = buildDocument(source);
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    pdf.setProperties({ title: doc.deliveryNo ? `Delivery Note ${doc.deliveryNo}` : 'Delivery Note' });
    const logo = await loadDeliveryLogo().catch(() => '');
    let y = drawHeader(pdf, logo);
    y = drawDetails(pdf, y, doc);
    y = bar(pdf, LEFT, y, WIDTH, 'MATERIAL DELIVERY DETAILS');

    const openTable = () => {
        y = drawTableHeader(pdf, y);
    };
    openTable();
    doc.lines.forEach((line) => {
        const material = wrapped(pdf, line.material, COLS[1].width - 4, 8).slice(0, 2);
        const model = wrapped(pdf, line.model, COLS[2].width - 4, 8).slice(0, 2);
        const height = Math.max(ROW_H, 3 + Math.max(material.length, model.length) * 3.6);
        if (y + height > PAGE_H - BOTTOM) {
            pdf.addPage();
            y = 16;
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(11);
            pdf.setTextColor(...NAVY);
            pdf.text('DELIVERY NOTE', LEFT, y);
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(8);
            pdf.setTextColor(...LABEL);
            if (doc.deliveryNo) pdf.text(doc.deliveryNo, RIGHT, y, { align: 'right' });
            y += 6;
            openTable();
        }
        y += drawMaterialRow(pdf, y, line);
    });

    y += 4;
    const tail = 16 + 22 + 12 + 16;
    if (y + tail > PAGE_H - BOTTOM) {
        pdf.addPage();
        y = 16;
    }
    y = drawRemarks(pdf, y, doc);
    y = drawDeliveredBy(pdf, y, doc);
    y = drawAcknowledgement(pdf, y);
    drawSignatures(pdf, y + 2, doc);

    if (options.output === 'arraybuffer') return pdf.output('arraybuffer');
    if (options.output === 'blob') {
        const raw = pdf.output('blob');
        return raw.type === 'application/pdf' ? raw : new Blob([raw], { type: 'application/pdf' });
    }
    pdf.save(`Delivery-Note-${doc.fileNo}.pdf`);
    return true;
}
