<template>
  <aside class="flex items-start gap-3 border-t border-rule pt-4 text-sm" aria-label="Privacy">
    <svg
      class="mt-0.5 size-4.5 shrink-0 text-ink"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
    <p class="leading-relaxed text-muted">
      <strong class="font-semibold text-ink">Your files never leave your device.</strong>
      Everything is processed locally in your browser using WebAssembly. Your files are never
      uploaded or stored on a server. You can even disconnect from the internet once the page has
      loaded. We count anonymous visits and file types, without cookies, to improve SlimFile.
    </p>
  </aside>
</template>
