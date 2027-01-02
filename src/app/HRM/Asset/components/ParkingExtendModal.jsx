'use client';

import { useEffect, useState } from 'react';
import { Clock, X } from 'lucide-react';
import BulkAssetCheckboxList from './BulkAssetCheckboxList';

const assetKey = (asset) => String(asset?._id || asset?.id || '');

/**
 * Asset Controller parking extend.
 * Asset details can choose Group or Individual first.
 * Employee details opens the checklist and duration directly.
 */
export default function ParkingExtendModal({
    isOpen,
    onClose,
    onConfirm,
    showModeChoice = false,
    currentAsset = null,
    initialAssets = [],
    loadGroupAssets = null,
    submitting = false,
}) {
    const [step, setStep] = useState(showModeChoice ? 'choice' : 'form');
    const [mode, setMode] = useState('individual');
    const [assets, setAssets] = useState([]);
    const [selectedIds, setSelectedIds] = useState([]);
    const [extensionDays, setExtensionDays] = useState(1);
    const [extensionReason, setExtensionReason] = useState('');
    const [loadingGroup, setLoadingGroup] = useState(false);
    const [error, setError] = useState('');

    const seedKey = (initialAssets || []).map(assetKey).filter(Boolean).join(',');
    const currentKey = assetKey(currentAsset);

    useEffect(() => {
        if (!isOpen) return;
        const seed = (initialAssets || []).filter((asset) => assetKey(asset));
        setStep(showModeChoice ? 'choice' : 'form');
        setMode(showModeChoice ? 'individual' : seed.length > 1 ? 'group' : 'individual');
        setAssets(seed.length ? seed : currentAsset ? [currentAsset] : []);
        setSelectedIds(
            seed.length
                ? seed.map((asset) => asset._id || asset.id)
                : currentKey
                    ? [currentAsset._id || currentAsset.id]
                    : [],
        );
        setExtensionDays(1);
        setExtensionReason('');
        setError('');
        setLoadingGroup(false);
        // seedKey/currentKey keep the form from resetting when the parent re-renders.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, showModeChoice, currentKey, seedKey]);

    if (!isOpen) return null;

    const openIndividual = () => {
        const id = currentAsset?._id || currentAsset?.id;
        setMode('individual');
        setAssets(currentAsset ? [currentAsset] : []);
        setSelectedIds(id ? [id] : []);
        setStep('form');
    };

    const openGroup = async () => {
        setMode('group');
        setStep('form');
        setLoadingGroup(true);
        setError('');
        try {
            const loaded = typeof loadGroupAssets === 'function'
                ? await loadGroupAssets()
                : initialAssets;
            const list = (loaded || []).filter((asset) => assetKey(asset));
            const currentId = assetKey(currentAsset);
            const withCurrent = currentId && !list.some((asset) => assetKey(asset) === currentId)
                ? [currentAsset, ...list]
                : list;
            setAssets(withCurrent);
            setSelectedIds(withCurrent.map((asset) => asset._id || asset.id));
        } catch {
            setError('Could not load the parked assets for this employee.');
            setAssets(currentAsset ? [currentAsset] : []);
            setSelectedIds(currentAsset?._id || currentAsset?.id ? [currentAsset._id || currentAsset.id] : []);
        } finally {
            setLoadingGroup(false);
        }
    };

    const submit = async () => {
        const days = parseInt(String(extensionDays || '').trim(), 10);
        const reason = String(extensionReason || '').trim();
        if (!selectedIds.length) {
            setError('Select at least one parked asset.');
            return;
        }
        if (!Number.isInteger(days) || days < 1) {
            setError('Enter at least 1 extension day.');
            return;
        }
        if (!reason) {
            setError('Please enter extension reason.');
            return;
        }
        setError('');
        await onConfirm?.({
            assetIds: selectedIds,
            extensionDays: days,
            extensionReason: reason,
        });
    };

    return (
        <div className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <div className="bg-white rounded-[28px] shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200">
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/80">
                    <div>
                        <h2 className="text-lg font-black text-slate-900 uppercase tracking-wide">
                            {step === 'choice' ? 'Extend parking' : 'Extend duration'}
                        </h2>
                        <p className="text-[calc(11px*var(--erp-ui))] font-semibold text-slate-500 mt-0.5">
                            {step === 'choice'
                                ? 'Extend this asset, or the parked group for the assigned employee'
                                : 'The assigned employee is emailed after you confirm'}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                        aria-label="Close"
                    >
                        <X size={20} />
                    </button>
                </div>

                {step === 'choice' ? (
                    <div className="p-5 grid grid-cols-1 gap-3">
                        <button
                            type="button"
                            onClick={openGroup}
                            className="min-h-[52px] rounded-2xl px-4 py-3 text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-wide text-center leading-tight transition-all hover:opacity-90 hover:shadow-md active:scale-[0.98] text-slate-700 bg-[#dde5c8]"
                        >
                            Group
                        </button>
                        <button
                            type="button"
                            onClick={openIndividual}
                            className="min-h-[52px] rounded-2xl px-4 py-3 text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-wide text-center leading-tight transition-all hover:opacity-90 hover:shadow-md active:scale-[0.98] text-slate-700 bg-[#dde5c8]"
                        >
                            Individual asset
                        </button>
                    </div>
                ) : (
                    <div className="p-5 space-y-4">
                        {(mode === 'group' || assets.length > 1) && (
                            <BulkAssetCheckboxList
                                assets={assets}
                                selectedIds={selectedIds}
                                onChange={setSelectedIds}
                                loading={loadingGroup}
                                title="Parked assets"
                                emptyLabel="No parked assets found"
                            />
                        )}
                        {mode === 'individual' && currentAsset ? (
                            <p className="text-sm font-semibold text-slate-700">
                                {currentAsset.assetId || 'Asset'} — {currentAsset.name || 'Parked asset'}
                            </p>
                        ) : null}
                        <div className="flex items-center gap-3 p-4 bg-indigo-50 border border-indigo-100 rounded-2xl">
                            <div className="flex-1">
                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-indigo-400 uppercase tracking-widest block mb-2">
                                    Extension days
                                </label>
                                <input
                                    type="number"
                                    min="1"
                                    max="40"
                                    value={extensionDays}
                                    onChange={(e) => {
                                        const val = parseInt(e.target.value, 10);
                                        if (!Number.isNaN(val)) setExtensionDays(Math.min(40, Math.max(1, val)));
                                    }}
                                    className="w-full px-4 py-2 border border-indigo-200 rounded-xl text-sm font-bold text-slate-700 bg-white shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                            </div>
                            <div className="w-10 h-10 rounded-xl bg-white border border-indigo-100 flex items-center justify-center text-indigo-600 font-black shadow-sm mt-5">
                                <Clock size={16} />
                            </div>
                        </div>
                        <div>
                            <label className="text-[calc(10px*var(--erp-ui))] font-black text-indigo-400 uppercase tracking-widest block mb-2">
                                Reason (required)
                            </label>
                            <textarea
                                value={extensionReason}
                                onChange={(e) => setExtensionReason(e.target.value)}
                                rows={3}
                                className="w-full px-3 py-2 border border-indigo-200 rounded-xl text-sm bg-white shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                placeholder="Enter extension reason"
                            />
                        </div>
                        {error ? (
                            <p className="text-sm font-semibold text-rose-600">{error}</p>
                        ) : null}
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-4 py-2 rounded-xl border border-slate-200 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-600"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={submitting || loadingGroup}
                                onClick={() => void submit()}
                                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest disabled:opacity-60"
                            >
                                {submitting ? 'Processing...' : 'OK'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
