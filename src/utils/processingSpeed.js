export function storedDurationMs(value) {
  if (typeof value !== 'string') return null
  const clock = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(value.trim())
  const label = /^(?:(\d+)h\s+)?(?:(\d+)m\s+)?(\d+)s$/.exec(value.trim())
  const parts = clock || label
  if (!parts) return null
  const ms = ((+parts[1] || 0)*3600 + (+parts[2] || 0)*60 + +parts[3])*1000
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null
}

export const validTime = value => Number.isFinite(value) && value > 0

export function speedGroups(rows) {
  const groups = []
  for (const [kind,title] of Object.entries({
    full:'Обработка с распознаванием',resume:'По готовой расшифровке',diarization:'Диаризация по запросу'
  })) {
    const items = []
    let total = 0, measured = 0, audio = 0, count = 0
    for (const row of rows) {
      const time = row.aiTiming.totalMs
      if (row.aiTiming.kind !== kind || !validTime(time)) continue
      const exact = validTime(row.mediaDurationMs)
      const duration = exact ? row.mediaDurationMs : storedDurationMs(row.duration)
      total += time
      if (duration) {
        measured += time
        audio += duration
        count++
      }
      items.push({name:row.name || row.fileName || 'Запись',finished:row.aiTiming.finished,
        time,duration,estimated:!!duration && !exact,speed:duration ? duration/time : null})
    }
    if (!items.length) continue
    groups.push({title,items,count,average:total/items.length,speed:audio ? audio/measured : null,
      scale:Math.max(2,...items.map(item=>Math.ceil(item.speed || 0)))})
  }
  return groups
}
