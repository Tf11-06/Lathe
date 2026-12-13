// Session cookies, shared by every sign-in provider. After a provider has
// proved who someone is (the demo picker, or an OpenID Connect sign-in), the
// server issues an HMAC-signed, HttpOnly, SameSite=Lax cookie holding their
// directory id, so a browser can't claim to be someone else by editing it.
import crypto from 'crypto'

export const COOKIE_NAME = 'lathe_session'
export const MAX_AGE_S = 60 * 60 * 12

export const sign = (payload, secret) => crypto.createHmac('sha256', secret).update(payload).digest('base64url')

const safeEqual = (a, b) => Buffer.byteLength(a) === Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))

// Signs any small JSON value: `<base64url json>.<mac>`.
export const sealJson = (value, secret) => {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${payload}.${sign(payload, secret)}`
}

// Returns the value, or null when the mac is wrong or the text is garbled.
export const openJson = (sealed, secret) => {
  const [payload, mac] = String(sealed || '').split('.')
  let data = null
  try {
    data = payload && mac && safeEqual(mac, sign(payload, secret)) ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : null
  } catch (err) {
    data = null
  }
  return data
}

export const encodeSession = (userId, secret, now = Date.now()) => sealJson({ uid: userId, iat: Math.floor(now / 1000) }, secret)

export const decodeSession = (value, secret, now = Date.now()) => {
  const data = openJson(value, secret)
  const fresh = data && Number.isInteger(data.iat) && (Math.floor(now / 1000) - data.iat) < MAX_AGE_S
  return fresh && typeof data.uid === 'string' ? data.uid : null
}

// A malformed cookie (bad percent-encoding) reads as absent, never a 500.
export const readCookie = (header, name) => {
  const part = String(header || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`))
  let value = ''
  try {
    value = part ? decodeURIComponent(part.slice(name.length + 1)) : ''
  } catch (err) {
    value = ''
  }
  return value
}

export const cookie = (name, value, { maxAgeS, path = '/', secure = false, clear = false } = {}) => [
  `${name}=${clear ? '' : encodeURIComponent(value)}`,
  `Path=${path}`,
  'HttpOnly',
  'SameSite=Lax',
  ...(secure ? ['Secure'] : []),
  `Max-Age=${clear ? 0 : maxAgeS}`
].join('; ')

export const sessionCookie = (value, { clear = false, secure = false } = {}) => cookie(COOKIE_NAME, value, { maxAgeS: MAX_AGE_S, clear, secure })

// provider: 'demo' or 'oidc'. Only the way someone proves who they are
// differs; resolving the cookie to a person is the same.
export const createSessionAuth = ({ secret, directory, provider = 'demo', secure = false, allowTestHeader = false }) => ({
  name: provider,
  secure,
  // Returns the signed-in person or null. The x-mock-user header exists only
  // for automated tests (NODE_ENV=test) and is ignored otherwise.
  resolveUser: req => {
    const headerUser = allowTestHeader ? req.get('x-mock-user') : ''
    const uid = headerUser || decodeSession(readCookie(req.headers.cookie, COOKIE_NAME), secret)
    const person = uid ? directory.get(uid) : null
    // Archived accounts keep their history but can no longer sign in.
    return person && !person.archived ? person : null
  },
  loginCookie: userId => sessionCookie(encodeSession(userId, secret), { secure }),
  logoutCookie: () => sessionCookie('', { clear: true, secure })
})
