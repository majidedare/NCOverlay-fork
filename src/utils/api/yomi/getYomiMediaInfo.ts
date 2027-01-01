import { logger } from '@/utils/logger'

export interface YomiPageInfo {
  url?: string
  anilistId?: number | null
  malId?: number | null
  episode?: number | null
  domTitle?: string | null
  episodeTitle?: string | null
}

export interface YomiMediaInfo {
  anilistId: number | null
  malId: number | null
  episode: number | null
  workTitle: string | null
  nativeTitle: string | null
  romajiTitle: string | null
  englishTitle: string | null
  format: string | null
  durationSec: number | null
}

interface AniListMedia {
  id: number
  idMal: number | null
  format: string | null
  duration: number | null
  title: {
    native: string | null
    romaji: string | null
    english: string | null
  } | null
}

interface AniListResponse {
  data?: {
    Media?: AniListMedia | null
  }
}

const YOMI_HOSTNAMES = new Set([
  'yomi.to',
  'www.yomi.to',
  'yomi.is',
  'www.yomi.is',
])
const WATCH_PATH_REGEXP = /^\/watch\/.+?-(\d+)(?:\/(\d+))?(?:\/|$)/
const JAPANESE_CHAR_REGEXP = /[ぁ-んァ-ヶ一-龠々ー]/

const ANILIST_ENDPOINT = 'https://graphql.anilist.co'
const ANILIST_QUERY = `
query ($id: Int, $idMal: Int) {
  Media(id: $id, idMal: $idMal, type: ANIME) {
    id
    idMal
    format
    duration
    title {
      native
      romaji
      english
    }
  }
}
`

const mediaCache = new Map<string, AniListMedia>()

export function isYomiUrl(url?: string | null): boolean {
  if (!url) return false

  try {
    const { hostname } = new URL(url)
    return YOMI_HOSTNAMES.has(hostname.toLowerCase())
  } catch {
    return false
  }
}

export function parseYomiWatchUrl(url?: string | null): {
  anilistId: number | null
  episode: number | null
} {
  if (!url) {
    return { anilistId: null, episode: null }
  }

  try {
    const parsed = new URL(url)
    if (!YOMI_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
      return { anilistId: null, episode: null }
    }

    const match = parsed.pathname.match(WATCH_PATH_REGEXP)
    if (!match) {
      return { anilistId: null, episode: null }
    }

    const anilistId = Number(match[1])
    const episode = match[2] ? Number(match[2]) : null

    return {
      anilistId: Number.isFinite(anilistId) && anilistId > 0 ? anilistId : null,
      episode:
        episode !== null && Number.isFinite(episode) && episode > 0
          ? episode
          : null,
    }
  } catch {
    return { anilistId: null, episode: null }
  }
}

async function fetchAniListMedia(params: {
  anilistId?: number | null
  malId?: number | null
}): Promise<AniListMedia | null> {
  const { anilistId, malId } = params

  if (!anilistId && !malId) {
    return null
  }

  const cacheKey = anilistId ? `al:${anilistId}` : `mal:${malId}`
  const cached = mediaCache.get(cacheKey)
  if (cached) {
    return cached
  }

  const variables: Record<string, number> = {}
  if (anilistId) {
    variables.id = anilistId
  } else if (malId) {
    variables.idMal = malId
  }

  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: ANILIST_QUERY,
        variables,
      }),
    })

    if (!res.ok) {
      logger.warn('AniList API error:', res.status, res.statusText)
      return null
    }

    const json = (await res.json()) as AniListResponse
    const media = json.data?.Media ?? null

    if (media) {
      mediaCache.set(`al:${media.id}`, media)
      if (media.idMal) {
        mediaCache.set(`mal:${media.idMal}`, media)
      }
    }

    return media
  } catch (err) {
    logger.error('fetchAniListMedia()', err)
    return null
  }
}

export async function resolveYomiMediaInfo(
  pageInfo?: YomiPageInfo | null,
  tabUrl?: string | null
): Promise<YomiMediaInfo | null> {
  const urlParsed = parseYomiWatchUrl(tabUrl ?? pageInfo?.url)

  const anilistId = pageInfo?.anilistId ?? urlParsed.anilistId ?? null
  const malId = pageInfo?.malId ?? null
  const episode = pageInfo?.episode ?? urlParsed.episode ?? null
  const domTitle = pageInfo?.domTitle?.trim() || null

  const media = await fetchAniListMedia({ anilistId, malId })

  const nativeTitle = media?.title?.native?.trim() || null
  const romajiTitle = media?.title?.romaji?.trim() || null
  const englishTitle = media?.title?.english?.trim() || null

  // 日本語タイトルを最優先で選択
  const workTitle =
    nativeTitle ||
    (domTitle && JAPANESE_CHAR_REGEXP.test(domTitle) ? domTitle : null) ||
    romajiTitle ||
    englishTitle ||
    domTitle ||
    null

  if (!workTitle) {
    return null
  }

  return {
    anilistId: media?.id ?? anilistId,
    malId: media?.idMal ?? malId,
    episode,
    workTitle,
    nativeTitle,
    romajiTitle,
    englishTitle,
    format: media?.format ?? null,
    durationSec: media?.duration ? media.duration * 60 : null,
  }
}
