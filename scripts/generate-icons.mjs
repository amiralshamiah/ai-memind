// Generates PWA icons from one SVG source. Run: npm run icons
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const mark = (stroke) => `
  <path d="M16 45V27c0-4 3-7 7-7s7 3 7 7v18M30 27c0-4 3-7 7-7s7 3 7 7v18"
        fill="none" stroke="${stroke}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="48" cy="17" r="4" fill="${stroke}"/>`

const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="18" fill="#0F6B4F"/>${mark('#FFFFFF')}</svg>`

// Maskable: full-bleed background, mark inside the 80% safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="#0F6B4F"/>
  <g transform="translate(12.8 12.8) scale(0.6)">${mark('#FFFFFF')}</g></svg>`

// Apple touch icon: square, iOS rounds it.
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="#0F6B4F"/>
  <g transform="translate(6.4 6.4) scale(0.8)">${mark('#FFFFFF')}</g></svg>`

await mkdir('public/icons', { recursive: true })
await writeFile('public/favicon.svg', rounded.trim() + '\n')
const out = [
  [rounded, 192, 'public/icons/icon-192.png'],
  [rounded, 512, 'public/icons/icon-512.png'],
  [maskable, 512, 'public/icons/icon-maskable-512.png'],
  [square, 180, 'public/apple-touch-icon.png'],
]
for (const [svg, size, file] of out) {
  await sharp(Buffer.from(svg), { density: 600 }).resize(size, size).png().toFile(file)
  console.log('wrote', file)
}
