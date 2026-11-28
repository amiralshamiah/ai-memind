import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

export const MAX_PHOTO_EDGE = 1024

/** Longest edge to MAX_PHOTO_EDGE, keeping the aspect ratio. */
export function fitSize(width: number, height: number, max = MAX_PHOTO_EDGE) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * Minimal data (§9.1): re-encode as JPEG at most 1024 px. Drawing to a canvas drops EXIF,
 * including GPS position and camera details.
 */
export async function preparePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const { width, height } = fitSize(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.85))
}

/** Signed URLs live at most 5 minutes (§9.1). */
export const SIGNED_URL_SECONDS = 300

export function usePhotoUrls(paths: (string | null | undefined)[]) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = [...new Set(paths.filter(Boolean) as string[])].sort().join('|')
  useEffect(() => {
    if (!key) return
    let active = true
    void supabase.storage
      .from('photos')
      .createSignedUrls(key.split('|'), SIGNED_URL_SECONDS)
      .then(({ data }) => {
        if (!active || !data) return
        setUrls(Object.fromEntries(data.flatMap((d) => (d.signedUrl && d.path ? [[d.path, d.signedUrl] as const] : []))))
      })
    return () => {
      active = false
    }
  }, [key])
  return urls
}
