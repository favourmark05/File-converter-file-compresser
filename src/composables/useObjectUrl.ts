import { onScopeDispose, ref, watch, type Ref } from 'vue'

/** A blob: URL that follows `source` and is revoked automatically. */
export function useObjectUrl(source: Ref<Blob | undefined>): Ref<string | undefined> {
  const url = ref<string>()
  const release = () => {
    if (url.value) URL.revokeObjectURL(url.value)
    url.value = undefined
  }
  watch(
    source,
    (blob) => {
      release()
      if (blob) url.value = URL.createObjectURL(blob)
    },
    { immediate: true },
  )
  onScopeDispose(release)
  return url
}
