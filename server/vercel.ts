import { attachDatabasePool, waitUntil } from '@vercel/functions'
import { appFor } from './api.ts'
import { db, local, log } from './db.ts'
import { forget, work } from './jobs.ts'

if (local) throw Error('Single-user mode cannot run as a public function')
attachDatabasePool(db)

// Dispatch only this request's job. Provider keys stay in the submitting instance.
// Leave time for the final outbound request (45 seconds) and persistence.
export default appFor(undefined, (id) => {
  waitUntil(
    work(id, Date.now() + 230000).catch(() => {
      forget(id)
      log({ id, error: 'Hosted worker unavailable' })
    }),
  )
})
