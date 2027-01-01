import type { VodKey } from '@/types/constants'
import type { YomiPageInfo } from '@/utils/api/yomi/getYomiMediaInfo'

import { defineContentScript } from '#imports'

import { MATCHES } from '@/constants/matches'
import { logger } from '@/utils/logger'
import { parseYomiWatchUrl } from '@/utils/api/yomi/getYomiMediaInfo'
import { checkVodEnable } from '@/utils/extension/checkVodEnable'
import { sendExtensionMessage } from '@/messaging/extension'
import { NCOPatcher } from '@/ncoverlay/patcher'

import { appendYomiCanvas, findMainVideo, getYomiPlayingInfo } from './utils'

import './style.css'

const vod: VodKey = 'yomi'

export default defineContentScript({
  matches: MATCHES[vod],
  runAt: 'document_end',
  main: () => void main(),
})

function parsePositiveInt(value?: string | null): number | null {
  if (!value) return null
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

function readPageInfo(): YomiPageInfo | null {
  const url = location.href
  const container = document.querySelector<HTMLElement>(
    '[data-anilist-id], [data-mal-id], [data-episode]'
  )
  const urlParsed = parseYomiWatchUrl(url)

  const anilistId =
    parsePositiveInt(container?.dataset.anilistId) ?? urlParsed.anilistId
  const malId = parsePositiveInt(container?.dataset.malId)
  const episode =
    parsePositiveInt(container?.dataset.episode) ?? urlParsed.episode

  const isWatchPage = location.pathname.startsWith('/watch/')
  if (!isWatchPage && !anilistId && !malId) {
    return null
  }

  const domTitle =
    document
      .querySelector<HTMLElement>('main a[href^="/anime/"]')
      ?.textContent?.trim() ||
    document.querySelector<HTMLElement>('main h3')?.textContent?.trim() ||
    null

  const episodeTitle =
    document.querySelector<HTMLElement>('main h1')?.textContent?.trim() || null

  return {
    url,
    anilistId,
    malId,
    episode,
    domTitle,
    episodeTitle,
  }
}

async function main() {
  if (!(await checkVodEnable(vod))) return

  logger.log('vod', vod)

  let lastSerializedInfo: string | null = null

  const syncPageInfo = async () => {
    const info = readPageInfo()
    const serialized = JSON.stringify(info)

    if (serialized !== lastSerializedInfo) {
      lastSerializedInfo = serialized
      await sendExtensionMessage('bg:setYomiPageInfo', info)
      logger.log('yomi.pageInfo', info)
    }
  }

  // 直接 <video> が描画される場合のフォールバック用パッチ
  const patcher = new NCOPatcher(vod, {
    getInfo: async (nco) => getYomiPlayingInfo(nco, readPageInfo()),
    appendCanvas: appendYomiCanvas,
  })

  const checkDom = async () => {
    await syncPageInfo()

    if (patcher.nco) {
      if (
        !patcher.nco.video.isConnected ||
        !patcher.nco.video.checkVisibility()
      ) {
        await patcher.dispose()
      }
    } else if (location.pathname.startsWith('/watch/')) {
      const video = findMainVideo()
      if (video) {
        await patcher.setVideo(video)
      }
    }
  }

  await checkDom()

  const obs_config: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-anilist-id', 'data-mal-id', 'data-episode', 'src'],
  }
  const obs = new MutationObserver(async () => {
    obs.disconnect()
    await checkDom()
    obs.observe(document.body, obs_config)
  })

  obs.observe(document.body, obs_config)
}
