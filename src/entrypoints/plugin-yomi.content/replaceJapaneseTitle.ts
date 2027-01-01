import { logger } from '@/utils/logger'
import { parseYomiAnimeIdFromPath } from '@/utils/api/yomi/getYomiMediaInfo'
import { sendExtensionMessage } from '@/messaging/extension'

const IGNORE_TEXT_REGEXP =
  /^(?:ep\.?\s*\d+|episode\s*\d+|#?\d+(?:\s*\/\s*\d+)?|sub|dub|raw|tv(?:\s+series)?|ova|ona|movie|special|watch(?:\s+now)?|home|anime|details?|more|all|next|prev(?:ious)?)$/i

const titleCache = new Map<number, string | null>()

function normalizeTitle(text?: string | null): string {
  return (text ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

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

function findCardTitleElement(
  anchor: HTMLAnchorElement,
  pathname: string
): HTMLElement | null {
  // 1. テキストのみのリンク（パンくず・ランキング一覧等）
  if (anchor.children.length === 0) {
    return isEligibleTitleText(anchor.textContent ?? '') ? anchor : null
  }

  const isAnimeLink = pathname.startsWith('/anime/')

  // 2. 画像の alt と一致するテキスト要素を最優先で探す（誤爆防止）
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

  // 3. 見出し要素（h2〜h4）からタイトルらしい葉要素を探す
  const headings = anchor.querySelectorAll<HTMLElement>('h2, h3, h4')
  for (const heading of headings) {
    if (
      heading.children.length === 0 &&
      isEligibleTitleText(heading.textContent ?? '')
    ) {
      return heading
    }
  }

  // 4. /anime/ へのリンク内の text-ani-text 要素（Related カードの <span>、/latest の <p> 等）
  if (isAnimeLink) {
    const textElems = anchor.querySelectorAll<HTMLElement>(
      'p.text-ani-text, span.text-ani-text'
    )
    for (const el of textElems) {
      if (
        el.children.length === 0 &&
        isEligibleTitleText(el.textContent ?? '')
      ) {
        return el
      }
    }
  }

  return null
}

function getCurrentPageAnimeId(): number | null {
  const container = document.querySelector<HTMLElement>('[data-anilist-id]')
  const currentIdFromData = container?.dataset.anilistId
    ? Number(container.dataset.anilistId)
    : null

  if (
    currentIdFromData &&
    Number.isFinite(currentIdFromData) &&
    currentIdFromData > 0
  ) {
    return currentIdFromData
  }

  return parseYomiAnimeIdFromPath(location.pathname)
}

function collectTitleTargets(): {
  targets: Map<HTMLElement, number>
  watchHeadingCandidates: Map<HTMLElement, number>
} {
  const targets = new Map<HTMLElement, number>()
  const watchHeadingCandidates = new Map<HTMLElement, number>()

  // 1. 現在の視聴ページ / 詳細ページのメインタイトル要素
  const currentId = getCurrentPageAnimeId()

  if (currentId) {
    if (location.pathname.startsWith('/watch/')) {
      for (const breadcrumbLink of document.querySelectorAll<HTMLElement>(
        'main a[href^="/anime/"]'
      )) {
        if (
          breadcrumbLink.children.length === 0 &&
          isEligibleTitleText(breadcrumbLink.textContent ?? '')
        ) {
          targets.set(breadcrumbLink, currentId)
        }
      }

      for (const sidebarHeading of document.querySelectorAll<HTMLElement>(
        'main a[href^="/anime/"] h3, main h3'
      )) {
        if (
          sidebarHeading.children.length === 0 &&
          isEligibleTitleText(sidebarHeading.textContent ?? '')
        ) {
          targets.set(sidebarHeading, currentId)
        }
      }

      // プレイヤー直下の h1（エピソード固有タイトルがない場合はアニメタイトルが表示される）
      const playerHeading = document.querySelector<HTMLElement>('main h1')
      if (
        playerHeading &&
        playerHeading.children.length === 0 &&
        isEligibleTitleText(playerHeading.textContent ?? '')
      ) {
        watchHeadingCandidates.set(playerHeading, currentId)
      }
    } else if (location.pathname.startsWith('/anime/')) {
      const mainHeading = document.querySelector<HTMLElement>('main h1')
      if (mainHeading && mainHeading.children.length === 0) {
        targets.set(mainHeading, currentId)
      }
    }
  }

  // 2. トップページの Hero バナー（<h2> が <a> の外側にある）
  for (const heroSection of document.querySelectorAll<HTMLElement>(
    'main > section'
  )) {
    const heroHeading = heroSection.querySelector<HTMLElement>('h2')
    if (
      !heroHeading ||
      heroHeading.children.length > 0 ||
      !isEligibleTitleText(heroHeading.textContent ?? '')
    ) {
      continue
    }

    const heroLink = heroSection.querySelector<HTMLAnchorElement>(
      'a[href^="/anime/"], a[href^="/watch/"]'
    )
    if (!heroLink) continue

    const heroId = parseYomiAnimeIdFromPath(getLinkPathname(heroLink))
    if (heroId && !targets.has(heroHeading)) {
      targets.set(heroHeading, heroId)
    }
  }

  // 3. ページ内のアニメカード・リンク
  const anchors = document.querySelectorAll<HTMLAnchorElement>(
    'a[href^="/anime/"], a[href^="/watch/"]'
  )
  for (const anchor of anchors) {
    const pathname = getLinkPathname(anchor)
    if (!pathname) continue

    const anilistId = parseYomiAnimeIdFromPath(pathname)
    if (!anilistId) continue

    const targetEl = findCardTitleElement(anchor, pathname)
    if (targetEl && !targets.has(targetEl)) {
      targets.set(targetEl, anilistId)
    }
  }

  return { targets, watchHeadingCandidates }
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
  const knownAliasesById = new Map<number, Set<string>>()

  const recordAlias = (id: number, text?: string | null) => {
    const normalized = normalizeTitle(text)
    if (!normalized) return

    let set = knownAliasesById.get(id)
    if (!set) {
      set = new Set()
      knownAliasesById.set(id, set)
    }
    set.add(normalized)
  }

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

  const replaceElementText = (el: HTMLElement, nativeTitle: string) => {
    const currentText = el.textContent?.trim() ?? ''
    if (currentText === nativeTitle) return

    if (!originalTexts.has(el)) {
      originalTexts.set(el, el.textContent ?? '')
    }
    el.textContent = nativeTitle
  }

  const applyReplacements = async () => {
    if (disposed) return

    const { targets, watchHeadingCandidates } = collectTitleTargets()
    const currentId = getCurrentPageAnimeId()

    // 置換前の元テキストを作品タイトル候補（エイリアス）として記録
    for (const [el, id] of targets) {
      const baseText = originalTexts.get(el) ?? el.textContent
      recordAlias(id, baseText)
    }

    const neededIds = new Set<number>()
    for (const id of targets.values()) {
      if (!titleCache.has(id)) {
        neededIds.add(id)
      }
    }
    for (const id of watchHeadingCandidates.values()) {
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

    // 視聴ページのプレイヤー下 h1 判定用に、AniList の英題・ローマ字題も取得して照合
    if (watchHeadingCandidates.size > 0 && currentId) {
      const media = await sendExtensionMessage('bg:getYomiMediaInfo', {
        anilistId: currentId,
      })

      if (disposed) return

      if (media) {
        recordAlias(currentId, media.englishTitle)
        recordAlias(currentId, media.romajiTitle)
        if (media.nativeTitle && !titleCache.get(currentId)) {
          titleCache.set(currentId, media.nativeTitle)
        }
      }
    }

    for (const [el, id] of targets) {
      if (!el.isConnected) continue

      const nativeTitle = titleCache.get(id)
      if (!nativeTitle) continue

      replaceElementText(el, nativeTitle)
    }

    // プレイヤー下の h1 がアニメタイトルを表示している場合のみ日本語化
    for (const [el, id] of watchHeadingCandidates) {
      if (!el.isConnected) continue

      const nativeTitle = titleCache.get(id)
      if (!nativeTitle) continue

      const aliases = knownAliasesById.get(id)
      const baseText = normalizeTitle(originalTexts.get(el) ?? el.textContent)
      if (aliases?.has(baseText)) {
        replaceElementText(el, nativeTitle)
      }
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
