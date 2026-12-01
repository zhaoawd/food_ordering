const noncePattern = /^w1-[a-f0-9]{32}$/;

function candidateObservationSession() {
  let selection = null;
  let generation = 0;
  return {
    async begin(enabled, receipt, prepare) {
      const active = ++generation;
      selection = null;
      await prepare();
      if (active === generation && enabled && noncePattern.test(receipt.nonce)) {
        selection = { ...receipt };
      }
    },
    snapshot(observation) {
      return selection && {
        schema_version: 'food-ordering-candidate-observation/v1',
        selection: { ...selection },
        observation,
      };
    },
  };
}

module.exports = { candidateObservationSession };
