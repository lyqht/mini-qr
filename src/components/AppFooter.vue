<script setup lang="ts">
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { fetchWithBasePath } from '@/utils/basePath'
import { useChangelogNotice } from '@/utils/useChangelogNotice'
import { getDisplayVersion } from '@/utils/changelogVersion'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose
} from '@/components/ui/dialog'
import { X } from '@lucide/vue'
import { getBoolEnv } from '@/utils/runtimeConfig'

const { t } = useI18n()
const { hasUnseenChangelog, markAsSeen } = useChangelogNotice()
const version = ref('...')
const changelogContent = ref<string | null>(null)
const isLoading = ref(true)
const hideCredits = getBoolEnv('VITE_HIDE_CREDITS')

async function fetchAndProcessChangelog() {
  if (changelogContent.value === null) {
    isLoading.value = true
    try {
      const response = await fetchWithBasePath('/CHANGELOG.md')
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }
      const markdown = await response.text()

      version.value = getDisplayVersion(markdown, import.meta.env.VITE_APP_VERSION)

      changelogContent.value = DOMPurify.sanitize(await marked.parse(markdown))
    } catch (error) {
      console.error('Failed to fetch or process changelog:', error)
      version.value = t('Error')
      changelogContent.value = `<p>${t('Failed to load changelog')}</p>`
    } finally {
      isLoading.value = false
    }
  }
}

onMounted(() => {
  fetchAndProcessChangelog()
})
</script>

<template>
  <footer
    v-if="!hideCredits"
    class="pointer-events-none fixed bottom-0 end-0 hidden px-4 py-2 text-sm text-zinc-600 dark:text-zinc-400 md:block"
  >
    <div class="flex items-center gap-2">
      <span>{{ t('Created by') }}</span>
      <a
        href="https://github.com/lyqht"
        target="_blank"
        class="tap-area relative text-zinc-900 hover:text-zinc-700 dark:text-zinc-100 dark:hover:text-zinc-300"
        >Estee Tey 🐧🌻</a
      >
      <span>|</span>
      <a
        href="https://github.com/lyqht/mini-qr"
        target="_blank"
        class="tap-area relative inline-flex items-center text-zinc-900 hover:text-zinc-700 dark:text-zinc-100 dark:hover:text-zinc-300"
        :aria-label="t('GitHub repository for this project')"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24">
          <path
            fill="currentColor"
            d="M12.001 2c-5.525 0-10 4.475-10 10a9.994 9.994 0 0 0 6.837 9.488c.5.087.688-.213.688-.476c0-.237-.013-1.024-.013-1.862c-2.512.463-3.162-.612-3.362-1.175c-.113-.288-.6-1.175-1.025-1.413c-.35-.187-.85-.65-.013-.662c.788-.013 1.35.725 1.538 1.025c.9 1.512 2.337 1.087 2.912.825c.088-.65.35-1.087.638-1.337c-2.225-.25-4.55-1.113-4.55-4.938c0-1.088.387-1.987 1.025-2.688c-.1-.25-.45-1.275.1-2.65c0 0 .837-.262 2.75 1.026a9.28 9.28 0 0 1 2.5-.338c.85 0 1.7.112 2.5.337c1.913-1.3 2.75-1.024 2.75-1.024c.55 1.375.2 2.4.1 2.65c.637.7 1.025 1.587 1.025 2.687c0 3.838-2.337 4.688-4.563 4.938c.363.312.676.912.676 1.85c0 1.337-.013 2.412-.013 2.75c0 .262.188.574.688.474A10.016 10.016 0 0 0 22 12c0-5.525-4.475-10-10-10Z"
          />
        </svg>
      </a>
      <span>|</span>
      <Dialog>
        <DialogTrigger as-child>
          <button
            class="secondary-button relative"
            :aria-label="`${version} – ${t('View changelog')}`"
            :disabled="isLoading"
            @click="markAsSeen"
          >
            {{ isLoading ? '...' : version }}
            <span
              v-if="hasUnseenChangelog"
              class="absolute -right-1 -top-1 block size-2.5 rounded-full bg-brand-light ring-2 ring-white dark:ring-zinc-800"
              aria-hidden="true"
            ></span>
          </button>
        </DialogTrigger>
        <DialogContent class="flex max-h-[80vh] flex-col sm:max-w-md" @open-auto-focus.prevent>
          <DialogHeader>
            <DialogTitle>{{ t('Changelog') }}</DialogTitle>
            <DialogClose
              class="tap-area absolute end-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground"
            >
              <X class="size-4" />
              <span class="sr-only">{{ t('Close') }}</span>
            </DialogClose>
          </DialogHeader>

          <div class="flex-1 overflow-y-auto pe-2">
            <DialogDescription
              as="div"
              class="prose prose-sm max-w-none text-start dark:prose-invert prose-li:my-1"
            >
              <div v-if="isLoading">Loading...</div>
              <div v-else-if="changelogContent" lang="en" dir="ltr" v-html="changelogContent"></div>
              <div v-else>{{ t('Failed to load changelog') }}</div>
            </DialogDescription>
          </div>
        </DialogContent>
      </Dialog>
      <span>|</span>
      <a
        href="https://github.com/sponsors/lyqht?frequency=one-time&sponsor=lyqht"
        target="_blank"
        class="secondary-button"
        :aria-label="t('Sponsor')"
        >{{ t('Sponsor') }}</a
      >
    </div>
  </footer>
</template>

<style scoped>
/* A wave that rises to the corner, clear of the sidebar. On narrower windows
   its flat end is cut short, and the curve over the credits stays. It fades out
   to the left and the top, but not behind the credits: there it is solid enough
   to keep their contrast over any setting. */
footer::before {
  content: '';
  position: absolute;
  z-index: -1;
  bottom: 0;
  inset-inline-end: 0;
  width: min(1170px, max(62vw, 100% + 5rem));
  height: 185px;
  background: rgba(244, 244, 245, 0.92);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  mask:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1170 185'%3E%3Cpath d='M0 185V170C200 160 330 166 500 156C780 140 1000 110 1170 0V185Z'/%3E%3C/svg%3E")
      right bottom / 1170px 185px no-repeat,
    linear-gradient(to right, transparent, #000 max(5rem, 100% - 36rem)),
    linear-gradient(to top, #000 3rem, transparent);
  mask-composite: intersect;
}

.dark footer::before {
  background: rgba(39, 39, 42, 0.92);
}

[dir='rtl'] footer::before {
  transform: scaleX(-1);
}

/* The wave lies over the settings as they scroll by: only its links and
   buttons take clicks, so a setting showing through it still gets them. */
footer a,
footer button {
  pointer-events: auto;
}
</style>
