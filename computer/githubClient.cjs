const apiBaseUrl = 'https://api.github.com'
const deviceCodeUrl = 'https://github.com/login/device/code'
const tokenUrl = 'https://github.com/login/oauth/access_token'

function validateClientId(clientId) {
  if (typeof clientId !== 'string' || !/^[A-Za-z0-9._-]{8,128}$/.test(clientId)) {
    throw new Error('Enter a valid GitHub OAuth client ID.')
  }
  return clientId
}

function getPublicCloneUrl(selection) {
  if (
    typeof selection !== 'object'
    || selection === null
    || typeof selection.fullName !== 'string'
    || !/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(selection.fullName)
    || selection.fullName.split('/').some((part) => part === '.' || part === '..')
    || typeof selection.cloneUrl !== 'string'
  ) {
    throw new Error('Select a valid public GitHub repository to clone.')
  }
  let cloneUrl
  try {
    cloneUrl = new URL(selection.cloneUrl)
  } catch {
    throw new Error('AIYA can clone only public repositories hosted at github.com.')
  }
  const expectedPath = `/${selection.fullName}.git`
  if (
    cloneUrl.protocol !== 'https:'
    || cloneUrl.hostname !== 'github.com'
    || cloneUrl.port
    || cloneUrl.username
    || cloneUrl.password
    || cloneUrl.search
    || cloneUrl.hash
    || cloneUrl.pathname.toLowerCase() !== expectedPath.toLowerCase()
  ) {
    throw new Error('AIYA can clone only public repositories hosted at github.com.')
  }
  return cloneUrl.toString()
}

function getPublicRepositoryUrl(fullName, value) {
  if (typeof fullName !== 'string' || typeof value !== 'string') return ''
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:'
      || url.hostname !== 'github.com'
      || url.port
      || url.username
      || url.password
      || url.search
      || url.hash
      || url.pathname.toLowerCase() !== `/${fullName}`.toLowerCase()
    ) return ''
    return url.toString()
  } catch {
    return ''
  }
}

function getErrorMessage(payload, fallback) {
  if (payload && typeof payload.error_description === 'string') return payload.error_description.slice(0, 500)
  if (payload && typeof payload.message === 'string') return payload.message.slice(0, 500)
  return fallback
}

function createGitHubClient(fetchImpl) {
  if (typeof fetchImpl !== 'function') throw new TypeError('An HTTP fetch implementation is required.')

  async function postTokenForm(url, fields) {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    })
    let payload
    try {
      payload = await response.json()
    } catch {
      throw new Error('GitHub returned an invalid authorization response.')
    }
    if (!response.ok) throw new Error(getErrorMessage(payload, `GitHub returned HTTP ${response.status}.`))
    return payload
  }

  async function startDeviceFlow(clientId) {
    const payload = await postTokenForm(deviceCodeUrl, { client_id: validateClientId(clientId) })
    if (
      typeof payload.device_code !== 'string'
      || typeof payload.user_code !== 'string'
      || typeof payload.verification_uri !== 'string'
      || typeof payload.expires_in !== 'number'
      || typeof payload.interval !== 'number'
    ) {
      throw new Error(getErrorMessage(payload, 'GitHub returned an incomplete device authorization response.'))
    }
    const verificationUri = new URL(payload.verification_uri)
    if (verificationUri.protocol !== 'https:' || verificationUri.hostname !== 'github.com' || verificationUri.pathname !== '/login/device') {
      throw new Error('GitHub returned an unexpected device verification address.')
    }
    return {
      deviceCode: payload.device_code,
      userCode: payload.user_code,
      verificationUri: verificationUri.toString(),
      expiresIn: Math.min(payload.expires_in, 1800),
      interval: Math.max(payload.interval, 5),
    }
  }

  async function pollDeviceFlow(clientId, deviceCode) {
    const payload = await postTokenForm(tokenUrl, {
      client_id: validateClientId(clientId),
      device_code: deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    })
    if (payload.error === 'authorization_pending') return { status: 'pending' }
    if (payload.error === 'slow_down') {
      return {
        status: 'pending',
        interval: typeof payload.interval === 'number' ? Math.min(payload.interval, 60) : undefined,
      }
    }
    if (payload.error === 'expired_token') return { status: 'expired' }
    if (payload.error === 'access_denied') return { status: 'denied' }
    if (typeof payload.access_token !== 'string' || payload.access_token.length < 20 || payload.access_token.length > 4096) {
      throw new Error(getErrorMessage(payload, 'GitHub did not return an access token.'))
    }
    return { status: 'authorized', token: payload.access_token }
  }

  async function getUser(token) {
    const response = await fetchImpl(`${apiBaseUrl}/user`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'AIYA',
      },
    })
    let payload
    try {
      payload = await response.json()
    } catch {
      throw new Error('GitHub returned an invalid account profile.')
    }
    if (!response.ok) throw new Error(getErrorMessage(payload, `GitHub returned HTTP ${response.status}.`))
    if (typeof payload.login !== 'string' || typeof payload.id !== 'number') {
      throw new Error('GitHub returned an incomplete account profile.')
    }
    return {
      id: payload.id,
      login: payload.login,
      name: typeof payload.name === 'string' ? payload.name : payload.login,
      avatarUrl: typeof payload.avatar_url === 'string' ? payload.avatar_url : '',
      profileUrl: `https://github.com/${encodeURIComponent(payload.login)}`,
    }
  }

  async function listPublicRepositories(token) {
    const response = await fetchImpl(`${apiBaseUrl}/user/repos?visibility=public&affiliation=owner%2Ccollaborator%2Corganization_member&sort=updated&per_page=100`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'AIYA',
      },
    })
    let payload
    try {
      payload = await response.json()
    } catch {
      throw new Error('GitHub returned an invalid repository list.')
    }
    if (!response.ok) throw new Error(getErrorMessage(payload, `GitHub returned HTTP ${response.status}.`))
    if (!Array.isArray(payload)) throw new Error('GitHub returned an invalid repository list.')
    return payload.flatMap((repository) => {
      if (
        typeof repository !== 'object'
        || repository === null
        || repository.private !== false
        || typeof repository.id !== 'number'
        || typeof repository.full_name !== 'string'
        || typeof repository.html_url !== 'string'
        || typeof repository.clone_url !== 'string'
      ) return []
      const url = getPublicRepositoryUrl(repository.full_name, repository.html_url)
      let cloneUrl
      try {
        cloneUrl = getPublicCloneUrl({ fullName: repository.full_name, cloneUrl: repository.clone_url })
      } catch {
        return []
      }
      if (!url) return []
      return [{
        id: repository.id,
        fullName: repository.full_name,
        description: typeof repository.description === 'string' ? repository.description : '',
        url,
        cloneUrl,
        defaultBranch: typeof repository.default_branch === 'string' ? repository.default_branch : 'main',
        pushedAt: typeof repository.pushed_at === 'string' ? repository.pushed_at : '',
        language: typeof repository.language === 'string' ? repository.language : '',
        stars: Number.isSafeInteger(repository.stargazers_count) ? repository.stargazers_count : 0,
      }]
    })
  }

  return { startDeviceFlow, pollDeviceFlow, getUser, listPublicRepositories }
}

module.exports = { createGitHubClient, getPublicCloneUrl, validateClientId }
