import type { NCOverlay } from '@/ncoverlay'
import type { NCOPatcherInit, PlayingInfo } from '@/ncoverlay/patcher'
import type { YomiPageInfo } from '@/utils/api/yomi/getYomiMediaInfo'

import { logger } from '@/utils/logger'
import { sendExtensionMessage } from '@/messaging/extension'

async function waitForVideoDuration(
  video: HTMLVideoElement,
  timeoutMs = 3000
): Promise<number> {
  if (Number.isFinite(video.duration) && video.duration > 0) {
    return video.duration
  }

  return new Promise((resolve) => {
    let settled = false

    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.removeEventListener('durationchange', onUpdate)
      video.removeEventListener('loadedmetadata', onUpdate)
      video.removeEventListener('loadeddata', onUpdate)
      video.removeEventListener('canplay', onUpdate)
      resolve(
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : 0
      )
    }

    const onUpdate = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        finish()
      }
    }

    const timer = setTimeout(finish, timeoutMs)
    video.addEventListener('durationchange', onUpdate)
    video.addEventListener('loadedmetadata', onUpdate)
    video.addEventListener('loadeddata', onUpdate)
    video.addEventListener('canplay', onUpdate)
  })
}

export async function getYomiPlayingInfo(
  nco: NCOverlay,
  pageInfo?: YomiPageInfo | null
): Promise<PlayingInfo | null> {
  const [media, videoDuration] = await Promise.all([
    sendExtensionMessage('bg:getYomiMediaInfo', pageInfo),
    waitForVideoDuration(nco.video, 3000),
  ])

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
  // duration が 0 だと NCOPatcher が自動検索をスキップするためフォールバック値を保証する
  const duration = videoDuration || media.durationSec || 1440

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

export const autoSearchYomi: NonNullable<NCOPatcherInit['autoSearch']> = async (
  nco,
  args
) => {
  await nco.searcher.autoSearch(args)

  // 海外配信ソースの尺ズレ (±15秒超) や概算 duration でヒットしなかった場合は
  // duration フィルタを外してタイトル・話数一致でフォールバック自動検索する
  const slotDetails = await nco.state.get('slotDetails')
  if (!slotDetails?.length && args.duration) {
    logger.log('yomi.autoSearch fallback without duration filter')
    await nco.searcher.autoSearch({
      ...args,
      duration: 0,
    })
  }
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

function collectVideosRecursive(
  root: Document | ShadowRoot,
  result: HTMLVideoElement[] = []
): HTMLVideoElement[] {
  for (const video of root.querySelectorAll<HTMLVideoElement>('video')) {
    result.push(video)
  }

  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    if (el.shadowRoot) {
      collectVideosRecursive(el.shadowRoot, result)
    }
  }

  return result
}

export function findMainVideo(): HTMLVideoElement | null {
  const videos = collectVideosRecursive(document)

  let bestVideo: HTMLVideoElement | null = null
  let bestScore = -1

  for (const video of videos) {
    if (!video.isConnected) continue

    const hasSource = Boolean(
      video.src ||
        video.currentSrc ||
        video.readyState > 0 ||
        video.querySelector('source[src]')
    )
    if (!hasSource) continue

    const rect = video.getBoundingClientRect()
    const area = rect.width * rect.height
    const isVisible = video.checkVisibility()

    // 広告等の極小隠し video を避けつつ、可視かつ大面積の video を優先
    if (!isVisible && area === 0 && video.readyState === 0) continue

    const score = (isVisible ? 1_000_000_000 : 0) + area
    if (score > bestScore) {
      bestScore = score
      bestVideo = video
    }
  }

  return bestVideo
}
