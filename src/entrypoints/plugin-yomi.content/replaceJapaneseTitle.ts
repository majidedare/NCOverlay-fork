import { logger } from '@/utils/logger'
import { parseYomiAnimeIdFromPath } from '@/utils/api/yomi/getYomiMediaInfo'
import { sendExtensionMessage } from '@/messaging/extension'

const IGNORE_TEXT_REGEXP =
  /^(?:ep\.?\s*\d+|episode\s*\d+|#?\d+(?:\s*\/\s*\d+)?|sub|dub|raw|tv|ova|ona|movie|special|watch(?:\s+now)?|home|anime|details?|more|all|next|prev(?:ious)?)$/i

const titleCache = new Map<number, string | null>()

function isEligibleTitleText(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length < 2) return false
  if (IGNORE_TEXT_REGEXP.test(trimmed)) return false
  return true
}

function getLinkPathname(anchor: HTMLAnchorElement): string | null {
  const href = anchor.getAttribute('href')
  if (!href) return null

  try {
    const url = new URL(href, location.origin)
    if (url.origin !== location.origin) return null
    return url.pathname
  } catch {
    return null
  }
}

function findCardTitleElement(anchor: HTMLAnchorElement): HTMLElement | null {
  // テキストのみのリンク（パンくず等）
  if (anchor.children.length === 0) {
    return isEligibleTitleText(anchor.textContent ?? '') ? anchor : null
  }

  // 画像の alt と一致するテキスト要素を最優先で探す（誤爆防止）
  const imgAlt = anchor.querySelector('img[alt]')?.getAttribute('alt')?.trim()
  if (imgAlt && isEligibleTitleText(imgAlt)) {
    const descendants = anchor.querySelectorAll<HTMLElement>(
      'h1, h2, h3, h4, p, span, div'
    )
    for (const el of descendants) {
      if (el.children.length > 0) continue
      if (el.textContent?.trim() === imgAlt) {
        return el
      }
    }
  }

  // 見出し要素（h2〜h4）からタイトルらしい葉要素を探す
  const headings = anchor.querySelectorAll<HTMLElement>('h2, h3, h4')
  for (const heading of headings) {
    if (
      heading.children.length === 0 &&
      isEligibleTitleText(heading.textContent ?? '')
    ) {
      return heading
    }
  }

  return null
}

function collectTitleTargets(): Map<HTMLElement, number> {
  const targets = new Map<HTMLElement, number>()

  // 1. 現在の視聴ページ / 詳細ページのメインタイトル要素
  const container = document.querySelector<HTMLElement>('[data-anilist-id]')
  const currentIdFromData = container?.dataset.anilistId
    ? Number(container.dataset.anilistId)
    : null
  const currentId =
    currentIdFromData &&
    Number.isFinite(currentIdFromData) &&
    currentIdFromData > 0
      ? currentIdFromData
      : parseYomiAnimeIdFromPath(location.pathname)

  if (currentId) {
    if (location.pathname.startsWith('/watch/')) {
      const breadcrumbLink = document.querySelector<HTMLElement>(
        'main a[href^="/anime/"]'
      )
      if (breadcrumbLink && breadcrumbLink.children.length === 0) {
        targets.set(breadcrumbLink, currentId)
      }

      const sidebarHeading = document.querySelector<HTMLElement>('main h3')
      if (sidebarHeading && sidebarHeading.children.length === 0) {
        targets.set(sidebarHeading, currentId)
      }
    } else if (location.pathname.startsWith('/anime/')) {
      const mainHeading = document.querySelector<HTMLElement>('main h1')
      if (mainHeading && mainHeading.children.length === 0) {
        targets.set(mainHeading, currentId)
      }
    }
  }

  // 2. ページ内のアニメカード・リンク
  const anchors = document.querySelectorAll<HTMLAnchorElement>(
    'a[href^="/anime/"], a[href^="/watch/"]'
  )
  for (const anchor of anchors) {
    const pathname = getLinkPathname(anchor)
    const anilistId = parseYomiAnimeIdFromPath(pathname)
    if (!anilistId) continue

    const targetEl = findCardTitleElement(anchor)
    if (targetEl && !targets.has(targetEl)) {
      targets.set(targetEl, anilistId)
    }
  }

  return targets
}

/**
 * Yomi上のアニメタイトルをAniListから取得した日本語タイトルに置き換える
 */
export function replaceJapaneseTitle() {
  let disposed = false
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let lastReplacedDocTitle: string | null = null
  let originalDocTitle: string | null = null

  const originalTexts = new Map<HTMLElement, string>()

  const updateDocumentTitle = (nativeTitle: string) => {
    const current = document.title
    if (!current || current.includes(nativeTitle)) return

    // 例: "Attack on Titan — Episode 1 | Yomi" / "Attack on Titan | Yomi"
    const sepMatch = current.match(/^(.+?)(\s+[—–-]\s+|\s+\|\s+)(.+)$/)
    if (!sepMatch) return

    const updated = `${nativeTitle}${sepMatch[2]}${sepMatch[3]}`
    if (updated === current) return

    if (originalDocTitle === null || current !== lastReplacedDocTitle) {
      originalDocTitle = current
    }
    lastReplacedDocTitle = updated
    document.title = updated
  }

  const applyReplacements = async () => {
    if (disposed) return

    const targets = collectTitleTargets()
    const currentId = parseYomiAnimeIdFromPath(location.pathname)

    const neededIds = new Set<number>()
    for (const id of targets.values()) {
      if (!titleCache.has(id)) {
        neededIds.add(id)
      }
    }
    if (currentId && !titleCache.has(currentId)) {
      neededIds.add(currentId)
    }

    if (neededIds.size > 0) {
      const ids = Array.from(neededIds)
      const fetched =
        (await sendExtensionMessage('bg:getYomiNativeTitles', ids)) ?? {}

      if (disposed) return

      for (const id of ids) {
        titleCache.set(id, fetched[id] ?? null)
      }
    }

    if (disposed) return

    for (const [el, id] of targets) {
      if (!el.isConnected) continue

      const nativeTitle = titleCache.get(id)
      if (!nativeTitle) continue

      const currentText = el.textContent?.trim() ?? ''
      if (currentText === nativeTitle) continue

      if (!originalTexts.has(el)) {
        originalTexts.set(el, el.textContent ?? '')
      }
      el.textContent = nativeTitle
    }

    if (currentId) {
      const currentNative = titleCache.get(currentId)
      if (currentNative) {
        updateDocumentTitle(currentNative)
      }
    }
  }

  const scheduleApply = () => {
    if (disposed) return
    if (debounceTimer) {
      clearTimeout(debounceTimer)
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      void applyReplacements().catch((err) => {
        logger.error('yomi:replaceJapaneseTitle', err)
      })
    }, 150)
  }

  void applyReplacements().catch((err) => {
    logger.error('yomi:replaceJapaneseTitle', err)
  })

  const obs = new MutationObserver(() => {
    scheduleApply()
  })

  if (document.body) {
    obs.observe(document.body, {
      childList: true,
      subtree: true,
    })
  }

  // クリーンアップ（プラグイン OFF 時に元のタイトルへ復元）
  return () => {
    disposed = true

    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }

    obs.disconnect()

    for (const [el, originalText] of originalTexts) {
      if (el.isConnected) {
        el.textContent = originalText
      }
    }
    originalTexts.clear()

    if (originalDocTitle !== null && document.title === lastReplacedDocTitle) {
      document.title = originalDocTitle
    }
    originalDocTitle = null
    lastReplacedDocTitle = null
  }
}
