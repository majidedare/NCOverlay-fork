import { Switch } from '@heroui/react'

import { useSettings } from '@/hooks/useSettings'

export interface OfficialOnlyProps {
  isDisabled?: boolean
}

export function OfficialOnly({ isDisabled }: OfficialOnlyProps) {
  const [value, setValue] = useSettings('search:officialOnly')

  return (
    <Switch
      classNames={{
        base: 'max-w-full w-full flex-row-reverse justify-between rounded-medium bg-default-100 px-2 py-1.5',
        label: 'text-tiny text-foreground-700',
      }}
      size="sm"
      isDisabled={isDisabled}
      isSelected={value}
      onValueChange={setValue}
    >
      アニメ公式チャンネルのみ (公式・dアニメ)
    </Switch>
  )
}
