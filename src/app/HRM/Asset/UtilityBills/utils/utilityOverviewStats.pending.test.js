import assert from 'node:assert/strict';
import { register } from 'node:module';
import { describe, it } from 'node:test';

const hooksReady = register(new URL('./utilityOverviewStats.pending.hook.mjs', import.meta.url));
const { buildPendingBillOverview } = await (async () => {
    await hooksReady;
    return import('./utilityOverviewStats.js');
})();

const refDate = new Date('2026-11-30T08:00:00Z');

function sim(overrides = {}) {
    return {
        id: 'sim-1',
        status: 'Active',
        type: 'SIM cards',
        createdAt: '2026-07-15T12:00:00Z',
        values: {
            provider: 'Etisalat',
            accountNumber: '0521841964',
            monthlyRental: 50,
        },
        ...overrides,
    };
}

function bill(overrides = {}) {
    return {
        _id: 'bill-jul',
        entryId: 'sim-1',
        utilityType: 'SIM cards',
        provider: 'Etisalat',
        accountNo: '0521841964',
        billMonth: '2026-07',
        amount: 108.87,
        status: 'Approved',
        zohoBillId: 'zb-jul',
        ...overrides,
    };
}

describe('bill pending card', () => {
    it('leaves uploaded bills off the card when vendor payment is paid or unpaid', () => {
        const pending = buildPendingBillOverview({
            entries: [sim()],
            bills: [
                bill(),
                bill({ _id: 'bill-aug', billMonth: '2026-08', status: 'Paid', amount: 103.23, zohoBillId: 'zb-aug' }),
                bill({ _id: 'bill-sep', billMonth: '2026-09', status: 'Paid', amount: 103.34, zohoBillId: 'zb-sep' }),
                bill({ _id: 'bill-oct', billMonth: '2026-10', status: 'Paid', amount: 122.58, zohoBillId: 'zb-oct' }),
            ],
            refDate,
        });

        assert.equal(pending.current.count, 0);
        assert.equal(pending.previous.count, 0);
    });

    it('shows a bill that was updated and not uploaded', () => {
        const pending = buildPendingBillOverview({
            entries: [sim()],
            bills: [
                bill({ zohoBillId: '' }),
                bill({ _id: 'bill-aug', billMonth: '2026-08', status: 'Paid', zohoBillId: 'zb-aug' }),
                bill({ _id: 'bill-oct', billMonth: '2026-10', status: 'Approved', amount: 80, zohoBillId: '' }),
            ],
            refDate,
        });

        assert.deepEqual(
            pending.current.rows.map((row) => row.billMonth),
            ['2026-10'],
        );
        assert.deepEqual(
            pending.previous.rows.map((row) => row.billMonth),
            ['2026-07'],
        );
        assert.equal(pending.previous.rows[0].amount, 108.87);
    });

    it('does not list a month that was never updated', () => {
        const pending = buildPendingBillOverview({
            entries: [sim()],
            bills: [
                bill({ _id: 'bill-oct', billMonth: '2026-10', status: 'Paid', zohoBillId: 'zb-oct' }),
            ],
            refDate,
        });

        assert.equal(pending.current.count, 0);
        assert.equal(pending.previous.count, 0);
    });
});
