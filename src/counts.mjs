// Adapt this module locally per product. Never import it across origins.
const key = "od.counts.v1";
const stateKey = "od.counts.days.v1";
const refusal = "od.basic.off.v2";
const preference = "od.basic.v2";
const dayMs = 86400000;
// Product configuration
const registered = "menumoir";
const appTabs = /^#(goal|daily|trends|log|summaries|chat)$/;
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

export function createCounts(
  { product, allowed, existing = () => true, changed = () => {} },
  w = globalThis,
) {
  const website = Boolean(pages);
  const origin =
    "https://" + (website ? "" : product + ".") + "weopendoers.org";
  let started = false,
    viewed = false,
    failed = false;
  let automatic = false,
    policyChecked = false,
    checkedAt = 0,
    revision = 0,
    checking = false;
  function eligible(setup = false) {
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
      (!setup && !allowed())
    )
      return false;
    if (!website && l.pathname !== "/") return false;
    // Never transmit a fragment. Allow only the journal's fixed in-app tabs.
    if (!website && l.hash && !appTabs.test(l.hash)) return false;
    if (
      website &&
      !pages.has(l.pathname) &&
      !/^\/blogs\/[a-z0-9-]+\/$/.test(l.pathname)
    )
      return false;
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
  function canDefault() {
    try {
      return (
        !failed &&
        eligible(true) &&
        [refusal, preference, key, stateKey].every(
          (k) => w.localStorage.getItem(k) === null,
        )
      );
    } catch {
      return false;
    }
  }
  function removeReturns() {
    const store = w.localStorage;
    store.removeItem(key);
    store.removeItem(stateKey);
    if (store.getItem(key) !== null || store.getItem(stateKey) !== null)
      throw Error();
  }
  function clear() {
    failed = true;
    automatic = false;
    try {
      const store = w.localStorage;
      // The refusal is independent of activity and cannot be overwritten by stale updates.
      try {
        store.setItem(refusal, "1");
        store.removeItem(preference);
      } finally {
        removeReturns();
      }
      failed = store.getItem(refusal) !== "1";
    } catch {
      /* Leave a visible retry even when the old grant could not be removed. */
    }
  }
  function grant() {
    const stored = w.localStorage.getItem(key);
    if (stored === null) return;
    const s = JSON.parse(stored);
    if (
      s?.yes !== true ||
      !Number.isSafeInteger(s.since) ||
      s.since <= 0 ||
      s.since > Date.now()
    )
      throw Error();
    if (Date.now() - s.since >= 180 * dayMs) {
      if (w.localStorage.getItem(preference) === null) clear();
      else removeReturns();
      return;
    }
    return s.since;
  }
  function choice() {
    if (failed || w.localStorage.getItem(refusal) !== null) return "off";
    const stored = w.localStorage.getItem(preference);
    if (stored !== null)
      return stored === "on" || stored === "auto" ? stored : "off";
    if (w.localStorage.getItem(key) !== null) return grant() ? "on" : "off";
    if (!website || w.localStorage.getItem(stateKey) !== null) return "off";
    return "auto";
  }
  function basic() {
    try {
      if (failed) return true; // Keep the control available for a withdrawal retry.
      const mode = choice();
      return (
        mode === "on" ||
        (mode === "auto" &&
          automatic &&
          Date.now() >= checkedAt &&
          Date.now() - checkedAt < 300000)
      );
    } catch {
      return false;
    }
  }
  function optedIn() {
    try {
      return !failed && choice() !== "off" && Boolean(grant());
    } catch {
      return false;
    }
  }
  function canEnable() {
    try {
      return !failed && eligible();
    } catch {
      return false;
    }
  }
  function enabled() {
    return canEnable() && basic() && optedIn();
  }
  function access() {
    if (
      !canEnable() ||
      !basic() ||
      w.navigator.onLine === false ||
      w.document.visibilityState !== "visible"
    )
      return;
    const since = grant();
    if (failed || !basic()) return;
    return since || choice();
  }
  function resetPolicy() {
    revision++;
    automatic = false;
    checking = false;
    policyChecked = false;
  }
  async function request(version, body) {
    const result = await w.fetch(origin + "/_od/count", {
      method: body ? "POST" : "GET",
      headers: { "X-OD-Count": version },
      body,
      mode: "same-origin",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      keepalive: Boolean(body),
      signal: w.AbortSignal.timeout(3000),
    });
    if (version === "2-auto" && result.status === 403) {
      resetPolicy();
      policyChecked = true;
      changed();
    }
    return result;
  }
  function send(event, since) {
    try {
      if (access() !== since) return;
      const returning = typeof since === "number";
      const resume = event === "page_view" && viewed;
      if (resume && (website || !returning)) return;
      const tokens = [event];
      if (event === "page_view") {
        if (website)
          tokens.push("page_" + (pages.get(w.location.pathname) ?? "post"));
        tokens.push("via_" + (resume ? "direct" : source(w)));
      }
      if (!returning) {
        if (event === "install_observed" || access() !== since) return;
        if (event === "page_view") viewed = true;
        void request(
          since === "auto" ? "2-auto" : "2-basic",
          tokens.join(" "),
        ).catch(() => {});
        return;
      }
      const previous = JSON.parse(w.localStorage.getItem(stateKey));
      const s = previous?.since === since ? previous : { since };
      const now = Date.now(),
        day = Math.floor(now / dayMs),
        week = Math.floor((day + 3) / 7);
      const month = new Date(now).toISOString().slice(0, 7);
      if (
        resume &&
        (s.day ?? Math.floor(since / dayMs)) === day &&
        now - (s.last ?? since) < 1800000
      )
        return;
      if (
        event === "page_view" &&
        !website &&
        (w.navigator.standalone === true ||
          w.matchMedia?.("(display-mode: standalone)").matches)
      )
        tokens.push("standalone");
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
      if (access() !== since) {
        if (JSON.parse(w.localStorage.getItem(stateKey))?.since === since)
          w.localStorage.removeItem(stateKey);
        return;
      }
      if (event === "page_view") viewed = true;
      void request("2-return", tokens.join(" ")).catch(() => {});
    } catch {
      /* Drop the observation without logging, buffering or retrying. */
    }
  }
  function emit(event) {
    try {
      const since = access();
      if (!since) return;
      if (typeof since === "number" && w.navigator.locks)
        void w.navigator.locks
          .request(key, () => send(event, since))
          .catch(() => {});
      else send(event, since);
    } catch {
      /* Optional. */
    }
  }
  async function checkDefault() {
    checking = true;
    const current = revision;
    try {
      const response = await request("policy");
      if (
        current === revision &&
        response.status === 204 &&
        choice() === "auto" &&
        canEnable()
      ) {
        checkedAt = Date.now();
        automatic = true;
        view();
      }
    } catch {
      /* Unknown policy means no automatic counts. */
    } finally {
      if (current === revision) {
        checking = false;
        policyChecked = true;
      }
      try {
        changed();
      } catch {
        /* Ignore detached controls. */
      }
    }
  }
  function view() {
    try {
      if (
        w.document.visibilityState !== "visible" ||
        !canEnable() ||
        w.navigator.onLine === false
      )
        return;
      if (choice() === "auto" && !basic()) {
        grant(); // Expire paused grants even if this region does not qualify.
        if (!checking && (!policyChecked || automatic)) void checkDefault();
        return;
      }
      if (!website || !viewed) emit("page_view");
    } catch {
      /* Drop invalid or inaccessible preferences. */
    }
  }
  function start() {
    try {
      if (!website && canDefault() && eligible() && existing() === false)
        w.localStorage.setItem(preference, "auto");
      if (started) return view();
      started = true;
      w.document.addEventListener("visibilitychange", () => {
        if (w.document.visibilityState === "hidden") resetPolicy();
        else view();
      });
      w.addEventListener("online", () => {
        resetPolicy();
        view();
      });
      if (!website)
        w.addEventListener("appinstalled", (e) => {
          if (e.isTrusted && enabled()) emit("install_observed");
        });
      view();
    } catch {
      /* Inaccessible storage cannot authorize a send. */
    }
  }
  function setBasic(on) {
    if (on !== true) {
      clear();
      return false;
    }
    try {
      if (!canEnable()) return false;
      if (!basic() && !optedIn()) removeReturns();
      w.localStorage.setItem(preference, "on");
      w.localStorage.removeItem(refusal);
      if (started && !viewed) view();
      return basic();
    } catch {
      return false;
    }
  }
  function setEnabled(on) {
    if (on !== true) {
      try {
        // A legacy return grant is also the only evidence of an affirmative basic choice.
        if (w.localStorage.getItem(preference) === null && optedIn())
          w.localStorage.setItem(preference, "on");
        removeReturns();
      } catch {
        clear();
      }
      return false;
    }
    try {
      if (!canEnable() || !basic()) return false;
      if (!optedIn()) {
        if (w.localStorage.getItem(preference) === null)
          w.localStorage.setItem(preference, "auto");
        if (!basic()) return false;
        const since = Date.now(),
          value = JSON.stringify({ yes: true, since });
        w.localStorage.setItem(key, value);
        if (!enabled()) {
          if (w.localStorage.getItem(key) === value)
            w.localStorage.removeItem(key);
          if (JSON.parse(w.localStorage.getItem(stateKey))?.since === since)
            w.localStorage.removeItem(stateKey);
          return false;
        }
      }
      if (started && !viewed) view();
      return enabled();
    } catch {
      return false;
    }
  }
  function record(event) {
    if (!actions.includes(event)) return;
    try {
      if (
        automatic &&
        choice() === "auto" &&
        !basic() &&
        canEnable() &&
        !checking &&
        w.document.visibilityState === "visible" &&
        w.navigator.onLine !== false
      ) {
        // Drop this action. Never replay events after a policy or consent change.
        void checkDefault();
      } else emit(event);
    } catch {
      /* Discard when storage is unavailable. */
    }
  }
  return {
    start,
    basic,
    setBasic,
    canDefault,
    canDecline() {
      try {
        return !basic() && w.localStorage.getItem(refusal) === null;
      } catch {
        return false;
      }
    },
    pending: () => checking && !basic(),
    clearFailed: () => failed,
    enabled,
    setEnabled,
    record,
    clear,
    canEnable,
    optedIn,
  };
}
