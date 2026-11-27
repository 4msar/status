import htmlTemplate from "./index.html";

const DEFAULT_STATUS = {
    key: "default",
    label: "Available",
    icon: "👋",
    message: "Hey there! Check back later.",
    updatedAt: null,
};

/** Built-in status presets */
const PRESETS = {
    phone: { key: "phone", label: "On my phone", icon: "📱" },
    working: { key: "working", label: "Working", icon: "💻" },
    coding: { key: "coding", label: "Writing code", icon: "👨‍💻" },
    sleeping: { key: "sleeping", label: "Sleeping", icon: "😴" },
    watching: { key: "watching", label: "Watching something", icon: "🎬" },
    praying: { key: "praying", label: "Prayer time!", icon: "🕌" },
    gaming: { key: "gaming", label: "Gaming", icon: "🎮" },
    eating: { key: "eating", label: "Having a meal", icon: "🍽️" },
    commuting: { key: "commuting", label: "Commuting", icon: "🚗" },
    exercising: { key: "exercising", label: "Exercising", icon: "🏃" },
    reading: { key: "reading", label: "Reading", icon: "📚" },
    away: { key: "away", label: "Away", icon: "🌙" },
    available: { key: "available", label: "Available", icon: "✅" },
};

const KV_KEY = "current_status";

export async function getStatus(env) {
    const raw = await env.STATUS_KV.get(KV_KEY);
    if (!raw) return { ...DEFAULT_STATUS };
    try {
        return JSON.parse(raw);
    } catch {
        return { ...DEFAULT_STATUS };
    }
}

function capitalize(str) {
  if (!str) return "";

  return str.charAt(0).toUpperCase() + str.slice(1);
}

export async function updateStatus(request, env) {
    // Auth check
    const authHeader = request.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token || token !== env.AUTH_TOKEN) {
        return jsonResponse({ error: "Unauthorized" }, 401);
    }

    let body;
    try {
        body = await request.json();
    } catch {
        return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const { status: key, message, icon, label } = body ?? {};

    if (!key) {
        return jsonResponse({ error: "Missing required field: status" }, 400);
    }

    const preset = PRESETS[key] ?? null;

    const newStatus = {
        key,
        label: capitalize(label || preset?.label || key),
        icon: icon || preset?.icon || "💬",
        message: message || preset?.label || key,
        updatedAt: new Date().toISOString(),
    };

    await env.STATUS_KV.put(KV_KEY, JSON.stringify(newStatus));
    return jsonResponse({ ok: true, status: newStatus });
}

export function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
    });
}

export function htmlResponse(html) {
    return new Response(html, {
        headers: { "Content-Type": "text/html;charset=UTF-8" },
    });
}

export const DEFAULT_SITE_URL = "https://status.msar.me";
const AUTHOR = "Saiful Alam Rakib";
/** Public origin for canonical/OG URLs: SITE_URL var, else the request's origin. */
export function siteOrigin(env, request) {
    if (env?.SITE_URL) return String(env.SITE_URL).replace(/\/+$/, "");
    try {
        return new URL(request.url).origin;
    } catch {
        return DEFAULT_SITE_URL;
    }
}

/**
 * Head tags shared by every page: title, description, canonical, robots,
 * Open Graph, Twitter card, theme colour and JSON-LD.
 */
export function buildSeoTags({
    title,
    description,
    origin,
    path = "/",
    siteName = "msar.me status",
    image,
    imageAlt,
    keywords = [],
}) {
    const url = origin + path;
    // Static 1200×630 PNG served from public/ (regenerate with `npm run og`)
    const img = /^https?:/.test(image) ? image : origin + image;
    const jsonLd = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: title,
        description,
        url,
        isPartOf: { "@type": "WebSite", name: siteName, url: origin + "/" },
        author: { "@type": "Person", name: AUTHOR, url: "https://msar.me" },
    }).replace(/</g, "\\u003c");
    const e = escapeHtml;
    const tags = [
        `<title>${e(title)}</title>`,
        `<meta name="description" content="${e(description)}" />`,
        keywords.length
            ? `<meta name="keywords" content="${e(keywords.join(", "))}" />`
            : "",
        `<meta name="author" content="${AUTHOR}" />`,
        `<meta name="robots" content="index, follow, max-image-preview:large" />`,
        `<link rel="canonical" href="${e(url)}" />`,
        `<meta name="theme-color" content="#0f172a" media="(prefers-color-scheme: dark)" />`,
        `<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />`,
        `<meta name="color-scheme" content="dark light" />`,
        `<link rel="icon" href="/favicon.ico" type="image/svg+xml" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:site_name" content="${e(siteName)}" />`,
        `<meta property="og:locale" content="en_US" />`,
        `<meta property="og:title" content="${e(title)}" />`,
        `<meta property="og:description" content="${e(description)}" />`,
        `<meta property="og:url" content="${e(url)}" />`,
        `<meta property="og:image" content="${e(img)}" />`,
        `<meta property="og:image:type" content="image/png" />`,
        `<meta property="og:image:width" content="1200" />`,
        `<meta property="og:image:height" content="630" />`,
        `<meta property="og:image:alt" content="${e(imageAlt ?? title)}" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<meta name="twitter:title" content="${e(title)}" />`,
        `<meta name="twitter:description" content="${e(description)}" />`,
        `<meta name="twitter:image" content="${e(img)}" />`,
        `<meta name="twitter:image:alt" content="${e(imageAlt ?? title)}" />`,
        `<script type="application/ld+json">${jsonLd}</script>`,
    ];
    return tags.filter(Boolean).join("\n        ");
}

export function buildHtml(status, pageTitle, origin = DEFAULT_SITE_URL) {
    const title = pageTitle ?? "What am I doing?";
    const updatedAtHtml = status.updatedAt
        ? `<p class="updated">Last updated: <time id="updated-time" datetime="${status.updatedAt}">${status.updatedAt}</time></p>`
        : "";
    const messageHtml = status.message
        ? `<p class="status-message">${escapeHtml(status.message)}</p>`
        : "";

    const description = status.message && status.message !== status.label
        ? `${status.icon} ${status.label} – ${status.message}`
        : `${status.icon} ${status.label} – what I'm up to right now.`;
    const seo = buildSeoTags({
        title: `${status.label} · ${title}`,
        description,
        origin,
        path: "/life",
        image: "/og-life.png",
        imageAlt: `Current status: ${status.label}`,
        keywords: ["status", "now", "what am I doing", "msar"],
    });

    return htmlTemplate
        .replaceAll("{{SEO_TAGS}}", seo)
        .replaceAll(/\{\{TITLE\}\}/g, escapeHtml(title))
        .replaceAll("{{STATUS_ARIA_LABEL}}", escapeHtml(status.label))
        .replaceAll("{{STATUS_ICON}}", escapeHtml(status.icon))
        .replaceAll("{{STATUS_LABEL}}", escapeHtml(status.label))
        .replaceAll("{{STATUS_MESSAGE_HTML}}", messageHtml)
        .replaceAll("{{UPDATED_AT_HTML}}", updatedAtHtml);
}

/** Minimal HTML escaping to prevent XSS when embedding status data */
export function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
