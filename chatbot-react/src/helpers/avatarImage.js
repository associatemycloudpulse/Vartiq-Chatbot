// Turns a picture the user chose into the small square image the server stores as a profile picture. The server accepts a JPEG /
// PNG / WebP data URL of at most ~70 kB, so the part of the picture the user framed is scaled down and saved as JPEG at the best
// quality that fits. The framing is a `view` = { zoom, x, y }: zoom >= 1 (1 = the largest square of the picture fills the frame) and
// x / y = how far the picture's centre is moved from the frame's centre, in px of a CROP_VIEW-sized frame.
// Imported by: pages/admin/profile/PersonalDetails.jsx, pages/admin/profile/PhotoCropModal.jsx.

// Side of the on-screen crop frame (px); `view` offsets are measured in this frame. Used in: this file, PhotoCropModal.jsx.
export const CROP_VIEW = 280
// Zoom range of the crop dialog's slider. Used in: PhotoCropModal.jsx.
export const MAX_ZOOM = 4
// Side of the saved square (px). Used in: this file (avatarFromCrop).
const SIZE = 256
// Longest data URL the server takes, with a little room (server: constant.profile.avatarMaxLength = 70000). Used in: this file.
const MAX_LENGTH = 68000
// Largest file read at all (before scaling). Used in: this file (readAvatarFile).
const MAX_FILE_BYTES = 8 * 1024 * 1024

/**
 * Reads an image File into a bitmap to be framed. Throws an Error whose message is a translation key:
 * 'profile.photo.badType', 'profile.photo.tooBig' or 'profile.photo.unreadable'.
 * Used in: pages/admin/profile/PersonalDetails.jsx.
 */
export const readAvatarFile = async (file) => {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('profile.photo.badType')
  if (file.size > MAX_FILE_BYTES) throw new Error('profile.photo.tooBig')
  try {
    return await createImageBitmap(file)
  } catch {
    throw new Error('profile.photo.unreadable')
  }
}

/**
 * Keeps the picture covering the whole frame: returns `view` with x / y limited so no empty edge shows.
 * Used in: this file (drawCrop), pages/admin/profile/PhotoCropModal.jsx (while dragging and zooming).
 */
export const clampView = (bitmap, view) => {
  const scale = (CROP_VIEW / Math.min(bitmap.width, bitmap.height)) * view.zoom
  const maxX = Math.max(0, (bitmap.width * scale - CROP_VIEW) / 2)
  const maxY = Math.max(0, (bitmap.height * scale - CROP_VIEW) / 2)
  return { zoom: view.zoom, x: Math.min(maxX, Math.max(-maxX, view.x)), y: Math.min(maxY, Math.max(-maxY, view.y)) }
}

/**
 * Paints the framed part of `bitmap` onto a square canvas context of side `size`. Used for both the live preview and the saved
 * picture, so what the user sees is what is saved.
 * Used in: this file (avatarFromCrop), pages/admin/profile/PhotoCropModal.jsx.
 */
export const drawCrop = (context, bitmap, view, size) => {
  const { zoom, x, y } = clampView(bitmap, view)
  const k = size / CROP_VIEW
  const scale = (CROP_VIEW / Math.min(bitmap.width, bitmap.height)) * zoom * k
  const width = bitmap.width * scale
  const height = bitmap.height * scale
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, size, size)
  context.drawImage(bitmap, size / 2 + x * k - width / 2, size / 2 + y * k - height / 2, width, height)
}

/**
 * Renders the framed part of the bitmap into a data URL ready for PUT profile/avatar. Throws Error('profile.photo.tooBig') when
 * even the lowest quality is over the server's limit.
 * Used in: pages/admin/profile/PersonalDetails.jsx.
 */
export const avatarFromCrop = (bitmap, view) => {
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  drawCrop(canvas.getContext('2d'), bitmap, view, SIZE)
  for (let quality = 0.9; quality >= 0.3; quality -= 0.1) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality)
    if (dataUrl.length <= MAX_LENGTH) return dataUrl
  }
  throw new Error('profile.photo.tooBig')
}
