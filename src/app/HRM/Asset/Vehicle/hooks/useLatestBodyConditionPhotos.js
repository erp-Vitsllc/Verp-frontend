'use client';

import { useEffect, useState } from 'react';
import axiosInstance from '@/utils/axios';
import { buildLatestBodyConditionPhotosByKey } from '../utils/vehicleServiceNewConditionPhotos';

function historyListFromResponse(payload) {
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.history)) return payload.history;
    return [];
}

/** Latest assignment body-condition photos, keyed by Front View, Back View, … */
export default function useLatestBodyConditionPhotos(vehicleId) {
    const [photosByKey, setPhotosByKey] = useState({});

    useEffect(() => {
        if (!vehicleId) {
            setPhotosByKey({});
            return undefined;
        }

        let cancelled = false;
        (async () => {
            try {
                const response = await axiosInstance.get(`/AssetItem/${vehicleId}/history`, {
                    params: { forHandover: '1', includeReports: '1' },
                });
                if (cancelled) return;
                setPhotosByKey(buildLatestBodyConditionPhotosByKey(historyListFromResponse(response.data)));
            } catch {
                if (!cancelled) setPhotosByKey({});
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [vehicleId]);

    return photosByKey;
}
