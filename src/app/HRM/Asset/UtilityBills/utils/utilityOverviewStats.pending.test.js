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
    it('drops a month once a bill has been created', () => {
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

    it('keeps only the month that still has no bill', () => {
        const pending = buildPendingBillOverview({
            entries: [sim()],
            bills: [
                bill({ zohoBillId: '' }),
                bill({ _id: 'bill-aug', billMonth: '2026-08', status: 'Paid', zohoBillId: 'zb-aug' }),
                bill({ _id: 'bill-oct', billMonth: '2026-10', status: 'Approved', amount: 80, zohoBillId: '' }),
            ],
            refDate,
        });

        assert.equal(pending.current.count, 0);
        assert.deepEqual(
            pending.previous.rows.map((row) => row.billMonth),
            ['2026-09'],
        );
        assert.equal(pending.previous.rows[0].status, 'Not billed');
        assert.equal(pending.previous.rows[0].amount, 50);
    });

    it('matches a created bill by account number when the entry id changed', () => {
        const pending = buildPendingBillOverview({
            entries: [sim()],
            bills: [
                bill({
                    _id: 'bill-oct',
                    entryId: 'old-sim-id',
                    accountNo: '0521841964',
                    billMonth: '2026-10',
                    status: 'Paid',
                }),
            ],
            refDate,
        });

        assert.equal(
            pending.current.rows.some((row) => row.billMonth === '2026-10'),
            false,
        );
        assert.equal(
            pending.previous.rows.some((row) => row.billMonth === '2026-10'),
            false,
        );
    });

    it('lists a month that was never billed', () => {
        const pending = buildPendingBillOverview({
            entries: [sim()],
            bills: [
                bill({ _id: 'bill-oct', billMonth: '2026-10', status: 'Paid', zohoBillId: 'zb-oct' }),
            ],
            refDate,
        });

        assert.equal(pending.current.count, 0);
        assert.deepEqual(
            pending.previous.rows.map((row) => row.billMonth),
            ['2026-09', '2026-08', '2026-07'],
        );
        assert.equal(pending.previous.rows.every((row) => row.isMissingBill), true);
    });

    it('puts an unbilled November on the current card on 3 December', () => {
        const pending = buildPendingBillOverview({
            entries: [sim()],
            bills: [],
            refDate: new Date('2026-12-03T08:00:00Z'),
        });

        assert.equal(pending.current.monthKey, '2026-11');
        assert.equal(pending.current.monthLabel, 'November');
        assert.deepEqual(
            pending.current.rows.map((row) => row.billMonth),
            ['2026-11'],
        );
        assert.equal(pending.current.rows[0].status, 'Not billed');
        assert.equal(pending.current.rows[0].amount, 50);
        assert.ok(pending.previous.rows.some((row) => row.billMonth === '2026-10'));
        assert.equal(
            pending.previous.rows.some((row) => row.billMonth === '2026-12'),
            false,
        );
    });

    it('does not bill a number for months before it was added', () => {
        const pending = buildPendingBillOverview({
            entries: [sim({ id: 'sim-new', createdAt: '2026-11-10T12:00:00Z' })],
            bills: [],
            refDate: new Date('2026-12-03T08:00:00Z'),
        });

        assert.deepEqual(
            pending.current.rows.map((row) => row.billMonth),
            ['2026-11'],
        );
        assert.equal(pending.previous.count, 0);
    });

    it('on the 1st of any later month, the new previous month is the one that shows', () => {
        const january = buildPendingBillOverview({
            entries: [sim({ createdAt: '2026-12-02T12:00:00Z' })],
            bills: [
                bill({
                    _id: 'bill-dec',
                    billMonth: '2026-12',
                    status: 'Approved',
                    zohoBillId: 'zb-dec',
                    zohoBillStatus: 'open',
                }),
            ],
            refDate: new Date('2027-01-01T08:00:00Z'),
        });
        assert.equal(january.current.monthKey, '2026-12');
        assert.equal(january.current.monthLabel, 'December');
        assert.equal(january.current.count, 0);

        const februaryPaid = buildPendingBillOverview({
            entries: [sim({ id: 'sim-jan', createdAt: '2027-01-05T12:00:00Z' })],
            bills: [
                bill({
                    _id: 'bill-jan',
                    entryId: 'sim-jan',
                    billMonth: '2027-01',
                    status: 'Paid',
                    zohoBillId: 'zb-jan',
                }),
            ],
            refDate: new Date('2027-02-01T08:00:00Z'),
        });
        assert.equal(februaryPaid.current.monthKey, '2027-01');
        assert.equal(februaryPaid.current.count, 0);
        assert.equal(februaryPaid.previous.count, 0);
    });
});
