import { idleState } from './gateway.js'
import { summary } from './session.js'

export function completeTrace(recorder) {
  if (recorder.partial || recorder.scaleLost || recorder.gap || recorder.points.some(point=>point.gap) ||
      ['error','disconnected','tareUnconfirmed','noScale'].includes(recorder.reason)) return false
  const stats = summary(recorder.points)
  return stats.first != null && stats.netWeight >= .5
}

export class Completion {
  constructor() {
    this.reset()
  }

  reset() {
    this.ready = false
    this.points = null
    this.finished = false
    this.idle = false
  }

  observe(kind, frame, recorder) {
    if (['gap','machineChanged','shotGap'].includes(kind) || (kind === 'scale' && !frame)) {
      this.reset()
      return false
    }
    if (kind === 'machine') {
      const state = frame.state.state
      if (idleState(state)) {
        this.ready = true
        this.idle = true
      } else if (state === 'espresso' || state === 'skipStep') {
        if (this.ready) {
          this.reset()
          if (recorder.plan?.profile.beverage_type === 'espresso' && !recorder.partial) this.points = recorder.points
        }
      } else this.reset()
    } else if (kind === 'shot') {
      if (!this.points || !frame.shotId || frame.shotId !== recorder.shotId) return false
      if (['abort','terminal'].includes(frame.decision?.kind) || frame.machineState === 'error' || frame.scaleLost) {
        this.reset()
        return false
      }
      if (frame.state === 'finished' && (!frame.event || frame.event === 'state')) this.finished = true
    } else return false
    if (!this.points || !this.finished || !this.idle) return false
    const valid = this.points === recorder.points && completeTrace(recorder)
    this.points = null
    return valid
  }
}

const tones = {
  ding: {duration:.72, notes:[{hz:1680, overtone:3970, decay:7}]},
  soft: {duration:1.1, notes:[{hz:659, overtone:1318, decay:4, attack:.024, gain:.15}]},
  wood: {duration:.32, notes:[{hz:515, overtone:1450, decay:20, gain:.26}]},
  double: {duration:.82, notes:[{hz:1175, decay:12}, {hz:1175, decay:9, start:.2}]},
  rise: {duration:1.1, notes:[{hz:523, decay:9}, {hz:659, decay:8, start:.15}, {hz:784, decay:6, start:.3}]}
}

export const chimeTones = Object.keys(tones)

function renderTone(audio,tone) {
  const buffer = audio.createBuffer(1,Math.ceil(audio.sampleRate*tone.duration),audio.sampleRate)
  const data = buffer.getChannelData(0)
  for (const {hz, overtone=hz*2, start=0, attack=.002, gain=.18, decay} of tone.notes) {
    const offset = Math.round(start*audio.sampleRate)
    for (let i=offset; i<data.length; i++) {
      const seconds = (i-offset)/audio.sampleRate
      const strike = Math.min(1,seconds/attack) * Math.min(1,(data.length-i)/300)
      const ring = Math.sin(2*Math.PI*hz*seconds) * Math.exp(-decay*seconds)
      const click = Math.sin(2*Math.PI*overtone*seconds) * Math.exp(-22*seconds)
      data[i] += strike * (gain*ring + .065*click)
    }
  }
  return buffer
}

export class Bell {
  prepare(enabled) {
    if (!enabled || this.context?.state === 'running') return
    if (!this.preparing) this.preparing = this.unlock().finally(() => { this.preparing = null })
    return this.preparing
  }

  async unlock() {
    let timeout
    try {
      if (!this.context || this.context.state === 'closed') {
        const Audio = globalThis.AudioContext || globalThis.webkitAudioContext
        if (!Audio) return false
        this.context = new Audio()
        this.buffer = null
      }
      if (this.context.state !== 'running') {
        const limit = new Promise(resolve => { timeout = setTimeout(resolve,700) })
        await Promise.race([this.context.resume(),limit])
      }
      return this.context.state === 'running'
    } catch { return false }
    finally { clearTimeout(timeout) }
  }

  play(choice='ding') {
    const audio = this.context
    if (audio?.state !== 'running') return false
    try {
      const tone = chimeTones.includes(choice) ? tones[choice] : tones.ding
      if (!this.buffer || this.tone!==tone) {
        this.buffer = renderTone(audio,tone)
        this.tone = tone
      }
      this.source?.stop()
      const source = audio.createBufferSource()
      source.buffer = this.buffer
      source.connect(audio.destination)
      source.onended = () => {
        source.disconnect()
        if (this.source===source) this.source = null
      }
      source.start()
      this.source = source
      return true
    } catch { return false }
  }
}
