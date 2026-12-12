// Minimal HTTP client for the taxi backend (global fetch, zero dependencies).
// - JSON envelope: {success:true,data,meta?} / {success:false,error:{code,message}}
// - 401 on a user session -> refresh token, then re-login
// - 429 / 5xx / network errors -> retry with exponential backoff (honours Retry-After / RateLimit headers)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function retryDelayMs(res, attempt) {
  const base = Math.min(30_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
  if (!res) return base;
  const ra = Number(res.headers.get('retry-after'));
  if (Number.isFinite(ra) && ra > 0) return Math.min(60_000, ra * 1000);
  const rl = res.headers.get('ratelimit'); // draft-7: "limit=..., remaining=..., reset=<sec>"
  const m = rl && /reset=(\d+)/.exec(rl);
  if (m) return Math.min(60_000, Number(m[1]) * 1000 + 250);
  return base;
}

/**
 * Low-level request with retries. Returns {status, body}. Throws ApiError for
 * non-retryable failures or when retries are exhausted.
 * @param {object} o
 * @param {boolean} [o.idempotent=true] retry on network errors only if safe to repeat
 */
export async function rawRequest(baseUrl, method, path, { body, headers = {}, retries = 3, idempotent = true, timeoutMs = 15_000 } = {}) {
  let attempt = 0;
  for (;;) {
    let res;
    try {
      res = await fetch(baseUrl + path, {
        method,
        headers: { accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (idempotent && attempt < retries) {
        await sleep(retryDelayMs(null, attempt++));
        continue;
      }
      throw new ApiError(0, 'NETWORK_ERROR', `${method} ${path}: ${err.cause?.code ?? err.name ?? 'network error'}`);
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }
    if (res.ok) return { status: res.status, body: json, headers: res.headers };
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      await sleep(retryDelayMs(res, attempt++));
      continue;
    }
    const e = json?.error ?? {};
    throw new ApiError(res.status, e.code ?? `HTTP_${res.status}`, `${method} ${path}: ${e.message ?? res.statusText}`, e.details);
  }
}

/** A logged-in user (admin / dispatcher) whose access token is refreshed transparently. */
export class Session {
  constructor(baseUrl, username, password, label) {
    this.baseUrl = baseUrl;
    this.username = username;
    this.password = password;
    this.label = label;
    this.accessToken = null;
    this.refreshToken = null;
    this.role = null;
    this.renewing = null; // single in-flight renewal shared by concurrent callers
  }

  async login() {
    const { body } = await rawRequest(this.baseUrl, 'POST', '/api/auth/login', {
      body: { username: this.username, password: this.password },
      retries: 4,
    });
    this.accessToken = body.data.accessToken;
    this.refreshToken = body.data.refreshToken;
    this.role = body.data.user?.role ?? null;
    return body.data;
  }

  async renew(staleToken) {
    if (this.accessToken !== staleToken) return; // someone else already renewed
    if (!this.renewing) {
      this.renewing = (async () => {
        try {
          if (this.refreshToken) {
            try {
              const { body } = await rawRequest(this.baseUrl, 'POST', '/api/auth/refresh', {
                body: { refreshToken: this.refreshToken },
                retries: 2,
              });
              this.accessToken = body.data.accessToken;
              this.refreshToken = body.data.refreshToken ?? this.refreshToken;
              return;
            } catch {
              /* fall through to full login */
            }
          }
          await this.login();
        } finally {
          this.renewing = null;
        }
      })();
    }
    await this.renewing;
  }

  /** Authenticated request; returns the parsed envelope ({data, meta}). */
  async request(method, path, opts = {}) {
    for (let authTry = 0; ; authTry++) {
      const token = this.accessToken;
      try {
        const { body } = await rawRequest(this.baseUrl, method, path, {
          ...opts,
          headers: { authorization: `Bearer ${token}`, ...(opts.headers ?? {}) },
        });
        return body ?? {};
      } catch (err) {
        if (err instanceof ApiError && err.status === 401 && authTry < 2) {
          await this.renew(token);
          continue;
        }
        throw err;
      }
    }
  }

  get(path, opts) {
    return this.request('GET', path, opts);
  }
  post(path, body, opts = {}) {
    return this.request('POST', path, { idempotent: false, ...opts, body: body ?? {} });
  }
}

/** Send a batch of GPS fixes authenticated with a device API key (no inline retries: the caller buffers). */
export async function sendGpsBatch(baseUrl, apiKey, points) {
  const { status, body } = await rawRequest(baseUrl, 'POST', '/api/gps/positions/batch', {
    body: { points },
    headers: { 'x-api-key': apiKey },
    retries: 0,
    idempotent: true, // the backend de-duplicates on (vehicle, recordedAt)
    timeoutMs: 10_000,
  });
  return { status, data: body?.data ?? {} };
}
