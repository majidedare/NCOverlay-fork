import type { NCOverlay } from '@/ncoverlay'
import type { PlayingInfo } from '@/ncoverlay/patcher'
import type { YomiPageInfo } from '@/utils/api/yomi/getYomiMediaInfo'

import { logger } from '@/utils/logger'
import { sendExtensionMessage } from '@/messaging/extension'

export async function getYomiPlayingInfo(
  nco: NCOverlay,
  pageInfo?: YomiPageInfo | null
): Promise<PlayingInfo | null> {
  const media = await sendExtensionMessage('bg:getYomiMediaInfo', pageInfo)

  logger.log('yomi.media', media)

  if (!media?.workTitle) {
    return null
  }

  const isMovie =
    media.format === 'MOVIE' && (!media.episode || media.episode <= 1)
  const episodeText =
    !isMovie && media.episode && media.episode > 0
      ? `第${media.episode}話`
      : null

  const input = [media.workTitle, episodeText].filter(Boolean).join(' ').trim()
  const videoDuration = nco.video.duration
  const duration =
    Number.isFinite(videoDuration) && videoDuration > 0
      ? videoDuration
      : (media.durationSec ?? 0)

  logger.log('workTitle', media.workTitle)
  logger.log('episodeText', episodeText)
  logger.log('duration', duration)

  return input
    ? {
        input,
        duration,
      }
    : null
}

export function appendYomiCanvas(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
) {
  const parent = video.parentElement
  if (parent && getComputedStyle(parent).position === 'static') {
    parent.style.position = 'relative'
  }

  video.insertAdjacentElement('afterend', canvas)
}

export function findMainVideo(): HTMLVideoElement | null {
  const videos = Array.from(
    document.querySelectorAll<HTMLVideoElement>('video')
  )

  let bestVideo: HTMLVideoElement | null = null
  let bestArea = 0

  for (const video of videos) {
    if (!video.checkVisibility()) continue

    const hasSource = Boolean(
      video.src ||
        video.currentSrc ||
        video.readyState > 0 ||
        video.querySelector('source[src]')
    )
    if (!hasSource) continue

    const rect = video.getBoundingClientRect()
    if (rect.width < 160 || rect.height < 90) continue

    const area = rect.width * rect.height
    if (area > bestArea) {
      bestArea = area
      bestVideo = video
    }
  }

  return bestVideo
}
