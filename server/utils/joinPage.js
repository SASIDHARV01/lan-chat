const escape = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

module.exports = function joinPage(gateway) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light"><title>LanChat · Join your network</title>
  <style>
    *{box-sizing:border-box}body{margin:0;background:#f7f2e6;color:#243329;font:1rem/1.6 system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:1rem}
    main{max-width:34rem;padding:clamp(1.8rem,6vw,3.25rem);background:#fffdf7;border:1px solid #e8dfcc;border-radius:1.25rem;box-shadow:0 20px 60px #41352514}
    strong{color:#305e4b}h1{font-size:clamp(2rem,7vw,3rem);letter-spacing:-.045em;line-height:1.08;margin:.9rem 0}
    p{color:#505c50;margin:1rem 0}a{display:inline-block;background:#305e4b;color:#fff;text-decoration:none;font-weight:650;border-radius:.55rem;padding:.65rem 1.05rem}a:hover{background:#244b3a}a:focus-visible{outline:2px solid #305e4b;outline-offset:4px}
  </style><main><strong>LanChat</strong><h1>Chat on your local network</h1>
  <p>Connect to the same Wi-Fi as your LanChat host. Then open the workspace to join rooms or message someone online.</p>
  <a href="${escape(gateway.href)}" rel="noreferrer">Open LanChat on Wi-Fi</a>
  <p>If the workspace does not open, check that the host has the LanChat gateway running.</p></main></html>`;
};
