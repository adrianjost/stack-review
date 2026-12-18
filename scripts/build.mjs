import { build } from 'esbuild'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { changelog } from './changelog.mjs'

const src = 'src'
const out = 'dist'
const theme = name => readFile(`node_modules/highlight.js/styles/${name}.css`, 'utf8')

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })

await build({
  entryPoints: [`${src}/app.js`, `${src}/inbox.js`, `${src}/mermaid.js`],
  outdir: out,
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  legalComments: 'eof',
  tsconfigRaw: {},
})

const css = [
  `@media (prefers-color-scheme: light) {\n${await theme('github')}\n}`,
  `@media (prefers-color-scheme: dark) {\n${await theme('github-dark')}\n}`,
  await readFile(`${src}/app.css`, 'utf8'),
].join('\n')
await writeFile(`${out}/app.css`, css)
await writeFile(`${out}/changelog.json`, JSON.stringify(changelog()))
for (const file of ['review.html', 'inbox.html', 'inbox.css', 'badge.svg']) await writeFile(`${out}/${file}`, await readFile(`${src}/${file}`))
await cp(`${src}/otto`, `${out}/otto`, { recursive: true })
