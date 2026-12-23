<script setup lang="ts">
import { DialogContent } from 'radix-vue'
import { DialogTitle, Modal } from '@/components/ui/dialog'
import { useI18n } from 'vue-i18n'

defineProps<{
  open: boolean
  isLoading: boolean
  imageSrc: string | null
}>()

defineEmits(['close'])
const { t } = useI18n()
</script>
<template>
  <Modal :open="open" @close="$emit('close')">
    <DialogContent
      :aria-describedby="undefined"
      class="relative w-full max-w-md rounded-lg bg-white p-6 shadow-lg dark:bg-zinc-900"
    >
      <button
        type="button"
        class="absolute end-2 top-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
        @click="$emit('close')"
        :aria-label="t('Close')"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          class="size-6"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M6 18L18 6M6 6l12 12"
          />
        </svg>
      </button>
      <DialogTitle class="mb-4 font-medium leading-7 tracking-normal">{{
        t('Copy QR Code to clipboard')
      }}</DialogTitle>
      <div v-if="isLoading" class="flex h-48 items-center justify-center">
        <div
          class="size-8 animate-spin rounded-full border-y-2 border-gray-900 dark:border-gray-100"
        ></div>
      </div>
      <div v-else-if="imageSrc" class="flex flex-col items-center">
        <img :src="imageSrc" alt="QR Code" class="mb-4 size-48 object-contain" />
        <p class="mt-2 text-sm text-gray-500 dark:text-gray-400">
          {{ t("Right click the image, and select 'Copy Image'") }}
        </p>
      </div>
    </DialogContent>
  </Modal>
</template>
