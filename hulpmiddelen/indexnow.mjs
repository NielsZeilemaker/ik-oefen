// IndexNow: tell Bing, Yandex, Seznam, Naver etc. which pages are new or changed, right after a production deploy.
// No account needed: the key below is public on purpose (it's served at /<key>.txt to prove we own the site).
// Same script in every site repo; only the arguments differ.
//
//   node indexnow.mjs prepare <outdir> <https://site> <key> [sitemap.xml ...]   (after the build, before deploy)
//   node indexnow.mjs ping <outdir>                                            (after the deploy)
//
// prepare: writes the key file, hashes every page in the sitemap(s) that exists as a built file (dynamic URLs, e.g.
// Worker-rendered pages, are skipped), compares with /indexnow.json of the live site (the previous deploy) and writes
// the new manifest to <outdir>/indexnow.json plus the list of new/changed URLs to <outdir>/../.indexnow-todo.json.
// ping: sends that list (10,000 URLs per request). Never fails the deploy: problems become workflow warnings.
// INDEXNOW_IGNORE (env, a regex): text left out of the hash, e.g. a build date in every footer, so a rebuild with
// nothing new doesn't count as a change.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";

const [mode, outArg, site, key, ...maps] = process.argv.slice(2);
const out = resolve(outArg || ".");
const todoFile = join(dirname(out), ".indexnow-todo.json");
const warn = (m) => console.log(`::warning::IndexNow: ${m}`);

function fileFor(path) {
  const p = decodeURIComponent(path).replace(/^\/+/, "");
  const tries = p === "" || p.endsWith("/") ? [join(out, p, "index.html")] : [join(out, p), join(out, p + ".html"), join(out, p, "index.html")];
  return tries.find((f) => existsSync(f) && statSync(f).isFile());
}

async function prepare() {
  if (!site || !/^[a-zA-Z0-9-]{8,128}$/.test(key || "")) throw new Error("usage: prepare <outdir> <https://site> <key> [sitemap ...]");
  const base = site.replace(/\/$/, ""), host = new URL(base).host;
  writeFileSync(join(out, `${key}.txt`), key);
  const urls = new Set();
  for (const m of maps.length ? maps : ["sitemap.xml"]) {
    const xml = readFileSync(join(out, m), "utf8");
    for (const [, loc] of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
      const u = loc.replace(/&amp;/g, "&");
      if (/\.xml$/.test(u) && /<sitemapindex/.test(xml)) { maps.push(new URL(u).pathname.slice(1)); continue; }   // sitemap index
      if (new URL(u).host === host) urls.add(u);
    }
  }
  const ignore = process.env.INDEXNOW_IGNORE ? new RegExp(process.env.INDEXNOW_IGNORE, "g") : null;
  const pages = {};
  for (const u of urls) {
    const f = fileFor(new URL(u).pathname);
    if (f) pages[u] = createHash("sha256").update(ignore ? readFileSync(f, "utf8").replace(ignore, "") : readFileSync(f)).digest("hex").slice(0, 16);
  }
  let prev = null;
  try {
    const r = await fetch(`${base}/indexnow.json`, { headers: { "cache-control": "no-cache" } });
    if (r.ok) prev = (await r.json()).pages;
  } catch {}
  const changed = Object.keys(pages).filter((u) => !prev || prev[u] !== pages[u]);
  writeFileSync(join(out, "indexnow.json"), JSON.stringify({ pages }));
  writeFileSync(todoFile, JSON.stringify({ host, key, keyLocation: `${base}/${key}.txt`, urlList: changed }));
  console.log(`IndexNow: ${Object.keys(pages).length} pages, ${changed.length} new or changed${prev ? "" : " (first run: all)"}`);
}

async function ping() {
  if (!existsSync(todoFile)) return warn("nothing prepared");
  const t = JSON.parse(readFileSync(todoFile, "utf8"));
  if (!t.urlList.length) return console.log("IndexNow: nothing changed");
  // Retry for ~10 minutes on 403 (a new key isn't verified yet: IndexNow checks the key file a few minutes after the
  // first request), 429 and 5xx. The hashes are already live with this deploy, so URLs that still fail here aren't
  // retried by the next deploy: the warning names them so they can be resent by hand.
  const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
  for (let i = 0; i < t.urlList.length; i += 10000) {
    const urlList = t.urlList.slice(i, i + 10000);
    let last = "";
    for (const pause of [0, 30, 60, 120, 180, 240]) {
      if (pause) { console.log(`IndexNow: ${last}; retrying in ${pause} s`); await wait(pause); }
      try {
        const r = await fetch("https://api.indexnow.org/indexnow", {
          method: "POST", headers: { "content-type": "application/json; charset=utf-8" },
          body: JSON.stringify({ host: t.host, key: t.key, keyLocation: t.keyLocation, urlList }),
        });
        if (r.status === 200 || r.status === 202) { console.log(`IndexNow: sent ${urlList.length} URLs (HTTP ${r.status})`); last = ""; break; }
        last = `HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`;
        if (!(r.status === 403 || r.status === 429 || r.status >= 500)) break;   // 400/422: retrying won't help
      } catch (e) { last = String(e?.message || e); }
    }
    if (last) warn(`not sent (${urlList.length} URLs, e.g. ${urlList.slice(0, 3).join(" ")}): ${last}`);
  }
}

(mode === "prepare" ? prepare : mode === "ping" ? ping : () => { throw new Error("mode: prepare | ping"); })()
  .catch((e) => warn(e.message));   // never fail the deploy over this
