import os from 'node:os'
import {readFileSync} from 'node:fs'

const history = []
let previous
let timer
let completed = 0
let failed = 0

export function countTask(succeeded) {
  if (succeeded) completed++
  else failed++
}

function sample() {
  let total = 0, idle = 0
  for (const {times} of os.cpus()) {
    total += Object.values(times).reduce((a,b) => a+b,0)
    idle += times.idle
  }
  let memory = null
  try {
    const info = readFileSync('/proc/meminfo','utf8')
    const capacity = Number(/^MemTotal:\s+(\d+)/m.exec(info)?.[1])
    const available = Number(/^MemAvailable:\s+(\d+)/m.exec(info)?.[1])
    if (capacity > 0 && available >= 0) memory = 100*(1-available/capacity)
  } catch { /* The Linux memory counters may be unavailable. */ }
  const elapsed = previous && total-previous.total
  const cpu = elapsed > 0 ? Math.max(0,Math.min(100,100*(1-(idle-previous.idle)/elapsed))) : null
  history.push({time:Date.now(),cpu,memory,completed,failed})
  if (history.length > 121) history.shift()
  previous = {total,idle}
  completed = 0
  failed = 0
}

export function startPerformance() {
  if (timer) return
  sample()
  timer = setInterval(sample,30000)
  timer.unref()
}

export const performanceSamples = () => history.slice()
