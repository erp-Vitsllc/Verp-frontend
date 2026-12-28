'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, LocateFixed, MapPin, Search } from 'lucide-react';

const LEAFLET_STYLESHEET = '/vendor/leaflet/leaflet.css';
const LEAFLET_SCRIPT = '/vendor/leaflet/leaflet.js';

const DUBAI = { lat: 25.2048, lng: 55.2708 };

function loadLeafletScript() {
    if (typeof window === 'undefined') {
        return Promise.reject(new Error('The map could not be loaded.'));
    }
    if (window.L) return Promise.resolve(window.L);

    const existing = document.querySelector(`script[src="${LEAFLET_SCRIPT}"]`);
    if (existing) {
        return new Promise((resolve, reject) => {
            if (window.L) {
                resolve(window.L);
                return;
            }
            existing.addEventListener('load', () => {
                if (window.L) resolve(window.L);
                else reject(new Error('The map could not be loaded.'));
            }, { once: true });
            existing.addEventListener('error', () => reject(new Error('The map could not be loaded.')), { once: true });
        });
    }

    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = LEAFLET_SCRIPT;
        script.async = true;
        script.onload = () => {
            if (window.L) resolve(window.L);
            else reject(new Error('The map could not be loaded.'));
        };
        script.onerror = () => reject(new Error('The map could not be loaded.'));
        document.head.appendChild(script);
    });
}

function mapsLinkFor(lat, lng) {
    const latitude = Number(lat).toFixed(6);
    const longitude = Number(lng).toFixed(6);
    return `https://www.google.com/maps?q=${latitude},${longitude}`;
}

function decoded(value) {
    const text = String(value || '');
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}

export function parsePinnedPoint(mapLink, location) {
    const sources = [mapLink, location].map(decoded);
    for (const text of sources) {
        const at = text.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
        const query = text.match(/[?&](?:q|query)=(?:loc:)?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
        const place = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
        const pair = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
        const match = at || query || place || pair;
        if (!match) continue;
        const lat = Number(match[1]);
        const lng = Number(match[2]);
        if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
            return { lat, lng };
        }
    }
    return null;
}

export function googleMapsHref(mapLink, location) {
    const point = parsePinnedPoint(mapLink, location);
    if (point) return mapsLinkFor(point.lat, point.lng);
    const query = String(location || mapLink || '').trim();
    if (!query) return '';
    if (/^https?:\/\//i.test(query)) return query;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function placeLabel(properties) {
    const props = properties || {};
    const parts = [props.name, props.street, props.city || props.county, props.state, props.country].filter(Boolean);
    return [...new Set(parts)].slice(0, 4).join(', ');
}

async function searchPlaces(query) {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&lat=${DUBAI.lat}&lon=${DUBAI.lng}`;
    const response = await fetch(url);
    if (!response.ok) return [];
    const data = await response.json();
    return (data?.features || [])
        .map((feature, index) => {
            const [lng, lat] = feature?.geometry?.coordinates || [];
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            return {
                id: `${lat},${lng},${index}`,
                label: placeLabel(feature.properties) || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                lat,
                lng,
            };
        })
        .filter(Boolean);
}

async function reverseLabel(lat, lng) {
    const response = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`);
    if (!response.ok) return '';
    const data = await response.json();
    return placeLabel(data?.features?.[0]?.properties);
}

function pinIcon(L) {
    return L.divIcon({
        className: 'garage-map-pin',
        html: '<span style="display:block;width:18px;height:18px;margin-top:2px;border-radius:999px 999px 999px 0;background:#0f766e;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.35);transform:rotate(-45deg)"></span>',
        iconSize: [18, 22],
        iconAnchor: [9, 20],
    });
}

export default function GarageLocationField({ location = '', mapLink = '', onChange, disabled = false }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [results, setResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const [point, setPoint] = useState(null);
    const [draftLabel, setDraftLabel] = useState('');
    const [resolving, setResolving] = useState(false);
    const [mapError, setMapError] = useState('');
    const mapNodeRef = useRef(null);
    const mapRef = useRef(null);
    const markerRef = useRef(null);
    const leafletRef = useRef(null);
    const pendingRef = useRef(null);
    const pickRef = useRef(() => {});
    const href = googleMapsHref(mapLink, location);

    pickRef.current = (lat, lng) => {
        setPoint({ lat, lng });
        setDraftLabel(`${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`);
        setResolving(true);
        const lookup = Promise.race([
            reverseLabel(lat, lng).catch(() => ''),
            new Promise((resolve) => setTimeout(() => resolve(''), 4000)),
        ]);
        lookup.then((label) => {
            if (label) setDraftLabel(label);
            setResolving(false);
        });
    };

    useEffect(() => {
        const id = 'leaflet-stylesheet';
        if (document.getElementById(id)) return undefined;
        const link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.href = LEAFLET_STYLESHEET;
        document.head.appendChild(link);
        return undefined;
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        const onKey = (event) => {
            if (event.key === 'Escape') setOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    useEffect(() => {
        if (!open) return undefined;
        let disposed = false;
        const holder = { map: null };
        const existing = parsePinnedPoint(mapLink, location);
        const start = existing || DUBAI;

        (async () => {
            try {
                const L = await loadLeafletScript();
                if (disposed || !mapNodeRef.current) return;
                leafletRef.current = L;
                if (mapNodeRef.current._leaflet_id) {
                    mapNodeRef.current._leaflet_id = undefined;
                }
                const map = L.map(mapNodeRef.current, { zoomControl: true }).setView([start.lat, start.lng], existing ? 16 : 11);
                holder.map = map;
                mapRef.current = map;
                if (disposed) {
                    map.remove();
                    return;
                }
                L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                    attribution: '&copy; OpenStreetMap',
                    maxZoom: 19,
                }).addTo(map);
                const placeMarker = (lat, lng) => {
                    if (!markerRef.current) {
                        markerRef.current = L.marker([lat, lng], { icon: pinIcon(L), draggable: true }).addTo(map);
                        markerRef.current.on('dragend', () => {
                            const next = markerRef.current.getLatLng();
                            pickRef.current(next.lat, next.lng);
                        });
                    } else {
                        markerRef.current.setLatLng([lat, lng]);
                    }
                };
                if (existing) placeMarker(existing.lat, existing.lng);
                const waiting = pendingRef.current;
                if (waiting) {
                    placeMarker(waiting.lat, waiting.lng);
                    map.setView([waiting.lat, waiting.lng], 16);
                    pendingRef.current = null;
                }
                map.on('click', (event) => {
                    placeMarker(event.latlng.lat, event.latlng.lng);
                    pickRef.current(event.latlng.lat, event.latlng.lng);
                });
                setTimeout(() => {
                    if (!disposed) map.invalidateSize();
                }, 200);
            } catch (error) {
                if (!disposed) setMapError(error?.message || 'The map could not be loaded.');
            }
        })();

        return () => {
            disposed = true;
            holder.map?.remove();
            mapRef.current = null;
            markerRef.current = null;
        };
        // The map is created once per open. Later pin moves update the marker directly.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    function openPicker() {
        const existing = parsePinnedPoint(mapLink, location);
        setPoint(existing);
        setDraftLabel(existing ? location || `${existing.lat.toFixed(5)}, ${existing.lng.toFixed(5)}` : '');
        setQuery(location && !existing ? location : '');
        setResults([]);
        setMapError('');
        setOpen(true);
    }

    function moveTo(lat, lng, label) {
        const L = leafletRef.current;
        const map = mapRef.current;
        if (!map || !L) {
            pendingRef.current = { lat, lng };
            setPoint({ lat, lng });
            setDraftLabel(label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
            return;
        }
        map.setView([lat, lng], 16);
        if (!markerRef.current) {
            markerRef.current = L.marker([lat, lng], { icon: pinIcon(L), draggable: true }).addTo(map);
            markerRef.current.on('dragend', () => {
                const next = markerRef.current.getLatLng();
                pickRef.current(next.lat, next.lng);
            });
        } else {
            markerRef.current.setLatLng([lat, lng]);
        }
        setPoint({ lat, lng });
        setDraftLabel(label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
        setResolving(false);
    }

    async function runSearch(event) {
        event?.preventDefault();
        const text = query.trim();
        if (text.length < 2) return;
        setSearching(true);
        try {
            const rows = await searchPlaces(text);
            setResults(rows);
            if (rows[0]) moveTo(rows[0].lat, rows[0].lng, rows[0].label);
        } catch {
            setResults([]);
        } finally {
            setSearching(false);
        }
    }

    function useMyLocation() {
        if (!navigator.geolocation) return;
        navigator.geolocation.getCurrentPosition(
            (position) => {
                moveTo(position.coords.latitude, position.coords.longitude);
                pickRef.current(position.coords.latitude, position.coords.longitude);
            },
            () => setMapError('Location access was blocked. Click the map to drop a pin.'),
        );
    }

    function usePin() {
        if (!point) return;
        onChange({
            location: draftLabel || `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,
            mapLink: mapsLinkFor(point.lat, point.lng),
        });
        setOpen(false);
    }

    function onType(text) {
        const pinned = parsePinnedPoint(text, '');
        if (pinned) {
            onChange({ location: text, mapLink: mapsLinkFor(pinned.lat, pinned.lng) });
            return;
        }
        if (/^https?:\/\//i.test(text.trim())) {
            onChange({ location: text, mapLink: text.trim() });
            return;
        }
        onChange({ location: text, mapLink: text.trim() ? mapLink : '' });
    }

    return (
        <div>
            <div className="flex gap-2">
                <input
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-500"
                    value={location}
                    disabled={disabled}
                    placeholder="Address or map link"
                    onChange={(event) => onType(event.target.value)}
                />
                <button
                    type="button"
                    disabled={disabled}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-600 px-3 py-2 text-sm font-semibold text-teal-700 disabled:opacity-50"
                    onClick={openPicker}
                >
                    <MapPin size={16} />
                    Pin
                </button>
            </div>
            {href ? (
                <a href={href} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-teal-700">
                    Open in Google Maps
                    <ExternalLink size={14} />
                </a>
            ) : null}

            {open && typeof document !== 'undefined'
                ? createPortal(
                <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/40 p-4">
                    <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" role="dialog" aria-label="Pin garage location">
                        <div className="border-b border-slate-100 px-4 py-3">
                            <h3 className="text-base font-semibold text-slate-900">Pin garage location</h3>
                            <p className="text-sm text-slate-500">Search, or click the map to drop a pin. Drag the pin to adjust it.</p>
                        </div>
                        <form className="flex flex-wrap gap-2 px-4 pt-3" onSubmit={runSearch}>
                            <input
                                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
                                value={query}
                                placeholder="Search area, street, or garage"
                                onChange={(event) => setQuery(event.target.value)}
                            />
                            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white" disabled={searching}>
                                <Search size={15} />
                                {searching ? 'Searching' : 'Search'}
                            </button>
                            <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700" onClick={useMyLocation}>
                                <LocateFixed size={15} />
                                My location
                            </button>
                        </form>
                        {results.length > 0 ? (
                            <ul className="mx-4 mt-2 max-h-28 overflow-auto rounded-lg border border-slate-200 text-sm">
                                {results.map((row) => (
                                    <li key={row.id}>
                                        <button type="button" className="w-full px-3 py-2 text-left hover:bg-slate-50" onClick={() => moveTo(row.lat, row.lng, row.label)}>
                                            {row.label}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        <div className="relative mx-4 mt-3 h-80 overflow-hidden rounded-xl border border-slate-200">
                            <div ref={mapNodeRef} className="h-full w-full" />
                            {mapError ? <p className="absolute inset-x-3 bottom-3 rounded-lg bg-white px-3 py-2 text-sm text-red-600 shadow">{mapError}</p> : null}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                            <p className="min-w-0 text-sm text-slate-600">
                                {point ? draftLabel || `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}` : 'No pin yet'}
                                {resolving ? ' · finding address' : ''}
                            </p>
                            <div className="flex gap-2">
                                <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700" onClick={() => setOpen(false)}>
                                    Cancel
                                </button>
                                <button type="button" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!point} onClick={usePin}>
                                    Use this pin
                                </button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body,
            ) : null}
            <style>{`.garage-map-pin{background:transparent;border:none}`}</style>
        </div>
    );
}
