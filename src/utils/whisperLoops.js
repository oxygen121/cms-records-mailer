// SPDX-License-Identifier: Apache-2.0
// Look for five consecutive copies of a multiword pattern across ASR segment boundaries.
export function repeatedRanges(segments) {
  const tokens = []
  const ranges = []
  function scan() {
    for (let i = 0; i + 15 <= tokens.length; i++) {
      const limit = Math.min(32, Math.floor((tokens.length - i) / 5))
      for (let width = 3; width <= limit; width++) {
        if (tokens[i].word !== tokens[i + width].word) continue
        let end = i + width
        while (end < tokens.length && tokens[end].word === tokens[end - width].word) end++
        if (end - i < 5 * width) continue
        const first = tokens[i].index
        const last = tokens[end - 1].index
        const previous = ranges.at(-1)
        if (previous && first <= previous.last) previous.last = Math.max(last, previous.last)
        else ranges.push({first, last})
        i = end - 1
        break
      }
    }
    tokens.length = 0
  }
  for (const [index, segment] of segments.entries()) {
    if (!Number.isFinite(segment.start) || !Number.isFinite(segment.end) || segment.end <= segment.start) {
      scan()
      continue
    }
    if (index && segment.start - segments[index - 1].end > 12) scan()
    for (const word of segment.text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) {
      tokens.push({word, index})
    }
  }
  scan()
  return ranges
}

// Prefer original segment boundaries near 25 s. Split a single long segment if necessary.
function nextBoundary(segments, start, end) {
  if (end - start <= 30) return end
  const candidates = segments.map(s => s.end).filter(t => t >= start + 20 && t <= start + 30)
  return candidates.reduce((best, t) => Math.abs(t - start - 25) < Math.abs(best - start - 25) ? t : best,
    candidates[0] ?? start + 25)
}

export async function repairWhisperLoops(segments, recognizeWindow) {
  const ranges = repeatedRanges(segments)
  if (!ranges.length) return segments
  const output = []
  let cursor = 0
  for (const {first, last} of ranges) {
    output.push(...segments.slice(cursor, first))
    const original = segments.slice(first, last + 1)
    const recovered = []
    const end = original.at(-1).end
    let complete = true
    for (let start = original[0].start; start < end;) {
      const stop = nextBoundary(original, start, end)
      const parts = await recognizeWindow(start, stop)
      if (!parts.length || parts.some(p => !Number.isFinite(p.end) || p.start < start - 0.02 || p.end > stop + 0.15)) {
        complete = false
        break
      }
      recovered.push(...parts)
      start = stop
    }
    output.push(...(complete && recovered.length && !repeatedRanges(recovered).length ? recovered : original))
    cursor = last + 1
  }
  return output.concat(segments.slice(cursor))
}
