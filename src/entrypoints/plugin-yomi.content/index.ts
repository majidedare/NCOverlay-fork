import type { PluginKey, VodKey } from '@/types/constants'

import { defineContentScript } from '#imports'

import { MATCHES } from '@/constants/matches'
import { logger } from '@/utils/logger'
import { checkVodEnable } from '@/utils/extension/checkVodEnable'
import { settings } from '@/utils/settings/extension'

import { replaceJapaneseTitle } from './replaceJapaneseTitle'

const vod: VodKey = 'yomi'
const PLUGIN_KEY: PluginKey = 'yomi:replaceJapaneseTitle'

export default defineContentScript({
  matches: MATCHES[vod],
  runAt: 'document_end',
  main: () => void main(),
})

async function main() {
  if (!(await checkVodEnable(vod))) return

  logger.log('plugin', vod)

  let disableReplaceJapaneseTitle: (() => void) | null = null

  settings.watch('plugins', (keys) => {
    const isEnabled = keys.includes(PLUGIN_KEY)

    if (isEnabled && !disableReplaceJapaneseTitle) {
      logger.log('plugin (enable)', 'replaceJapaneseTitle')
      disableReplaceJapaneseTitle = replaceJapaneseTitle()
    } else if (!isEnabled && disableReplaceJapaneseTitle) {
      logger.log('plugin (disable)', 'replaceJapaneseTitle')
      disableReplaceJapaneseTitle()
      disableReplaceJapaneseTitle = null
    }
  })
}
