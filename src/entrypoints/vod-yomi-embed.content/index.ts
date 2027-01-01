import type { VodKey } from '@/types/constants'

import { defineContentScript } from '#imports'

import { logger } from '@/utils/logger'
import { isYomiUrl } from '@/utils/api/yomi/getYomiMediaInfo'
import { checkVodEnable } from '@/utils/extension/checkVodEnable'
import { sendExtensionMessage } from '@/messaging/extension'
import { NCOPatcher } from '@/ncoverlay/patcher'

import {
  appendYomiCanvas,
  findMainVideo,
  getYomiPlayingInfo,
} from '../vod-yomi.content/utils'

import '../vod-yomi.content/style.css'

const vod: VodKey = 'yomi'

export default defineContentScript({
  matches: ['https://*/*', 'http://*/*'],
  allFrames: true,
  runAt: 'document_end',
  main: () => void main(),
})

async function main() {
  // 埋め込みプレイヤーの iframe 内のみで動作させる
  if (window.self === window.top) return

  if (!(await checkVodEnable(vod))) return

  const tab = await sendExtensionMessage('bg:getCurrentTab', null)
  if (!isYomiUrl(tab?.url)) return

  logger.log('vod', `${vod}:embed`, location.origin)

  const patcher = new NCOPatcher(vod, {
    getInfo: async (nco) => getYomiPlayingInfo(nco),
    appendCanvas: appendYomiCanvas,
  })

  const checkVideo = async () => {
    if (patcher.nco) {
      if (
        !patcher.nco.video.isConnected ||
        !patcher.nco.video.checkVisibility()
      ) {
        await patcher.dispose()
      }
    } else {
      const video = findMainVideo()
      if (video) {
        await patcher.setVideo(video)
      }
    }
  }

  await checkVideo()

  document.addEventListener('loadedmetadata', () => void checkVideo(), true)
  document.addEventListener('play', () => void checkVideo(), true)

  if (!document.body) return

  const obs_config: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src'],
  }
  const obs = new MutationObserver(async () => {
    obs.disconnect()
    await checkVideo()
    obs.observe(document.body, obs_config)
  })

  obs.observe(document.body, obs_config)
}
