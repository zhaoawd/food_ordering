const { test } = require('node:test');
const assert = require('node:assert/strict');
const { candidateObservationSession } = require('../verification/candidate-observation');
const selection = { nonce: 'w1-' + 'a'.repeat(32), mutation_epoch: 0 };
const observation = { elements: [], stability: {} };

test('a current candidate observation requires a verification build and a completed selection', async () => {
  const session = candidateObservationSession();
  assert.equal(session.snapshot(observation), null);
  for (const [enabled, receipt] of [[false, selection], [true, { nonce: 'ordinary-D0' }]]) {
    await session.begin(enabled, receipt, async () => {});
    assert.equal(session.snapshot(observation), null);
  }
  await session.begin(true, selection, async () => { assert.equal(session.snapshot(observation), null); });
  assert.deepEqual(session.snapshot(observation), { schema_version: 'food-ordering-candidate-observation/v1', selection, observation });
  await assert.rejects(session.begin(true, selection, async () => { throw Error('reset failed'); }));
  assert.equal(session.snapshot(observation), null);
});

test('an older pending reset cannot restore an earlier nonce', async () => {
  const session = candidateObservationSession();
  let finish;
  const first = session.begin(true, selection, () => new Promise(resolve => { finish = resolve; }));
  const next = { ...selection, nonce: 'w1-' + 'b'.repeat(32) };
  await session.begin(true, next, async () => {});
  finish(); await first;
  assert.equal(session.snapshot(observation).selection.nonce, next.nonce);
});
