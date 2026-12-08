/*
 * One shared password for the whole editor, checked with HTTP Basic auth.
 * The browser asks once and resends it on every request. Any user name works.
 * Static files (scripts, /data-deletion/) are served before the Worker runs, so they stay public.
 * shortcut: no lockout after failed tries; a long password is the defence. Revisit if the logs show guessing.
 */

// Facebook and Google redirect the sign-in popup here; the popup may not carry the password.
const OPEN_PATHS = /^\/api\/(?:facebook|youtube)\/callback$/;

async function samePassword(given: string, expected: string) {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))));
  let difference = 0;
  for (let i = 0; i < a!.length; i++) difference |= a![i]! ^ b![i]!;
  return difference === 0;
}

function passwordFrom(header: string | null) {
  const match = /^Basic ([A-Za-z0-9+/]+={0,2})$/.exec(header ?? '');
  if (!match) return '';
  try {
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(match[1]!), (char) => char.charCodeAt(0)));
    const colon = decoded.indexOf(':');
    return colon === -1 ? '' : decoded.slice(colon + 1);
  } catch {
    return '';
  }
}

/** Returns a 401 response when the request lacks the password, or null to let it through. */
export async function passwordGate(request: Request, password: string): Promise<Response | null> {
  if (!password || OPEN_PATHS.test(new URL(request.url).pathname)) return null;
  const given = passwordFrom(request.headers.get('authorization'));
  if (given && await samePassword(given, password)) return null;
  return new Response('Enter the Star News Photocard password.', {
    status: 401,
    headers: {
      'www-authenticate': 'Basic realm="Star News Photocard", charset="UTF-8"',
      'cache-control': 'no-store',
      'content-type': 'text/plain; charset=utf-8',
    },
  });
}
