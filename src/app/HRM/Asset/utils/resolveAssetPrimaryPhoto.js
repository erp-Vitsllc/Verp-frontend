function nestedPhotoRef(value) {
    if (value == null || value === '') return '';
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'object') {
        return (
            String(value.publicId || '').trim() ||
            String(value.key || '').trim() ||
            String(value.url || '').trim()
        );
    }
    return '';
}

function pickOwnPhoto(asset) {
    const galleryFirst = Array.isArray(asset?.images) && asset.images.length ? asset.images[0] : null;
    const candidates = [asset?.photo, asset?.imagePreview, asset?.assetPhoto, galleryFirst];
    for (const candidate of candidates) {
        const ref = nestedPhotoRef(candidate);
        if (ref) return ref;
    }
    return '';
}

function pickCategoryPhoto(asset) {
    const category = asset?.categoryId;
    if (category && typeof category === 'object') {
        return nestedPhotoRef(category.imagePreview || category.photo);
    }
    return '';
}

/** Asset profile photo first. Category art is only the fallback when the asset has no photo of its own. */
export function resolveAssetPrimaryPhoto(asset) {
    if (!asset) return null;
    return pickOwnPhoto(asset) || pickCategoryPhoto(asset) || null;
}

export function buildAssetGalleryImages(asset) {
    const galleryImages = Array.isArray(asset?.images) ? asset.images : [];
    return galleryImages.filter((img) => img && (img.url || typeof img === 'string'));
}
