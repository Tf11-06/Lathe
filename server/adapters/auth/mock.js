// Mock sign-in. The server issues an HMAC-signed, HttpOnly, SameSite=Lax
// cookie after someone picks an account on the demo sign-in screen, so a
// browser can't just claim to be someone else by editing a cookie.
//
// An SSO adapter (OIDC, or a Teams tab token) replaces this file and keeps
// the same resolveUser / loginCookie / logoutCookie surface. See
// docs/DEPLOYING.md.
import crypto from 'crypto'

export const COOKIE_NAME = 'lathe_session'
const MAX_AGE_S = 60 * 60 * 12

const sign = (payload, secret) => crypto.createHmac('sha256', secret).update(payload).digest('base64url')

export const encodeSession = (userId, secret, now = Date.now()) => {
  const payload = Buffer.from(JSON.stringify({ uid: userId, iat: Math.floor(now / 1000) })).toString('base64url')
  return `${payload}.${sign(payload, secret)}`
}

export const decodeSession = (value, secret, now = Date.now()) => {
  const [payload, mac] = String(value || '').split('.')
  const expected = payload ? sign(payload, secret) : ''
  const macOk = Boolean(mac) && Buffer.byteLength(mac) === Buffer.byteLength(expected) &&
    crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))
  let data = null
  try {
    data = macOk ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : null
  } catch (err) {
    data = null
  }
  const fresh = data && Number.isInteger(data.iat) && (Math.floor(now / 1000) - data.iat) < MAX_AGE_S
  return fresh && typeof data.uid === 'string' ? data.uid : null
}

// A malformed cookie (bad percent-encoding) reads as signed out, never a 500.
const readCookie = (header, name) => {
  const part = String(header || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`))
  let value = ''
  try {
    value = part ? decodeURIComponent(part.slice(name.length + 1)) : ''
  } catch (err) {
    value = ''
  }
  return value
}

export const sessionCookie = (value, { clear = false } = {}) => [
  `${COOKIE_NAME}=${clear ? '' : encodeURIComponent(value)}`,
  'Path=/',
  'HttpOnly',
  'SameSite=Lax',
  `Max-Age=${clear ? 0 : MAX_AGE_S}`
].join('; ')

export const createMockAuth = ({ secret, directory, allowTestHeader = false }) => ({
  name: 'mock',
  // Returns the signed-in person or null. The x-mock-user header exists only
  // for automated tests (NODE_ENV=test) and is ignored otherwise.
  resolveUser: req => {
    const headerUser = allowTestHeader ? req.get('x-mock-user') : ''
    const uid = headerUser || decodeSession(readCookie(req.headers.cookie, COOKIE_NAME), secret)
    const person = uid ? directory.get(uid) : null
    // Archived accounts keep their history but can no longer sign in.
    return person && !person.archived ? person : null
  },
  loginCookie: userId => sessionCookie(encodeSession(userId, secret)),
  logoutCookie: () => sessionCookie('', { clear: true })
})
