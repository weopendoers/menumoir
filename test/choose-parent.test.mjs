import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { confirmFolder, folderRequest } from '../src/choose-parent.mjs'
import { onRequest } from '../functions/oauth-return.js'
import { session } from '../functions/oauth/session.js'

const site = 'https://menumoir.weopendoers.org'
const client = '123-test.apps.googleusercontent.com'
const env = { GOOGLE_CLIENT_ID: client, GOOGLE_CLIENT_SECRET: 'fictional' }
const scope = 'https://www.googleapis.com/auth/drive.file'
const mockToken = 'test-original'
const reply = { code: 'one-use/code', picked_file_ids: 'publisher-id' }

async function callback(state, fields) {
  const query = new URLSearchParams({ state, ...fields })
  const request = new Request(site + '/oauth-return?' + query)
  const result = onRequest({ request, env, next: () => null })
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer')
  const html = await result.text()
  assert.ok(!html.includes(state) && !html.includes(reply.code) && !html.includes(reply.picked_file_ids))
  const [, nonce, script] = html.match(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/)
  assert.ok(result.headers.get('content-security-policy').includes("'nonce-" + nonce + "'"))
  let message, cleared = false
  runInNewContext(script, {
    URLSearchParams, location: { search: '?' + query }, window: { close() {} },
    history: { replaceState(a, b, url) { cleared = url === '/oauth-return' } },
    BroadcastChannel: class {
      constructor(name) { assert.equal(name, state) }
      postMessage(data) { assert.ok(cleared); message = data }
      close() {}
    }
  })
  return message
}

test('folder selection uses an isolated PKCE grant and checks the original account', async () => {
  const attempt = await folderRequest(client)
  const { state, verifier } = attempt
  const url = new URL(attempt.url), q = url.searchParams
  assert.notEqual(state, (await folderRequest(client)).state)
  assert.equal(url.origin, 'https://accounts.google.com')
  assert.equal(q.get('state'), state)
  assert.equal(q.get('redirect_uri'), site + '/oauth-return')
  assert.equal(q.get('scope'), scope)
  assert.equal(q.get('prompt'), 'consent')
  assert.equal(q.get('access_type'), 'online')
  assert.equal(q.get('include_granted_scopes'), 'false')
  assert.equal(q.get('trigger_onepick'), 'true')
  assert.equal(q.get('allow_folder_selection'), 'true')
  assert.equal(q.get('mimetypes'), 'application/vnd.google-apps.folder')
  assert.equal(q.get('code_challenge_method'), 'S256')
  assert.equal(q.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'))
  const data = await callback(state, reply)
  let selectedOwner = 'active'
  async function send(target, options) {
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    if (target === 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)') {
      assert.equal(options.headers.Authorization, 'Bearer ' + mockToken)
      return Response.json({ user: { permissionId: 'active', emailAddress: 'chosen@example.invalid' } })
    }
    assert.equal(target, '/oauth/session')
    assert.ok(!options.body.includes(mockToken) && !options.body.includes(data.id))
    const request = new Request(site + target, { method: 'POST', body: options.body,
      headers: { ...options.headers, Origin: site } })
    const response = await session(request, env, async (endpoint, init) => {
      if (endpoint === 'https://oauth2.googleapis.com/token') {
        assert.equal(init.body.get('code_verifier'), verifier)
        assert.equal(init.body.get('redirect_uri'), q.get('redirect_uri'))
        assert.equal(init.body.get('code'), reply.code)
        return Response.json({ scope, access_token: 'fixture', token_type: 'Bearer', expires_in: 300 })
      }
      assert.ok(endpoint.startsWith('https://www.googleapis.com/drive/v3/about?'))
      return Response.json({ user: { permissionId: selectedOwner, emailAddress: 'fixture@example.invalid' } })
    })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.clone().json(), { accountId: selectedOwner })
    return response
  }
  const check = () => confirmFolder(attempt, data, mockToken, new AbortController().signal, send)
  assert.equal(await check(), 'publisher-id')
  selectedOwner = 'other'
  await assert.rejects(check(), { pickAgain: true, message: /different Google account\. Choose the folder in chosen@example\.invalid/ })
})

test('denial, missing or mixed selections and stale callbacks never submit codes', async () => {
  const attempt = await folderRequest(client)
  const { state } = attempt
  let calls = 0
  const controller = new AbortController()
  const check = data => confirmFolder(attempt, data, mockToken, controller.signal, async () => { calls++ })
  for (const fields of [{ ...reply, error: 'access_denied' }, { code: 'sample' },
    { ...reply, picked_file_ids: 'first,second' }, { ...reply, code: '' }])
    await assert.rejects(check(await callback(state, fields)), /canceled/)
  await assert.rejects(check(await callback((await folderRequest(client)).state, reply)), /canceled/)
  controller.abort()
  await assert.rejects(check(await callback(state, reply)), { name: 'AbortError' })
  assert.equal(calls, 0)
})
