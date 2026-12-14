const { formatTimecode, parseFrameRate } = require('./timecode.cjs')

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

function gcd(first, second) {
  let a = first < 0n ? -first : first
  let b = second < 0n ? -second : second
  while (b > 0n) {
    const next = a % b
    a = b
    b = next
  }
  return a || 1n
}

function requiredInteger(value, label, minimum) {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < minimum) {
    throw new TypeError(`${label} must be a safe integer greater than or equal to ${minimum}.`)
  }
  return number
}

function readRate(project) {
  const inputNum = requiredInteger(project.fpsNum, 'project.fpsNum', 1)
  const inputDen = requiredInteger(project.fpsDen, 'project.fpsDen', 1)
  const inputFps = inputNum / inputDen
  if (inputFps < 1 || inputFps > 120) {
    throw new RangeError('The project frame rate must be between 1 and 120 fps.')
  }

  const parsed = parseFrameRate(`${inputNum}/${inputDen}`)
  const divisor = gcd(BigInt(parsed.num), BigInt(parsed.den))
  const num = Number(BigInt(parsed.num) / divisor)
  const den = Number(BigInt(parsed.den) / divisor)
  return { num, den, fps: num / den }
}

function frameSeconds(frame, rate) {
  const value = requiredInteger(frame, 'Frame time', 0)
  if (value === 0) return '0s'

  let numerator = BigInt(value) * BigInt(rate.den)
  let denominator = BigInt(rate.num)
  const divisor = gcd(numerator, denominator)
  numerator /= divisor
  denominator /= divisor
  return denominator === 1n
    ? `${numerator}s`
    : `${numerator}/${denominator}s`
}

function sourceName(project, sourceFileUrl) {
  const sourcePath = String(project.sourcePath ?? '')
  const pathParts = sourcePath.split(/[\\/]/)
  return pathParts[pathParts.length - 1] || String(project.name || sourceFileUrl)
}

function tagText(tags) {
  if (Array.isArray(tags)) {
    return tags
      .map((tag) => String(tag ?? ''))
      .filter((tag) => tag.trim() !== '')
      .join(', ')
  }
  return String(tags ?? '')
}

function clipMetadata(shot, representativeFrame) {
  return [
    { key: 'cineboard.shot.id', label: 'Shot ID', value: String(shot.id ?? '') },
    { key: 'cineboard.shot.size', label: 'Shot size', value: String(shot.shotSize ?? '') },
    { key: 'cineboard.camera.move', label: 'Camera move', value: String(shot.cameraMove ?? '') },
    { key: 'cineboard.dialogue', label: 'Dialogue', value: String(shot.dialogue ?? '') },
    { key: 'cineboard.tags', label: 'Tags', value: tagText(shot.tags) },
    { key: 'cineboard.notes', label: 'Notes', value: String(shot.notes ?? '') },
    {
      key: 'cineboard.representative.frame',
      label: 'Representative frame',
      value: String(representativeFrame),
    },
  ].filter((entry) => entry.value !== '')
}

function prepareTimeline(project, sourceFileUrl) {
  if (!project || typeof project !== 'object') {
    throw new TypeError('A CineBoard project object is required.')
  }
  if (!Array.isArray(project.shots) || project.shots.length === 0) {
    throw new Error('Cannot export NLE timeline: project.shots must be a non-empty array.')
  }
  if (typeof sourceFileUrl !== 'string' || sourceFileUrl.trim() === '') {
    throw new TypeError('sourceFileUrl must be a non-empty file URL string.')
  }

  const rate = readRate(project)
  let timelineStart = 0
  let lastSourceFrame = 0
  const clips = project.shots.map((shot, index) => {
    if (!shot || typeof shot !== 'object') {
      throw new TypeError(`project.shots[${index}] must be an object.`)
    }
    const sourceIn = requiredInteger(shot.startFrame, `project.shots[${index}].startFrame`, 0)
    const sourceOut = requiredInteger(shot.endFrame, `project.shots[${index}].endFrame`, 0)
    if (sourceOut <= sourceIn) {
      throw new RangeError(`project.shots[${index}].endFrame must be greater than startFrame.`)
    }

    const duration = sourceOut - sourceIn
    const timelineEnd = timelineStart + duration
    if (!Number.isSafeInteger(timelineEnd)) {
      throw new RangeError('The timeline duration exceeds the safe integer range.')
    }

    const candidate = Number(shot.representativeFrame)
    const representativeFrame =
      shot.representativeFrame !== null &&
      shot.representativeFrame !== undefined &&
      shot.representativeFrame !== '' &&
      Number.isSafeInteger(candidate) &&
      candidate >= sourceIn &&
      candidate < sourceOut
        ? candidate
        : sourceIn + Math.floor(duration / 2)
    const metadata = clipMetadata(shot, representativeFrame)
    const id = String(shot.id ?? '')
    const clip = {
      name: `Shot ${String(index + 1).padStart(2, '0')}${id ? ` - ${id}` : ''}`,
      sourceIn,
      sourceOut,
      duration,
      timelineStart,
      timelineEnd,
      representativeOffset: representativeFrame - sourceIn,
      metadata,
      comment: metadata.map((entry) => `${entry.label}: ${entry.value}`).join('\n'),
    }

    timelineStart = timelineEnd
    lastSourceFrame = Math.max(lastSourceFrame, sourceOut)
    return clip
  })

  const suppliedDuration = project.durationFrame ?? project.totalFrames
  const sourceDuration =
    suppliedDuration === undefined || suppliedDuration === null
      ? lastSourceFrame
      : requiredInteger(suppliedDuration, 'project.durationFrame/project.totalFrames', 1)
  if (sourceDuration < lastSourceFrame) {
    throw new RangeError('The project source duration must include every shot endFrame.')
  }

  return {
    name: String(project.name || 'CineBoard Timeline'),
    sourceName: sourceName(project, sourceFileUrl),
    sourceFileUrl,
    rate,
    sourceDuration,
    timelineDuration: timelineStart,
    clips,
  }
}

function fcp7Rate(rate) {
  const timebase = Math.max(1, Math.round(rate.num / rate.den))
  const isNtsc =
    BigInt(rate.num) * 1001n === BigInt(rate.den) * BigInt(timebase) * 1000n
  if (rate.den !== 1 && !isNtsc) {
    throw new RangeError(
      `FCP7 xmeml cannot exactly represent ${rate.num}/${rate.den} fps; use an integer or NTSC rate.`,
    )
  }
  return { timebase, ntsc: isNtsc }
}

function fcp7RateXml(rate, indent) {
  const settings = fcp7Rate(rate)
  return [
    `${indent}<rate>`,
    `${indent}  <timebase>${settings.timebase}</timebase>`,
    `${indent}  <ntsc>${settings.ntsc ? 'TRUE' : 'FALSE'}</ntsc>`,
    `${indent}</rate>`,
  ].join('\n')
}

function buildFcp7Xml(project, sourceFileUrl) {
  const timeline = prepareTimeline(project, sourceFileUrl)
  const rateSettings = fcp7Rate(timeline.rate)
  const clipItems = timeline.clips
    .map((clip, index) => {
      const file =
        index === 0
          ? [
              '            <file id="file-1">',
              `              <name>${escapeXml(timeline.sourceName)}</name>`,
              `              <pathurl>${escapeXml(timeline.sourceFileUrl)}</pathurl>`,
              fcp7RateXml(timeline.rate, '              '),
              `              <duration>${timeline.sourceDuration}</duration>`,
              '              <media>',
              '                <video>',
              `                  <duration>${timeline.sourceDuration}</duration>`,
              '                </video>',
              '              </media>',
              '            </file>',
            ].join('\n')
          : '            <file id="file-1"/>'

      return [
        `          <clipitem id="clipitem-${index + 1}">`,
        `            <name>${escapeXml(clip.name)}</name>`,
        '            <enabled>TRUE</enabled>',
        `            <duration>${clip.duration}</duration>`,
        fcp7RateXml(timeline.rate, '            '),
        `            <start>${clip.timelineStart}</start>`,
        `            <end>${clip.timelineEnd}</end>`,
        `            <in>${clip.sourceIn}</in>`,
        `            <out>${clip.sourceOut}</out>`,
        file,
        '            <compositemode>normal</compositemode>',
        '            <marker>',
        `              <name>${escapeXml(clip.name)}</name>`,
        `              <comment>${escapeXml(clip.comment)}</comment>`,
        `              <in>${clip.representativeOffset}</in>`,
        '              <out>-1</out>',
        '            </marker>',
        '          </clipitem>',
      ].join('\n')
    })
    .join('\n')

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE xmeml>',
    '<xmeml version="4">',
    '  <sequence id="sequence-1">',
    `    <name>${escapeXml(timeline.name)}</name>`,
    `    <duration>${timeline.timelineDuration}</duration>`,
    fcp7RateXml(timeline.rate, '    '),
    '    <timecode>',
    `      <string>${formatTimecode(0, timeline.rate)}</string>`,
    '      <frame>0</frame>',
    '      <displayformat>NDF</displayformat>',
    fcp7RateXml(timeline.rate, '      '),
    '    </timecode>',
    '    <media>',
    '      <video>',
    '        <format>',
    '          <samplecharacteristics>',
    fcp7RateXml(timeline.rate, '            '),
    '            <pixelaspectratio>square</pixelaspectratio>',
    '            <fielddominance>none</fielddominance>',
    '          </samplecharacteristics>',
    '        </format>',
    '        <track>',
    clipItems,
    '        </track>',
    '      </video>',
    '    </media>',
    `    <!-- ${rateSettings.timebase}${rateSettings.ntsc ? ' NTSC' : ''} fps timeline -->`,
    '  </sequence>',
    '</xmeml>',
    '',
  ].join('\n')
}

function buildFcpXml(project, sourceFileUrl) {
  const timeline = prepareTimeline(project, sourceFileUrl)
  const frameDuration = frameSeconds(1, timeline.rate)
  const assetClips = timeline.clips
    .map((clip) => {
      const metadata = clip.metadata
        .map(
          (entry) =>
            `              <md key="${escapeXml(entry.key)}">${escapeXml(entry.value)}</md>`,
        )
        .join('\n')
      return [
        `          <asset-clip ref="r1" name="${escapeXml(clip.name)}" format="r0" start="${frameSeconds(clip.sourceIn, timeline.rate)}" offset="${frameSeconds(clip.timelineStart, timeline.rate)}" duration="${frameSeconds(clip.duration, timeline.rate)}" tcFormat="NDF">`,
        `            <note>${escapeXml(clip.comment)}</note>`,
        `            <marker start="${frameSeconds(clip.representativeOffset, timeline.rate)}" duration="${frameDuration}" value="${escapeXml(clip.name)}"/>`,
        '            <metadata>',
        metadata,
        '            </metadata>',
        '          </asset-clip>',
      ].join('\n')
    })
    .join('\n')

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.8">',
    '  <resources>',
    `    <format id="r0" name="FFVideoFormatRateUndefined" frameDuration="${frameDuration}"/>`,
    `    <asset id="r1" name="${escapeXml(timeline.sourceName)}" start="0s" duration="${frameSeconds(timeline.sourceDuration, timeline.rate)}" hasVideo="1" format="r0">`,
    `      <media-rep kind="original-media" src="${escapeXml(timeline.sourceFileUrl)}"/>`,
    '    </asset>',
    '  </resources>',
    '  <library>',
    `    <event name="${escapeXml(timeline.name)}">`,
    `      <project name="${escapeXml(timeline.name)}">`,
    `        <sequence format="r0" duration="${frameSeconds(timeline.timelineDuration, timeline.rate)}" tcStart="0s" tcFormat="NDF">`,
    '          <spine>',
    assetClips,
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
    '',
  ].join('\n')
}

module.exports = {
  buildFcp7Xml,
  buildFcpXml,
}
