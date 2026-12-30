const RPC_AUTHORITIES = new Set(['loopback', 'trusted-host']);

/**
 * Resolve the browser authority accepted by an IM management RPC channel.
 * By default, use the browser authentication and Host/Origin trust checks
 * already enforced by Harness before it dispatches a management Fetch route.
 */
export function resolveRpcAuthority(value) {
  if (value === undefined) return 'trusted-host';
  if (RPC_AUTHORITIES.has(value)) return value;
  throw new TypeError('dsh-im rpcAuthority must be "loopback" or "trusted-host"');
}

function isLoopbackAuthority(authority) {
  if (typeof authority !== 'string' || !authority) return false;
  try {
    const url = new URL(`http://${authority}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
    const hostname = url.hostname.replace(/\.$/, '');
    return hostname === 'localhost' || hostname === '[::1]'
      || /^127\.\d+\.\d+\.\d+$/.test(hostname);
  } catch { return false; }
}

/** Same Host/Origin loopback rule as management-rpc, for raw WebServer requests. */
export function isLoopbackNodeRequest(request) {
  if (!request?.headers) return false;
  const host = request.headers.host;
  if (!isLoopbackAuthority(Array.isArray(host) ? host[0] : host)) return false;
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  const value = Array.isArray(origin) ? origin[0] : origin;
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && isLoopbackAuthority(url.host);
  } catch { return false; }
}
