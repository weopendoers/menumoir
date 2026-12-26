// Adapt this module locally per product. Never import it across origins.
const key = "od.counts.v1";
const stateKey = "od.counts.days.v1";
const dayMs = 86400000;
// Product configuration
const registered = "menumoir";
const actions = ["workflow_complete", "workflow_failed", "feature_used"];
const pages = null;
const bot =
  /bot|spider|crawler|headless|lighthouse|synthetic|playwright|puppeteer|selenium|codex|chatgpt|curl|wget|automation|monitor/i;

function source(w) {
  if (!w.document.referrer) return "direct";
  const host = new URL(w.document.referrer).hostname;
  if (host === "weopendoers.org" || host.endsWith(".weopendoers.org"))
    return "opendoers";
  if (
    [
      "google.com",
      "www.google.com",
      "bing.com",
      "www.bing.com",
      "duckduckgo.com",
    ].includes(host)
  )
    return "search";
  if (["github.com", "www.linkedin.com", "linkedin.com"].includes(host))
    return "community";
  return "other";
}

export function createCounts({ product, allowed }, w = globalThis) {
  const website = Boolean(pages);
  const origin =
    "https://" + (website ? "" : product + ".") + "weopendoers.org";
  let started = false,
    viewed = false,
    failed = false;
  function eligible() {
    const { location: l, navigator: n, document: d } = w;
    if (
      product !== registered ||
      l.origin !== origin ||
      w.localStorage.getItem("od.internal") === "1" ||
      w.top !== w.self ||
      l.search ||
      n.webdriver ||
      n.globalPrivacyControl ||
      n.doNotTrack === "1" ||
      bot.test(n.userAgent) ||
      d.prerendering ||
      !allowed()
    )
      return false;
    if (!website && l.pathname !== "/") return false;
    if (d.referrer) {
      const ref = new URL(d.referrer);
      if (
        ref.origin !== origin &&
        (ref.protocol !== "https:" ||
          !ref.hostname.includes(".") ||
          ref.hostname.endsWith(".local") ||
          /^[0-9.]+$/.test(ref.hostname) ||
          ref.hostname.startsWith("["))
      )
        return false;
    }
    return true;
  }
  function clear() {
    failed = true;
    try {
      w.localStorage.removeItem(key);
      w.localStorage.removeItem(stateKey);
      failed = w.localStorage.getItem(key) !== null;
    } catch {
      /* Block this document even if storage failed. */
    }
  }
  function read(choiceOnly = false) {
    if (failed || (!choiceOnly && !eligible())) return;
    const s = JSON.parse(w.localStorage.getItem(key));
    if (
      s?.yes !== true ||
      !Number.isSafeInteger(s.since) ||
      s.since > Date.now()
    )
      return;
    if (Date.now() - s.since >= 180 * dayMs) {
      clear();
      return;
    }
    return s.since;
  }
  function optedIn() {
    try {
      return Boolean(read(true)) || failed;
    } catch {
      return false;
    }
  }
  function canEnable() {
    try {
      return eligible();
    } catch {
      return false;
    }
  }
  function enabled() {
    try {
      return Boolean(read());
    } catch {
      return false;
    }
  }
  function send(event, since) {
    try {
      const previous = JSON.parse(w.localStorage.getItem(stateKey));
      const s = previous?.since === since ? previous : { since };
      if (
        read() !== since ||
        w.navigator.onLine === false ||
        w.document.visibilityState !== "visible"
      )
        return;
      const now = Date.now(),
        day = Math.floor(now / dayMs),
        week = Math.floor((day + 3) / 7);
      const month = new Date(now).toISOString().slice(0, 7);
      const resume = event === "page_view" && viewed;
      if (resume && (website || (s.day === day && now - s.last < 1800000)))
        return;
      const tokens = [event];
      if (event === "page_view") {
        if (website)
          tokens.push("page_" + (pages.get(w.location.pathname) ?? "post"));
        else if (
          w.navigator.standalone === true ||
          w.matchMedia?.("(display-mode: standalone)").matches
        )
          tokens.push("standalone");
      }
      if (!s.last || now - s.last >= 1800000) {
        tokens.push(
          "session_start",
          "source_" + (resume ? "direct" : source(w)),
        );
        if (website)
          tokens.push("landing_" + (pages.get(w.location.pathname) ?? "post"));
      }
      if (s.day !== day) {
        tokens.push(
          "active_day",
          s.first == null ? "first_seen" : "return_day",
        );
        s.first ??= day;
        const age = day - s.first;
        if ([1, 7, 30].includes(age)) tokens.push("retained_d" + age);
      }
      if (s.week !== week) tokens.push("active_week");
      if (s.month !== month) tokens.push("active_month");
      if (event === "workflow_complete" && !s.activated) {
        tokens.push("activated");
        s.activated = true;
      }
      if (event === "feature_used" && !s.used) {
        tokens.push("adopted");
        s.used = true;
      }
      Object.assign(s, { day, week, month, last: now });
      w.localStorage.setItem(stateKey, JSON.stringify(s));
      if (read() !== since) {
        if (JSON.parse(w.localStorage.getItem(stateKey))?.since === since)
          w.localStorage.removeItem(stateKey);
        return;
      }
      if (event === "page_view") viewed = true;
      void w
        .fetch(origin + "/_od/count", {
          method: "POST",
          headers: { "X-OD-Count": "1" },
          body: tokens.join(" "),
          mode: "same-origin",
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
          keepalive: true,
          signal: w.AbortSignal.timeout(3000),
        })
        .catch(() => {});
    } catch {
      /* Drop the observation without logging, buffering or retrying. */
    }
  }
  function emit(event) {
    try {
      const since = read();
      if (!since) return;
      if (w.navigator.locks)
        void w.navigator.locks
          .request(key, () => send(event, since))
          .catch(() => {});
      else send(event, since);
    } catch {
      /* Optional. */
    }
  }
  function view() {
    try {
      if (
        (website && viewed) ||
        w.document.visibilityState !== "visible" ||
        !enabled()
      )
        return;
      emit("page_view");
    } catch {
      /* Optional. */
    }
  }
  function start() {
    if (started) return view();
    started = true;
    try {
      w.document.addEventListener("visibilitychange", view);
      if (!website)
        w.addEventListener("appinstalled", (e) => {
          if (e.isTrusted) emit("install_observed");
        });
      view();
    } catch {
      /* No analytics in unsupported contexts. */
    }
  }
  function setEnabled(on) {
    if (on !== true) {
      clear();
      return false;
    }
    try {
      if (failed || !eligible()) return false;
      if (!optedIn())
        w.localStorage.setItem(
          key,
          JSON.stringify({ yes: true, since: Date.now() }),
        );
      if (started) view();
      return enabled();
    } catch {
      return false;
    }
  }
  function record(event) {
    if (actions.includes(event)) emit(event);
  }
  return {
    start,
    clearFailed: () => failed,
    enabled,
    setEnabled,
    record,
    clear,
    canEnable,
    optedIn,
  };
}
