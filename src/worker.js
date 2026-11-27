/**
 * Status Page – Cloudflare Worker
 *
 * Routes:
 *   GET  /            → HTML service health page
 *   GET  /life        → HTML personal status page
 *   GET  /api/health  → service health as JSON
 *   GET  /robots.txt, /sitemap.xml → crawler hints
 *   GET  /api/status  → current status as JSON
 *   POST /api/status  → update status  (requires Authorization: Bearer <AUTH_TOKEN>)
 */

import { Router } from "@tsndr/cloudflare-worker-router";
import {
    buildHtml,
    getStatus,
    htmlResponse,
    jsonResponse,
    siteOrigin,
    updateStatus,
} from "./utils";
import { buildHealthHtml, checkAllServices } from "./health";

// Initialize router
const router = new Router();

// Enabling build in CORS support
router.cors({
    allowHeaders: ["Authorization", "Content-Type"],
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowOrigin: "*",
});

// Middleware for protected routes
const authMiddleware = ({ env, req }) => {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token || token !== env.AUTH_TOKEN) {
        return jsonResponse({ error: "Unauthorized" }, 401);
    }
};

// Register global middleware
// router.use(authMiddleware);

// Public route for service health page
router.get("/", async ({ env, ctx, req }) => {
    const report = await checkAllServices(env, ctx);
    return htmlResponse(
        buildHealthHtml(report, env.HEALTH_PAGE_TITLE, siteOrigin(env, req)),
    );
});

// Public route for service health as JSON
router.get("/api/health", async ({ env, ctx }) => {
    const report = await checkAllServices(env, ctx);
    return jsonResponse(report);
});

// Public route for HTML personal status page
router.get("/life", async ({ env, req }) => {
    const status = await getStatus(env);
    const html = buildHtml(status, env.PAGE_TITLE, siteOrigin(env, req));
    return htmlResponse(html);
});

// Crawler hints
router.get("/robots.txt", ({ env, req }) => {
    const origin = siteOrigin(env, req);
    return new Response(
        `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`,
        { headers: { "Content-Type": "text/plain;charset=UTF-8" } },
    );
});

router.get("/sitemap.xml", ({ env, req }) => {
    const origin = siteOrigin(env, req);
    const urls = [
        { loc: "/", freq: "always", pri: "1.0" },
        { loc: "/life", freq: "hourly", pri: "0.8" },
    ];
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${origin}${u.loc}</loc><changefreq>${u.freq}</changefreq><priority>${u.pri}</priority></url>`).join("\n")}
</urlset>
`;
    return new Response(body, {
        headers: { "Content-Type": "application/xml;charset=UTF-8" },
    });
});

// Get favicon.ico from emoji or custom icon URL
router.get("/favicon.ico", async ({ env }) => {
    const status = await getStatus(env);
    if (status.icon && status.icon.startsWith("http")) {
        // Redirect to custom icon URL
        return Response.redirect(status.icon, 302);
    } else {
        // Generate simple SVG favicon with emoji
        const emoji = status.icon || "💬";
        // Return the SVG favicon
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><text y="50%" x="50%" text-anchor="middle" dominant-baseline="central" font-size="48">${emoji}</text></svg>`;
        return new Response(svg, {
            headers: { "Content-Type": "image/svg+xml" },
        });
    }
});

// Protected route for updating status
router.post("/api/status", authMiddleware, ({ req, env }) => {
    return updateStatus(req, env);
});

// Public route to get current status as JSON
router.get("/api/status", async ({ env }) => {
    const status = await getStatus(env);
    return jsonResponse(status);
});

// Listen Cloudflare Workers Fetch Event
export default {
    async fetch(request, env, ctx) {
        return router.handle(request, env, ctx);
    },
};
