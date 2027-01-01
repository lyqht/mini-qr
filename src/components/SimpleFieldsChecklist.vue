<script setup lang="ts">
import SettingsGroup from '@/components/SettingsGroup.vue'
import { SIMPLE_MODE_FIELD_GROUPS, type SimpleFieldKey } from '@/utils/simpleModeFields'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  /** Currently pinned field keys. */
  modelValue: SimpleFieldKey[]
  /** Whether the frame is enabled (mirrors the real "Add frame" toggle). */
  frameEnabled: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: SimpleFieldKey[]): void
  (e: 'update:frameEnabled', value: boolean): void
}>()

// The fields outside the bordered sections come first, as in the settings.
const groups = SIMPLE_MODE_FIELD_GROUPS.map((group) => ({
  ...group,
  blocks: [{ labelKey: undefined, fields: group.fields }, ...group.sections]
}))

function isChecked(key: SimpleFieldKey): boolean {
  return props.modelValue.includes(key)
}

function toggle(key: SimpleFieldKey, checked: boolean): void {
  if (checked) {
    if (!props.modelValue.includes(key)) emit('update:modelValue', [...props.modelValue, key])
  } else {
    emit(
      'update:modelValue',
      props.modelValue.filter((k) => k !== key)
    )
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <fieldset v-for="group in groups" :key="group.labelKey" class="flex flex-col gap-2">
      <legend class="mb-1 text-sm font-semibold text-gray-700 dark:text-gray-200">
        {{ t(group.labelKey) }}
      </legend>

      <!-- Frame-style groups are gated behind an enable toggle: the field
           checkboxes only appear once the frame is enabled, mirroring the real
           frame settings UI. -->
      <label
        v-if="group.enableToggleLabelKey"
        class="flex cursor-pointer flex-row items-center gap-2 text-sm font-medium"
      >
        <input
          type="checkbox"
          :checked="frameEnabled"
          @change="emit('update:frameEnabled', ($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t(group.enableToggleLabelKey) }}</span>
      </label>

      <div v-if="!group.enableToggleLabelKey || frameEnabled" class="flex flex-col gap-7">
        <component
          :is="block.labelKey ? SettingsGroup : 'div'"
          v-for="block in group.blocks"
          :key="block.labelKey ?? 'ungrouped'"
          v-bind="block.labelKey ? { title: t(block.labelKey) } : {}"
        >
          <div class="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <label
              v-for="field in block.fields"
              :key="field.key"
              class="flex cursor-pointer flex-row items-center gap-2 !text-sm"
            >
              <input
                type="checkbox"
                :checked="isChecked(field.key as SimpleFieldKey)"
                @change="
                  toggle(field.key as SimpleFieldKey, ($event.target as HTMLInputElement).checked)
                "
              />
              <span>{{ t(field.labelKey) }}</span>
            </label>
          </div>
        </component>
      </div>
    </fieldset>
  </div>
</template>
