function serializeServiceFormValue(value) {
    if (typeof File !== 'undefined' && value instanceof File) {
        return `file:${value.name}:${value.size}:${value.lastModified}`;
    }
    if (Array.isArray(value)) {
        return `[${value.map(serializeServiceFormValue).join(',')}]`;
    }
    if (value && typeof value === 'object') {
        return `{${Object.keys(value)
            .sort()
            .map((key) => `${key}:${serializeServiceFormValue(value[key])}`)
            .join(',')}}`;
    }
    return JSON.stringify(value);
}

export function serviceFormValuesEqual(left, right) {
    return serializeServiceFormValue(left) === serializeServiceFormValue(right);
}

export function mergeServiceFormDraft(prev, baseline, next) {
    if (!prev || !baseline || !next) return next;
    const merged = { ...next };
    const keys = new Set([...Object.keys(prev), ...Object.keys(baseline), ...Object.keys(next)]);
    keys.forEach((key) => {
        if (!serviceFormValuesEqual(prev[key], baseline[key])) {
            merged[key] = prev[key];
        }
    });
    return merged;
}

export function hydrateServiceFormKeepingDraft({
    prev,
    next,
    hydratedRef,
    serviceKey,
    serviceKeyRef,
}) {
    const key = String(serviceKey || '');
    if (serviceKeyRef.current !== key) {
        serviceKeyRef.current = key;
        hydratedRef.current = next;
        return next;
    }
    if (hydratedRef.current == null) {
        hydratedRef.current = next;
        return next;
    }
    const merged = mergeServiceFormDraft(prev, hydratedRef.current, next);
    hydratedRef.current = next;
    return merged;
}
