import test from "node:test";
import assert from "node:assert/strict";
import { getHandoverDisplayStatus } from "./vehicleHandoverHistory.js";
import { isHandoverNoEditComplete } from "./vehicleHandoverPhotoComparison.js";

const vehicle = {
    acceptanceStatus: "Pending",
    pendingActionDetails: {
        vehicleHandoverFlow: { stage: "hr", historyId: "ret1", isReturn: true },
    },
};

const olderAssign = {
    _id: "as1",
    action: "Assigned",
    date: "2026-09-05",
    details: { handoverLifecycleStatus: "pending" },
};

const latestReturn = {
    _id: "ret1",
    action: "Returned",
    date: "2026-11-30",
    details: {
        handoverLifecycleStatus: "accepted",
        acceptanceStatus: "Accepted",
        vehicleHandoverWorkflow: { stages: { target: { date: "2026-11-30" } } },
    },
};

const history = [olderAssign, latestReturn];

test("the open HR return stays accepted when the list has no photos", () => {
    assert.equal(isHandoverNoEditComplete(latestReturn, history, vehicle), false);
    const status = getHandoverDisplayStatus(latestReturn, vehicle, {
        assetHistory: history,
        noEditApproved: false,
    });
    assert.equal(status.key, "accepted");
    assert.equal(status.label, "Pending");
});

test("an older assign is approved once a later handover exists", () => {
    const status = getHandoverDisplayStatus(olderAssign, vehicle, {
        assetHistory: history,
        noEditApproved: false,
    });
    assert.equal(status.key, "approved");
});

test("the latest assign with nothing after it stays pending", () => {
    const only = {
        _id: "as9",
        action: "Assigned",
        date: "2026-12-01",
        details: { handoverLifecycleStatus: "pending" },
    };
    const idle = { acceptanceStatus: "Pending", pendingActionDetails: {} };
    const status = getHandoverDisplayStatus(only, idle, {
        assetHistory: [only],
        noEditApproved: false,
    });
    assert.equal(status.key, "pending");
});
