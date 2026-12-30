import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const page = await browser.newPage({ viewport: { width: 1320, height: 950 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', (e) => errors.push(e))
page.setDefaultTimeout(8000)
const url = process.env.APP_URL || 'http://127.0.0.1:3000/'
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const see = (text) => page.getByText(text, { exact: false }).first().waitFor()
const name = 'Browser fixture ' + randomUUID().slice(0, 8)
try {
  await page.goto(url)
  await see('Recent runs')
  assert.equal(await page.locator('.bends').count(), 0)
  await click('Switch to dark mode')
  await page.reload()
  await see('Recent runs')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await click('Switch to light mode')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  const menu = page.getByRole('dialog', { name: 'Workspace menu' })
  const opener = page.getByRole('button', { name: 'Open menu' })
  const closeMenu = page.getByRole('button', { name: 'Close menu' })
  // Interrupt the entrance, then open again with reduced motion.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await opener.click()
  await menu.waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.ok(await opener.evaluate((el) => document.activeElement === el))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await opener.press('Enter')
  assert.ok(await closeMenu.evaluate((el) => document.activeElement === el))
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#home')
  await page.mouse.click(10, 200)
  await menu.waitFor({ state: 'hidden' })
  await page.getByRole('link', { name: 'Compare runs' }).click()
  await see('Regression gate')
  await see('Claims by reciprocal rank')
  await page.getByText('Configure rules').click()
  await page.getByLabel('Rules JSON').fill('{"rules":[{"metric":"mrr","type":"min","value":1}]}')
  await page.getByText('Failed', { exact: true }).waitFor()
  await opener.click()
  await menu.locator('a[href="#datasets"]').click()
  await click('Import dataset')
  await page.getByLabel('Dataset name').fill(name)
  await page.getByLabel('BEIR files').setInputFiles([
    {
      name: 'corpus.jsonl',
      mimeType: 'text/plain',
      buffer: Buffer.from('{"_id":"1","title":"Cats","text":"Cats purr."}'),
    },
    { name: 'queries.jsonl', mimeType: 'text/plain', buffer: Buffer.from('{"_id":"q","text":"cats"}') },
    {
      name: 'test.tsv',
      mimeType: 'text/plain',
      buffer: Buffer.from('query-id\tcorpus-id\tscore\nq\t1\t1'),
    },
  ])
  await see('1 labelled queries')
  await click('Save version')
  const section = page.locator('section').filter({ hasText: name })
  await section.getByText('New run').click()
  for (let i = 0; i < 3; i++) await click('Continue')
  await see('Preflight passed')
  await click('Start run')
  await see('Claims (1)')
  await page.getByRole('link', { name: 'cats', exact: true }).click()
  await see('Ranked documents')
  await page.locator('dialog').getByText('Relevant').waitFor()
  await click('Close')
  await page.goto(url + '#datasets')
  page.once('dialog', (d) => d.accept())
  await section.getByText('Delete').click()
  await section.waitFor({ state: 'hidden' })
  for (const width of [390, 1320]) {
    await page.setViewportSize({ width, height: 910 })
    for (const path of [
      'home',
      'models',
      'datasets',
      'runs',
      'new',
      'leaderboard',
      'manual',
      'compare',
    ]) {
      if (path === 'new') {
        await page.getByRole('link', { name: 'New run' }).first().click()
      } else {
        await opener.click()
        assert.equal(await menu.getByRole('link').count(), 7)
        assert.equal(await menu.locator('[aria-current="page"]').count(), 1)
        assert.ok(await menu.getByText('Local workspace').isVisible())
        assert.ok(
          await menu
            .locator('.sm-panel-item')
            .evaluateAll((links) => links.every((link) => link.scrollWidth <= link.clientWidth)),
        )
        await menu.locator('a[href="#' + path + '"]').click()
      }
      await menu.waitFor({ state: 'hidden' })
      await page.waitForURL(url + '#' + path)
      await page.waitForTimeout(350)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.equal(overflow, 0, path + ' overflow at ' + width)
      if (process.env.SHOTS)
        await page.screenshot({ path: process.env.SHOTS + '/' + path + width + '.png' })
    }
  }
  assert.deepEqual(errors, [])
  console.log('Browser workflow and responsive checks passed')
} finally {
  await browser.close()
}
