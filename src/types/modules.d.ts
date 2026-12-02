// Declarations for package entry points that ship without their own types.

declare module 'mammoth/mammoth.browser.js' {
  // The browser bundle has the same API as the main entry.
  import mammoth from 'mammoth'
  export default mammoth
}

declare module 'pdfjs-dist/build/pdf.worker.min.mjs' {
  export const WorkerMessageHandler: unknown
}

declare module 'pdfmake/build/pdfmake.js' {
  import * as pdfMake from 'pdfmake/build/pdfmake'
  const instance: typeof pdfMake
  export default instance
}

declare module 'pdfmake/build/vfs_fonts.js' {
  const vfs: Record<string, string>
  export default vfs
}
