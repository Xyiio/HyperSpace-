// Browser checks for the trading and untrusted-input safeguards. Everything is mocked: market data,
// the account, the wallet and /exchange. Nothing leaves this machine.
// Usage: npm run build && npx vite preview --port 4173 & node scripts/e2e-security.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright');
import { deflateRawSync } from 'node:zlib';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const BASE = process.env.BASE ?? 'http://localhost:4173/';
const MIN = 60_000;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch();

/** A page with a mocked Hyperliquid, optionally with a connected wallet and approved agent. */
async function open(hash, { storage = {}, wallet = false, position = null, exchangeDelay = 0, mid = 100_000 } = {}) {
  const main = privateKeyToAccount(generatePrivateKey());
  const agent = generatePrivateKey();
  const agentAddr = privateKeyToAccount(agent).address.toLowerCase();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  const sent = [];
  const live = { mid, position };
  page.on('pageerror', (e) => errors.push(e.message));
  const all = { ...storage };
  if (wallet) {
    all['hs.lastWallet'] = 'test';
    all[`hs.agent.mainnet.${main.address.toLowerCase()}`] = agent;
  }
  await page.addInitScript(
    ([addr, store]) => {
      if (!sessionStorage.seeded) {
        for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v);
        sessionStorage.seeded = '1';
      }
      window.__longest = 0;
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__longest = Math.max(window.__longest, e.duration)))).observe({ entryTypes: ['longtask'] });
      const provider = { request: async ({ method }) => (/accounts/i.test(method) ? [addr] : '0xa4b1'), on() {}, removeListener() {} };
      const announce = () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { uuid: 'test', name: 'Test', icon: '' }, provider } }));
      addEventListener('eip6963:requestProvider', announce);
      announce();
    },
    [main.address, all],
  );
  const t0 = Math.floor(Date.now() / MIN) * MIN;
  const candles = (coin, interval) => Array.from({ length: 1500 }, (_, i) => ({ t: t0 - (1499 - i) * MIN, T: t0 - (1498 - i) * MIN - 1, s: coin, i: interval, o: '100000', c: '100010', h: '100050', l: '99950', v: '5', n: 9 }));
  const px = String(mid);
  const asset = (name, szDecimals) => ({ name, szDecimals, maxLeverage: 40 });
  const actx = { funding: '0.00001', openInterest: '300', prevDayPx: px, dayNtlVlm: '3000000000', premium: '0', oraclePx: px, markPx: px, midPx: px };
  await page.route(/^https?:\/\/(?!localhost)/, async (route) => {
    const url = route.request().url();
    if (!url.startsWith('https://api.hyperliquid.xyz/')) return route.abort();
    const b = route.request().postDataJSON();
    if (url.endsWith('/exchange')) {
      sent.push(b.action);
      await new Promise((r) => setTimeout(r, exchangeDelay));
      return route.fulfill({ json: { status: 'ok', response: { type: 'order', data: { statuses: (b.action.orders ?? [0]).map(() => ({ filled: { oid: 1, totalSz: '0.001', avgPx: px } })) } } } }).catch(() => {});
    }
    const reply = {
      perpDexs: [null],
      metaAndAssetCtxs: [{ universe: [asset('BTC', 5), asset('ETH', 4)] }, [actx, { ...actx, dayNtlVlm: '1' }]],
      allMids: { BTC: String(live.mid), ETH: String(live.mid) },
      candleSnapshot: b.req && candles(b.req.coin, b.req.interval),
      extraAgents: [{ name: 'HyperSpace', address: agentAddr, validUntil: Date.now() + 86_400_000 }],
      maxBuilderFee: 100,
      clearinghouseState: { assetPositions: live.position ? [{ type: 'oneWay', position: live.position }] : [], marginSummary: { accountValue: '1000', totalNtlPos: '0', totalMarginUsed: '0' }, withdrawable: '1000', time: Date.now() },
    }[b.type];
    return reply === undefined ? (['frontendOpenOrders', 'twapHistory', 'userFills', 'subAccounts', 'leadingVaults'].includes(b.type) ? route.fulfill({ json: [] }) : route.abort()) : route.fulfill({ json: reply });
  });
  await page.routeWebSocket(/hyperliquid/, () => {});
  await page.goto(`${BASE}${hash}`);
  await page.waitForTimeout(2000);
  return { page, errors, sent, live, ctx };
}
const orders = (sent) => sent.filter((a) => a.type === 'order').flatMap((a) => a.orders);
const alive = (page) => page.evaluate(() => !!document.querySelector('header.top'));
const snap = (o) => deflateRawSync(JSON.stringify(o)).toString('base64url');
const hot = { 'hs.hotkeys': JSON.stringify({ enabled: true, usd: 100 }) };
const pos = { coin: 'BTC', szi: '0.5', entryPx: '100000', positionValue: '50000', unrealizedPnl: '0', returnOnEquity: '0', liquidationPx: null, leverage: { type: 'cross', value: 5 }, marginUsed: '10000' };

const tests = [
  async () => {
    const { page, sent, ctx } = await open('#/trade/BTC', { wallet: true, storage: hot });
    await page.keyboard.down('Shift');
    for (let i = 0; i < 10; i++) await page.keyboard.down('B');
    await page.keyboard.up('B');
    await page.waitForTimeout(1500);
    check('holding Shift+B sends one market buy', orders(sent).length === 1, `${orders(sent).length} orders sent`);
    await ctx.close();
  },
  async () => {
    const { page, sent, ctx } = await open('#/trade/BTC', { wallet: true, storage: hot, position: pos, exchangeDelay: 300 });
    await page.keyboard.press('Shift+R');
    await page.keyboard.press('Shift+R');
    await page.waitForTimeout(1800);
    check('two quick Shift+R do not stack reversals', orders(sent).length === 1, `${orders(sent).length} orders of ${orders(sent)[0]?.s}`);
    await ctx.close();
  },
  async () => {
    const { page, sent, ctx } = await open('#/trade/BTC', { wallet: true });
    await page.getByRole('button', { name: 'Market', exact: true }).click();
    await page.locator('button.submit').dblclick();
    await page.waitForTimeout(1200);
    check('a double-click does not skip the mainnet confirm', orders(sent).length === 0, `${orders(sent).length} orders sent`);
    await ctx.close();
  },
  async () => {
    const { page, ctx } = await open('#/trade/BTC', { wallet: true });
    await page.getByRole('button', { name: 'Market', exact: true }).click();
    await page.locator('button.submit').click();
    await page.evaluate(() => (location.hash = '#/trade/ETH'));
    await page.waitForTimeout(800);
    const label = await page.locator('button.submit').innerText();
    check('changing market clears a pending confirm', !/^Confirm/.test(label), label);
    await ctx.close();
  },
  async () => {
    const { page, sent, live, ctx } = await open('#/trade/BTC', { wallet: true, position: pos });
    live.mid = 95_000; // 5% crash since the page's last once-a-minute refresh
    await page.getByRole('button', { name: 'Close', exact: true }).first().click();
    await page.waitForTimeout(1200);
    const o = orders(sent)[0];
    check('closing after a 5% drop is priced off the current market', !!o && Number(o.p) < 95_000, `limit ${o?.p}, market 95000`);
    await ctx.close();
  },
  async () => {
    const ind = [{ id: 'x', kind: 'script', params: [], color: '#fff', name: 'bad', code: 'plot(close, "a", "not-a-colour", 2, "line")\nplotshape(close > 0, "x", "up", "url(x)")', inputs: {} }];
    const { page, errors, ctx } = await open('#/trade/BTC', { storage: { 'hs.indicators': JSON.stringify(ind) } });
    check('a script with a broken colour does not take down the app', (await alive(page)) && !errors.length, errors[0] ?? '');
    await ctx.close();
  },
  async () => {
    const heavy = `x = ${Array(1400).fill('wma(close,700)').join('+')}\nplot(x)`;
    const ind = [{ id: 'x', kind: 'script', params: [], color: '#fff', name: 'heavy', code: heavy.slice(0, 19_000).replace(/\+[^+]*$/, '\nplot(x)'), inputs: {} }];
    const { page, ctx } = await open('#/trade/BTC', { storage: { 'hs.indicators': JSON.stringify(ind) } });
    const ms = await page.evaluate(() => window.__longest ?? 0);
    const txt = await page.locator('body').innerText();
    check('a heavy script is stopped', /too (heavy|much)/i.test(txt), `longest freeze ${ms.toFixed(0)} ms`);
    await ctx.close();
  },
  async () => {
    const code = snap({ v: 1, coin: 'BTC', vs: null, interval: '1m', drawings: [{ id: 'x', kind: 'trend', color: '#fff' }, null], indicators: [], at: 1 });
    const { page, errors, ctx } = await open(`#/trade/BTC?snap=${code}`);
    check('a malformed shared-chart link does not crash the app', (await alive(page)) && !errors.length, errors[0] ?? '');
    await ctx.close();
  },
  async () => {
    const { page, errors, ctx } = await open('#/trade/%E0%A4%A');
    check('a malformed market link does not crash the app', (await alive(page)) && !errors.length, errors[0] ?? '');
    await ctx.close();
  },
];
await Promise.all(tests.map((t) => t().catch((e) => check('test ran', false, e.message.slice(0, 200)))));
await browser.close();
console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
