import { parseVehicleServiceRemark } from '../components/vehicleServiceUtils';

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i;
const MAX_ADMIN_PHOTOS = 10;

function fileName(file) {
    if (!file) return '';
    if (typeof file === 'string') return file;
    return String(file.name || file.fileName || '').trim();
}

function fileMime(file) {
    if (!file || typeof file === 'string') return '';
    return String(file.mime || file.mimeType || '').trim().toLowerCase();
}

function fileUrl(file) {
    if (!file) return '';
    if (typeof file === 'string') return file.trim();
    return String(file.url || file.publicId || file.key || '').trim();
}

function urlWithoutQuery(value) {
    const raw = String(value || '').trim();
    const query = raw.indexOf('?');
    return query >= 0 ? raw.slice(0, query) : raw;
}

function photoIdentity(file) {
    const raw = urlWithoutQuery(fileUrl(file));
    if (!raw) return '';
    const marker = 'asset-service-attachments/';
    const idx = raw.indexOf(marker);
    return idx >= 0 ? raw.slice(idx) : raw;
}

export function isInitiateImageFile(file) {
    const mime = fileMime(file);
    if (mime.startsWith('image/')) return true;
    if (mime && mime !== 'application/octet-stream') return false;
    return IMAGE_EXT.test(fileName(file)) || IMAGE_EXT.test(urlWithoutQuery(fileUrl(file)));
}

export function isInitiateDocumentFile(file) {
    if (!fileUrl(file) && !fileName(file)) return false;
    return !isInitiateImageFile(file);
}

function supportingFilesFrom(service, remark) {
    const meta = remark && typeof remark === 'object' ? remark : parseVehicleServiceRemark(service) || {};
    return Array.isArray(meta.supportingFiles) ? meta.supportingFiles : [];
}

function asAdminPhoto(file) {
    const url = fileUrl(file);
    if (!url) return null;
    return {
        ...(typeof file === 'object' && file ? file : {}),
        url,
        name: fileName(file) || 'Photo',
    };
}

/** After Admin Review photos are saved, keep that list so removed photos stay removed. */
export function resolveAdminReviewBodyWorkPhotos(savedPhotos, service, remark) {
    if (Array.isArray(remark?.bodyWorkImages)) return remark.bodyWorkImages;
    return mergeInitiateImagesIntoAdminPhotos(savedPhotos, service, remark);
}

export function bodyWorkImageKeepFromForm(formData) {
    return (Array.isArray(formData?.existingBodyWorkImages) ? formData.existingBodyWorkImages : [])
        .map((img) => {
            const url =
                typeof img === 'string'
                    ? img.trim()
                    : String(img?.url || img?.publicId || img?.key || '').trim();
            if (!url) return null;
            const name =
                typeof img === 'string'
                    ? 'Photo'
                    : String(img?.name || img?.fileName || 'Photo').trim() || 'Photo';
            return { url, name };
        })
        .filter(Boolean);
}

/** Keep Admin Review photos, then append Initiate images that are not already there. */
export function mergeInitiateImagesIntoAdminPhotos(existingPhotos, service, remark) {
    const existing = Array.isArray(existingPhotos) ? existingPhotos : [];
    const seen = new Set(existing.map(photoIdentity).filter(Boolean));
    const next = [...existing];
    for (const file of supportingFilesFrom(service, remark)) {
        if (next.length >= MAX_ADMIN_PHOTOS) break;
        if (!isInitiateImageFile(file)) continue;
        const photo = asAdminPhoto(file);
        const id = photoIdentity(photo);
        if (!photo || !id || seen.has(id)) continue;
        seen.add(id);
        next.push(photo);
    }
    return next;
}

/** First Initiate document, used only when Admin Review has an Other Document slot. */
export function firstInitiateDocument(service, remark) {
    for (const file of supportingFilesFrom(service, remark)) {
        if (!isInitiateDocumentFile(file)) continue;
        const url = fileUrl(file);
        if (!url) continue;
        return {
            url,
            name: fileName(file) || 'Other Document',
        };
    }
    return null;
}
