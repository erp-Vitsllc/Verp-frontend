'use client';

import { useMemo, useState } from 'react';
import { Download, Paperclip } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { openAttachmentInNewTab } from '@/utils/attachmentPreview';
import { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG } from '../utils/vehicleHandoverAssignWorkflowTrackerConfig';
import { buildVehicleServiceAttachmentGroups } from '../utils/vehicleServiceAttachments';

const { card, header } = VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG;

export default function VehicleServiceAttachmentsPanel({ service, className = '' }) {
    const { toast } = useToast();
    const [viewingId, setViewingId] = useState('');
    const groups = useMemo(() => buildVehicleServiceAttachmentGroups(service), [service]);

    const handleOpen = async (row, label) => {
        if (!row?.url || viewingId) return;
        setViewingId(row.id);
        try {
            const result = await openAttachmentInNewTab(row.url, {
                name: row.name || label,
                mimeType: row.mime || undefined,
            });
            if (!result.ok) {
                toast({
                    variant: 'destructive',
                    title: 'Cannot open file',
                    description: result.error || 'Attachment is unavailable.',
                });
            }
        } catch {
            toast({
                variant: 'destructive',
                title: 'Cannot open file',
                description: 'Attachment is unavailable.',
            });
        } finally {
            setViewingId('');
        }
    };

    return (
        <div
            className={`flex w-full flex-col ${card.roundedClass} ${card.borderClass} ${card.backgroundClass} ${card.paddingClass} ${className}`}
        >
            <div
                className={`flex items-center gap-3 border-b border-gray-100 shrink-0 ${header.paddingBottomClass} ${header.marginBottomClass}`}
            >
                <div className="rounded-xl bg-emerald-50 p-3.5 text-emerald-700">
                    <Paperclip size={30} />
                </div>
                <div>
                    <h4 className="text-xl font-bold text-gray-800">Attachments</h4>
                    <p className="mt-1 text-sm text-gray-500">Documents added on this service</p>
                </div>
            </div>

            {!groups.length ? (
                <p className="py-6 text-center text-sm text-gray-500">No attachments added yet.</p>
            ) : (
                <div className="space-y-4">
                    {groups.map((group) => (
                        <section key={group.id}>
                            <h5 className="mb-2 text-sm font-semibold text-slate-800">{group.title}</h5>
                            <div className="grid grid-cols-5 gap-2">
                                {group.items.map((row, index) => {
                                    const label = `d${index + 1}`;
                                    return (
                                        <button
                                            key={row.id}
                                            type="button"
                                            title={label}
                                            disabled={!row.url || !!viewingId}
                                            onClick={() => void handleOpen(row, label)}
                                            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45"
                                        >
                                            <Download size={14} className="text-emerald-700" />
                                            <span>{viewingId === row.id ? '…' : label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
