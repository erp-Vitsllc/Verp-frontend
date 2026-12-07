import assert from 'node:assert/strict';
import test from 'node:test';
import { workStatusLabel } from './workStatus.js';

test('work status is only On Progress or Completed', () => {
    assert.equal(workStatusLabel('Completed'), 'Completed');
    assert.equal(workStatusLabel('LPO Pending'), 'On Progress');
    assert.equal(workStatusLabel('In Progress'), 'On Progress');
    assert.equal(workStatusLabel('Created'), 'On Progress');
    assert.equal(workStatusLabel('Fully Invoiced'), 'On Progress');
    assert.equal(workStatusLabel('Not Started'), 'On Progress');
    assert.equal(workStatusLabel('Awaiting LPO'), 'On Progress');
    assert.equal(workStatusLabel('Draft'), 'On Progress');
    assert.equal(workStatusLabel(''), 'On Progress');
});
