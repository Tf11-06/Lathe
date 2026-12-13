// A tiny OpenID Connect provider on localhost, for browser tests only. It
// signs everyone in as `user` without asking, the way a provider would after
// a successful login. Nothing here is a real identity service.
import http from 'http'
import crypto from 'crypto'

export const startFakeIdp = async ({ port, clientId, clientSecret, user }) => {
  const issuer = `http://127.0.0.1:${port}`
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'e2e', use: 'sig', alg: 'RS256' }
  const codes = new Map()
  const enc = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')

  const sign = claims => {
    const data = `${enc({ alg: 'RS256', kid: 'e2e', typ: 'JWT' })}.${enc(claims)}`
    return `${data}.${crypto.sign('sha256', Buffer.from(data), privateKey).toString('base64url')}`
  }

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers })
    res.end(JSON.stringify(body))
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, issuer)
    if (url.pathname === '/.well-known/openid-configuration') {
      send(res, 200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys` })
    } else if (url.pathname === '/keys') {
      send(res, 200, { keys: [jwk] })
    } else if (url.pathname === '/authorize') {
      const q = url.searchParams
      const code = crypto.randomBytes(12).toString('hex')
      codes.set(code, { nonce: q.get('nonce'), challenge: q.get('code_challenge') })
      const back = new URL(q.get('redirect_uri'))
      back.searchParams.set('code', code)
      back.searchParams.set('state', q.get('state'))
      res.writeHead(302, { location: back.toString() })
      res.end()
    } else if (url.pathname === '/token' && req.method === 'POST') {
      let body = ''
      req.on('data', chunk => { body += chunk })
      req.on('end', () => {
        const form = new URLSearchParams(body)
        const grant = codes.get(form.get('code'))
        const expected = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`
        const challenge = crypto.createHash('sha256').update(form.get('code_verifier') || '').digest('base64url')
        codes.delete(form.get('code'))
        if (!grant || req.headers.authorization !== expected || challenge !== grant.challenge) return send(res, 400, { error: 'invalid_grant' })
        const now = Math.floor(Date.now() / 1000)
        send(res, 200, { token_type: 'Bearer', id_token: sign({ iss: issuer, aud: clientId, iat: now, exp: now + 300, nonce: grant.nonce, ...user }) })
      })
    } else {
      send(res, 404, { error: 'not_found' })
    }
  })
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  return { issuer, close: () => new Promise(resolve => server.close(resolve)) }
}
