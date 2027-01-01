/**
 * Reads that a page asks for at the same moment, sent as one call.
 *
 * The API runs on copies that answer one call each, and a copy that isn't
 * awake takes seconds to start. Eight calls side by side need eight copies;
 * bundled, they need one (see backend/app/api/v1/batch.py).
 */

const WAIT_MS = 5;
const MAX_READS = 12; // the API refuses more

/** What the API's host answers when every copy is taken (503) or calls come too fast (429). */
const BUSY = new Set([429, 503]);
/** How often to ask again then. The waits double, so the last one outlasts a copy starting up. */
const RETRIES = 3;

interface Waiting {
  /** Path and query, e.g. "/v1/feed?page=1". */
  target: string;
  resolve: (response: Response) => void;
  reject: (reason: unknown) => void;
}

interface Answer {
  status: number;
  body: unknown;
}

const bundles = new Map<string, Waiting[]>();

/** Like `fetch` for a signed-in read through this site, bundled with others sent with the same token. */
export function bundledRead(target: string, token: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    const waiting = bundles.get(token);
    if (waiting) {
      waiting.push({ target, resolve, reject });
      if (waiting.length === MAX_READS) void send(token);
      return;
    }
    bundles.set(token, [{ target, resolve, reject }]);
    setTimeout(() => void send(token), WAIT_MS);
  });
}

async function send(token: string): Promise<void> {
  const waiting = bundles.get(token);
  if (!waiting) return;
  bundles.delete(token);

  const targets = [...new Set(waiting.map((read) => read.target))];
  const answers = targets.length > 1 ? await sendTogether(targets, token) : null;
  if (answers === "busy") {
    // Never one by one here: that turns one refused call into eight more.
    for (const read of waiting) read.resolve(new Response(null, { status: 503 }));
    return;
  }
  for (const read of waiting) {
    const answer = answers?.[targets.indexOf(read.target)];
    if (answer) read.resolve(Response.json(answer.body, { status: answer.status }));
    // Alone, or not one the API bundles, or the bundle failed: ask for it by itself.
    else get(read.target, token).then(read.resolve, read.reject);
  }
}

async function sendTogether(targets: string[], token: string): Promise<(Answer | null)[] | "busy" | null> {
  const query = new URLSearchParams(targets.map((target) => ["read", target]));
  try {
    let response = await get(`/v1/batch?${query}`, token);
    for (let retry = 0; BUSY.has(response.status); retry += 1) {
      if (retry === RETRIES) return "busy";
      // Not all at the same moment again: between half and all of 1, 2, then 4 seconds.
      const wait = (500 + Math.random() * 500) * 2 ** retry;
      await new Promise((resolve) => setTimeout(resolve, wait));
      response = await get(`/v1/batch?${query}`, token);
    }
    return response.ok ? ((await response.json()) as (Answer | null)[]) : null;
  } catch {
    return null;
  }
}

function get(target: string, token: string): Promise<Response> {
  return fetch(`${window.location.origin}/api${target}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    credentials: "include"
  });
}
