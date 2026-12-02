const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const plist = require('@expo/plist').default;
const { configure } = require('../verification/configure-candidate-shell.cjs');
const root = path.resolve(__dirname, '..');

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'food-v2-loader-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  return tmp;
}
function product(tmp) {
  const app = fs.mkdtempSync(path.join(tmp, 'product-'));
  for (const name of ['app.json', 'package.json', 'package-lock.json', 'assets', 'verification']) {
    fs.cpSync(path.join(root, name), path.join(app, name), { recursive: true });
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(app, 'node_modules'));
  return app;
}
function certificate(tmp, label) {
  const cert = path.join(tmp, label + '.pem');
  const key = path.join(tmp, label + '.key');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=food-ordering-v2-test', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  return { cert, key };
}
function json(file) { return JSON.parse(fs.readFileSync(file)); }

test('a separate verification certificate changes the frozen runtime and the native declaration', t => {
  const tmp = fixture(t);
  const appA = product(tmp), appB = product(tmp);
  const a = certificate(tmp, 'a'), b = certificate(tmp, 'b');
  assert.throws(() => configure(a.key, appA), /one public certificate/);
  const mixed = path.join(tmp, 'mixed.pem');
  fs.writeFileSync(mixed, fs.readFileSync(a.cert, 'utf8') + fs.readFileSync(a.key, 'utf8'));
  assert.throws(() => configure(mixed, appA), /one public certificate/);
  const runtime = configure(a.cert, appA);
  assert.notEqual(runtime, configure(b.cert, appB));
  const config = json(path.join(appA, 'app.json')).expo;
  assert.ok(config.plugins.includes('./verification/candidate-loader/withCandidateSceneLifecycle'));
  assert.ok(!config.plugins.includes('./verification/withAutophoneSceneLifecycle'));
  const bytes = fs.readFileSync(path.join(appA, config.updates.codeSigningCertificate));
  assert.equal(config.ios.infoPlist.AutophoneCandidateCertificateSHA256, createHash('sha256').update(bytes).digest('hex'));
  assert.match(runtime, /food-ordering-v2-sdk53-[a-f0-9]{64}$/);
  assert.deepEqual(json(path.join(appA, 'rn-native-build.json')), { architectures: ['arm64'] });
  assert.throws(() => configure(b.cert, appA), /unconfigured/);
  assert.throws(() => configure(a.cert, root), /isolated copy/);
});

test('candidate scene configuration rejects ordinary builds and incomplete signed update settings', t => {
  const tmp = fixture(t);
  const app = product(tmp);
  const normal = json(path.join(app, 'app.json')).expo;
  const withCandidateScene = require('../verification/candidate-loader/withCandidateSceneLifecycle');
  assert.throws(() => withCandidateScene(normal), /signed verification shell/);
  configure(certificate(tmp, 'checked').cert, app);
  const configured = json(path.join(app, 'app.json')).expo;
  for (const change of [
    config => { config.ios.bundleIdentifier = 'other.app'; },
    config => { delete config.ios.infoPlist.AutophoneCandidateLoaderProtocol; },
    config => { config.updates.enabled = false; },
    config => { delete config.updates.codeSigningCertificate; },
    config => { config.updates.codeSigningMetadata.alg = 'unsupported'; },
  ]) {
    const modified = structuredClone(configured);
    change(modified);
    assert.throws(() => withCandidateScene(modified), /signed verification shell/);
  }
});

test('Expo SDK 53 prebuild emits distinct Clean Release and signed candidate iOS configurations', t => {
  const tmp = fixture(t);
  const clean = product(tmp), shell = product(tmp), distribution = product(tmp);
  const pub = certificate(tmp, 'shell').cert;
  const runtime = configure(pub, shell);
  const env = { ...process.env, CI: '1', EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1', npm_config_cache: path.join(tmp, 'npm-cache') };
  const name = execFileSync('npm', ['pack', './node_modules/expo-template-bare-minimum', '--pack-destination', tmp, '--silent'],
    { cwd: root, env, encoding: 'utf8' }).trim();
  for (const app of [clean, shell, distribution]) {
    const verify = app !== distribution;
    execFileSync(path.join(root, 'node_modules/.bin/expo'), ['prebuild', '--platform', 'ios', '--no-install',
      '--template', path.join(tmp, name)], { cwd: app, env: { ...env, EXPO_PUBLIC_AUTOPHONE_VERIFICATION: app === clean ? '1' : '0' }, stdio: 'pipe' });
    const ios = path.join(app, 'ios');
    const target = fs.readdirSync(ios).map(n => path.join(ios, n)).find(n => fs.existsSync(path.join(n, 'AppDelegate.swift')));
    const info = plist.parse(fs.readFileSync(path.join(target, 'Info.plist'), 'utf8'));
    const updates = plist.parse(fs.readFileSync(path.join(target, 'Supporting', 'Expo.plist'), 'utf8'));
    const swift = fs.readFileSync(path.join(target, 'AppDelegate.swift'), 'utf8');
    assert.equal(updates.EXUpdatesCheckOnLaunch, 'NEVER');
    assert.equal(updates.EXUpdatesEnabled, app === shell);
    assert.equal(swift.includes('FoodOrderingCandidateLoader.shared.start()'), app === shell);
    assert.equal(swift.includes('Notification.Name("RCTInstanceDidLoadBundle")'), app === shell);
    assert.equal(swift.includes('registry.module(forName: "SourceCode")'), app === shell);
    assert.match(swift, /class AutophoneSceneDelegate/);
    assert.equal(info.AutophoneForegroundObservationProtocol, verify ? 'autophone-foreground/v1' : undefined);
    assert.equal(swift.includes('AutophoneForegroundObservation.shared.bind(sceneWindow)'), verify);
    assert.equal(swift.includes('class AutophoneForegroundMailbox'), verify);
    if (app !== shell) {
      assert.doesNotMatch(swift, /NWListener|import EXUpdates/);
      assert.equal(info.AutophoneCandidateLoaderProtocol, undefined);
      assert.equal(updates.EXUpdatesURL, undefined);
      assert.equal(updates.EXUpdatesCodeSigningCertificate, undefined);
    } else {
      assert.equal(info.AutophoneCandidateLoaderProtocol, 'food-ordering-v2-ota/v1');
      assert.equal(updates.EXUpdatesCodeSigningCertificate.trim(), fs.readFileSync(pub, 'utf8').trim());
      assert.deepEqual(updates.EXUpdatesCodeSigningMetadata, { alg: 'rsa-v1_5-sha256', keyid: 'main' });
      assert.equal(updates.EXUpdatesURL, 'http://192.168.64.1:8765/api/manifest');
      assert.equal(updates.EXUpdatesRuntimeVersion, runtime);
      assert.equal(updates.EXUpdatesDisableAntiBrickingMeasures, undefined);
    }
  }
});

test('Swift loader verifies the completed RN bundle, current session and signed manifest membership',
  { skip: process.platform !== 'darwin' }, t => {
    const tmp = fixture(t);
    const sources = path.join(__dirname, 'candidate-loader');
    const cache = ['-module-cache-path', path.join(tmp, 'module-cache')];
    execFileSync('swiftc', [...cache, '-emit-module', '-emit-library', '-module-name', 'EXUpdates',
      path.join(sources, 'EXUpdates.swift'), '-o', path.join(tmp, 'libEXUpdates.dylib')], { cwd: tmp });
    const program = path.join(tmp, 'native-contract');
    execFileSync('swiftc', [...cache, '-I', tmp, '-L', tmp, '-lEXUpdates',
      path.join(root, 'verification/candidate-loader/CandidateLoader.swift'), path.join(sources, 'main.swift'),
      '-o', program], { cwd: tmp });
    execFileSync(program, [], { env: { ...process.env, DYLD_LIBRARY_PATH: tmp } });
  });

test('verification foreground mailbox requires a live challenge and selection from the current process', t => {
  const tmp = fixture(t);
  const binary = path.join(tmp, 'foreground-mailbox');
  execFileSync('swiftc', ['-module-cache-path', path.join(tmp, 'module-cache'),
    path.join(root, 'verification/ForegroundObservation.swift'),
    path.join(root, 'tests/foreground-observation/main.swift'), '-o', binary]);
  execFileSync(binary, [tmp]);
});
