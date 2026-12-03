const { test } = require("node:test");
const assert = require("node:assert/strict");
const registry = require("../verification/generated-registry.json");

test("only the three baseline calibration states select the banner and an empty cart", async () => {
  const { resolveEvalFixture } = await import("../verification/resolve-eval-fixture.mjs");
  const resolve = (state_id, mutation_id = "baseline") => resolveEvalFixture({
    selectionJson: JSON.stringify({ state_id, mutation_id, nonce: "offer-fixture" }),
    baselineFixture: {},
    registry,
  });

  for (const [state, offset] of [["normal", 0], ["partial", 21], ["offscreen", 106]]) {
    const stateId = `home.offer.calibration-${state}-v1`;
    const result = resolve(stateId);
    assert.deepEqual(result.offerCalibration, { stateId, buttonOffsetPt: offset });
    assert.equal(result.cartStateId, "cart.empty.fixture-v1");
    assert.throws(() => resolve(stateId, "control"), /baseline mutation/);
  }
  assert.throws(() => resolve("home.offer.fixture-v1"), /unknown offer calibration state/);
  assert.equal(resolve("home.default.fixture-v1").offerCalibration, null);
  assert.equal(resolve("home.default.fixture-v1").cartStateId, null);
});
