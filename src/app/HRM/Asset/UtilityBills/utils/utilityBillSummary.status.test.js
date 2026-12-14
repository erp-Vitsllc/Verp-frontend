import assert from 'node:assert/strict';
import { register } from 'node:module';
import { describe, it } from 'node:test';

const hooksReady = register(new URL('./utilityOverviewStats.pending.hook.mjs', import.meta.url));
const {
    NOT_UPDATED_WORKFLOW_STATUS,
    SUMMARY_STATUS,
    buildUtilityTypeMonthSummaryRows,
    summaryWorkflowStatus,
} = await (async () => {
    await hooksReady;
    return import('./utilityBillSummary.js');
})();

function entry(id, accountNo, name) {
    return {
        id,
        type: 'SIM cards',
        status: 'Active',
        createdAt: '2026-07-15T12:00:00',
        assignedTo: name,
        values: { accountNumber: accountNo, monthlyRental: 50, provider: 'Du' },
    };
}

describe('summary workflow status', () => {
    it('does not call a missing bill pending with accounts', () => {
        assert.equal(summaryWorkflowStatus(null), NOT_UPDATED_WORKFLOW_STATUS);
    });

    it('names the person only after a bill was entered and is still pending', () => {
        assert.equal(
            summaryWorkflowStatus({
                status: 'Pending Accounts',
                pendingWithName: 'Mohammed Ramees',
                pendingWithRole: 'accounts',
            }),
            'Pending with Mohammed Ramees',
        );
    });

    it('leaves a not-updated account out of the month status', () => {
        const months = buildUtilityTypeMonthSummaryRows({
            utilityType: 'SIM cards',
            year: '2026',
            month: '08',
            refDate: new Date('2026-12-14T12:00:00+04:00'),
            entries: [
                entry('paid-1', '0547036250', 'Ashish Neupane'),
                entry('missing-1', '0501686786', 'Farsana Ashraf'),
            ],
            bills: [
                {
                    _id: 'bill-paid',
                    entryId: 'paid-1',
                    utilityType: 'SIM cards',
                    accountNo: '0547036250',
                    billMonth: '2026-08',
                    amount: 50,
                    monthlyRental: 50,
                    status: 'Paid',
                    zohoBillId: 'zoho-1',
                    zohoBillNumber: 'VITS-BILL-017773',
                },
            ],
        });

        assert.equal(months.length, 1);
        assert.equal(months[0].workflowStatus, 'VITS-BILL-017773');
        assert.equal(months[0].status, SUMMARY_STATUS.PAID);

        const missing = months[0].bills.find((row) => row.accountNo === '0501686786');
        assert.equal(missing.status, SUMMARY_STATUS.NOT_UPDATED);
        assert.equal(missing.workflowStatus, NOT_UPDATED_WORKFLOW_STATUS);

        const paid = months[0].bills.find((row) => row.accountNo === '0547036250');
        assert.equal(paid.workflowStatus, 'VITS-BILL-017773');
    });

    it('shows pending on the month only for bills that were entered', () => {
        const months = buildUtilityTypeMonthSummaryRows({
            utilityType: 'SIM cards',
            year: '2026',
            month: '08',
            refDate: new Date('2026-12-14T12:00:00+04:00'),
            entries: [
                entry('pending-1', '0553907064', 'Raseel Muhammad'),
                entry('missing-1', '0501686786', 'Farsana Ashraf'),
            ],
            bills: [
                {
                    _id: 'bill-pending',
                    entryId: 'pending-1',
                    utilityType: 'SIM cards',
                    accountNo: '0553907064',
                    billMonth: '2026-08',
                    amount: 100,
                    monthlyRental: 100,
                    status: 'Pending Accounts',
                    pendingWithName: 'Accounts User',
                    pendingWithRole: 'accounts',
                },
            ],
        });

        assert.equal(months[0].workflowStatus, 'Pending with Accounts User');
        const missing = months[0].bills.find((row) => row.accountNo === '0501686786');
        assert.equal(missing.workflowStatus, NOT_UPDATED_WORKFLOW_STATUS);
    });

    it('keeps a month not updated when no bill was entered', () => {
        const months = buildUtilityTypeMonthSummaryRows({
            utilityType: 'SIM cards',
            year: '2026',
            month: '08',
            refDate: new Date('2026-12-14T12:00:00+04:00'),
            entries: [entry('missing-1', '0501686786', 'Farsana Ashraf')],
            bills: [],
        });

        assert.equal(months[0].workflowStatus, NOT_UPDATED_WORKFLOW_STATUS);
        assert.equal(months[0].status, SUMMARY_STATUS.NOT_UPDATED);
    });
});
