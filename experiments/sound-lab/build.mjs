import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { rolldown } from '../../client/node_modules/rolldown/dist/index.mjs'

process.chdir(import.meta.dirname)
const text = (path) => readFileSync(path, 'utf8')
const base64 = (path) => readFileSync(path).toString('base64')
const client = '../../client/'
const titles = { stamp: 'Stamp', palettes: 'Palettes' }
const studies = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(titles)
const rules = {
  wasm: base64(client + 'src/lib/board/wasm/rules_wasm_bg.wasm'),
  sgf: text(client + 'src/lib/analysis/fixtures/vgo-self-play.sgf'),
}
const bundle = await rolldown({
  input: 'lab.js',
  onLog: (level, log, def) => {
    if (log.code !== 'EMPTY_IMPORT_META') def(level, log)
  },
})
const {
  output: [{ code }],
} = await bundle.generate({ format: 'iife', minify: true })
await bundle.close()

// The listening pages work over file://, including fonts, rules and WAV export.
let html = text('lab.html').replace('VO_ICON', () => text(client + 'static/favicon.svg'))
for (const [font, tag] of [
  ['figtree', 'FIG'],
  ['space-grotesk', 'GRO'],
]) {
  const dir = client + 'node_modules/@fontsource-variable/' + font + '/'
  html = html
    .replace(tag + '_FONT', base64(dir + 'files/' + font + '-latin-wght-normal.woff2'))
    .replace(tag + '_LICENSE', () => text(dir + 'LICENSE').replaceAll('--', '—'))
}
for (const study of studies) {
  if (!Object.hasOwn(titles, study)) throw new Error('Select stamp or palettes')
  const dir = 'out/' + study + '/'
  const data = Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.wav'))
      .map((f) => [f.slice(0, -4), base64(dir + f)]),
  )
  const js = 'const bank=' + JSON.stringify({ study, data, ...rules }) + ';' + code
  const page = html
    .replaceAll('STUDY_ID', study)
    .replaceAll('STUDY_TITLE', titles[study])
    .replace('/* SCRIPT */', () => js.replace(/<\/script/gi, '<\\/script'))
  const file = 'out/' + titles[study] + '.html'
  writeFileSync(file, page)
  console.log(file)
}
