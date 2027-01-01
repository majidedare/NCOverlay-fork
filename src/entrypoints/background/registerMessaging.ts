import type { YomiPageInfo } from '@/utils/api/yomi/getYomiMediaInfo'
import type { Browser } from '@/utils/webext'

import { webext } from '@/utils/webext'
import {
  resolveYomiMediaInfo,
  resolveYomiNativeTitles,
} from '@/utils/api/yomi/getYomiMediaInfo'
import { captureTab } from '@/utils/extension/captureTab'
import { setBadge } from '@/utils/extension/setBadge'
import { onExtensionMessage } from '@/messaging/extension'

const yomiPageInfoByTab = new Map<number, YomiPageInfo>()

export default function () {
  webext.tabs.onRemoved.addListener((tabId) => {
    yomiPageInfoByTab.delete(tabId)
  })

  onExtensionMessage('bg:getCurrentTab', ({ sender }) => {
    return sender.tab as Browser.tabs.Tab
  })

  onExtensionMessage('bg:setBadge', ({ sender, data }) => {
    return setBadge({
      tabId: sender.tab?.id,
      ...data,
    })
  })

  onExtensionMessage('bg:captureTab', ({ sender, data }) => {
    return captureTab({
      windowId: sender.tab?.windowId,
      ...data,
    })
  })

  onExtensionMessage('bg:openPopout', async ({ sender, data }) => {
    await webext[data.type].openPopout({
      tabId: sender.tab?.id,
      ...data.createData,
    })
  })

  onExtensionMessage('bg:setYomiPageInfo', ({ sender, data }) => {
    const tabId = sender.tab?.id
    if (tabId == null) return

    if (data) {
      yomiPageInfoByTab.set(tabId, data)
    } else {
      yomiPageInfoByTab.delete(tabId)
    }
  })

  onExtensionMessage('bg:getYomiMediaInfo', async ({ sender, data }) => {
    const tabId = sender.tab?.id
    const storedInfo = tabId != null ? yomiPageInfoByTab.get(tabId) : null
    const mergedInfo: YomiPageInfo | null =
      data || storedInfo
        ? {
            ...storedInfo,
            ...data,
          }
        : null

    return resolveYomiMediaInfo(mergedInfo, sender.tab?.url)
  })

  onExtensionMessage('bg:getYomiNativeTitles', async ({ data }) => {
    return resolveYomiNativeTitles(data)
  })
}
