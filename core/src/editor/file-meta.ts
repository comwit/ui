/**
 * File attachment convention shared by the editors, the viewer and server-side upload checks. Pure: no DOM.
 *
 * An attachment is stored as a plain markdown link whose title carries the metadata:
 * `[report.pdf](https://cdn.example/report.pdf "cw-file:application/pdf:52133")`.
 * Renderers that do not know the convention show an ordinary link.
 */

/** Title sentinel of an attachment link: `cw-file:<mime>:<size>`. */
export const FILE_TITLE_PREFIX = 'cw-file:'

/** Default maximum attachment size (25 MB). */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

/** Default upload extensions. Executables and scripts are left out on purpose. */
export const ALLOWED_ATTACHMENT_EXTENSIONS: readonly string[] = [
  'pdf',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'xls',
  'xlsx',
  'hwp',
  'hwpx',
  'txt',
  'md',
  'rtf',
  'csv',
  'json',
  'zip',
  'odt',
  'ods',
  'odp',
  'pages',
  'numbers',
  'key',
]

/** Lower-case extension of a file name; '' without one. */
export function attachmentExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  if (dot < 0 || dot === fileName.length - 1) return ''
  return fileName.slice(dot + 1).toLowerCase()
}

/** Whether a file name has an allowed extension. */
export function isAllowedAttachmentName(
  fileName: string,
  allowedExtensions: readonly string[] = ALLOWED_ATTACHMENT_EXTENSIONS
): boolean {
  return allowedExtensions.includes(attachmentExtension(fileName))
}

export type AttachmentValidation = { ok: true } | { ok: false; reason: 'type' | 'size' }

/** Checks a file against the allowed extensions and maximum size. Callers word the message. */
export function validateAttachment(
  file: { name: string; size: number },
  {
    allowedExtensions = ALLOWED_ATTACHMENT_EXTENSIONS,
    maxBytes = MAX_ATTACHMENT_BYTES,
  }: { allowedExtensions?: readonly string[]; maxBytes?: number } = {}
): AttachmentValidation {
  if (!isAllowedAttachmentName(file.name, allowedExtensions)) return { ok: false, reason: 'type' }
  if (file.size > maxBytes) return { ok: false, reason: 'size' }
  return { ok: true }
}

/** A file input `accept` value for the given extensions. */
export function attachmentAccept(
  allowedExtensions: readonly string[] = ALLOWED_ATTACHMENT_EXTENSIONS
): string {
  return allowedExtensions.map((ext) => `.${ext}`).join(',')
}

/** Human-readable size, e.g. "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** i
  const rounded = i === 0 ? Math.round(value) : Math.round(value * 10) / 10
  return `${rounded} ${units[i]}`
}

export type FileTone = 'red' | 'blue' | 'green' | 'orange' | 'gray' | 'neutral'

/** Default badge tone by extension. */
export const FILE_TONES: Readonly<Record<string, FileTone>> = {
  pdf: 'red',
  doc: 'blue',
  docx: 'blue',
  rtf: 'blue',
  odt: 'blue',
  hwp: 'blue',
  hwpx: 'blue',
  pages: 'blue',
  txt: 'blue',
  md: 'blue',
  xls: 'green',
  xlsx: 'green',
  csv: 'green',
  ods: 'green',
  numbers: 'green',
  ppt: 'orange',
  pptx: 'orange',
  odp: 'orange',
  key: 'orange',
  zip: 'gray',
  json: 'gray',
}

/** Badge label and tone for a file name (or bare extension). */
export function fileBadge(
  nameOrExt: string,
  tones: Readonly<Record<string, FileTone>> = FILE_TONES
): { label: string; tone: FileTone } {
  const ext = nameOrExt.includes('.') ? attachmentExtension(nameOrExt) : nameOrExt.toLowerCase()
  const label = (ext || 'file').toUpperCase().slice(0, 4)
  return { label, tone: tones[ext] ?? 'neutral' }
}

/** The link title for an attachment. */
export function buildFileTitle(mime: string, size: number): string {
  return `${FILE_TITLE_PREFIX}${mime}:${Math.max(0, Math.round(size) || 0)}`
}

/** Reads mime and size from an attachment link title; null for any other title. */
export function parseFileTitle(
  title: string | null | undefined
): { mime: string; size: number } | null {
  if (typeof title !== 'string' || !title.startsWith(FILE_TITLE_PREFIX)) return null
  const rest = title.slice(FILE_TITLE_PREFIX.length) // "<mime>:<size>"
  const sep = rest.lastIndexOf(':')
  const mime = sep >= 0 ? rest.slice(0, sep) : ''
  const size = sep >= 0 ? Number(rest.slice(sep + 1)) || 0 : 0
  return { mime, size }
}
