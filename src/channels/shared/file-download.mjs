async function cancelResponseBody(response) {
  try {
    await response?.body?.cancel?.();
  } catch {
    // Preserve the original download failure.
  }
}

function hostedByMessagingPlatform(target, allowedHosts) {
  return !Array.isArray(allowedHosts) || allowedHosts.some((rule) => (
    typeof rule === 'string'
    && (target.hostname === rule
      || (rule.startsWith('.')
        && (target.hostname === rule.slice(1) || target.hostname.endsWith(rule))))
  ));
}

/**
 * Open a channel-hosted ordinary file as a stream.
 *
 * This deliberately has no plugin-defined size, type, count, or download-time
 * limit. The caller owns cancellation through its AbortSignal and the channel
 * remains the authority for its own file limits.
 */
export async function fetchFileStream(url, {
  fetchImpl = fetch,
  headers,
  signal,
  allowedHosts,
  maxBytes,
} = {}) {
  const limit = maxBytes === undefined ? null : Number(maxBytes);
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0)) {
    throw new TypeError('maxBytes must be a non-negative safe integer');
  }
  const target = new URL(url);
  if (target.protocol !== 'https:') throw new Error('File download URL must use HTTPS');
  if (!hostedByMessagingPlatform(target, allowedHosts)) {
    throw new Error('File download URL is not hosted by the messaging platform');
  }

  const response = await fetchImpl(target, {
    method: 'GET',
    headers,
    signal,
    redirect: 'manual',
  });
  if (Number.isInteger(response?.status) && response.status >= 300 && response.status < 400) {
    await cancelResponseBody(response);
    const error = new Error(`File download redirect was blocked (HTTP ${response.status})`);
    error.code = 'file-redirect-blocked';
    throw error;
  }
  if (!response?.ok) {
    await cancelResponseBody(response);
    const error = new Error(`File download failed with HTTP ${response?.status ?? 'unknown'}`);
    error.code = 'file-http-error';
    error.status = response?.status;
    throw error;
  }
  if (response.body?.[Symbol.asyncIterator]) {
    if (limit === null) return { stream: response.body };
    const bounded = (async function* boundedBody() {
      let length = 0;
      for await (const chunk of response.body) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        length += buffer.length;
        if (length > limit) {
          await cancelResponseBody(response);
          const error = new Error(`File download exceeded ${limit} bytes`);
          error.code = 'file-too-large';
          throw error;
        }
        yield buffer;
      }
    }());
    return { stream: bounded };
  }
  if (typeof response.arrayBuffer === 'function') {
    const data = Buffer.from(await response.arrayBuffer());
    if (limit !== null && data.length > limit) {
      await cancelResponseBody(response);
      const error = new Error(`File download exceeded ${limit} bytes`);
      error.code = 'file-too-large';
      throw error;
    }
    return {
      stream: (async function* fileBody() { yield data; }()),
    };
  }
  throw new Error('File download returned no readable body');
}
