const fs = require('node:fs');
const path = require('node:path');
const { withAppDelegate } = require('@expo/config-plugins');

module.exports = function withCandidateLoader(config) {
  if (config.ios?.infoPlist?.AutophoneCandidateLoaderProtocol !== 'food-ordering-v2-ota/v1' ||
      config.updates?.enabled !== true || !config.updates.codeSigningCertificate) {
    throw new Error('Candidate loader requires a signed verification shell');
  }
  return withAppDelegate(config, mod => {
    const delegate = mod.modResults;
    const anchor = '    let delegate = ReactNativeDelegate()';
    if (delegate.language !== 'swift' || delegate.contents.split(anchor).length !== 2 ||
        delegate.contents.includes('FoodOrderingCandidateLoader.shared.start()')) {
      throw new Error('Expected the Expo 53 AppDelegate template');
    }
    if (path.resolve('.') !== path.resolve(mod.modRequest.projectRoot)) {
      throw new Error('Run Expo prebuild from the frozen source root');
    }
    const source = fs.readFileSync('verification/candidate-loader/CandidateLoader.swift', 'utf8');
    const call = ['    FoodOrderingCandidateLoader.shared.start()', anchor].join('\n');
    delegate.contents = [delegate.contents.replace(anchor, call), source].join('\n');
    return mod;
  });
};
