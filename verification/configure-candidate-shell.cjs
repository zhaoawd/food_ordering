const fs = require('node:fs');
const path = require('node:path');
const { createHash, X509Certificate } = require('node:crypto');
const { parseArgs } = require('node:util');

const protocol = 'food-ordering-v2-ota/v1';
const certificateFile = 'candidate-update-certificate.pem';
const plugin = './verification/candidate-loader/withCandidateLoader';
const cleanScene = './verification/withAutophoneSceneLifecycle';
const candidateScene = './verification/candidate-loader/withCandidateSceneLifecycle';
const manifestURL = 'http://192.168.64.1:8765/api/manifest';

function configure(certificatePath, output) {
  const root = fs.realpathSync(output);
  if (fs.existsSync(path.join(root, '.git'))) {
    throw new Error('Use an isolated copy of the product source without Git metadata');
  }
  const appPath = path.join(root, 'app.json');
  if (!fs.lstatSync(appPath).isFile()) throw new Error('Expected a regular app.json');
  const config = JSON.parse(fs.readFileSync(appPath));
  const expo = config.expo;
  if (expo.ios?.bundleIdentifier !== 'com.autophone.foodorderingdemo.v2' ||
      expo.updates?.enabled !== false || expo.plugins.includes(plugin) || expo.plugins.includes(candidateScene) ||
      expo.plugins.filter(entry => entry === cleanScene).length !== 1) {
    throw new Error('Expected an unconfigured food_ordering_v2 clean source copy');
  }
  const pem = fs.readFileSync(certificatePath, 'utf8').trim();
  if (!/^-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/=\s]+\s+-----END CERTIFICATE-----$/.test(pem)) {
    throw new Error('Provide exactly one public certificate');
  }
  const cert = new X509Certificate(pem);
  const key = cert.publicKey;
  if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 2048 ||
      Date.now() < cert.validFromDate.getTime() || Date.now() >= cert.validToDate.getTime()) {
    throw new Error('Expected a currently valid RSA signing certificate of at least 2048 bits');
  }
  const canonical = cert.toString().trim() + '\n';
  const digest = createHash('sha256').update(canonical).digest('hex');
  expo.runtimeVersion = 'food-ordering-v2-sdk53-' + digest;
  expo.updates = {
    enabled: true, url: manifestURL, checkAutomatically: 'NEVER', fallbackToCacheTimeout: 0,
    codeSigningCertificate: './' + certificateFile,
    codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' }
  };
  expo.ios.infoPlist = {
    ...expo.ios.infoPlist,
    AutophoneCandidateLoaderProtocol: protocol,
    AutophoneCandidateCertificateSHA256: digest,
    NSLocalNetworkUsageDescription: 'Connect to the local verification server to check for a signed update.',
    NSAppTransportSecurity: {
      NSAllowsLocalNetworking: true,
      NSExceptionDomains: { '192.168.64.1': { NSExceptionAllowsInsecureHTTPLoads: true } }
    }
  };
  expo.plugins[expo.plugins.indexOf(cleanScene)] = candidateScene;
  expo.plugins.push(plugin);
  const declaration = path.join(root, 'rn-native-build.json');
  const certTarget = path.join(root, certificateFile);
  if ([declaration, certTarget].some(file => fs.existsSync(file))) {
    throw new Error('Candidate inputs already exist in this output');
  }
  fs.writeFileSync(certTarget, canonical, { flag: 'wx' });
  fs.writeFileSync(declaration, JSON.stringify({ architectures: ['arm64'] }, null, 2) + '\n', { flag: 'wx' });
  fs.writeFileSync(appPath, JSON.stringify(config, null, 2) + '\n');
  return expo.runtimeVersion;
}

if (require.main === module) {
  const { values } = parseArgs({ options: { certificate: { type: 'string' }, output: { type: 'string' } } });
  if (!values.certificate || !values.output) throw new Error('Required: --certificate <public.pem> --output <source-copy>');
  process.stdout.write(configure(values.certificate, values.output) + '\n');
}
module.exports = { configure };
