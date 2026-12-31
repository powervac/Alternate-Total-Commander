'use strict';
const net = require('net');
const dns = require('dns').promises;

/** an address of the network at home or in the office (or of this computer) */
function isPrivate(ip) {
  const a = String(ip).toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
  return net.isIPv4(a) ? /^(10|127|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\./.test(a) : net.isIPv6(a) && /^(::1$|f[cd]|fe[89ab])/.test(a);
}
async function inOwnNetwork(host) {
  const h = String(host).replace(/^\[|\]$/g, '');
  try { return net.isIP(h) ? isPrivate(h) : (await dns.lookup(h, { all: true })).every((x) => isPrivate(x.address)); } catch { return false; }
}

module.exports = { isPrivate, inOwnNetwork };
