const fs = require('node:fs');
const path = require('node:path');
const { withSceneLifecycle, migrateAppDelegate } = require('./sceneLifecycle');

module.exports = function withAutophoneSceneLifecycle(config) {
  const foreground = process.env.EXPO_PUBLIC_AUTOPHONE_VERIFICATION === '1'
    && config.ios?.bundleIdentifier === 'com.autophone.foodorderingdemo.v2';
  const readForegroundSource = projectRoot =>
    fs.readFileSync(path.join(projectRoot, 'verification/ForegroundObservation.swift'), 'utf8');
  return withSceneLifecycle(config, foreground ? readForegroundSource : null);
};
module.exports.migrateAppDelegate = migrateAppDelegate;
