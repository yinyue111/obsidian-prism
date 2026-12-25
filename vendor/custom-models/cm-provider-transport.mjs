// Obsidian Prism — Custom Models Pinned-DNS & Happy Eyeballs Outbound Transport
// Zero external dependencies; pins net-guard validated DNS addresses (250ms dual-stack Happy Eyeballs) while preserving TUN Fake-IP & test mocks.

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';
import { createPinnedLookup, normalizePinnedAddresses, verifyOutboundUrlSafety } from '../../src/security/net-guard.mjs';
import { resolveConfiguredProxyMode } from '../../src/daemon/llm-profiles-ops.mjs';

export async function guardCustomModelUrl(urlStr, opts = {}) {
  const rawMode = await resolveConfiguredProxyMode(opts).catch(() => 'auto');
  const proxyMode = opts.proxyMode || (rawMode === 'direct' ? 'direct' : 'auto');
  return verifyOutboundUrlSafety(urlStr, {
    dnsLookup: opts.dnsLookup,
    skipDnsLookup: Boolean(opts.skipDnsLookup),
    allowUnresolvedForProxy: opts.allowUnresolvedForProxy === true,
    proxyMode,
    ...(opts.allowTunFakeIp !== undefined ? { allowTunFakeIp: opts.allowTunFakeIp } : {}),
    ...(opts.networkInterfacesFn ? { networkInterfacesFn: opts.networkInterfacesFn } : {}),
    ...(opts.platform ? { platform: opts.platform } : {}),
  });
}

function makeResponseHeaders(rawHeaders = {}) {
  const map = new Map();
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (v === undefined) continue;
    map.set(k.toLowerCase(), Array.isArray(v) ? v.join(', ') : String(v));
  }
  return {
    get: (name) => map.get(String(name || '').toLowerCase()) ?? null,
    has: (name) => map.has(String(name || '').toLowerCase()),
  };
}

export function createPinnedProviderFetcher(guardResult = null, opts = {}) {
  if (typeof opts.fetchImpl === 'function') return opts.fetchImpl;
  const viaTunFakeIp = Boolean(guardResult?.tunFakeIp || guardResult?.viaTunFakeIp);
  const pinnedList = viaTunFakeIp ? [] : normalizePinnedAddresses(guardResult?.resolvedAddresses);
  const requestImpl = typeof opts.requestImpl === 'function' ? opts.requestImpl : null;
  if (!requestImpl && (viaTunFakeIp || pinnedList.length === 0)) {
    return globalThis.fetch;
  }

  return (urlStr, init = {}) =>
    new Promise((resolve, reject) => {
      let parsed;
      try { parsed = new URL(String(urlStr || '')); }
      catch (err) { reject(err); return; }
      const isHttps = parsed.protocol === 'https:';
      const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
      const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;
      const reqFn = requestImpl || (isHttps ? https.request : http.request);
      const multi = pinnedList.length > 1 && net.isIP(hostname) === 0;
      const bodyBuf =
        init.body === undefined || init.body === null
          ? null
          : Buffer.isBuffer(init.body)
          ? init.body
          : Buffer.from(String(init.body), 'utf8');
      const headers = { ...(init.headers || {}), Host: parsed.host };
      if (bodyBuf && headers['Content-Length'] === undefined && headers['content-length'] === undefined) {
        headers['Content-Length'] = String(bodyBuf.byteLength);
      }

      const reqOpts = {
        protocol: parsed.protocol,
        hostname,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: init.method || 'GET',
        headers,
        agent: false,
        ...(pinnedList.length > 0
          ? {
              lookup: createPinnedLookup(pinnedList),
              autoSelectFamily: multi,
              ...(multi ? { autoSelectFamilyAttemptTimeout: 250 } : {}),
            }
          : {}),
        ...(isHttps && net.isIP(hostname) === 0 ? { servername: hostname } : {}),
      };

      const signal = init.signal || null;
      let settled = false;
      let req = null;
      let nodeRes = null;
      const cleanupSignal = () => {
        if (signal) try { signal.removeEventListener('abort', onAbort); } catch {}
      };
      const onAbort = () => {
        const reason = signal?.reason instanceof Error ? signal.reason : new Error('Request aborted');
        try { req?.destroy?.(reason); } catch {}
        try { nodeRes?.destroy?.(reason); } catch {}
        if (!settled) { settled = true; cleanupSignal(); reject(reason); }
      };
      if (signal?.aborted) { onAbort(); return; }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      try {
        req = reqFn(reqOpts, (res) => {
          nodeRes = res;
          const status = Number(res?.statusCode || 0);
          if (init.redirect === 'error' && status >= 300 && status < 400) {
            try { res.resume?.(); res.destroy?.(); } catch {}
            settled = true;
            cleanupSignal();
            reject(new TypeError(`Redirect is not allowed (HTTP ${status})`));
            return;
          }
          res.once?.('close', cleanupSignal);
          const webBody = typeof res?.pipe === 'function' ? Readable.toWeb(res) : null;
          let textPromise = null;
          const readAllText = () => {
            if (!textPromise) {
              textPromise = webBody ? new Response(webBody).text() : Promise.resolve('');
            }
            return textPromise;
          };
          settled = true;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: makeResponseHeaders(res?.headers),
            body: webBody,
            text: readAllText,
            json: async () => JSON.parse(await readAllText()),
          });
        });
        req.on('error', (err) => {
          if (!settled) { settled = true; cleanupSignal(); reject(err); }
        });
        if (bodyBuf) req.write(bodyBuf);
        req.end();
      } catch (err) {
        if (!settled) { settled = true; cleanupSignal(); reject(err); }
      }
    });
}
