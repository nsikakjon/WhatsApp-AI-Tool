import { FEATURE_SWITCHES, SWITCH_GROUPS, switchOn, type FeatureSwitch, type SwitchStore } from "../core/feature-switches.js";
import { notice, SUPPORT_CSS } from "./flyer-support.js";
import { esc, pageShell } from "./page.js";

// The feature switches page at /dashboard/switches: every plain on/off setting
// that used to need Railway's Variables and a Deploy. Saving stores the switch;
// the Restart button makes the server pick it up.

export interface SwitchesDeps {
  store: SwitchStore;
  /** What the server is running with now, from when it started. */
  running: Map<string, boolean>;
  /** Railway's own value for a switch. */
  railway(name: string): string | undefined;
  /** Why the saved switches weren't applied at start-up, if they weren't. */
  startProblem: string | null;
  /** The problem the settings would have with these switches saved, or null when they load. */
  check(saved: Map<string, boolean>): string | null;
  /** Stops the server so Railway starts it again with the saved switches. */
  restart?(): void;
}

export interface SwitchRow {
  sw: FeatureSwitch;
  running: boolean;
  /** The dashboard's saved value, or undefined when Railway's is used. */
  saved: boolean | undefined;
  railway: boolean;
  /** On or off once the server restarts. */
  next: boolean;
}

export function switchRows(deps: Pick<SwitchesDeps, "running" | "railway">, saved: Map<string, boolean>): SwitchRow[] {
  return FEATURE_SWITCHES.map((sw) => {
    const railway = switchOn(sw, deps.railway(sw.name));
    const own = saved.get(sw.name);
    return { sw, running: deps.running.get(sw.name) ?? railway, saved: own, railway, next: own ?? railway };
  });
}

function row(r: SwitchRow): string {
  const waiting = r.next !== r.running;
  const action = (value: string, label: string, cls = "") =>
    `<form method="post" action="/dashboard/switches/${encodeURIComponent(r.sw.name)}"><input type="hidden" name="to" value="${value}"><button type="submit"${
      cls ? ` class="${cls}"` : ""
    }>${label}</button></form>`;
  return `<tr${waiting ? ' class="waiting"' : ""}><td><b>${esc(r.sw.label)}</b><span class="small">${esc(r.sw.about)}</span><code>${esc(r.sw.name)}</code></td>
<td><span class="state ${r.running ? "on" : "off"}">${r.running ? "On" : "Off"}</span>${waiting ? `<span class="small">${r.next ? "On" : "Off"} after restart</span>` : ""}</td>
<td class="actions">${r.next ? action("off", "Switch off", "link") : action("on", "Switch on")}${
    r.saved !== undefined
      ? `<span class="small">Set here. Railway says ${r.railway ? "on" : "off"}.</span>${r.saved !== r.railway ? action("railway", "Use Railway's setting", "link") : ""}`
      : `<span class="small">From Railway</span>`
  }</td></tr>`;
}

export function renderSwitches(
  rows: SwitchRow[] | "error",
  options: { startProblem: string | null; canRestart: boolean; saved?: string; problem?: string },
): string {
  if (rows === "error") {
    return pageShell({
      title: "Switches",
      crumb: "Feature switches",
      heading: "Feature <b>switches</b>",
      nav: `<a href="/dashboard">Back to analytics</a>`,
      body: `<p class="problem">Couldn't read the switches. If migration 0107 hasn't been run yet, run it in Supabase, then refresh.</p>`,
    });
  }
  const waiting = rows.filter((r) => r.next !== r.running);
  const restart = waiting.length
    ? `<section id="restart" class="restart"><h2>${waiting.length} change${waiting.length === 1 ? "" : "s"} waiting</h2>
<p class="intro">${waiting.map((r) => `${esc(r.sw.label)} goes ${r.next ? "on" : "off"}`).join(", ")}. Changes apply when the server restarts.</p>
${
  options.canRestart
    ? `<form method="post" action="/dashboard/switches/restart" class="entry">
<label class="tick wide"><input type="checkbox" name="sure" required> Restart now. Every number goes quiet for about a minute; WhatsApp holds the messages and they're answered once it's back.</label>
<button type="submit">Restart to apply</button></form>`
    : `<p class="intro">Restart the server from Railway to apply them.</p>`
}</section>`
    : "";
  const groups = SWITCH_GROUPS.map((g) => {
    const list = rows.filter((r) => r.sw.group === g);
    return list.length
      ? `<section><h2>${esc(g)}</h2><div class="scroll"><table class="wide switches"><thead><tr><th>Feature</th><th>Now</th><th></th></tr></thead><tbody>${list
          .map(row)
          .join("")}</tbody></table></div></section>`
      : "";
  }).join("");
  return pageShell({
    title: "Switches",
    crumb: "Feature switches",
    heading: "Feature <b>switches</b>",
    badge: "Apply after a restart",
    nav: `<a href="/dashboard">Back to analytics</a>`,
    body: `${notice(options)}${options.startProblem ? `<p class="problem" role="alert">${esc(options.startProblem)}</p>` : ""}
<p class="intro lead">Turn features on and off for everyone here, instead of in Railway's Variables. A switch you set here wins over Railway. Most features also need their migration run in Supabase first: if a feature you switch on shows an error, switch it off again and ask for the migration.</p>
${restart}${groups}
<footer>Keys, numbers and template names still live in Railway. The master on/off switch is on the Overview tab.</footer>`,
    css: `${SUPPORT_CSS}
.switches td b { display:block; }
.switches code { display:block; color:var(--muted); font-size:12px; margin-top:4px; }
.switches tr.waiting td { background:rgba(198,255,31,.06); }
.state { font:600 13px/1 var(--accent); padding:4px 10px; border-radius:20px; }
.state.on { background:rgba(198,255,31,.18); color:var(--lime); }
.state.off { background:rgba(255,255,255,.06); color:var(--muted); }
td.actions { white-space:nowrap; }
td.actions form { display:inline; margin-right:12px; }
td.actions button:not(.link) { font:600 13px/1 var(--accent); background:var(--lime); color:#0c0d0d; border:0; border-radius:8px; padding:8px 12px; cursor:pointer; }
.restart { border:1px solid rgba(198,255,31,.35); border-radius:14px; padding:4px 18px 18px; margin-top:24px; }
.entry .tick { display:flex; gap:8px; align-items:flex-start; color:var(--text); }`,
  });
}
