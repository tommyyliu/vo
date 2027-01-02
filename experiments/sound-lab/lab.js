import { wav, pack } from '../fold/wav.js'
import { loadRules, boardOf, emptyPosition } from '../../client/src/lib/board/rules.ts'
import { boardModel, boardScene } from '../../client/src/lib/board/model.ts'
import { paintBoard, paintLastMove, paintRemoved } from '../../client/src/lib/board/paint.ts'
import { slate, sumi, riso, phosphor, wood, night } from '../../client/src/lib/board/looks.ts'
import { eventFor, scenes } from '../fold/cases.js'

const $ = (id) => document.getElementById(id)
const isStamp = bank.study === 'stamp'
const sampleRate = 24000
const delay = 0.005
const delaySamples = sampleRate * delay
// Each entry describes the sound, the subtitle, and a short listening note.
const sets = isStamp
  ? [
      [
        { name: 'stamp', label: 'Stamp' },
        'Rubber body, spring return',
        'A little weight.',
        'The hand stamp lands under the office mechanism. Listen for the spring coming back up on a capture.',
      ],
      [
        { name: 'seal', label: 'Seal' },
        'Soft contact, quick lift',
        'The short version.',
        'A low thump and a sliver of paper noise. Try eight moves to hear the quicker return between placements.',
      ],
      [
        { name: 'office', label: 'Self-inking' },
        'Two distinct clicks',
        'The long press.',
        'A self-inking stamp locks into place. The second click follows the timing of the original recording.',
      ],
      [
        { name: 'document', label: 'Document' },
        'Crisp, close double tap',
        'A brisker hand.',
        'Two dry contacts sit close together. The shorter pause comes from the way the person stamped the document.',
      ],
    ]
  : [
      [
        slate,
        'Honed stone',
        'The reference.',
        'Slate blue and sand meet at a pale edge. A small mineral tick sits above a rounded body. This is the Honed sound from Fold.',
      ],
      [
        { ...slate, name: 'beach', label: 'Beach' },
        'Wet sand & retreating water',
        'The moving shoreline.',
        'A pebble beds into damp sand. As stones disappear, a little water draws back through the grains. The colours are identical to Slate and sand.',
      ],
      [
        sumi,
        'Seal & brush',
        'Ink on paper.',
        'A soft stamp sinks into the sheet. Listen for the little drag of bristles when the stones come away.',
      ],
      [
        riso,
        'Offset ink',
        'Two impressions.',
        'Teal and sunflower land six milliseconds apart. The two edges make a single dry snap, with a tiny spring release on a take.',
      ],
      [
        phosphor,
        'Glass & afterglow',
        'Light on black glass.',
        'A glassy contact leaves a thin high glow. A capture extends that glow upward as the lower sound fades.',
      ],
      [
        wood,
        'Walnut & maple',
        'A board with weight.',
        'The low knock of walnut carries a brighter shell edge. A capture draws the vibration down into the table.',
      ],
      [
        night,
        'Muted stone',
        'Slate after dark.',
        'The same hand with a padded edge. A low, soft resonance hangs in the space where the stones were.',
      ],
    ]
const bits = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const rules = loadRules(bits(bank.wasm))
const cases = scenes(rules, bank.sgf)
const pcm = Object.fromEntries(
  Object.entries(bank.data).map(([id, s]) => {
    // The renderer writes canonical PCM16 WAVs with a 44-byte header.
    const a = new DataView(bits(s).buffer)
    return [
      id,
      Float32Array.from(
        { length: (a.byteLength - 44) / 2 },
        (_, i) => a.getInt16(44 + i * 2, true) / 32768,
      ),
    ]
  }),
)
let selected = isStamp ? 0 : 1,
  look = isStamp ? sumi : slate,
  ctx,
  gain,
  pos,
  last,
  seq = 0,
  task = '',
  timer
const active = new Set(),
  bufs = new Map()
const name = () => sets[selected][0].name
const bend = () => $('release').value || name()
const plan = (amount) => (!$('size').checked ? 1 : 1.09 - 0.095 * Math.min(3, Math.log2(amount)))
function start() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    gain = ctx.createGain()
    gain.gain.value = Number($('level').value) / 100
    gain.connect(ctx.destination)
  }
  if (ctx.state !== 'running')
    ctx.resume().catch(() => ($('boardinfo').textContent = 'Allow sound to play in this browser.'))
}
function play(id, at, x, rate = 1, offset = 0) {
  if (!bufs.has(id)) {
    const buf = ctx.createBuffer(1, pcm[id].length, sampleRate)
    buf.copyToChannel(pcm[id], 0)
    bufs.set(id, buf)
  }
  const src = ctx.createBufferSource()
  src.buffer = bufs.get(id)
  src.playbackRate.value = rate
  if (ctx.createStereoPanner) {
    const pan = ctx.createStereoPanner()
    pan.pan.value = (x - 0.5) * 0.4
    src.connect(pan).connect(gain)
  } else src.connect(gain)
  src.start(at, offset)
  active.add(src)
  src.onended = () => active.delete(src)
}
function hit(i, count, x = 0.5, takenX = 0.5, at = ctx.currentTime) {
  play(name() + '-place-' + i, at, x)
  if (count) play(bend() + '-bend-' + i, at + delay, takenX, plan(count))
}
let held = null
const pad = $('press')
function clearPress() {
  held = null
  pad.classList.remove('held')
  pad.textContent = 'Press & hold'
}
function stop() {
  clearPress()
  document.querySelectorAll('[data-play]').forEach((b) => b.classList.remove('playing'))
  clearTimeout(timer)
  task = ''
  for (const node of active) node.stop()
  active.clear()
  $('tour').textContent = $('tourMini').textContent = 'Play all'
  $('moves').textContent = '8 moves'
  $('pair').textContent = 'Replay pair'
}
function sample(i = 1) {
  start()
  const t = ctx.currentTime + 0.01
  hit(i, 0, 0.5, 0.5, t)
  hit(i, 2, 0.5, 0.5, t + 0.525)
}
function pair(fixed = true) {
  stop()
  sample(fixed ? 1 : next())
}
function swatch(l) {
  return (
    '<svg class="sam" viewBox="0 0 60 50" aria-hidden="true"><path fill="' +
    l.B.open +
    '" d="M0 0H60V50H0Z"/><path fill="' +
    l.W.open +
    '" d="M40 0l-9 28L13 50H60V0Z"/><circle fill="' +
    l.B.settled +
    '" cx="16" cy="15" r="15"/><circle fill="' +
    l.W.settled +
    '" cx="43" cy="34" r="15"/><path fill="none" stroke="' +
    l.front.color +
    '" stroke-width="2" d="M40 0l-9 28L13 50"/><circle fill="' +
    l.B.stone +
    '" stroke="' +
    l.B.rim +
    '" cx="16" cy="15" r="8"/><circle fill="' +
    l.W.stone +
    '" stroke="' +
    l.W.rim +
    '" cx="43" cy="34" r="8"/></svg>'
  )
}
// Use one time scale within each group, including pauses before the lift.
const samplesPerBar = Math.ceil(
  Math.max(
    ...sets.map(([v]) =>
      Math.max(pcm[v.name + '-place-1'].length, pcm[v.name + '-bend-1'].length + delaySamples),
    ),
  ) / 52,
)
function trace(k) {
  let d = ''
  const a = pcm[k + '-place-1'],
    b = pcm[k + '-bend-1']
  for (let i = 0; i < 52; i++) {
    let max = 0
    for (let j = i * samplesPerBar; j < (i + 1) * samplesPerBar; j++)
      max = Math.max(max, Math.abs((a[j] || 0) + (b[j - delaySamples] || 0)))
    const h = Math.max(0.6, 18 * Math.sqrt(max / 0.61))
    d += 'M' + (2 + 3 * i) + ' ' + (19 - h) + 'v' + h * 2
  }
  return (
    '<svg class="trace" viewBox="0 0 158 38" aria-hidden="true" preserveAspectRatio="none"><path d="' +
    d +
    '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>'
  )
}
function paint(fade = false) {
  const scene = boardScene(boardModel(boardOf(rules, pos, last)))
  const view = { px: $('board').clientWidth || 450, id: 'demo' }
  $('base').innerHTML = paintBoard(scene, look, view) + paintLastMove(scene, look, view)
  $('fade').classList.remove('gone')
  $('fade').innerHTML = fade ? paintRemoved(scene, look, view) : ''
  if (fade && scene.removed.length) {
    $('fade').getBoundingClientRect()
    $('fade').classList.add('gone')
  }
}
function show(index) {
  selected = index
  const [v, , title, text] = sets[selected]
  if (!isStamp && !$('lock').checked) look = v

  const dark = ['night', 'phosphor'].includes(look.name)
  const style = document.documentElement.style
  for (const [tag, value] of Object.entries({
    paper: look.page,
    ink: dark ? look.W.stone : look.aim.ink,
    onink: dark ? '#171a1f' : '#fffefb',
    mark: look.W.settled,
    light: look.W.open,
  }))
    style.setProperty('--' + tag, value)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  $('look').textContent = look.label
  $('story').innerHTML = '<strong>' + title + '</strong> ' + text
  $('mobile').value = selected
  Array.from($('list').children).forEach((a, i) => a.setAttribute('aria-pressed', i === selected))
  paint()
}
function choose(index) {
  if (task !== 'moves') stop()
  show(index)
  if (task !== 'moves') sample()
}
for (const [i, [v, sub]] of sets.entries()) {
  const b = document.createElement('button')
  b.className = 'palette'
  b.innerHTML =
    '<span class="index">0' +
    (i + 1) +
    '</span>' +
    (isStamp ? '' : swatch(v)) +
    '<span class="copy"><b>' +
    v.label +
    '</b><small>' +
    sub +
    '</small></span>' +
    trace(v.name) +
    '<span class="dot"></span>'
  b.onclick = () => choose(i)
  $('list').append(b)
  $('mobile').add(new Option(v.label, i))
  $('release').add(new Option(v.label, v.name))
}
const takes = [1, 2, 3, 4, 2, 1, 4, 3, 2, 1, 3, 4]
function next() {
  return takes[seq++ % takes.length]
}
function bars(n = 0) {
  $('bars').replaceChildren()
  for (let i = 0; i < 8; i++) {
    const a = document.createElement('span')
    a.className = i === n - 1 ? 'last' : i < n ? 'active' : ''
    $('bars').append(a)
  }
}
function reset() {
  stop()
  pos = cases.pair[0].before
  last = null
  seq = 0
  bars()
  $('boardinfo').textContent = 'Tap the gap below the black pair.'
  paint()
}
function move(ev, i) {
  pos = ev.step.after
  last = ev.step
  const count = ev.removed.length
  const where = count ? ev.removed.reduce((total, p) => total + p.x, 0) / count : 0.5
  if (!ev.pass) hit(i, count, ev.x, where)
  paint(true)
  $('boardinfo').textContent =
    (Number.isInteger(ev.number) ? 'Move ' + ev.number + ' · ' : '') +
    (ev.step.move.color === 'B' ? 'Black' : 'White') +
    ' placed' +
    (count ? ' · ' + count + ' removed' : '')
}
function moves() {
  if (task === 'moves') {
    stop()
    return
  }
  stop()
  start()
  task = 'moves'
  $('moves').textContent = 'Stop'
  let i = 0
  function go() {
    if (!task) return
    if (i === 8) {
      stop()
      return
    }
    move(cases.cut[i], takes[i])
    bars(++i)
    timer = setTimeout(go, 500)
  }
  go()
}
function tour() {
  if (task === 'tour') {
    stop()
    return
  }
  stop()
  task = 'tour'
  $('tour').textContent = $('tourMini').textContent = 'Stop'
  let n = 0
  function go() {
    if (n === sets.length) {
      stop()
      return
    }
    show(n++)
    sample()
    timer = setTimeout(go, 1440)
  }
  go()
}
$('lock').onchange = () => show(selected)
$('mobile').onchange = () => choose(+$('mobile').value)
$('level').oninput = () => {
  if (ctx) gain.gain.setTargetAtTime(+$('level').value / 100, ctx.currentTime, 0.01)
}

$('pair').onclick = () => pair(false)
$('tour').onclick = $('tourMini').onclick = tour
$('moves').onclick = moves
$('reset').onclick = reset
$('size').onchange = $('release').onchange = () => pair()
$('capture').onclick = () => {
  stop()
  start()
  bars()
  move(cases.pair[0], next())
}
$('blank').onclick = () => {
  stop()
  pos = emptyPosition(1 / 18, 0.09)
  last = null
  bars()
  paint()
  $('boardinfo').textContent = 'Tap to play. Black goes first.'
}
$('board').onclick = (e) => {
  stop()
  start()
  bars()
  const r = $('board').getBoundingClientRect()
  const pt = e.detail
    ? { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
    : { x: 0.5, y: 0.5 }
  const at = rules.snap(pos, pt)
  if (!at) {
    $('boardinfo').textContent = 'No space. Reset to play again.'
    return
  }
  const ev = eventFor(rules, pos, at, null)
  if (ev.pass) {
    $('boardinfo').textContent = 'That stone would count as a pass.'
    return
  }
  move(ev, next())
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop()
})
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.metaKey || e.ctrlKey || e.repeat || e.target.matches('select,input[type=range]'))
    return
  if (e.key === 'Escape') stop()
  if (/^[1-9]$/.test(e.key) && +e.key <= sets.length) choose(+e.key - 1)
})
reset()
show(selected)

for (const b of document.querySelectorAll('[data-play]')) {
  b.onclick = () => {
    stop()
    start()
    const id = 'source-' + b.dataset.play
    play(id, ctx.currentTime, 0.5)
    b.classList.add('playing')
    timer = setTimeout(() => b.classList.remove('playing'), (1000 * pcm[id].length) / sampleRate)
  }
}
function press() {
  if (held) return
  stop()
  start()
  const i = next()
  const up = bend() + '-bend-' + i
  const offset = Math.max(0, pcm[up].findIndex((v) => Math.abs(v) > 0.0009) / sampleRate - 0.004)
  held = { up, offset, t: ctx.currentTime }
  play(name() + '-place-' + i, held.t, 0.5)
  pad.classList.add('held')
  pad.textContent = 'Lift to release'
}
function lift() {
  if (!held) return
  const { up, offset, t } = held
  play(up, Math.max(t + 0.085, ctx.currentTime), 0.5, plan(2), offset)
  clearPress()
}
pad.onpointerdown = (e) => {
  if (e.button !== 0 || !e.isPrimary) return
  e.preventDefault()
  pad.setPointerCapture(e.pointerId)
  press()
}
pad.onpointerup =
  pad.onpointercancel =
  pad.onlostpointercapture =
    (e) => {
      if (e.isPrimary) lift()
    }
pad.onkeydown = (e) => {
  if ([' ', 'Enter'].includes(e.key)) {
    e.preventDefault()
    if (!e.repeat) press()
  }
}
pad.onkeyup = (e) => {
  if ([' ', 'Enter'].includes(e.key)) {
    e.preventDefault()
    lift()
  }
}
pad.oncontextmenu = (e) => e.preventDefault()
pad.onblur = lift
window.addEventListener('blur', () => {
  if (held) stop()
})
$('download').onclick = async () => {
  const files = []
  const id = name() + '-' + bend()
  const p = pcm[name() + '-place-1'],
    b = pcm[bend() + '-bend-1']
  files.push([name() + '-place.wav', wav(Int16Array.from(p, (x) => Math.round(x * 32768)))])
  const factor = plan(2)
  const offline = new OfflineAudioContext(
    1,
    Math.max(p.length, delaySamples + Math.ceil(b.length / factor)),
    sampleRate,
  )
  for (const [data, when, rate] of [
    [p, 0, 1],
    [b, delay, factor],
  ]) {
    const src = offline.createBufferSource()
    src.buffer = offline.createBuffer(1, data.length, sampleRate)
    src.buffer.copyToChannel(data, 0)
    src.playbackRate.value = rate
    src.connect(offline.destination)
    src.start(when)
  }
  const capture = (await offline.startRendering()).getChannelData(0)
  files.push([
    id + '-capture.wav',
    wav(Int16Array.from(capture, (v) => Math.round(Math.max(-1, Math.min(0.99996, v)) * 32768))),
  ])
  const link = document.createElement('a')
  link.download = 'Vo-' + id + '.zip'
  const url = URL.createObjectURL(pack(files))
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
