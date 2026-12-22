export const SERVICE_KM_GPS_MESSAGE = 'Update your GPS before complete this service';

export function vehicleCurrentKm(asset) {
    const raw = asset?.currentKilometer ?? asset?.locator?.currentKilometer;
    const km = Number(raw);
    return Number.isFinite(km) ? km : null;
}

export function serviceKmAheadOfVehicle(reading, asset) {
    const entered = Number(reading);
    const current = vehicleCurrentKm(asset);
    return Number.isFinite(entered) && current != null && entered > current;
}

export function serviceKmReadingError(reading, asset) {
    const raw = String(reading ?? '').trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0) {
        return 'KM reading during service is required';
    }
    if (serviceKmAheadOfVehicle(value, asset)) {
        return SERVICE_KM_GPS_MESSAGE;
    }
    return '';
}

function serviceCompleteSaved(remark = {}) {
    return (
        String(remark?.vehicleServiceCompleted || '').toLowerCase() === 'live' ||
        Boolean(String(remark?.vehicleServiceCompletedAt || '').trim()) ||
        Boolean(String(remark?.oilServiceEndedAt || '').trim())
    );
}

/** Complete Service starts blank. A saved reading is shown only after it was entered, or on a finished record. */
export function completeServiceKmReading(remark = {}) {
    const saved = remark?.serviceKmReading;
    if (saved != null && String(saved).trim() !== '') return String(saved);
    if (!serviceCompleteSaved(remark)) return '';
    const fallback = remark?.currentKm;
    if (fallback != null && String(fallback).trim() !== '') return String(fallback);
    return '';
}
