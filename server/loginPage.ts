const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Standalone sign-in page (served before the app, so it needs no bundle). */
export function loginPage(error?: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Sign in · The Delegation</title>
<link rel="icon" href="/favicon.ico">
<style>
  :root { --ink: #313437; --muted: #a1a1aa; --line: #f4f4f5; --bg: #fafafa; --card: #fff; --err: #dc2626; --err-bg: #fef2f2; }
  @media (prefers-color-scheme: dark) {
    :root { --ink: #f4f4f5; --muted: #a1a1aa; --line: #27272a; --bg: #09090b; --card: #18181b; --err: #f87171; --err-bg: #450a0a; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px;
    background: var(--bg); color: var(--ink); font-family: Inter, system-ui, -apple-system, sans-serif; }
  main { width: 100%; max-width: 380px; background: var(--card); border: 1px solid var(--line);
    border-radius: 32px; padding: 40px 32px; box-shadow: 0 32px 64px -12px rgba(0,0,0,.08); }
  img { display: block; height: 56px; margin: 0 auto 24px; }
  h1 { font-size: 24px; font-weight: 900; letter-spacing: -.02em; margin: 0 0 4px; text-align: center; }
  p.sub { color: var(--muted); font-size: 13px; text-align: center; margin: 0 0 28px; }
  label { display: block; font-size: 10px; font-weight: 900; letter-spacing: .2em; text-transform: uppercase;
    color: var(--muted); margin: 0 0 8px 4px; }
  input { width: 100%; font: inherit; font-size: 15px; color: var(--ink); background: var(--bg);
    border: 1px solid var(--line); border-radius: 18px; padding: 14px 18px; margin-bottom: 18px; outline: none; }
  input:focus { border-color: var(--muted); }
  button { width: 100%; font: inherit; font-size: 12px; font-weight: 900; letter-spacing: .2em; text-transform: uppercase;
    color: var(--card); background: var(--ink); border: 0; border-radius: 20px; padding: 16px; cursor: pointer; margin-top: 6px; }
  .err { background: var(--err-bg); color: var(--err); font-size: 13px; border-radius: 14px; padding: 10px 14px; margin-bottom: 18px; }
</style>
</head>
<body>
<main>
  <img src="/images/the-delegation.svg" alt="The Delegation">
  <h1>Welcome back</h1>
  <p class="sub">Sign in to your agent office</p>
  ${error ? `<div class="err" role="alert">${escapeHtml(error)}</div>` : ''}
  <form method="post" action="/login">
    <label for="username">Username</label>
    <input id="username" name="username" autocomplete="username" autocapitalize="none" required autofocus>
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
    <button type="submit">Sign in</button>
  </form>
</main>
</body>
</html>`;
}
