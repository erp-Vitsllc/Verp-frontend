import assert from 'node:assert/strict';
import { register } from 'node:module';
import { describe, it } from 'node:test';

const hooksReady = register(new URL('./utilityOverviewStats.pending.hook.mjs', import.meta.url));
const { utilityBillWorkflowStages } = await (async () => {
    await hooksReady;
    return import('./utilityBillStats.js');
})();

function labels(bill) {
    return utilityBillWorkflowStages(bill).map((stage) => `${stage.label}: ${stage.name}`);
}

describe('utilityBillWorkflowStages', () => {
    it('shows the accounts person as verified by while the bill is pending with accounts', () => {
        assert.deepEqual(
            labels({
                status: 'Pending Accounts',
                requestedBy: 'creator-1',
                requestedByName: 'Raseel Muhammad',
                pendingWithName: 'Mohammed Ramees K A',
                pendingWithRole: 'accounts',
                hrApprovedBy: 'creator-1',
                hrApprovedByName: 'Raseel Muhammad',
                firstPendingRole: 'accounts',
            }),
            ['Created by: Raseel Muhammad', 'Verified by: Mohammed Ramees K A'],
        );
    });

    it('shows who must approve while the bill is pending with HR', () => {
        assert.deepEqual(
            labels({
                status: 'Pending HR',
                requestedByName: 'Raseel Muhammad',
                accountsApprovedBy: 'accounts-1',
                accountsApprovedByName: 'Mohammed Ramees K A',
                pendingWithName: 'HR User',
                pendingWithRole: 'hr',
            }),
            [
                'Created by: Raseel Muhammad',
                'Verified by: Mohammed Ramees K A',
                'Approved by: HR User',
            ],
        );
    });

    it('shows created, verified, approved, and zoho people when each stage happened', () => {
        assert.deepEqual(
            labels({
                status: 'Approved',
                requestedBy: 'creator-1',
                requestedByName: 'Amina Ali',
                accountsApprovedBy: 'accounts-1',
                accountsApprovedByName: 'Accounts User',
                hrApprovedBy: 'hr-1',
                hrApprovedByName: 'HR User',
                hrApprovedAt: '2026-11-02T10:00:00Z',
                accountsApprovedAt: '2026-11-01T10:00:00Z',
                zohoBillId: 'zb-1',
            }),
            [
                'Created by: Amina Ali',
                'Verified by: Accounts User',
                'Approved by: HR User',
                'Zoho updated by: HR User',
            ],
        );
    });

    it('uses the stored zoho updater when a later sync happened', () => {
        assert.deepEqual(
            labels({
                status: 'Paid',
                requestedByName: 'Amina Ali',
                accountsApprovedByName: 'Accounts User',
                zohoUpdatedByName: 'Zoho Clerk',
                zohoBillId: 'zb-1',
            }),
            [
                'Created by: Amina Ali',
                'Verified by: Accounts User',
                'Zoho updated by: Zoho Clerk',
            ],
        );
    });

    it('does not show HR approved when that name was stamped before Accounts', () => {
        assert.deepEqual(
            labels({
                status: 'Approved',
                requestedBy: 'creator-1',
                requestedByName: 'Raseel Muhammad',
                accountsApprovedBy: 'accounts-1',
                accountsApprovedByName: 'Mohammed Ramees K A',
                accountsApprovedAt: '2026-12-14T12:00:00Z',
                hrApprovedBy: 'creator-1',
                hrApprovedByName: 'Raseel Muhammad',
                hrApprovedAt: '2026-12-14T10:00:00Z',
                zohoUpdatedByName: 'Mohammed Ramees K A',
                zohoBillId: 'zb-1',
            }),
            [
                'Created by: Raseel Muhammad',
                'Verified by: Mohammed Ramees K A',
                'Zoho updated by: Mohammed Ramees K A',
            ],
        );
    });

    it('shows who rejected, without an approved row that never happened', () => {
        assert.deepEqual(
            labels({
                status: 'Rejected',
                requestedBy: 'creator-1',
                requestedByName: 'Amina Ali',
                actionedByName: 'Accounts User',
            }),
            ['Created by: Amina Ali', 'Rejected by: Accounts User'],
        );
    });
});
