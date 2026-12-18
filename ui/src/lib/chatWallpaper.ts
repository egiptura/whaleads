import type { CSSProperties } from 'react'

export type Wallpaper = { image: string; opacity: number }
const key = (staffId: number) => `egiptura.chatWallpaper.v1.${staffId}`
const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/

export function readWallpaper(staffId: number): Wallpaper | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key(staffId)) ?? 'null') as Wallpaper | null
    return raw && typeof raw.image === 'string' && raw.image.length <= 1_500_000 && JPEG.test(raw.image) && Number.isFinite(raw.opacity)
      ? { image: raw.image, opacity: Math.max(0, Math.min(100, raw.opacity)) } : null
  } catch { return null }
}

export function saveWallpaper(staffId: number, wallpaper: Wallpaper | null) {
  if (wallpaper) localStorage.setItem(key(staffId), JSON.stringify(wallpaper))
  else localStorage.removeItem(key(staffId))
}

export function wallpaperStyle(wallpaper: Wallpaper | null): CSSProperties {
  if (!wallpaper) return {}
  const dim = 1 - wallpaper.opacity / 100
  return {
    backgroundImage: `linear-gradient(rgba(12,21,32,${dim}),rgba(12,21,32,${dim})), url("${wallpaper.image}")`,
    backgroundSize: 'cover', backgroundPosition: 'center', backgroundRepeat: 'no-repeat',
  }
}

/** Re-encode only the local wallpaper, never conversation attachments or voice messages. */
export async function prepareWallpaper(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG or WebP image under 10 MB.')
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 60_000_000) throw new Error('The image is too large.')
    const scale = Math.min(1, 1440 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not prepare this image.')
    ctx.fillStyle = '#0c1520'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    let image = canvas.toDataURL('image/jpeg', .8)
    if (image.length > 1_500_000) image = canvas.toDataURL('image/jpeg', .5)
    if (image.length > 1_500_000 || !JPEG.test(image)) throw new Error('Choose a smaller image.')
    return image
  } finally { URL.revokeObjectURL(url) }
}
