import { migrate, mode, log } from './db.ts'
import { startWorker } from './jobs.ts'
import { appFor } from './api.ts'
await migrate()
const app = appFor()
if (mode !== 'demo') await startWorker()
const port = +(process.env.PORT || 3000)
app.listen(port, process.env.HOST || '127.0.0.1', () => log({ port, mode }))
