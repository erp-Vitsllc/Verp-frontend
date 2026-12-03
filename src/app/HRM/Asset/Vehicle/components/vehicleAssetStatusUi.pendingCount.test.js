import test from 'node:test';
import assert from 'node:assert/strict';
import { sumVehicleListPendingServiceCount } from './vehicleAssetStatusUi.js';

test('pending service badge sums service records, not vehicles', () => {
    const vehicles = [
        { pendingServiceCount: 2, completedServiceCount: 0 },
        { pendingServiceCount: 1, completedServiceCount: 4 },
        { pendingServiceCount: 0, completedServiceCount: 3 },
    ];

    assert.equal(sumVehicleListPendingServiceCount(vehicles), 3);
});
