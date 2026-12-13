// OpenID Connect sign-in (authorization code flow with PKCE). Works with any
// standards-compliant provider: Microsoft Entra ID, Okta, Google, Auth0,
// Keycloak, and so on. No dependencies: discovery, the token exchange and ID
// token verification use fetch and node:crypto.
//
// Only active when AUTH_PROVIDER=oidc. The routes in routes/auth.js drive it:
//   /api/auth/oidc/start     → redirect to the provider
//   /api/auth/oidc/callback  → exchange the code, verify the ID token
import crypto from 'crypto'

const DISCOVERY_TTL_MS = 60 * 60 * 1000
const JWKS_REFRESH_MIN_MS = 60 * 1000
const CLOCK_SKEW_S = 120

export class OidcError extends Error {
  constructor (code, detail = '') {
    super(detail || code)
    this.code = code
  }
}

const b64url = buf => Buffer.from(buf).toString('base64url')
export const randomToken = () => b64url(crypto.randomBytes(32))
export const pkceChallenge = verifier => b64url(crypto.createHash('sha256').update(verifier).digest())

const ALGS = {
  RS256: { hash: 'sha256' },
  RS384: { hash: 'sha384' },
  RS512: { hash: 'sha512' },
  PS256: { hash: 'sha256', padding: crypto.constants.RSA_PKCS1_PSS_PADDING },
  ES256: { hash: 'sha256', dsaEncoding: 'ieee-p1363' },
  ES384: { hash: 'sha384', dsaEncoding: 'ieee-p1363' }
}

const decodePart = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))

// Verifies signature and claims. Throws OidcError('invalid_token', why).
export const verifyIdToken = (token, { jwks, issuer, clientId, nonce, nowS }) => {
  const parts = String(token || '').split('.')
  if (parts.length !== 3) throw new OidcError('invalid_token', 'malformed')
  let header = null
  let claims = null
  try {
    header = decodePart(parts[0])
    claims = decodePart(parts[1])
  } catch (err) {
    throw new OidcError('invalid_token', 'malformed')
  }
  const alg = ALGS[header.alg]
  if (!alg) throw new OidcError('invalid_token', `alg ${header.alg} not accepted`)
  const jwk = (jwks || []).find(k => (header.kid ? k.kid === header.kid : true) && (!k.use || k.use === 'sig'))
  if (!jwk) throw new OidcError('unknown_key', `no key ${header.kid || ''}`)
  let ok = false
  try {
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
    const keyOpts = { key, ...(alg.padding ? { padding: alg.padding, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST } : {}), ...(alg.dsaEncoding ? { dsaEncoding: alg.dsaEncoding } : {}) }
    ok = crypto.verify(alg.hash, Buffer.from(`${parts[0]}.${parts[1]}`), keyOpts, Buffer.from(parts[2], 'base64url'))
  } catch (err) {
    ok = false
  }
  if (!ok) throw new OidcError('invalid_token', 'bad signature')
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (claims.iss !== issuer) throw new OidcError('invalid_token', 'issuer mismatch')
  if (!aud.includes(clientId)) throw new OidcError('invalid_token', 'audience mismatch')
  if (aud.length > 1 && claims.azp && claims.azp !== clientId) throw new OidcError('invalid_token', 'azp mismatch')
  if (!Number.isFinite(claims.exp) || claims.exp + CLOCK_SKEW_S < nowS) throw new OidcError('invalid_token', 'expired')
  if (Number.isFinite(claims.nbf) && claims.nbf - CLOCK_SKEW_S > nowS) throw new OidcError('invalid_token', 'not yet valid')
  if (!nonce || claims.nonce !== nonce) throw new OidcError('invalid_token', 'nonce mismatch')
  if (typeof claims.sub !== 'string' || !claims.sub) throw new OidcError('invalid_token', 'no subject')
  return claims
}

const looksLikeEmail = value => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

// The parts of the ID token Lathe uses.
//
// The email decides whether someone is a team member or a listed admin, so
// it must be one the provider vouches for: `email` with email_verified true.
// Some single-tenant providers (Microsoft Entra ID) don't send
// email_verified, and put the address only in preferred_username or upn;
// those are used only when the operator sets OIDC_TRUST_EMAIL=true, which is
// safe only when the provider's admins control every address.
// Without a usable email, the person still signs in, as a requester.
const isVerified = value => value === true || value === 'true'

export const profileFrom = (claims, { departmentClaim = '', trustEmail = false } = {}) => {
  const candidates = trustEmail ? [claims.email, claims.preferred_username, claims.upn] : [isVerified(claims.email_verified) ? claims.email : null]
  const email = candidates.find(looksLikeEmail) || ''
  const given = [claims.given_name, claims.family_name].filter(Boolean).join(' ')
  return {
    iss: claims.iss,
    sub: claims.sub,
    email: email.toLowerCase(),
    name: String(claims.name || given || email.split('@')[0] || 'New user').slice(0, 60),
    department: departmentClaim && typeof claims[departmentClaim] === 'string' ? claims[departmentClaim] : ''
  }
}

export const createOidcClient = ({ issuer, clientId, clientSecret, redirectUri, scopes = 'openid profile email', tokenAuth = 'basic', timeoutMs = 10000, logger, fetchImpl = (...args) => fetch(...args), clock = () => Date.now() }) => {
  const base = issuer.replace(/\/$/, '')
  let discovery = null
  let discoveredAt = 0
  let jwks = null
  let jwksAt = 0

  const getJson = async (url, init = {}) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new OidcError('provider_error', `${res.status} ${body?.error || ''}`.trim())
      return body
    } catch (err) {
      if (err instanceof OidcError) throw err
      throw new OidcError('provider_unreachable', err.name === 'AbortError' ? 'timeout' : err.message)
    } finally {
      clearTimeout(timer)
    }
  }

  const discover = async () => {
    if (!discovery || clock() - discoveredAt > DISCOVERY_TTL_MS) {
      const doc = await getJson(`${base}/.well-known/openid-configuration`)
      if (!doc?.authorization_endpoint || !doc?.token_endpoint || !doc?.jwks_uri) throw new OidcError('provider_error', 'incomplete discovery document')
      // The issuer in tokens must be the one configured, exactly.
      if (doc.issuer && doc.issuer.replace(/\/$/, '') !== base) throw new OidcError('provider_error', 'discovery issuer does not match OIDC_ISSUER')
      discovery = doc
      discoveredAt = clock()
    }
    return discovery
  }

  const keys = async ({ force = false } = {}) => {
    if (!jwks || (force && clock() - jwksAt > JWKS_REFRESH_MIN_MS)) {
      const doc = await getJson((await discover()).jwks_uri)
      jwks = Array.isArray(doc?.keys) ? doc.keys : []
      jwksAt = clock()
    }
    return jwks
  }

  const authorizationUrl = async ({ state, nonce, verifier }) => {
    const url = new URL((await discover()).authorization_endpoint)
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: scopes,
      state,
      nonce,
      code_challenge: pkceChallenge(verifier),
      code_challenge_method: 'S256'
    }).toString()
    return url.toString()
  }

  // Returns the verified profile. Throws OidcError.
  const exchange = async ({ code, verifier, nonce }) => {
    const doc = await discover()
    const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier })
    const headers = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }
    if (tokenAuth === 'post') {
      form.set('client_id', clientId)
      form.set('client_secret', clientSecret)
    } else {
      headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`).toString('base64')}`
    }
    const tokens = await getJson(doc.token_endpoint, { method: 'POST', headers, body: form.toString() })
    if (!tokens?.id_token) throw new OidcError('provider_error', 'no id_token in token response')
    const nowS = Math.floor(clock() / 1000)
    let claims = null
    try {
      claims = verifyIdToken(tokens.id_token, { jwks: await keys(), issuer: doc.issuer || base, clientId, nonce, nowS })
    } catch (err) {
      // Keys rotate: refetch once and try again.
      if (err.code !== 'unknown_key') throw err
      claims = verifyIdToken(tokens.id_token, { jwks: await keys({ force: true }), issuer: doc.issuer || base, clientId, nonce, nowS })
    }
    logger?.info('auth.oidc.verified', { iss: claims.iss })
    return claims
  }

  return { authorizationUrl, exchange, discover }
}
