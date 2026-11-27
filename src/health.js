import healthTemplate from "./health.html";
import { buildSeoTags, DEFAULT_SITE_URL, escapeHtml } from "./utils";
import defaultSites from "./sites.json";

const DEFAULT_TIMEOUT_MS = 8000;
const CACHE_TTL_SECONDS = 60;
const CACHE_KEY = "https://health.internal/report";

/**
 * Monitored services: the SERVICES env var if set, else src/sites.json.
 * Format: JSON array of { name, url, group?, expectStatus?, description? }
 */
export function getServices(env, fallback = defaultSites) {
    const raw = env.SERVICES ?? fallback;
    if (!raw) return [];
    let list = raw;
    if (typeof raw === "string") {
        try {
            list = JSON.parse(raw);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(list)) return [];
    return list
        .filter((s) => s && typeof s.url === "string" && /^https?:\/\//.test(s.url))
        .map((s) => ({
            name: String(s.name || new URL(s.url).hostname),
            url: s.url,
            description: s.description ? String(s.description) : "",
            group: s.group ? String(s.group) : "",
            expectStatus: Number(s.expectStatus) || null,
        }));
}

/** Check one service: up when it answers (with expectStatus, or any < 400) before the timeout. */
export async function checkService(service, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(service.url, {
            method: "GET",
            redirect: "follow",
            signal: controller.signal,
            headers: { "User-Agent": "status-health-check/1.0" },
        });
        const latency = Date.now() - started;
        const ok = service.expectStatus
            ? res.status === service.expectStatus
            : res.status < 400;
        // Degraded: answered fine but slowly
        const state = !ok ? "down" : latency > 3000 ? "degraded" : "up";
        return { ...service, state, httpStatus: res.status, latency, error: null };
    } catch (err) {
        return {
            ...service,
            state: "down",
            httpStatus: null,
            latency: Date.now() - started,
            error: err?.name === "AbortError" ? "Timed out" : "Unreachable",
        };
    } finally {
        clearTimeout(timer);
    }
}

function summarize(results) {
    const down = results.filter((r) => r.state === "down").length;
    const degraded = results.filter((r) => r.state === "degraded").length;
    if (results.length === 0) return "unknown";
    if (down === results.length) return "major_outage";
    if (down > 0) return "partial_outage";
    if (degraded > 0) return "degraded";
    return "operational";
}

/** Check every configured service in parallel. Results are cached briefly at the edge. */
export async function checkAllServices(env, ctx) {
    const cache = typeof caches !== "undefined" ? caches.default : null;
    if (cache) {
        const hit = await cache.match(CACHE_KEY);
        if (hit) return hit.json();
    }

    const services = getServices(env);
    const results = await Promise.all(services.map((s) => checkService(s)));
    const report = {
        overall: summarize(results),
        checkedAt: new Date().toISOString(),
        services: results,
    };

    if (cache) {
        const res = new Response(JSON.stringify(report), {
            headers: {
                "Content-Type": "application/json",
                "Cache-Control": `max-age=${CACHE_TTL_SECONDS}`,
            },
        });
        const put = cache.put(CACHE_KEY, res);
        if (ctx?.waitUntil) ctx.waitUntil(put);
        else await put;
    }
    return report;
}

const OVERALL_TEXT = {
    operational: "All systems operational",
    degraded: "Some systems are slow",
    partial_outage: "Partial outage",
    major_outage: "Major outage",
    unknown: "No services configured",
};

const STATE_TEXT = { up: "Operational", degraded: "Degraded", down: "Down" };

function renderService(s) {
    let host = s.url;
    try {
        host = new URL(s.url).host;
    } catch {}
    const detail =
        s.state === "down"
            ? s.error || `HTTP ${s.httpStatus}`
            : `${s.latency} ms`;
    const desc = s.description
        ? `<span class="svc-desc">${escapeHtml(s.description)}</span>`
        : "";
    return `<li class="svc svc-${s.state}">
                    <span class="svc-dot" aria-hidden="true"></span>
                    <div class="svc-main">
                        <a class="svc-name" href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.name)}</a>
                        <span class="svc-host">${escapeHtml(host)}</span>${desc}
                    </div>
                    <div class="svc-meta">
                        <span class="svc-state">${STATE_TEXT[s.state]}</span>
                        <span class="svc-detail">${escapeHtml(detail)}</span>
                    </div>
                </li>`;
}

export function buildHealthHtml(report, pageTitle, origin = DEFAULT_SITE_URL) {
    const title = pageTitle ?? "Service Status";
    const total = report.services.length;
    const upCount = report.services.filter((s) => s.state !== "down").length;
    const domains = [...new Set(report.services.map((s) => s.group).filter(Boolean))];
    const seo = buildSeoTags({
        title: `${title} · ${OVERALL_TEXT[report.overall]}`,
        description: total
            ? `Live uptime and response times for ${total} apps${domains.length ? ` across ${domains.join(" and ")}` : ""}. ${upCount}/${total} online right now.`
            : "Live uptime and response times for my applications.",
        origin,
        path: "/",
        image: "/og-home.png",
        imageAlt: `${OVERALL_TEXT[report.overall]} – ${upCount}/${total} services up`,
        keywords: ["status page", "uptime", "service health", ...domains],
    });
    const groups = new Map();
    for (const s of report.services) {
        const g = s.group || "";
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(s);
    }
    const list = report.services.length
        ? [...groups]
              .map(([g, items]) => {
                  const up = items.filter((i) => i.state !== "down").length;
                  const head = g
                      ? `<h2 class="group-title"><span>${escapeHtml(g)}</span><span>${up}/${items.length} up</span></h2>`
                      : "";
                  return `${head}<ul class="services">${items.map(renderService).join("\n")}</ul>`;
              })
              .join("\n")
        : `<ul class="services"><li class="svc-empty">Add sites to <code>src/sites.json</code>.</li></ul>`;
    return healthTemplate
        .replaceAll("{{SEO_TAGS}}", seo)
        .replaceAll("{{TITLE}}", escapeHtml(title))
        .replaceAll("{{OVERALL_STATE}}", report.overall)
        .replaceAll("{{OVERALL_TEXT}}", OVERALL_TEXT[report.overall])
        .replaceAll("{{CHECKED_AT}}", escapeHtml(report.checkedAt))
        .replaceAll("{{SERVICES_HTML}}", list);
}
