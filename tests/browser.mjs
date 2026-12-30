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
  await page.getByRole('link', { name: 'Compare runs' }).click()
  await see('Regression gate')
  await see('Claims by reciprocal rank')
  await page.getByText('Configure rules').click()
  await page.getByLabel('Rules JSON').fill('{"rules":[{"metric":"mrr","type":"min","value":1}]}')
  await page.getByText('Failed', { exact: true }).waitFor()
  await page.goto(url + '#datasets')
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
      'new',
      'runs',
      'leaderboard',
      'manual',
      'compare',
    ]) {
      await page.goto(url + '#' + path)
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
