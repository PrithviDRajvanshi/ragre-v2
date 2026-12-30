import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parse, save, unpack } from './data.ts'
import { migrate, q } from './db.ts'
const sources = [
  ['SciFact', '536e14446a0ba56ed1398ab1055f39fe852686ecad24a6306c80c490fa8e0165'],
  ['NFCorpus', 'efe5be03f8c5b86a5870102d0599d227c8c6e2484328e68c6522560385671b0b'],
]
export async function catalog() {
  console.log('Migrating PostgreSQL and pgvector')
  await migrate()
  await mkdir('.cache', { recursive: true })
  const licenses = JSON.parse(await readFile(new URL('./licenses.json', import.meta.url), 'utf8'))
  for (const [name, checksum] of sources) {
    const slug = name.toLowerCase(),
      path = '.cache/' + slug + '.zip'
    console.log('Checking ' + name)
    const zip = await readFile(path).catch(async () => {
      const r = await fetch(
        'https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/' + slug + '.zip',
      )
      if (!r.ok) throw Error('Download failed for ' + name)
      return Buffer.from(await r.arrayBuffer())
    })
    if (createHash('sha256').update(zip).digest('hex') !== checksum)
      throw Error('Archive checksum mismatch for ' + path)
    await writeFile(path, zip)
    const data = parse(unpack(zip))
    const id = await save('public', name, data, licenses[name])
    await q("update datasets set license=$1 where id=$2 and owner='public'", [licenses[name], id])
    console.log(name, data.summary.docs, 'documents,', data.summary.labelled, 'labelled queries')
  }
}
