import type * as SnapshotV2 from '@midra/nco-utils/types/api/niconico/snapshot/v2'
import type { SettingItems } from '@/types/storage'

import { getLocalTimeZone, now } from '@internationalized/date'

import { settings } from '@/utils/settings/extension'
import { ncoApiProxy } from '@/proxy/nco-utils/api/extension'

import { snapshotV2DataToSlotDetail } from './snapshotV2ToSlotDetail'
import { watchDataToSlotDetail } from './watchDataToSlotDetail'

const TIMEZONE_SUFFIX_REGEXP = /\[.+\]$/

export async function searchNiconicoByIds(...contentIds: string[]) {
  const useNiconicoCredentials = await settings.get(
    'comment:useNiconicoCredentials'
  )

  const credentials: RequestInit['credentials'] = useNiconicoCredentials
    ? 'include'
    : 'omit'

  const data = await Promise.all(
    contentIds.map((id) => ncoApiProxy.niconico.watch(id, credentials))
  )
  const filtered = data.filter((v) => v !== null)

  if (filtered.length) {
    const total = filtered.length
    const details = filtered.map((v) => watchDataToSlotDetail(v.data))

    return { total, details }
  }

  return null
}

export interface SearchNiconicoOptions {
  sort?: SettingItems['search:sort']
  dateRange?: SettingItems['search:dateRange']
  genre?: SettingItems['search:genre']
  lengthRange?: SettingItems['search:lengthRange']
  officialOnly?: SettingItems['search:officialOnly']
}

const SNAPSHOT_FIELDS = [
  'contentId',
  'title',
  'userId',
  'channelId',
  'viewCounter',
  'lengthSeconds',
  'thumbnailUrl',
  'startTime',
  'commentCounter',
  'categoryTags',
  'tags',
] as const

export async function searchNiconicoByKeyword(
  keyword: string,
  page: number,
  options?: SearchNiconicoOptions
) {
  const limit = 20
  const offset = limit * (page - 1)
  const officialOnly = Boolean(options?.officialOnly)

  const current = now(getLocalTimeZone())

  const filters: SnapshotV2.QueryFilters = {
    commentCounter: { gt: 0 },
    startTime: options?.dateRange
      ? {
          gte: options.dateRange[0]
            ? current
                .add(options.dateRange[0])
                .toString()
                .replace(TIMEZONE_SUFFIX_REGEXP, '')
            : undefined,
          lte: options.dateRange[1]
            ? current
                .add(options.dateRange[1])
                .toString()
                .replace(TIMEZONE_SUFFIX_REGEXP, '')
            : undefined,
        }
      : undefined,
    'genre.keyword': officialOnly
      ? ['アニメ']
      : options?.genre && options.genre !== '未指定'
        ? [options.genre]
        : undefined,
    lengthSeconds: options?.lengthRange
      ? {
          gte: options.lengthRange[0] ?? undefined,
          lte: options.lengthRange[1] ?? undefined,
        }
      : undefined,
  }

  if (officialOnly) {
    const apiLimit = 100
    const maxRequests = 5
    const neededCount = offset + limit
    const matched: ReturnType<typeof snapshotV2DataToSlotDetail>[] = []

    let apiOffset = 0
    let apiTotalCount = 0
    let hasMoreFromApi = false

    for (let i = 0; i < maxRequests; i++) {
      const response = await ncoApiProxy.niconico.snapshotV2({
        q: keyword,
        targets: ['title', 'description'],
        fields: [...SNAPSHOT_FIELDS],
        filters,
        _sort: options?.sort ?? '-startTime',
        _offset: apiOffset,
        _limit: apiLimit,
        _context: EXT_USER_AGENT,
      })

      if (!response) {
        if (i === 0) return null
        break
      }

      const { meta, data } = response
      apiTotalCount = meta.totalCount

      for (const item of data) {
        const detail = snapshotV2DataToSlotDetail(item)
        if (detail.type === 'official' || detail.type === 'danime') {
          matched.push(detail)
        }
      }

      apiOffset += data.length
      hasMoreFromApi = data.length === apiLimit && apiOffset < apiTotalCount

      if (matched.length >= neededCount || !hasMoreFromApi) {
        break
      }
    }

    const details = matched.slice(offset, offset + limit)
    const knownPages = Math.ceil(matched.length / limit)
    const total =
      hasMoreFromApi && matched.length >= neededCount
        ? Math.max(knownPages, page + 1)
        : knownPages

    return { total, details }
  }

  const response = await ncoApiProxy.niconico.snapshotV2({
    q: keyword,
    targets: ['title', 'description'],
    fields: [...SNAPSHOT_FIELDS],
    filters,
    _sort: options?.sort ?? '-startTime',
    _offset: offset,
    _limit: limit,
    _context: EXT_USER_AGENT,
  })

  if (response) {
    const { meta, data } = response

    const total = Math.ceil(meta.totalCount / limit)
    const details = data.map((v) => snapshotV2DataToSlotDetail(v))

    return { total, details }
  }

  return null
}
