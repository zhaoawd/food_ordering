/* global __dirname */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const copy = "活动期间，指定餐品满四十元可减五元。可继续挑选喜欢的餐品，凑单后在购物袋查看本单优惠明细。";

// Render the product home screen with its real observation wrappers. The browser
// supplies the fixture selection and a fixed 59 pt top inset for this host check.
async function bundleHome() {
  const shim = `
    import React from 'react';
    import {View} from 'react-native-web';
    import {resolveEvalFixture} from '@/verification/resolve-eval-fixture.mjs';
    import {baselineFixture} from '@/verification/fixture';
    import registry from '@/verification/generated-registry.json';
    import {useCartStore} from '@/store/cart.store';
    const selected = resolveEvalFixture({registry,baselineFixture,selectionJson:JSON.stringify({
      state_id: window.calibrationId, mutation_id: 'baseline', nonce:'browser-calibration'
    })});
    useCartStore.getState().loadFixture(selected.cartStateId,selected.selectionNonce);
    export const useFoodOrderingEvalFixture = () => ({status:'ready', ...selected});
    export const SafeAreaView = ({style, edges, ...rest}) =>
      <View style={[style, {paddingTop:59}]} {...rest}/>;
    export const router = { push() {} };
  `;
  const result = await build({
    stdin: {
      contents: `import React from 'react';import {createRoot} from 'react-dom/client';
        import Index from './app/(tabs)/index';createRoot(document.getElementById('app')).render(<Index/>);`,
      loader: "tsx",
      resolveDir: root,
    },
    alias: { "react-native": "react-native-web" },
    bundle: true,
    write: false,
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"test"', "process.env.EXPO_PUBLIC_AUTOPHONE_VERIFICATION": '"0"', __DEV__: "false" },
    plugins: [{
      name: "calibration-browser",
      setup(plugin) {
        plugin.onResolve({ filter: /^(expo-router|react-native-safe-area-context|@\/verification\/useEvalFixture)$/ },
          () => ({ path: "host", namespace: "shim" }));
        plugin.onLoad({ filter: /.*/, namespace: "shim" },
          () => ({ contents: shim, loader: "tsx", resolveDir: root }));
        plugin.onResolve({ filter: /^expo-file-system$/ }, () => ({ path: "expo", namespace: "expo-fs-shim" }));
        plugin.onLoad({ filter: /.*/, namespace: "expo-fs-shim" }, () => ({
          contents: "export const documentDirectory=null;export function getInfoAsync(){};export function writeAsStringAsync(){};export function readAsStringAsync(){};export function deleteAsync(){};export function moveAsync(){}",
        }));
      },
    }],
  });
  return result.outputFiles[0].text;
}

test("430 pt home renders four sibling anchors in the formal and calibration states", async (t) => {
  const content = await bundleHome();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3 });
  for (const [stateId, expectedButtonLeft] of [
    ["home.offer.fixture-v1", 333],
    ["home.offer.calibration-normal-v1", 333],
    ["home.offer.calibration-partial-v1", 354],
    ["home.offer.calibration-offscreen-v1", 439],
  ]) {
    await t.test(stateId, async () => {
      await page.goto("about:blank");
      await page.setContent('<style>html,body,#app{margin:0;width:100%;height:100%}#app{display:flex;flex-direction:column}</style><div id="app"></div>');
      await page.evaluate(id => { window.calibrationId = id; }, stateId);
      await page.addScriptTag({ content });
      const anchor = (name) => page.getByTestId("home.offer." + name);
      await anchor("copy").waitFor({timeout:2000});
      const geometry = await page.evaluate(() => {
        const anchors = ["banner","icon","copy","button"].map(id => document.querySelector(`[data-testid="home.offer.${id}"]`));
        return {
          siblings: anchors.every(el => el.parentElement === anchors[0].parentElement),
          overflow: getComputedStyle(anchors[0].parentElement).overflow,
          fill: getComputedStyle(anchors[0]).backgroundColor,
          boxes: anchors.map(el => ({ x: el.getBoundingClientRect().x, width: el.getBoundingClientRect().width, y: el.getBoundingClientRect().y })),
        };
      });
      assert.equal(geometry.siblings, true);
      assert.equal(geometry.overflow, "hidden");
      assert.equal(geometry.fill, "rgb(255, 240, 223)");
      assert.deepEqual(geometry.boxes.map(b => [b.x, b.width]), [[18,394],[31,24],[63,262],[expectedButtonLeft,66]]);
      assert.equal(geometry.boxes[0].y,111);
      assert.equal(await anchor("copy").textContent(),copy);
      assert.equal(await anchor("button").textContent(),"去凑单");
      assert.equal(await page.getByTestId("home.header.cart_badge").textContent(),"0");
    });
  }
});
