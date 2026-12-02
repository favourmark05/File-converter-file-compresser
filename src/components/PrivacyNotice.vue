<template>
  <aside
    class="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm text-brand-800 dark:border-brand-800/60 dark:bg-brand-800/20 dark:text-brand-100"
    aria-label="Privacy"
  >
    <svg
      class="mt-0.5 size-5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      aria-hidden="true"
    >
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
    <p>
      <strong class="font-semibold">Your files never leave your device.</strong>
      Everything is processed locally in your browser using WebAssembly – nothing is uploaded,
      logged or stored on a server. You can even disconnect from the internet once the page has
      loaded.
    </p>
  </aside>
</template>
