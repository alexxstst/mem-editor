import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const home = join(homedir(), '.mem-editor-signing')
const key = join(home, 'ed25519.pem')
const pin = join(root, 'src-tauri', 'update.pub')
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const release = join(root, 'release', 'v' + version)
const publicHex = (k) => Buffer.from(k.export({ format: 'jwk' }).x, 'base64url').toString('hex')

if (process.argv[2] === '--init') {
  if (existsSync(pin) || existsSync(key)) throw Error('Refusing to overwrite an existing signing key')
  if (!existsSync(home)) {
    if (process.platform === 'win32') throw Error('Create a private signing directory first')
    mkdirSync(home, { mode: 0o700 })
  }
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  writeFileSync(key, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
  writeFileSync(pin, publicHex(publicKey) + '\n', { flag: 'wx' })
  console.log('Created the release key and pinned its public key.')
} else {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Only stable versions may be signed')
  const privateKey = createPrivateKey(readFileSync(key))
  const pub = createPublicKey(privateKey)
  if (publicHex(pub) !== readFileSync(pin, 'utf8').trim()) throw Error('Signing key does not match')
  const digest = (file) =>
    createHash('sha256')
      .update(readFileSync(join(release, file)))
      .digest('hex')
  const payload = JSON.stringify({
    version,
    windows: digest('mem-editor-windows-x64.zip'),
    linux: digest('mem-editor-linux-x64.tar.gz'),
  })
  const data = Buffer.from('mem-editor-update-v1\n' + payload)
  const signature = sign(null, data, privateKey)
  if (!verify(null, data, pub, signature)) throw Error('Failed to verify signature')
  const envelope = JSON.stringify({ payload, signature: signature.toString('hex') })
  writeFileSync(join(release, 'update.json'), envelope + '\n')
  console.log('Signed v' + version + ' for Windows and Linux x64.')
}
