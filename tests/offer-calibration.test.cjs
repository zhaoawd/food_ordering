const { test } = require("node:test");
const assert = require("node:assert/strict");
const registry = require("../verification/generated-registry.json");

test("the formal offer and its calibration states select a baseline banner and an empty cart", async () => {
  const { resolveEvalFixture } = await import("../verification/resolve-eval-fixture.mjs");
  const resolve = (state_id, mutation_id = "baseline") => resolveEvalFixture({
    selectionJson: JSON.stringify({ state_id, mutation_id, nonce: "offer-fixture" }),
    baselineFixture: {},
    registry,
  });

  for (const [stateId, offset] of [
    ["home.offer.fixture-v1", 0],
    ["home.offer.calibration-normal-v1", 0],
    ["home.offer.calibration-partial-v1", 21],
    ["home.offer.calibration-offscreen-v1", 106],
  ]) {
    const result = resolve(stateId);
    assert.deepEqual(result.offerCalibration, { stateId, buttonOffsetPt: offset });
    assert.equal(result.cartStateId, "cart.empty.fixture-v1");
    assert.throws(() => resolve(stateId, "control"), /baseline mutation/);
  }
  assert.throws(() => resolve("home.offer.unregistered-v1"), /unknown offer/);
  assert.equal(resolve("home.default.fixture-v1").offerCalibration, null);
  assert.equal(resolve("home.default.fixture-v1").cartStateId, null);
});
