'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import ItemMasterShell from '../../ItemMasterShell';
import ItemForm from '../../ItemForm';
import { useInventoryAccess } from '../../itemMasterAccess';
import { apiMessage, decideItem, getItem, updateItem } from '../../itemMasterApi';
import { sameActor } from '../../../purchaseApprovalApi';
import { useToast } from '@/hooks/use-toast';

export default function EditInventoryItemPage() {
    return (
        <Suspense fallback={<ItemMasterShell><p className="text-sm text-slate-500">Loading item...</p></ItemMasterShell>}>
            <EditInventoryItemForm />
        </Suspense>
    );
}

function EditInventoryItemForm() {
    const router = useRouter();
    const params = useParams();
    const searchParams = useSearchParams();
    const { toast } = useToast();
    const itemId = String(params?.id || '');
    const review = searchParams.get('review') === '1';
    const [initial, setInitial] = useState(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const access = useInventoryAccess();
    const ownsPending = Boolean(initial?.approvalStatus === 'pending' && sameActor(initial.requestedByUserId));
    const pending = initial?.approvalStatus === 'pending';
    const canDecide = Boolean(pending && initial?.viewerCanDecide);
    const reviewVisit = review && pending;
    const mayEdit = access.canEditItem || ownsPending || canDecide;
    const mayOpen = reviewVisit || mayEdit;

    useEffect(() => {
        if (!itemId || !access.ready) return undefined;
        let cancelled = false;
        getItem(itemId)
            .then((row) => {
                if (!cancelled) setInitial(row);
            })
            .catch((err) => {
                if (!cancelled) setError(apiMessage(err, 'Could not open this item.'));
            });
        return () => {
            cancelled = true;
        };
    }, [itemId, access.ready]);

    const save = async (payload) => {
        setSaving(true);
        setError('');
        try {
            const saved = await updateItem(itemId, payload);
            if (saved?.approvalStatus === 'pending') {
                toast({
                    title: 'Sent for approval',
                    description: 'It stays pending until the purchase officer approves it.',
                });
                router.push('/inventory/item-master?approval=pending');
                return;
            }
            toast({ title: initial?.approvalStatus === 'pending' ? 'Item approved' : 'Item updated' });
            router.push(`/inventory/item-master/${itemId}`);
        } catch (err) {
            const message = apiMessage(err, 'Could not update the item.');
            setError(message);
            toast({ title: 'Could not update', description: message, variant: 'destructive' });
        } finally {
            setSaving(false);
        }
    };

    const reject = async (reason) => {
        setSaving(true);
        try {
            await decideItem(itemId, { decision: 'reject', reason });
            toast({ title: 'Item rejected' });
            router.push('/inventory/item-master');
        } catch (err) {
            const message = apiMessage(err, 'Could not reject this item.');
            setError(message);
            toast({ title: 'Could not reject', description: message, variant: 'destructive' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <ItemMasterShell>
            {access.ready && !initial && !error ? <p className="text-sm text-slate-500">Loading item...</p> : null}
            {access.ready && initial && !mayOpen ? (
                <p className="rounded-2xl border border-[#E6EDF5] bg-white p-5 text-sm text-slate-500">You do not have permission to edit this item.</p>
            ) : null}
            {error ? <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p> : null}
            {mayOpen && initial ? (
                <ItemForm
                    initial={initial}
                    onSubmit={reviewVisit ? undefined : save}
                    saving={saving}
                    pendingNote={pending ? `Pending for approval${initial.requestedByName ? ` · ${initial.requestedByName}` : ''}.` : ''}
                    reviewOnly={reviewVisit && !canDecide}
                    onApprove={canDecide && (!review || reviewVisit) ? save : undefined}
                    onReject={canDecide && (!review || reviewVisit) ? reject : undefined}
                />
            ) : null}
        </ItemMasterShell>
    );
}
