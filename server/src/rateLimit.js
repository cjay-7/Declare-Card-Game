// Minimal in-memory fixed-window rate limiter.
// Fine for a single server instance; swap for a shared store if the server is ever scaled out.

// Collapse an IP to its rate-limit bucket: IPv4 as-is, IPv6 to its /64 (one household or
// provider allocation), since a client can otherwise rotate through addresses within it.
export function ipBucket(ip) {
  if (!ip) return "unknown";
  const addr = ip.split("%")[0].toLowerCase();
  const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!addr.includes(":")) return addr;

  // Expand "::" so the first four groups (the /64) can be read reliably
  const [head, tail] = addr.split("::");
  const headParts = head ? head.split(":") : [];
  const tailParts = tail !== undefined && tail ? tail.split(":") : [];
  const missing = tail !== undefined ? 8 - headParts.length - tailParts.length : 0;
  const groups = [...headParts, ...Array(Math.max(missing, 0)).fill("0"), ...tailParts];
  // Normalise each group ("0db8" and "db8" are the same address) so spelling can't pick a bucket
  return groups.slice(0, 4).map((g) => (parseInt(g || "0", 16) || 0).toString(16)).join(":") + "::/64";
}

// IPv6 /48 (a typical single-customer allocation): lets us cap an attacker who spreads
// requests across many /64s inside one allocation. IPv4 has no coarser bucket.
export function ipBlock(ip) {
  const bucket = ipBucket(ip);
  if (!bucket.endsWith("::/64")) return null;
  return bucket.split(":").slice(0, 3).join(":") + "::/48";
}

/**
 * @param windowMs window length
 * @param max      requests allowed per key per window
 * @param maxPerBlock optional higher cap applied to the whole IPv6 /48
 * @param key      optional (req) => string; defaults to the client's IP bucket.
 *                 Return a constant for a global cap.
 */
export function rateLimit({ windowMs, max, key, maxPerBlock }) {
  const hits = new Map();

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits) if (entry.resetAt <= now) hits.delete(k);
  }, windowMs);
  sweep.unref();

  const bump = (k, limit, now) => {
    let entry = hits.get(k);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(k, entry);
    }
    entry.count++;
    return entry.count > limit ? entry : null;
  };

  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress;
    const k = key ? key(req) : ipBucket(ip);
    let blocked = bump(k, max, now);
    if (!blocked && maxPerBlock && !key) {
      const block = ipBlock(ip);
      if (block) blocked = bump(block, maxPerBlock, now);
    }
    if (blocked) {
      res.set("Retry-After", String(Math.ceil((blocked.resetAt - now) / 1000)));
      return res.status(429).json({ error: "Too many requests, try again later" });
    }
    next();
  };
}
