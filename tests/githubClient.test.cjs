const assert = require('node:assert/strict')
const test = require('node:test')
const { createGitHubClient, getPublicCloneUrl, validateClientId } = require('../computer/githubClient.cjs')

test('validates public GitHub OAuth client IDs', () => {
  assert.equal(validateClientId('Iv1.0123456789abcdef'), 'Iv1.0123456789abcdef')
  assert.throws(() => validateClientId('short'), /valid GitHub OAuth client ID/)
})

test('allows cloning only the selected public GitHub repository over HTTPS', () => {
  const selection = {
    fullName: 'aiya-user/public-project',
    cloneUrl: 'https://github.com/aiya-user/public-project.git',
  }
  assert.equal(getPublicCloneUrl(selection), selection.cloneUrl)
  assert.throws(() => getPublicCloneUrl({ ...selection, cloneUrl: 'https://example.test/aiya-user/public-project.git' }), /only public repositories hosted at github.com/)
  assert.throws(() => getPublicCloneUrl({ ...selection, cloneUrl: 'http://github.com/aiya-user/public-project.git' }), /only public repositories hosted at github.com/)
  assert.throws(() => getPublicCloneUrl({ ...selection, cloneUrl: 'https://user@github.com/aiya-user/public-project.git' }), /only public repositories hosted at github.com/)
  assert.throws(() => getPublicCloneUrl({ ...selection, cloneUrl: 'https://github.com/aiya-user/other-project.git' }), /only public repositories hosted at github.com/)
  assert.throws(() => getPublicCloneUrl({ fullName: '../outside', cloneUrl: selection.cloneUrl }), /valid public GitHub repository/)
})

test('starts device authorization without requesting repository write scopes', async () => {
  let request
  const client = createGitHubClient(async (url, options) => {
    request = { url, options, body: new URLSearchParams(options.body) }
    return new Response(JSON.stringify({
      device_code: 'device-code-value',
      user_code: 'ABCD-EFGH',
      verification_uri: 'https://github.com/login/device',
      expires_in: 600,
      interval: 5,
    }), { status: 200 })
  })

  const result = await client.startDeviceFlow('Iv1.0123456789abcdef')

  assert.equal(request.url, 'https://github.com/login/device/code')
  assert.equal(request.body.get('client_id'), 'Iv1.0123456789abcdef')
  assert.equal(request.body.has('scope'), false)
  assert.equal(result.userCode, 'ABCD-EFGH')
  assert.equal(result.deviceCode, 'device-code-value')
})

test('handles device authorization pending and authorized responses', async () => {
  const responses = [
    { error: 'authorization_pending' },
    { access_token: 'gho_123456789012345678901234567890' },
  ]
  const client = createGitHubClient(async () => new Response(
    JSON.stringify(responses.shift()),
    { status: 200 },
  ))

  assert.deepEqual(await client.pollDeviceFlow('Iv1.0123456789abcdef', 'device-code'), { status: 'pending' })
  assert.deepEqual(await client.pollDeviceFlow('Iv1.0123456789abcdef', 'device-code'), {
    status: 'authorized',
    token: 'gho_123456789012345678901234567890',
  })
})

test('loads the linked GitHub profile and only returns public repositories', async () => {
  const client = createGitHubClient(async (url) => {
    if (url.endsWith('/user')) {
      return new Response(JSON.stringify({
        id: 8,
        login: 'aiya-user',
        name: 'AIYA User',
        avatar_url: 'https://avatars.githubusercontent.com/u/8',
      }), { status: 200 })
    }
    return new Response(JSON.stringify([
      {
        id: 1,
        full_name: 'aiya-user/public-project',
        html_url: 'https://github.com/aiya-user/public-project',
        clone_url: 'https://github.com/aiya-user/public-project.git',
        private: false,
        default_branch: 'main',
        stargazers_count: 7,
      },
      {
        id: 2,
        full_name: 'aiya-user/private-project',
        html_url: 'https://github.com/aiya-user/private-project',
        clone_url: 'https://github.com/aiya-user/private-project.git',
        private: true,
      },
      {
        id: 3,
        full_name: 'aiya-user/unsafe-link',
        html_url: 'javascript:alert(1)',
        clone_url: 'https://github.com/aiya-user/unsafe-link.git',
        private: false,
      },
      null,
    ]), { status: 200 })
  })

  assert.deepEqual(await client.getUser('token'), {
    id: 8,
    login: 'aiya-user',
    name: 'AIYA User',
    avatarUrl: 'https://avatars.githubusercontent.com/u/8',
    profileUrl: 'https://github.com/aiya-user',
  })
  assert.deepEqual(await client.listPublicRepositories('token'), [{
    id: 1,
    fullName: 'aiya-user/public-project',
    description: '',
    url: 'https://github.com/aiya-user/public-project',
    cloneUrl: 'https://github.com/aiya-user/public-project.git',
    defaultBranch: 'main',
    pushedAt: '',
    language: '',
    stars: 7,
  }])
})

test('rejects unsafe GitHub verification addresses and malformed API data', async () => {
  const badDeviceClient = createGitHubClient(async () => new Response(JSON.stringify({
    device_code: 'device-code-value',
    user_code: 'ABCD-EFGH',
    verification_uri: 'https://example.test/verify',
    expires_in: 600,
    interval: 5,
  }), { status: 200 }))
  await assert.rejects(badDeviceClient.startDeviceFlow('Iv1.0123456789abcdef'), /unexpected device verification address/)

  const badProfileClient = createGitHubClient(async () => new Response(JSON.stringify({ login: 'aiya-user' }), { status: 200 }))
  await assert.rejects(badProfileClient.getUser('token'), /incomplete account profile/)
})
