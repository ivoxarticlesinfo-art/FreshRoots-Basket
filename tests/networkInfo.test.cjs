const assert = require('node:assert/strict')
const test = require('node:test')
const { getNetworkAddresses, isPrivateOrVpnIPv4 } = require('../computer/networkInfo.cjs')

test('recognizes private and VPN IPv4 addresses only', () => {
  assert.equal(isPrivateOrVpnIPv4('10.0.0.4'), true)
  assert.equal(isPrivateOrVpnIPv4('172.20.1.5'), true)
  assert.equal(isPrivateOrVpnIPv4('192.168.1.20'), true)
  assert.equal(isPrivateOrVpnIPv4('100.100.10.2'), true)
  assert.equal(isPrivateOrVpnIPv4('8.8.8.8'), false)
  assert.equal(isPrivateOrVpnIPv4('169.254.1.2'), false)
  assert.equal(isPrivateOrVpnIPv4('172.32.0.1'), false)
  assert.equal(isPrivateOrVpnIPv4('256.1.1.1'), false)
})

test('lists non-internal private IPv4 addresses with their interface names', () => {
  const interfaces = {
    Ethernet: [
      { address: '192.168.1.25', family: 'IPv4', internal: false },
      { address: 'fe80::1', family: 'IPv6', internal: false },
      { address: '127.0.0.1', family: 'IPv4', internal: true },
    ],
    VPN: [
      { address: '100.96.4.3', family: 4, internal: false },
      { address: '8.8.8.8', family: 'IPv4', internal: false },
    ],
    Disconnected: null,
  }

  assert.deepEqual(getNetworkAddresses(interfaces), [
    { interfaceName: 'Ethernet', address: '192.168.1.25' },
    { interfaceName: 'VPN', address: '100.96.4.3' },
  ])
})
