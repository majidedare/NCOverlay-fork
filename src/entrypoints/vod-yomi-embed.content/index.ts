import type { VodKey } from '@/types/constants'

import { defineContentScript } from '#imports'

import { logger } from '@/utils/logger'
import { isYomiUrl } from '@/utils/api/yomi/getYomiMediaInfo'
import { checkVodEnable } from '@/utils/extension/checkVodEnable'
import { sendExtensionMessage } from '@/messaging/extension'
import { NCOPatcher } from '@/ncoverlay/patcher'

import {
  appendYomiCanvas,
  autoSearchYomi,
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
  if (!isYomiUrl(tab?.url) && !isYomiUrl(document.referrer)) return

  logger.log('vod', `${vod}:embed`, location.origin)

  const patcher = new NCOPatcher(vod, {
    getInfo: async (nco) => getYomiPlayingInfo(nco),
    appendCanvas: appendYomiCanvas,
    autoSearch: autoSearchYomi,
  })

  let isChecking = false
  let pendingCheck = false

  const checkVideo = async () => {
    if (isChecking) {
      pendingCheck = true
      return
    }

    isChecking = true

    try {
      if (patcher.nco) {
        if (!patcher.nco.video.isConnected) {
          await patcher.dispose()
        }
      }

      if (!patcher.nco) {
        const video = findMainVideo()
        if (video) {
          await patcher.setVideo(video)
        }
      }
    } finally {
      isChecking = false

      if (pendingCheck) {
        pendingCheck = false
        void checkVideo()
      }
    }
  }

  await checkVideo()

  document.addEventListener('loadedmetadata', () => void checkVideo(), true)
  document.addEventListener('loadeddata', () => void checkVideo(), true)
  document.addEventListener('play', () => void checkVideo(), true)

  if (!document.body) return

  const obs_config: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src'],
  }
  const obs = new MutationObserver(() => {
    void checkVideo()
  })

  obs.observe(document.body, obs_config)
}
