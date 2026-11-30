// SPDX-License-Identifier: Apache-2.0
import {formatTimecode} from './speakerTimeline.js'
import {participantLabels} from './speakerAttribution.js'
export function recordingTranscript(entry){
 const segments=entry?.transcriptSegments
 if(!Array.isArray(segments)||!segments.length)return entry?.transcript||''
 const labels=participantLabels(entry.participants||[],entry.speakerIntervals||[])
 return segments.map(s=>'['+formatTimecode(s.start)+'] '+(s.speaker?(s.speaker.label||labels.get(s.speaker.participantId)||s.speaker.name)+(s.speaker.anonymous?' (Pyannote): ':s.speaker.diarized?' (CMS + Pyannote, приблизительно): ':s.speaker.inferred?' (CMS, по непрерывности): ':' (CMS, приблизительно): '):entry.callId?'Говорящий не определён: ':'')+s.text).join('\n\n')
}
