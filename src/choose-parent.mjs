const origin = 'https://menumoir.weopendoers.org'

const scope = 'https://www.googleapis.com/auth/drive.file'
const folder = 'application/vnd.google-apps.folder'
const cancelText = 'Folder selection canceled. Choose OpenDoers to continue syncing.'
const failure = 'Google did not confirm the folder. Try again.'
const retry = message => Object.assign(Error(message), { pickAgain: true })
const hex = data => Array.from(new Uint8Array(data), n => n.toString(16).padStart(2, '0')).join('')
const hash = text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

// A separate online-only grant lets Google show files outside this app's
// drive.file view. The existing journal session never leaves this tab.
export async function folderRequest(client) {
  const verifier = hex(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = btoa(String.fromCharCode(...new Uint8Array(await hash(verifier))))
    .replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '')
  const state = 'mm-folder-' + hex(await hash('menumoir:folder:' + verifier))
  const params = new URLSearchParams({
    client_id: client, redirect_uri: origin + '/oauth-return', response_type: 'code',
    scope, include_granted_scopes: 'false', access_type: 'online', prompt: 'consent',
    trigger_onepick: 'true', allow_folder_selection: 'true', mimetypes: folder,
    state, code_challenge: challenge, code_challenge_method: 'S256'
  })
  return { state, verifier, url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params }
}

export async function confirmFolder({ state, verifier }, data, token, signal, send = fetch) {
  signal.throwIfAborted()
  if (data?.state !== state || !/^[a-zA-Z0-9_-]{1,256}$/.test(data.id || '') ||
      typeof data.id !== 'string' || typeof data.code !== 'string' || !/^[!-~]{1,4096}$/.test(data.code))
    throw Error(cancelText)
  const options = { cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]) }
  try {
    const current = await send('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)', {
      ...options, headers: { Authorization: 'Bearer ' + token }
    })
    const user = current.ok && (await current.json()).user, owner = user?.permissionId
    if (typeof owner !== 'string' || !owner) throw Error()
    signal.throwIfAborted()
    const result = await send('/oauth/session', { ...options, method: 'POST', referrerPolicy: 'strict-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderSelection: true, verifier, code: data.code }) })
    if (!result.ok) throw Error()
    if ((await result.json()).accountId !== owner)
      throw retry('That folder is in a different Google account. Choose the folder in ' + (user.emailAddress || 'the account you connected') + '.')
    signal.throwIfAborted()
    return data.id
  } catch (error) {
    signal.throwIfAborted()
    throw error.pickAgain ? error : retry(failure)
  }
}

// Shows the previous problem, if any, inside the folder step.
export async function chooseParent(token, signal, clientId, problem) {
  if (location.origin !== origin || !clientId || !window.BroadcastChannel)
    throw Error('Open Menumoir on its official site in an up-to-date browser to select a Drive folder.')
  while (true) {
    const attempt = await folderRequest(clientId)
    signal.throwIfAborted()
    const data = await promptFolder(attempt, signal, problem)
    try { return await confirmFolder(attempt, data, token, signal) }
    catch (error) {
      if (!error.pickAgain) throw error
      problem = error.message
    }
  }
}

function promptFolder({ state, url }, signal, problem) {
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel(state)
    const dialog = document.createElement('dialog')
    dialog.className = 'drive-destination'
    dialog.setAttribute('aria-labelledby', 'drive-destination-title')
    function add(tag, text, parent = dialog) {
      const el = document.createElement(tag)
      el.textContent = text
      parent.append(el)
      return el
    }
    add('h2', 'Choose your OpenDoers folder').id = 'drive-destination-title'
    if (problem) {
      const alert = add('p', problem)
      alert.className = 'error'
      alert.setAttribute('role', 'alert')
    }
    add('p', 'Select OpenDoers directly in My Drive using the same Google account. Google will ask you to allow Menumoir to use this folder.')
    const help = add('p', 'No OpenDoers folder yet? ')
    const link = add('a', 'Open My Drive', help)
    link.href = 'https://drive.google.com/drive/my-drive'
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    help.append(' and check first. If it’s missing, create one private folder named OpenDoers, then return here.')
    const status = add('p', 'Google opens in a new tab.')
    status.setAttribute('role', 'status')
    const actions = add('div', '')
    const cancel = add('button', 'Cancel', actions)
    const choose = add('button', 'Choose folder', actions)
    cancel.className = 'outline'
    choose.className = 'primary'
    choose.autofocus = true
    let waiting = false
    const deadline = Date.now() + 300000
    const timeout = () => finish(null, 'Folder selection expired. Try again and allow new tabs.')
    const timer = setTimeout(timeout, 300000)
    function finish(data, error = cancelText) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      window.removeEventListener('pagehide', abort)
      channel.close()
      dialog.oncancel = dialog.onclose = null
      dialog.close()
      dialog.remove()
      if (data) resolve(data)
      else reject(Error(error))
    }
    const abort = () => finish(null)
    signal.addEventListener('abort', abort, { once: true })
    window.addEventListener('pagehide', abort, { once: true })
    cancel.onclick = dialog.oncancel = dialog.onclose = abort
    channel.onmessage = ({ data }) => {
      if (!waiting || data?.state !== state) return
      if (Date.now() >= deadline) return timeout()
      finish(data)
    }
    choose.onclick = () => {
      if (Date.now() >= deadline) return timeout()
      waiting = true
      choose.disabled = true
      status.textContent = 'Finish in the Google tab. If it didn’t open, allow new tabs, cancel and try again.'
      cancel.focus()
      try { window.open(url, '_blank', 'noopener,noreferrer') } catch { finish(null, failure) }
    }
    document.body.append(dialog)
    try { dialog.showModal() } catch { finish(null, failure) }
  })
}
