const os = require('node:os')

function isPrivateOrVpnIPv4(address) {
  if (typeof address !== 'string') return false
  const octets = address.split('.')
  if (
    octets.length !== 4
    || octets.some((octet) => !/^\d{1,3}$/.test(octet) || Number(octet) > 255)
  ) {
    return false
  }

  const [first, second] = octets.map(Number)
  return first === 10
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168)
    || (first === 100 && second >= 64 && second <= 127)
}

function getNetworkAddresses(interfaces = os.networkInterfaces()) {
  return Object.entries(interfaces).flatMap(([interfaceName, addresses]) => (
    (addresses ?? [])
      .filter(({ address, family, internal }) => (
        (family === 'IPv4' || family === 4)
        && internal === false
        && isPrivateOrVpnIPv4(address)
      ))
      .map(({ address }) => ({ interfaceName, address }))
  ))
}

module.exports = { getNetworkAddresses, isPrivateOrVpnIPv4 }
