// Local server for /api/render-badge (same handler as on Vercel). Useful for testing.
// Usage: RENDER_SECRET=<32+ chars> PORT=8787 node scripts/render-server.mjs
import http from "node:http";
import handler from "../api/render-badge.js";

const port = Number(process.env.PORT || 8787);
http
  .createServer((req, res) => {
    res.status = (c) => { res.statusCode = c; return res; };
    if (!req.url.startsWith("/api/render-badge")) { res.statusCode = 404; return res.end("not found"); }
    handler(req, res).catch((e) => { console.error(e); res.statusCode = 500; res.end(); });
  })
  .listen(port, "127.0.0.1", () => console.log(`render server on http://127.0.0.1:${port}/api/render-badge`));
