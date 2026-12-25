const minute = 60_000;
const terminal = 'item_not_found';

export function detail201Kind(receipt) {
  const response = receipt.rejectedResponse;
  if (response?.httpStatus !== 201) return null;
  if (response.originStatus === 429) return 'wrapped_429';
  if (response.classification === terminal && receipt.code === 'scrapling_item_not_found') return terminal;
  if (response.bodyHash === null) return 'empty_body';
  return response.classification === 'other' ? 'other_notice' : 'unclassified_201';
}

export function detail201Report({run, slot, collection, receipts, candidates, observedAt}) {
  const owner = 'collect-' + run.id;
  const rows = Object.values(receipts ?? {}).filter(row =>
    row.provider === 'scrapling' && row.paid === false && Number.isFinite(Date.parse(row.at))
  ).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const current = rows.filter(row => row.runId === owner);
  const currentIds = new Set(current.map(row => row.id));
  const totals = {};
  const cases = [];
  for (const row of rows) {
    const kind = detail201Kind(row);
    if (!kind) continue;
    const candidate = candidates[row.id];
    const closedFromEvidence = kind === terminal && candidate?.status === 'unavailable_candidate' &&
      candidate.detailReview?.runId === owner &&
      candidate.detailReview.evidenceHash === row.rejectedResponse.diagnosticHash;
    const reportedHere = row.runId === owner;
    const later = current.filter(next => next.id === row.id && Date.parse(next.at) > Date.parse(row.at));
    if (!reportedHere && !closedFromEvidence && (!currentIds.has(row.id) || !later.length)) continue;
    if (reportedHere) totals[kind] = (totals[kind] ?? 0) + 1;
    const time = Date.parse(row.at);
    const countsBefore = minutes => rows.filter(other => {
      const age = time - Date.parse(other.at);
      return age > 0 && age <= minutes * minute;
    }).length;
    cases.push({
      listingId: row.id,
      receiptRunId: row.runId,
      receiptAt: row.at,
      kind,
      detailReceiptOrderInRun: reportedHere ? 1 + current.filter(other => Date.parse(other.at) < time).length : null,
      priorDetailReceipts5m: countsBefore(5),
      priorDetailReceipts30m: countsBefore(30),
      diagnosticHash: row.rejectedResponse.diagnosticHash ?? null,
      originalSlot: row.scheduledFor ?? null,
      outcome: closedFromEvidence ? 'closed_without_refetch' : kind === terminal ? 'terminal' :
        later.some(next => next.status === 'received') ? 'recovered' :
        later.length ? 'retried' : 'no_follow_up_observed',
      followUps: later.map(next => ({at: next.at, status: next.status, kind: detail201Kind(next), code: next.code ?? null}))
    });
  }
  return {
    version: 1, runId: String(run.id), runAttempt: run.run_attempt, slot, observedAt,
    coverage: collection?.runId === owner ? 'collector_state_present' : 'collector_state_missing',
    collectionStatus: collection?.runId === owner ? collection.status : null,
    collectionDetails: collection?.runId === owner ? collection.details : null,
    detailReceipts: current.length,
    new201ByKind: totals,
    cases,
    timestampBasis: 'Saved free-detail receipt timestamps. Counts approximate request activity, do not include non-detail requests or identify a source limit.'
  };
}
