export function mediaUrl(targetPath?: string | null): string {
  if (!targetPath) return ''
  return `cineboard-media://media?path=${encodeURIComponent(targetPath)}`
}
