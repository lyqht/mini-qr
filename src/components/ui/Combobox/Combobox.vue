<script setup lang="ts">
import { computed } from 'vue'
import { Check, ChevronsUpDown } from '@lucide/vue'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

const open = defineModel<boolean>('open')
const value = defineModel<string>('value')

type Item = { value: any; label: string; group?: string }

const props = defineProps<{
  /** Neighbouring items with the same `group` are listed under it as a heading. */
  items: Item[]
  buttonLabel: string
}>()

const groups = computed(() => {
  const result: { heading?: string; items: Item[] }[] = []
  for (const item of props.items) {
    const last = result.at(-1)
    if (last && last.heading === item.group) last.items.push(item)
    else result.push({ heading: item.group, items: [item] })
  }
  return result
})
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        variant="outline"
        role="combobox"
        :aria-expanded="open"
        :aria-label="buttonLabel"
        class="flex w-fit items-center justify-between gap-2 bg-zinc-50 text-zinc-900 focus-visible:ring-1 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
      >
        <slot name="button-icon"></slot>
        <span class="truncate">{{
          value ? items.find((item) => item.value === value)?.label : 'Select item...'
        }}</span>
        <ChevronsUpDown class="size-4 shrink-0 opacity-50" />
      </Button>
    </PopoverTrigger>
    <PopoverContent class="w-fit p-0" :aria-label="buttonLabel">
      <Command class="bg-zinc-50 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
        <CommandInput class="h-9" placeholder="Search item..." />
        <CommandEmpty>No item found.</CommandEmpty>
        <CommandList>
          <CommandGroup
            v-for="(group, index) in groups"
            :key="group.heading ?? index"
            :heading="group.heading"
            :class="index > 0 && 'border-t border-zinc-200 dark:border-zinc-700'"
          >
            <CommandItem
              v-for="item in group.items"
              :key="item.value"
              :value="item.value"
              class="bg-zinc-50 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
              @select="
                (ev) => {
                  if (typeof ev.detail.value === 'string') {
                    value = ev.detail.value
                  }
                  open = false
                }
              "
            >
              {{ item.label }}
              <Check
                :class="cn('ms-auto h-4 w-4', value === item.value ? 'opacity-100' : 'opacity-0')"
              />
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
</template>
