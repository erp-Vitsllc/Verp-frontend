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
    it('shows only the creator while the bill is still waiting', () => {
        assert.deepEqual(
            labels({
                status: 'Pending Accounts',
                requestedBy: 'creator-1',
                requestedByName: 'Mohammed Ramees K A',
                hrApprovedBy: 'creator-1',
                hrApprovedByName: 'Mohammed Ramees K A',
                firstPendingRole: 'accounts',
            }),
            ['Created by: Mohammed Ramees K A'],
        );
    });

    it('shows created, approved, and zoho people when each stage happened', () => {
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
                'Approved by: Accounts User, HR User',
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
                'Approved by: Accounts User',
                'Zoho updated by: Zoho Clerk',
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
