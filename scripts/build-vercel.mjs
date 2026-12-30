import { build } from 'esbuild'
await build({
  entryPoints: ['server/vercel.ts'],
  outfile: 'server-build/app.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  target: 'node22',
  plugins: [
    {
      name: 'omit-local-inference',
      setup(build) {
        build.onResolve({ filter: /^@huggingface\/transformers$/ }, () => ({
          path: 'local-only',
          namespace: 'hosted',
        }))
        build.onLoad({ filter: /.*/, namespace: 'hosted' }, () => ({
          contents: 'throw Error("Local inference is disabled in hosted mode")',
        }))
      },
    },
  ],
})

// Preview builds must never mutate the production database.
if (process.env.VERCEL_ENV === 'production') {
  // Validate runtime configuration before applying the schema.
  await import('../api/index.mjs')
  const { execFileSync } = await import('node:child_process')
  execFileSync(process.execPath, ['--import', 'tsx', 'server/bootstrap.ts'], { stdio: 'inherit' })
}
