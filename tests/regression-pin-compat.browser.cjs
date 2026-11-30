'use strict';
// 管理者PINは廃止した。確認ダイアログだけで切り替わり、旧版のPIN付きJSONもPINなしで扱えることを確認する。
const assert = require('node:assert/strict');
module.exports = async (parent, fixture) => {
  const page = await parent.context().newPage();
  try {
    await page.goto(parent.url());
    const withOldPin = { ...fixture, settings: { ...fixture.settings, adminPinHash: 'a'.repeat(64) } };
    assert.equal(await page.evaluate(d => applyJsonText(JSON.stringify(d), 'synthetic-old-pin.json', null), withOldPin), true);
    assert.equal(await page.evaluate(() => data.settings.adminPinHash), null);
    assert.equal(await page.evaluate(() => isAdmin), false);
    assert.equal(await page.locator('#adminPinInput').count(), 0);
    assert.equal(await page.locator('#setPin').count(), 0);
    assert.equal(await page.locator('#rosterBtn').isVisible(), false);
    const shown = id => page.evaluate(id => getComputedStyle(document.getElementById(id)).display !== 'none', id);
    assert.equal(await page.locator('#adminBanner').isVisible(), false);
    assert.equal(await page.locator('#roleBtn').getAttribute('aria-checked'), 'false');
    for (const id of ['deleteTestBtn', 'deleteMetricBtn']) assert.equal(await shown(id), false, id + ' must be hidden in teacher mode');

    await page.locator('#roleBtn').click();
    assert.equal(await page.locator('#adminDialog').isVisible(), true);
    await page.locator('#adminCancel').click();
    assert.equal(await page.locator('#adminDialog').isVisible(), false);
    assert.equal(await page.evaluate(() => isAdmin), false);

    await page.locator('#roleBtn').click();
    await page.locator('#adminSubmit').click();
    await page.waitForFunction(() => isAdmin);
    assert.equal(await page.locator('#roleSwitchState').textContent(), 'オン');
    assert.equal(await page.getByRole('switch', { name: '管理者モード' }).getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('#rosterBtn').isEnabled(), true);
    assert.equal(await page.locator('#settingsBtn').isVisible(), true);
    assert.equal(await page.locator('#roleBtn').getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('#adminBanner').isVisible(), true);
    assert.ok((await page.locator('#adminBanner').textContent()).includes('管理者モード中'));
    for (const id of ['deleteTestBtn', 'deleteMetricBtn']) assert.equal(await shown(id), true, id + ' must be shown in admin mode');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector('.app-header')).backgroundColor),
      'rgba(255, 255, 255, 0.82)');

    await page.locator('#settingsBtn').click();
    await page.locator('#setTier3').fill('30');
    await page.locator('#setTier2').fill('70');
    await page.locator('#settingsForm button[type=submit]').click();
    await page.waitForFunction(() => data.settings.rti.tier3 === 30 && data.settings.rti.tier2 === 70 && dirty);
    assert.equal(await page.evaluate(() => data.settings.adminPinHash), null);

    await page.locator('#adminExitBtn').click();
    assert.equal(await page.evaluate(() => isAdmin), false);
    assert.equal(await page.locator('#adminBanner').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'roleBtn');
    await page.locator('#roleBtn').click(); await page.locator('#adminSubmit').click();
    await page.waitForFunction(() => isAdmin);
    await page.locator('#roleBtn').click();
    assert.equal(await page.evaluate(() => isAdmin), false);
    assert.equal(await page.locator('#adminDialog').isVisible(), false);
    assert.equal(await page.locator('#adminBanner').isVisible(), false);
    assert.equal(await page.locator('#roleSwitchState').textContent(), 'オフ');
    for (const id of ['deleteTestBtn', 'deleteMetricBtn']) assert.equal(await shown(id), false, id + ' must be hidden again');
    console.log('PASS admin mode without PIN: confirm/cancel, old PIN ignored and cleared, settings without PIN, admin banner, exit button, on/off switch and admin-only delete buttons');
  } finally { await page.close(); }
};
