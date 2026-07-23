function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function loginPage(origin: string): Response {
  const googleSvg = `<svg width="18" height="18" viewBox="0 0 18 18" style="flex-shrink:0"><path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 6.29C4.672 4.163 6.656 3.58 9 3.58z"/></svg>`;
  const html = `<!DOCTYPE html>
<html data-theme="dark">
<head>
  <title>topbin</title>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #0a0a0b;
      color: #fafafa;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      -webkit-font-smoothing: antialiased;
    }
    .login-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1.75rem;
    }
    .logo {
      width: clamp(260px, 50vw, 360px);
    }
    .sign-in-wrapper {
      position: relative;
      border-radius: 12px;
      opacity: 0;
      transform: translateY(30px);
      animation: fadeUp 0.6s cubic-bezier(0.16, 1, 0.3, 1) 0.55s forwards;
    }
    .sign-in-glow {
      position: absolute; inset: -1px;
      border-radius: 13px; padding: 1px;
      background: linear-gradient(135deg, rgba(96, 165, 250, 0.5), rgba(139, 92, 246, 0.35), rgba(96, 213, 245, 0.5));
      -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
      -webkit-mask-composite: xor;
      mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
      mask-composite: exclude;
      opacity: 0;
      transition: opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      pointer-events: none; z-index: -1;
    }
    .sign-in-wrapper:hover .sign-in-glow { opacity: 1; }
    .sign-in-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 10px;
      padding: 0.75rem 1.75rem;
      border-radius: 10px;
      backdrop-filter: blur(40px); -webkit-backdrop-filter: blur(40px);
      background: rgba(255, 255, 255, 0.05);
      border: 0.5px solid rgba(255, 255, 255, 0.15);
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      text-decoration: none;
      font-size: 0.95rem; font-weight: 500; color: #fafafa;
      cursor: pointer;
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.04) inset;
    }
    .sign-in-wrapper:hover .sign-in-btn {
      background: rgba(255, 255, 255, 0.08);
      border-color: transparent;
      transform: translateY(-1px);
      box-shadow: 0 2px 12px rgba(0, 0, 0, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      color: rgba(96, 165, 250, 0.9);
    }
    .sign-in-btn:active { transform: translateY(0px) scale(0.99); transition-duration: 0.15s; }
    .ambient {
      position: fixed; inset: 0; pointer-events: none; z-index: -1; overflow: hidden;
    }
    .ambient-orb {
      position: absolute; border-radius: 50%; filter: blur(80px); opacity: 0.15;
    }
    .ambient-orb-1 {
      width: 400px; height: 400px; top: -100px; left: -100px;
      background: radial-gradient(circle, #3b82f6, transparent 70%);
      animation: drift 20s ease-in-out infinite;
    }
    .ambient-orb-2 {
      width: 300px; height: 300px; bottom: -50px; right: -50px;
      background: radial-gradient(circle, #8b5cf6, transparent 70%);
      animation: drift 25s ease-in-out infinite reverse;
    }
    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(20px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes drift {
      0%, 100% { transform: translate(0, 0); }
      50% { transform: translate(30px, -20px); }
    }
    @media (prefers-reduced-motion: reduce) {
      .sign-in-wrapper { animation: none !important; opacity: 1; transform: none; }
      .ambient-orb { animation: none !important; }
    }
  </style>
</head>
<body>
  <div class="ambient">
    <div class="ambient-orb ambient-orb-1"></div>
    <div class="ambient-orb ambient-orb-2"></div>
  </div>
  <div class="login-container">
    <svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 20 512 170"><defs><linearGradient id="lg-sg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#60a5fa"/><stop offset="50%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#60d5f5"/></linearGradient><linearGradient id="lg-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fb7185"/><stop offset="100%" stop-color="#f43f5e"/></linearGradient><filter id="lg-gl" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="8" result="b"/><feComposite in="SourceGraphic" in2="b" operator="over"/></filter><filter id="lg-tg" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3" result="b"/><feComposite in="SourceGraphic" in2="b" operator="over"/></filter></defs><path d="M 58 50 L 388 50 Q 450 50 450 112 L 450 146" fill="none" stroke="url(#lg-sg)" stroke-width="26" stroke-linecap="round"/><text x="84" y="151" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="94" letter-spacing="-4" fill="url(#lg-sg)" filter="url(#lg-tg)">topbin</text><circle cx="398" cy="100" r="18" fill="url(#lg-bg)" filter="url(#lg-gl)"/></svg>
    <div class="sign-in-wrapper">
      <div class="sign-in-glow"></div>
      <a class="sign-in-btn" href="${origin}/auth/login">
        ${googleSvg}
        Sign in with Google
      </a>
    </div>
  </div>
</body>
</html>`;
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store' } });
}

export function unauthorizedHtml(email: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <title>Access denied - topbin</title>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #0a0a0b; color: #fafafa; height: 100dvh; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 1rem; }
    p { color: rgba(255,255,255,0.4); font-size: 0.875rem; }
    a { color: rgba(255,255,255,0.5); font-size: 0.875rem; }
  </style>
</head>
<body>
  <h1>Access denied</h1>
  <p>${escapeHtml(email)} is not allowed.</p>
  <a href="/auth/login">Try a different account</a>
</body>
</html>`;
}
