const fs = require('node:fs');
const path = require('node:path');
const { withSceneLifecycle } = require('../sceneLifecycle');

function readForegroundSource(projectRoot) {
  if (path.resolve('.') !== path.resolve(projectRoot)) {
    throw new Error('Run Expo prebuild from the frozen source root');
  }
  return fs.readFileSync('verification/ForegroundObservation.swift', 'utf8');
}

module.exports = function withCandidateSceneLifecycle(config) {
  const updates = config.updates;
  if (config.ios?.bundleIdentifier !== 'com.autophone.foodorderingdemo.v2' ||
      config.ios.infoPlist?.AutophoneCandidateLoaderProtocol !== 'food-ordering-v2-ota/v1' ||
      updates?.enabled !== true || updates.codeSigningCertificate !== './candidate-update-certificate.pem' ||
      updates.codeSigningMetadata?.keyid !== 'main' || updates.codeSigningMetadata.alg !== 'rsa-v1_5-sha256') {
    throw new Error('Candidate scene lifecycle requires a signed verification shell');
  }
  return withSceneLifecycle(config, readForegroundSource);
};
