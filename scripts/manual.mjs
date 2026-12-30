// Render the same Markdown that GitHub displays. Run from the project root with Pandoc installed.
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const html = execFileSync('pandoc', ['-f', 'gfm', '-t', 'html5', '--wrap=none', 'MANUAL.md'], {
  encoding: 'utf8',
})
const sections = html
  .replace(
    '<a href="public/examples/help-desk.zip">Help Desk exercise</a>',
    'Help Desk exercise in public/examples/help-desk.zip',
  )
  .split(/(?=<h2 id=)/)
const entries = sections.slice(1).map((s, i) => {
  const [, id, label] = s.match(/^<h2 id="([^"]+)">([^<]+)</)
  return '<a href="#' + id + '">' + label + '<b>' + String(i + 3).padStart(2, '0') + '</b></a>'
})
const ranges = [
  ['Start here', 0, 3],
  ['Design an evaluation', 3, 7],
  ['Read the evidence', 7, 11],
  ['Integrate and operate', 11, 17],
]
const toc =
  '<h2 id="contents">Contents</h2>' +
  ranges.map(([label, i, j]) => '<h3>' + label + '</h3>' + entries.slice(i, j).join('')).join('')
sections.splice(1, 0, toc)
const asData = (p, mime) => 'data:' + mime + ';base64,' + readFileSync(p).toString('base64')
const css = readFileSync('scripts/print.css', 'utf8').replace(
  /url\(\.\.\/(node_modules[^)]+)\)/g,
  (_, p) => 'url(' + asData(p, 'font/woff2') + ')',
)
const doc =
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>RAGRE v2 user manual</title><style>' +
  css +
  '</style><body>' +
  sections
    .map((s, i) => {
      const category = i < 2 ? 'User manual' : ranges.find(([, a, b]) => i - 2 >= a && i - 2 < b)[0]
      return (
        '<section class="sheet s' +
        i +
        '"><header><img src="public/mark.svg"><b>RAGRE</b> v2 <span>' +
        category +
        '</span></header><article>' +
        s +
        '</article><footer><a href="#contents">Contents</a><span>RAG Reliability Engine</span><b>' +
        String(i + 1).padStart(2, '0') +
        ' / ' +
        sections.length +
        '</b></footer></section>'
      )
    })
    .join('') +
  '</body></html>'
const inline = doc.replace(
  /src="(docs\/images\/[a-z]+.png|public\/mark.svg)"/g,
  (_, p) => 'src="' + asData(p, p.endsWith('.png') ? 'image/png' : 'image/svg+xml') + '"',
)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage()
  await page.setContent(inline)
  await page.emulateMedia({ media: 'print' })
  const info = await page.evaluate(async () => {
    await document.fonts.ready
    if ([...document.images].some((i) => !i.naturalWidth)) throw Error('Image not loaded')
    return [...document.querySelectorAll('section')].map((s, i) => {
      const article = s.querySelector('article')
      let size = 16
      while (article.offsetHeight > 909 && size > 13.4) {
        size -= 0.15
        article.style.fontSize = size + 'px'
      }
      if (article.offsetHeight > 914 || article.scrollWidth > article.clientWidth + 2)
        throw Error('Page overflow ' + (i + 1))
      return [i + 1, article.offsetHeight, Math.round(size * 10) / 10]
    })
  })
  console.log('Page, height, type size', info)
  await page.pdf({
    path: 'public/RAGRE-V2-Manual.pdf',
    preferCSSPageSize: true,
    printBackground: true,
    tagged: true,
    outline: true,
  })
} finally {
  await browser.close()
}
