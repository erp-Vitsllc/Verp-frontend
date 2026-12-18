import { formatWarrantyExpiryFromAsset } from './vehicleOilServiceDetailGrid';
import { isVehicleDocumentOld } from './vehicleDocumentLifecycle';

function parseWarrantyEnabled(value) {
    if (typeof value === 'boolean') return value;
    const raw = String(value || '').toLowerCase().trim();
    if (['yes', 'true', '1', 'enabled', 'active'].includes(raw)) return true;
    if (['no', 'false', '0', 'disabled', 'inactive'].includes(raw)) return false;
    return null;
}

function liveWarrantyDoc(asset) {
    const docs = Array.isArray(asset?.documents) ? asset.documents : [];
    const live = docs.filter((d) => {
        const type = String(d?.type || d?.documentType || '').toLowerCase();
        return type === 'warranty' && !isVehicleDocumentOld(d);
    });
    if (!live.length) return null;
    return [...live].sort((a, b) => {
        const ta = new Date(a.issueDate || a.expiryDate || a.createdAt || 0).getTime();
        const tb = new Date(b.issueDate || b.expiryDate || b.createdAt || 0).getTime();
        return tb - ta;
    })[0];
}

function expiryStillCoversToday(expiry) {
    if (!expiry) return false;
    const end = new Date(expiry);
    return !Number.isNaN(end.getTime()) && end >= new Date(new Date().toDateString());
}

/** True when the vehicle has an active warranty (shows warranty payment fields). */
export function vehicleHasActiveWarranty(asset) {
    if (!asset) return false;
    const flag =
        parseWarrantyEnabled(asset.warrantyEnabled) ??
        parseWarrantyEnabled(asset.warranty) ??
        parseWarrantyEnabled(asset.hasWarranty);
    const liveDoc = liveWarrantyDoc(asset);
    // Warranty Details is the record. The Add Vehicle toggle defaults to off
    // and must not hide a card that was saved later.
    if (liveDoc) {
        if (!liveDoc.expiryDate) return true;
        return expiryStillCoversToday(liveDoc.expiryDate);
    }
    const expiry = asset?.warrantyExpiryDate || asset?.warrantyEndDate || null;
    if (flag === false) return false;
    if (flag === true) {
        if (!expiry) return true;
        return expiryStillCoversToday(expiry);
    }
    if (expiry) return expiryStillCoversToday(expiry);
    return false;
}

export function resolveDefaultPaymentMode(asset) {
    return vehicleHasActiveWarranty(asset) ? 'warranty' : 'amount';
}

export { formatWarrantyExpiryFromAsset };
