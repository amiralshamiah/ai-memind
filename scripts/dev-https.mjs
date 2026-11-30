// Development over HTTPS in the local network (phones allow microphone and camera only on secure pages).
// Creates a local self-signed certificate for this computer's address once, then starts Vite with it.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'

const ip = Object.values(networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address
if (!ip) {
  console.error('No network address found. Is Wi-Fi on?')
  process.exit(1)
}
mkdirSync('.cert', { recursive: true })
const stamp = '.cert/ip.txt'
if (!existsSync('.cert/cert.pem') || !existsSync(stamp) || readFileSync(stamp, 'utf8') !== ip) {
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365',
    '-keyout', '.cert/key.pem', '-out', '.cert/cert.pem',
    '-subj', '/CN=MeMind Entwicklung',
    '-addext', `subjectAltName=IP:${ip},DNS:localhost,IP:127.0.0.1`,
  ], { stdio: 'ignore' })
  writeFileSync(stamp, ip)
}
console.log(`\n  MeMind über HTTPS:  https://${ip}:5173\n  (Beim ersten Öffnen die Zertifikatswarnung bestätigen.)\n`)
spawn('npx', ['vite', '--host'], { stdio: 'inherit', env: { ...process.env, MEMIND_HTTPS: '1' } }).on('exit', (code) => process.exit(code ?? 0))
