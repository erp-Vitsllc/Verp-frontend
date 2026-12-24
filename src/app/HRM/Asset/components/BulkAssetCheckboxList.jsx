'use client';

import { useEffect, useRef } from 'react';
import { ListChecks } from 'lucide-react';

const assetKey = (asset) => String(asset?._id || asset?.id || '');

/**
 * Checkbox list for bulk Return / Leave / Transfer.
 * Checked rows are included; unchecked rows stay available to add.
 */
export default function BulkAssetCheckboxList({
    assets = [],
    selectedIds = [],
    onChange,
    loading = false,
    emptyLabel = 'No assets found',
    title = 'Assets',
    maxHeightClass = 'max-h-[220px]',
}) {
    const selectAllRef = useRef(null);
    const list = Array.isArray(assets) ? assets.filter((asset) => assetKey(asset)) : [];
    const selectedSet = new Set((selectedIds || []).map(String));
    const allSelected = list.length > 0 && list.every((asset) => selectedSet.has(assetKey(asset)));
    const someSelected = list.some((asset) => selectedSet.has(assetKey(asset))) && !allSelected;

    useEffect(() => {
        if (selectAllRef.current) {
            selectAllRef.current.indeterminate = someSelected;
        }
    }, [someSelected, allSelected]);

    const emit = (nextIds) => {
        if (typeof onChange === 'function') onChange(nextIds);
    };

    const toggleOne = (id) => {
        const sid = String(id);
        if (selectedSet.has(sid)) {
            emit((selectedIds || []).filter((value) => String(value) !== sid));
            return;
        }
        emit([...(selectedIds || []), id]);
    };

    const toggleAll = () => {
        if (allSelected) {
            emit([]);
            return;
        }
        emit(list.map((asset) => asset._id || asset.id));
    };

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 pl-1 pr-1">
                <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                    <ListChecks size={14} /> {title}
                </label>
                {!loading && list.length > 0 && (
                    <label className="flex items-center gap-2 cursor-pointer shrink-0">
                        <input
                            ref={selectAllRef}
                            type="checkbox"
                            className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 outline-none"
                            checked={allSelected}
                            onChange={toggleAll}
                        />
                        <span className="text-[calc(10px*var(--erp-ui))] font-black text-indigo-700 uppercase tracking-wider">
                            Select all ({list.length})
                        </span>
                    </label>
                )}
            </div>
            <div className={`${maxHeightClass} overflow-y-auto border rounded-2xl p-2 space-y-1 bg-slate-50/50`}>
                {loading ? (
                    <p className="text-xs text-center text-slate-400 py-4 font-bold uppercase">
                        Loading assets...
                    </p>
                ) : list.length === 0 ? (
                    <p className="text-xs text-center text-slate-400 py-4 font-bold uppercase">
                        {emptyLabel}
                    </p>
                ) : (
                    list.map((asset) => {
                        const id = asset._id || asset.id;
                        const checked = selectedSet.has(String(id));
                        return (
                            <label
                                key={String(id)}
                                className="flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl hover:border-indigo-200 cursor-pointer transition-all"
                            >
                                <input
                                    type="checkbox"
                                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 outline-none"
                                    checked={checked}
                                    onChange={() => toggleOne(id)}
                                />
                                <div className="flex-1 overflow-hidden">
                                    <p className="text-sm font-bold text-slate-700 truncate">
                                        {asset.name || 'Asset'}
                                    </p>
                                    <p className="text-[calc(10px*var(--erp-ui))] font-bold text-slate-400 font-mono">
                                        {asset.assetId || '—'}
                                    </p>
                                </div>
                            </label>
                        );
                    })
                )}
            </div>
            {selectedSet.size > 0 && (
                <div className="mt-1 px-3 py-2 bg-indigo-50 rounded-lg">
                    <p className="text-[calc(10px*var(--erp-ui))] font-bold text-indigo-700 uppercase tracking-wider">
                        {selectedSet.size} asset{selectedSet.size > 1 ? 's' : ''} selected
                    </p>
                </div>
            )}
        </div>
    );
}
