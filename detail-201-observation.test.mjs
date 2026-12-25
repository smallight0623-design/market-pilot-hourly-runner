import test from 'node:test';
import assert from 'node:assert/strict';
import {detail201Kind, detail201Report} from './detail-201-observation.mjs';

const slot = '2026-12-25T11:30:00.000Z';
const run = {id: 20, run_attempt: 1};
const base = {id: '123', code: 'scrapling_http_201', provider: 'scrapling', paid: false, status: 'failed'};
const rateLimit = {
  ...base, at: '2026-12-25T11:05:00.000Z', runId: 'collect-19',
  rejectedResponse: {httpStatus: 201, originStatus: 429, bodyHash: 'rate-page'}
};
const closed = {
  ...base, at: '2026-12-25T11:06:00.000Z', id: '124', runId: 'collect-19',
  code: 'scrapling_item_not_found', rejectedResponse: {
    httpStatus: 201, classification: 'item_not_found', diagnosticHash: 'evidence', bodyHash: 'notice'
  }
};
const recovered = {...base, at: '2026-12-25T11:33:00.000Z', runId: 'collect-20', status: 'received', code: undefined};
const ambiguous = {
  ...base, at: '2026-12-25T11:34:00.000Z', id: '125', runId: 'collect-20',
  rejectedResponse: {httpStatus: 201, classification: 'other', bodyHash: 'other-page'}
};
const candidates = {
  124: {status: 'unavailable_candidate', detailReview: {runId: 'collect-20', evidenceHash: 'evidence'}}
};

test('one formal round links prior 201 receipts to a real retry or a recorded closure', () => {
  const report = detail201Report({
    run, slot, collection: {runId: 'collect-20', status: 'completed', details: 2},
    receipts: {rateLimit, closed, recovered, ambiguous}, candidates, observedAt: '2026-12-25T11:40:00.000Z'
  });
  assert.equal(report.coverage, 'collector_state_present');
  assert.equal(report.detailReceipts, 2);
  assert.deepEqual(report.new201ByKind, {other_notice: 1});
  assert.deepEqual(report.cases.map(row => row.outcome), ['recovered', 'closed_without_refetch', 'no_follow_up_observed']);
  assert.equal(report.cases[0].followUps[0].status, 'received');
  assert.equal(report.cases[1].followUps.length, 0);
  assert.equal(report.cases[2].detailReceiptOrderInRun, 2);
  assert.equal(report.cases[2].priorDetailReceipts5m, 1);
  assert.equal(report.cases[2].priorDetailReceipts30m, 3);
});

test('distinguishes an empty reply, a raw 429, and a currently unclassified HTTP 201', () => {
  assert.equal(detail201Kind({rejectedResponse: {httpStatus: 201, bodyHash: null}}), 'empty_body');
  assert.equal(detail201Kind({rejectedResponse: {httpStatus: 429, originStatus: 429}}), null);
  assert.equal(detail201Kind({rejectedResponse: {httpStatus: 201, bodyHash: 'unreviewed'}}), 'unclassified_201');
  assert.equal(detail201Kind(rateLimit), 'wrapped_429');
});

test('missing collector state is distinguishable from a completed collection with no 201 responses', () => {
  const missing = detail201Report({run, slot, receipts: {}, candidates: {}, observedAt: slot});
  assert.equal(missing.coverage, 'collector_state_missing');
  assert.equal(missing.collectionDetails, null);
  const zero = detail201Report({
    run, slot, collection: {runId: 'collect-20', status: 'completed', details: 0},
    receipts: {}, candidates: {}, observedAt: slot
  });
  assert.equal(zero.coverage, 'collector_state_present');
  assert.equal(zero.collectionDetails, 0);
  assert.deepEqual(zero.new201ByKind, {});
});
