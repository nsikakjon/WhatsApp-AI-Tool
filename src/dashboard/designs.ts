import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { esc, pageShell } from "./page.js";
import { availableFonts, BUILT_IN, builtInDoc, DESIGN_PLANS, designLoader, fontPath, newDesignId, refreshDesigns, type DesignPlan, type DesignStore, type StoredDesign } from "../products/flyer/designs-store.js";
import { allowsDesign, cheapestWith } from "../products/flyer/plans.js";
import { BLENDS, FIELDS, parseDoc, renderLayered, type DesignDoc } from "../products/flyer/layered.js";
import { exportPsd, importPsd, keepSpotSettings } from "../products/flyer/psd.js";
import { loadFonts, placeholderCutout, placeholderPortrait, renderBirthdayFlyer } from "../products/flyer/render.js";
import { SAMPLE_WISH, SAMPLE_WISH_FR } from "../products/flyer/goldstars.js";
import { THEMES, type Theme } from "../products/flyer/themes.js";

// The flyer design console at /dashboard/designs: upload a layered Photoshop
// file, move and style its fill-in spots on a live preview, pick the plan
// that gets it and switch it on for the flyer bot.

const PLAN_LABEL: Record<string, string> = { free: "Free", standard: "Standard", premium: "Premium", deluxe: "Deluxe" };
const MAX_UPLOAD = 120 * 1024 * 1024;

export interface DesignConsoleDeps {
  store: DesignStore;
  /** Checks a form or save came from the dashboard itself. */
  sameSite: (origin?: string, referer?: string, host?: string) => boolean;
  log?: Pick<Console, "error">;
}

type Sample = { name: string; dateLabel: string; groupName: string; lang: "en" | "fr"; photo?: Uint8Array };

async function sampleInput(s: Sample) {
  return {
    photo: s.photo ?? (await placeholderPortrait()),
    cutout: s.photo ? undefined : await placeholderCutout(),
    name: s.name,
    dateLabel: s.dateLabel,
    groupName: s.groupName,
    wish: s.lang === "fr" ? SAMPLE_WISH_FR : SAMPLE_WISH,
    lang: s.lang,
  };
}

const DEFAULT_SAMPLE: Sample = { name: "Adaeze Okafor", dateLabel: "14 October", groupName: "Class of '98", lang: "en" };

/** Names the uploaded pictures by their full storage path, under a fresh folder so old previews never show. */
async function saveImport(store: DesignStore, id: string, files: Map<string, Buffer>, doc: DesignDoc): Promise<DesignDoc> {
  const folder = `${id}/${Date.now().toString(36)}`;
  const paths = new Map<string, string>();
  for (const [name, bytes] of files) paths.set(name, await store.putFile(`${folder}/${name}`, bytes, "image/png"));
  return {
    ...doc,
    layers: doc.layers.map((l) => (l.kind === "art" ? { ...l, file: paths.get(l.file) ?? l.file } : l.kind === "photo" && l.mask ? { ...l, mask: paths.get(l.mask) ?? l.mask } : l)),
  };
}

export function createDesignConsole(deps: DesignConsoleDeps) {
  const app = new Hono();
  const { store } = deps;
  const assets = designLoader(store);
  const log = deps.log ?? console;
  // Notes from the last upload, shown once on the design's page.
  const notes = new Map<string, string[]>();
  const refresh = () => refreshDesigns(store).catch((err) => log.error("Couldn't reload flyer designs:", err));
  const allowed = (c: { req: { header: (n: string) => string | undefined } }) => deps.sameSite(c.req.header("origin"), c.req.header("referer"), c.req.header("host"));
  const upload = bodyLimit({ maxSize: MAX_UPLOAD, onError: (c) => c.text("That file is over 120 MB. Save it at flyer size (1080 × 1350) and try again.", 413) });

  app.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const [designs, fonts] = await Promise.all([store.list(), store.fonts()]).catch((err) => {
      log.error("Designs failed to load:", err);
      return ["error", []] as const;
    });
    return c.html(renderDesignList(designs, fonts.map((f) => f.family), { problem: c.req.query("problem")?.slice(0, 300), saved: c.req.query("saved")?.slice(0, 80) }));
  });

  app.post("/", upload, async (c) => {
    if (!allowed(c)) return c.text("Not allowed.", 403);
    const form = await c.req.parseBody();
    const file = form.file;
    const label = String(form.label ?? "").trim().slice(0, 40);
    const labelFr = String(form.label_fr ?? "").trim().slice(0, 40) || label;
    const back = (problem: string) => c.redirect(`/dashboard/designs?problem=${encodeURIComponent(problem)}#upload`, 303);
    if (!(file instanceof File) || file.size === 0) return back("Choose a Photoshop (.psd) file to upload.");
    if (!label) return back("Give the design a name, e.g. Gold frame.");
    if (/\d/.test(label + labelFr)) return back("Keep numbers out of design names: admins pick designs by number.");
    if (/\.ai$/i.test(file.name)) return back("That's an Illustrator file. In Illustrator choose File > Export > Export As > Photoshop (.psd), tick Write Layers, and upload that.");
    let imported;
    try {
      imported = importPsd(new Uint8Array(await file.arrayBuffer()), { fonts: availableFonts() });
    } catch (err) {
      return back((err as Error).message);
    }
    const id = newDesignId(label);
    try {
      const doc = await saveImport(store, id, imported.files, imported.doc);
      const sourcePath = await store.putFile(`${id}/source.psd`, new Uint8Array(await file.arrayBuffer()), "image/vnd.adobe.photoshop");
      const order = (await store.list()).reduce((m, d) => Math.max(m, d.sortOrder), 0) + 1;
      await store.create({ id, label, labelFr, plan: "standard", active: false, sortOrder: order, doc, sourcePath });
    } catch (err) {
      log.error("Couldn't save an uploaded design:", err);
      return back("Couldn't save the design just now. Please try again.");
    }
    notes.set(id, imported.warnings);
    return c.redirect(`/dashboard/designs/${id}`, 303);
  });

  app.post("/fonts", upload, async (c) => {
    if (!allowed(c)) return c.text("Not allowed.", 403);
    const file = (await c.req.parseBody()).font;
    if (!(file instanceof File) || !/\.(ttf|otf)$/i.test(file.name)) {
      return c.redirect(`/dashboard/designs?problem=${encodeURIComponent("Choose a font file ending in .ttf or .otf.")}#fonts`, 303);
    }
    await store.putFile(fontPath(file.name), new Uint8Array(await file.arrayBuffer()), "font/ttf");
    await refresh();
    return c.redirect(`/dashboard/designs?saved=${encodeURIComponent(file.name)}#fonts`, 303);
  });

  // Editing a built-in design starts from its layered copy, switched off until saved and switched on.
  app.post("/built-in/:id/edit", async (c) => {
    if (!allowed(c)) return c.text("Not allowed.", 403);
    const id = c.req.param("id");
    if (await store.get(id)) return c.redirect(`/dashboard/designs/${id}`, 303);
    const theme = BUILT_IN.find((t) => t.id === id);
    const doc = theme && builtInDoc(id);
    if (!theme || !doc) return c.redirect(`/dashboard/designs?problem=${encodeURIComponent("That design can't be edited here yet.")}#built-in`, 303);
    const cheapest = cheapestWith((p) => allowsDesign(p, id)).id;
    const plan: DesignPlan = cheapest === "organisation" ? "deluxe" : cheapest;
    await store.create({ id, label: theme.label, labelFr: theme.labelFr, plan, active: false, sortOrder: 0, doc, sourcePath: null });
    notes.set(id, ["This is an editable copy of a built-in design. Groups keep the built-in version until you switch this one on and save."]);
    return c.redirect(`/dashboard/designs/${id}`, 303);
  });

  // Built-in designs, drawn with the sample member, for the list.
  app.get("/built-in/:file", async (c) => {
    const theme = BUILT_IN.find((t) => `${t.id}.jpg` === c.req.param("file"));
    if (!theme) return c.notFound();
    loadFonts();
    const jpeg = await renderBirthdayFlyer({ ...(await sampleInput(DEFAULT_SAMPLE)), style: { theme } });
    c.header("Cache-Control", "private, max-age=600");
    return c.body(new Uint8Array(jpeg), 200, { "Content-Type": "image/jpeg" });
  });

  app.get("/:id/preview.jpg", async (c) => {
    const design = await store.get(c.req.param("id"));
    if (!design) return c.notFound();
    loadFonts();
    const jpeg = await renderLayered(design.doc, await sampleInput(DEFAULT_SAMPLE), assets);
    c.header("Cache-Control", "private, max-age=60");
    return c.body(new Uint8Array(jpeg), 200, { "Content-Type": "image/jpeg" });
  });

  // The live preview while editing: the unsaved layers drawn with the sample the owner picked.
  app.post("/:id/preview", upload, async (c) => {
    if (!allowed(c)) return c.text("Not allowed.", 403);
    const form = await c.req.parseBody();
    const doc = parseDoc(JSON.parse(String(form.doc ?? "null")));
    if ("problem" in doc) return c.text(doc.problem, 400);
    const photo = form.photo instanceof File && form.photo.size ? new Uint8Array(await form.photo.arrayBuffer()) : undefined;
    const sample: Sample = {
      name: String(form.name ?? "").slice(0, 60) || DEFAULT_SAMPLE.name,
      dateLabel: String(form.date ?? "").slice(0, 30) || DEFAULT_SAMPLE.dateLabel,
      groupName: String(form.group ?? "").slice(0, 60) || DEFAULT_SAMPLE.groupName,
      lang: form.lang === "fr" ? "fr" : "en",
      photo,
    };
    loadFonts();
    try {
      const jpeg = await renderLayered(doc, { ...(await sampleInput(sample)), logo: form.logo instanceof File && form.logo.size ? new Uint8Array(await form.logo.arrayBuffer()) : undefined }, assets);
      return c.body(new Uint8Array(jpeg), 200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store" });
    } catch (err) {
      log.error("Design preview failed:", err);
      return c.text("Couldn't draw the preview. Check the photo is a JPEG or PNG.", 400);
    }
  });

  app.get("/:id", async (c) => {
    c.header("Cache-Control", "no-store");
    const design = await store.get(c.req.param("id"));
    if (!design) return c.redirect("/dashboard/designs?problem=" + encodeURIComponent("That design doesn't exist any more."), 303);
    const warnings = notes.get(design.id) ?? [];
    notes.delete(design.id);
    const problem = c.req.query("problem")?.slice(0, 300);
    return c.html(renderEditor(design, availableFonts(), problem ? [problem, ...warnings] : warnings, c.req.query("saved") !== undefined));
  });

  app.post("/:id", async (c) => {
    if (!allowed(c)) return c.json({ problem: "Not allowed." }, 403);
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return c.json({ problem: "Nothing to save." }, 400);
    const doc = parseDoc(body.doc);
    if ("problem" in doc) return c.json({ problem: doc.problem }, 400);
    const label = String(body.label ?? "").trim().slice(0, 40);
    const labelFr = String(body.labelFr ?? "").trim().slice(0, 40) || label;
    if (!label) return c.json({ problem: "The design needs a name." }, 400);
    if (/\d/.test(label + labelFr)) return c.json({ problem: "Keep numbers out of design names: admins pick designs by number." }, 400);
    const plan = DESIGN_PLANS.find((p) => p === body.plan) ?? "standard";
    const sortOrder = Number.isInteger(body.sortOrder) ? (body.sortOrder as number) : undefined;
    try {
      await store.update(id, { doc, label, labelFr, plan, active: body.active === true, sortOrder });
    } catch (err) {
      log.error(`Couldn't save design ${id}:`, err);
      return c.json({ problem: "Couldn't save just now. Please try again." }, 500);
    }
    await refresh();
    return c.json({ ok: true });
  });

  // A new version of the Photoshop file: new artwork and spot positions, the console settings kept.
  app.post("/:id/version", upload, async (c) => {
    if (!allowed(c)) return c.text("Not allowed.", 403);
    const id = c.req.param("id");
    const design = await store.get(id);
    if (!design) return c.notFound();
    const file = (await c.req.parseBody()).file;
    const back = (problem: string) => c.redirect(`/dashboard/designs/${id}?problem=${encodeURIComponent(problem)}`, 303);
    if (!(file instanceof File) || file.size === 0) return back("Choose the Photoshop file to upload.");
    let imported;
    try {
      imported = importPsd(new Uint8Array(await file.arrayBuffer()), { fonts: availableFonts() });
    } catch (err) {
      notes.set(id, [(err as Error).message]);
      return c.redirect(`/dashboard/designs/${id}`, 303);
    }
    try {
      const doc = keepSpotSettings(await saveImport(store, id, imported.files, imported.doc), design.doc);
      const sourcePath = await store.putFile(`${id}/source.psd`, new Uint8Array(await file.arrayBuffer()), "image/vnd.adobe.photoshop");
      await store.update(id, { doc, sourcePath });
    } catch (err) {
      log.error(`Couldn't save a new version of ${id}:`, err);
      return back("Couldn't save the new version just now. Please try again.");
    }
    notes.set(id, ["New version uploaded. Spots with the same layer names kept their fonts, colours and sizes.", ...imported.warnings]);
    await refresh();
    return c.redirect(`/dashboard/designs/${id}`, 303);
  });

  app.get("/:id/design.psd", async (c) => {
    const design = await store.get(c.req.param("id"));
    if (!design) return c.notFound();
    const sample = await sampleInput(DEFAULT_SAMPLE);
    const composite = await renderLayered(design.doc, sample, assets, "png");
    const psd = await exportPsd(design.doc, assets, { photo: sample.photo, composite });
    const name = design.label.replace(/[^A-Za-z]+/g, "-").replace(/^-|-$/g, "") || "design";
    return c.body(new Uint8Array(psd), 200, { "Content-Type": "image/vnd.adobe.photoshop", "Content-Disposition": `attachment; filename="${name}.psd"` });
  });

  app.post("/:id/delete", async (c) => {
    if (!allowed(c)) return c.text("Not allowed.", 403);
    const id = c.req.param("id");
    const design = await store.get(id);
    if (!design) return c.redirect("/dashboard/designs", 303);
    if ((await c.req.parseBody()).confirm !== "on") {
      return c.redirect(`/dashboard/designs/${id}?problem=${encodeURIComponent("Tick the box to confirm deleting it.")}#delete`, 303);
    }
    await store.remove(id);
    await refresh();
    return c.redirect(`/dashboard/designs?saved=${encodeURIComponent(`Deleted ${design.label}`)}`, 303);
  });

  return app;
}

const CSS = `
.cards { display:grid; grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); gap:14px; margin-top:16px; }
.card { display:flex; flex-direction:column; gap:6px; color:var(--text); text-decoration:none; background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:10px; }
.card:hover { border-color:var(--line2); }
.card img { width:100%; height:auto; aspect-ratio:4/5; object-fit:contain; background:var(--bg); border-radius:8px; }
.card b { font:600 14px/1.25 var(--accent); }
.card span { color:var(--dim); font-size:12.5px; }
.on { color:var(--mint); } .off { color:var(--dim); }
.how { max-width:72ch; color:var(--muted); font-size:14px; }
.how code { background:var(--surface3); padding:1px 6px; border-radius:6px; color:var(--lime); }
.how li { margin:4px 0; }
.editor { display:grid; gap:20px; margin-top:24px; }
.editor > div { min-width:0; }
@media (min-width:960px) { .editor { grid-template-columns:minmax(0,1fr) 420px; align-items:start; } .stage-col { position:sticky; top:72px; } }
.stage { position:relative; width:100%; max-width:560px; margin:0 auto; user-select:none; touch-action:none; overflow:hidden; border-radius:8px; }
.stage img { display:block; width:100%; height:auto; border-radius:8px; background:var(--surface2); }
.spot { position:absolute; border:1.5px dashed rgba(198,255,31,.7); border-radius:3px; cursor:move; }
.spot.sel { border:2px solid var(--lime); background:rgba(198,255,31,.08); }
.spot .grip { position:absolute; right:-8px; bottom:-8px; width:16px; height:16px; background:var(--lime); border-radius:4px; cursor:nwse-resize; }
.spot .tag { position:absolute; left:0; top:0; font:600 11px/1 var(--accent); color:var(--limeink); background:var(--lime); padding:3px 5px; border-radius:4px; white-space:nowrap; }
.stage.clean .spot { opacity:0; }
.sample { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:8px; margin:14px auto 0; max-width:560px; }
.sample label { display:flex; flex-direction:column; gap:4px; font-size:12.5px; color:var(--muted); }
.sample input, .sample select { width:100%; box-sizing:border-box; }
.sample input, .sample select, .panel input, .panel select, .panel textarea { font:inherit; font-size:14px; color:var(--text); background:var(--bg); border:1px solid var(--line2); border-radius:8px; padding:8px; min-width:0; }
.panel { background:var(--glass),var(--surface); border:1px solid var(--line); border-radius:14px; padding:16px; }
.panel + .panel { margin-top:14px; }
.panel h3 { margin:0 0 10px; font:600 15px/1.2 var(--accent); }
.grid2 { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.grid4 { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:6px; }
.panel input:not([type=checkbox]):not([type=color]), .panel select, .panel textarea { width:100%; box-sizing:border-box; }
.panel label { display:flex; flex-direction:column; gap:4px; font-size:12.5px; color:var(--muted); }
.panel label.tick { flex-direction:row; align-items:center; gap:8px; color:var(--text); font-size:14px; }
.panel input[type=checkbox], .panel input[type=range] { accent-color:var(--lime); }
.panel input[type=checkbox] { width:18px; height:18px; }
.panel input[type=color] { padding:2px; height:38px; }
.layer { border-top:1px solid var(--line); padding:10px 0; }
.layer summary { cursor:pointer; display:flex; justify-content:space-between; gap:8px; font-size:14px; }
.layer summary .kind { color:var(--dim); font-size:12px; }
.layer[open] summary { color:var(--lime); }
.layer .fields { display:grid; gap:8px; margin-top:10px; }
.layer summary[draggable] { cursor:grab; }
.layer.above { box-shadow:inset 0 2px var(--lime); } .layer.below { box-shadow:inset 0 -2px var(--lime); }
form.drop, .stage.drop { outline:2px dashed var(--lime); outline-offset:6px; }
.keys { display:grid; grid-template-columns:auto 1fr; gap:4px 12px; font-size:13px; color:var(--muted); margin:0; }
.keys dt { color:var(--text); white-space:nowrap; } .keys dd { margin:0; }
kbd { font:600 12px/1 var(--accent); background:var(--surface3); border:1px solid var(--line2); border-radius:5px; padding:2px 5px; }
.row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.btn { font:600 14px/1 var(--accent); background:var(--surface3); color:var(--text); border:1px solid var(--line2); border-radius:10px; padding:11px 16px; cursor:pointer; text-decoration:none; display:inline-block; }
.btn.go { background:var(--lime); color:var(--limeink); border-color:transparent; }
.btn.small { padding:7px 10px; font-size:12.5px; }
.status { font-size:13px; color:var(--muted); min-height:1.2em; }
.status.bad { color:var(--red); }
.notes { margin:20px 0 0; padding:14px 18px; border-radius:14px; border:1px solid rgba(255,138,122,.3); background:var(--redsoft); }
.notes li { margin:4px 0; }
`;

const card = (href: string, img: string, title: string, sub: string) =>
  `<a class="card" href="${href}"><img src="${img}" alt="" loading="lazy" width="340" height="425"><b>${esc(title)}</b><span>${sub}</span></a>`;

function builtInCard(t: Theme, edited: boolean): string {
  const number = BUILT_IN.indexOf(t) + 1;
  const action = edited
    ? `<a class="btn small" href="/dashboard/designs/${esc(t.id)}">Open the edited copy</a>`
    : builtInDoc(t.id)
      ? `<form method="post" action="/dashboard/designs/built-in/${esc(t.id)}/edit"><button class="btn small" type="submit">Edit</button></form>`
      : `<span>Can't be edited here yet${t.id === "calendar" ? ": its day grid changes every month" : ""}.</span>`;
  return `<div class="card"><img src="/dashboard/designs/built-in/${esc(t.id)}.jpg" alt="" loading="lazy" width="340" height="425"><b>${number}. ${esc(t.label)}</b>${action}</div>`;
}

export function renderDesignList(designs: StoredDesign[] | "error", fonts: string[], notice: { problem?: string; saved?: string }): string {
  const message = notice.problem
    ? `<p class="problem" role="alert">${esc(notice.problem)}</p>`
    : notice.saved
      ? `<p class="saved" role="status">${esc(notice.saved.startsWith("Deleted") ? notice.saved : `Added ${notice.saved}`)}.</p>`
      : "";
  const edited = new Set(designs === "error" ? [] : designs.map((d) => d.id));
  const mine =
    designs === "error"
      ? `<p class="problem">Couldn't read the designs from the database just now. Please refresh in a minute.</p>`
      : designs.length
        ? `<div class="cards">${designs
            .map((d) =>
              card(
                `/dashboard/designs/${esc(d.id)}`,
                `/dashboard/designs/${esc(d.id)}/preview.jpg?v=${encodeURIComponent(d.updatedAt)}`,
                d.label,
                (BUILT_IN.some((t) => t.id === d.id) ? "Built-in, edited · " : "") +
                `<span class="${d.active ? "on" : "off"}">${d.active ? `On · design ${THEMES.findIndex((t) => t.id === d.id) + 1}` : "Off"}</span> · ${PLAN_LABEL[d.plan]} plan and up`,
              ),
            )
            .join("")}</div>`
        : `<p class="intro">None yet. Upload a Photoshop file below to make the first one.</p>`;
  const body = `${message}
<section id="mine"><h2>Your designs</h2>
<p class="intro">Made here from Photoshop files. A design is off until you switch it on, so groups never see one that's half done.</p>
${mine}</section>
<section id="upload"><h2>Upload a Photoshop file</h2>
<div class="how"><p>Design the flyer in Photoshop at 1080 × 1350 pixels (the shape WhatsApp shows biggest). Name the layers that change for each member in curly brackets; everything else stays as artwork:</p>
<ul>
<li><code>{photo}</code> where the member's photo goes, in that layer's shape (a circle, a rounded box, a brush shape). Name it <code>{cutout}</code> to stand the person in front with their background removed.</li>
<li><code>{name}</code>, <code>{firstname}</code>, <code>{date}</code>, <code>{day}</code>, <code>{month}</code>, <code>{wish}</code>, <code>{group}</code>: the member's details. A text layer can mix words and spots, like <code>{date} • {group}</code>.</li>
<li><code>{happy}</code> and <code>{birthday}</code>: the words "Happy" and "Birthday", in French for French-speaking groups.</li>
<li><code>{logo}</code> where the group's logo goes, and <code>{background}</code> on artwork a group's own background picture may replace.</li>
</ul>
<p>Artwork above the <code>{photo}</code> layer, like a frame, stays on top of the photo. Layer styles (shadows, strokes, glows) on artwork need right-click &gt; Rasterize Layer Style first. From Illustrator: File &gt; Export &gt; Export As &gt; Photoshop (.psd) with Write Layers ticked.</p></div>
<form class="entry" method="post" action="/dashboard/designs" enctype="multipart/form-data" data-drop>
<label class="wide">Photoshop file (.psd), or drop it here<input type="file" name="file" accept=".psd,image/vnd.adobe.photoshop" required></label>
<label>Design name<input name="label" maxlength="40" required placeholder="Gold frame"></label>
<label>French name<input name="label_fr" maxlength="40" placeholder="Cadre doré"></label>
<button type="submit">Upload and open in the console</button>
</form></section>
<section id="fonts"><h2>Fonts</h2>
<p class="intro">Text spots can use the built-in fonts or any you upload here (.ttf or .otf, with a licence that allows use on a server; Google Fonts are fine). A font in your Photoshop file is matched by name once it's uploaded. Uploaded: ${fonts.length ? esc(fonts.join(", ")) : "none yet"}.</p>
<form class="entry" method="post" action="/dashboard/designs/fonts" enctype="multipart/form-data" data-drop>
<label class="wide">Font file, or drop it here<input type="file" name="font" accept=".ttf,.otf" required></label>
<button type="submit">Upload font</button>
</form></section>
<section id="built-in"><h2>Built into the bot</h2>
<p class="intro">The ${BUILT_IN.length} designs written in code, shown with a sample member. Press Edit to make an editable copy: groups keep the built-in version until you switch the copy on.</p>
<div class="cards">${BUILT_IN.map((t) => builtInCard(t, edited.has(t.id))).join("")}</div></section>
<script>${DROP_JS}</script>`;
  return pageShell({
    title: "yarnOga flyer designs",
    crumb: "Design console",
    heading: "Flyer <b>designs</b>",
    nav: `<a href="/dashboard">Back to analytics</a><a href="#mine">Your designs</a><a href="#upload">Upload</a><a href="#fonts">Fonts</a><a href="#built-in">Built in</a>`,
    body,
    css: CSS,
  });
}

export function renderEditor(design: StoredDesign, fonts: string[], warnings: string[], saved: boolean): string {
  const data = JSON.stringify({ id: design.id, label: design.label, labelFr: design.labelFr, plan: design.plan, active: design.active, sortOrder: design.sortOrder, doc: design.doc, fonts, fields: FIELDS, blends: BLENDS }).replace(/</g, "\\u003c");
  const builtIn = BUILT_IN.find((t) => t.id === design.id);
  const body = `${builtIn ? `<p class="saved" role="note">Editable copy of built-in design ${BUILT_IN.indexOf(builtIn) + 1}. Switched on, it replaces the built-in version for every group using it. Delete it to go back to the built-in version.</p>` : ""}
${warnings.length ? `<div class="notes" role="alert"><b>About this file</b><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
${saved ? `<p class="saved" role="status">Saved.</p>` : ""}
<div class="editor">
<div class="stage-col">
<div class="stage" id="stage"><img id="preview" src="/dashboard/designs/${esc(design.id)}/preview.jpg?v=${encodeURIComponent(design.updatedAt)}" alt="Preview of the flyer with a sample member"></div>
<div class="sample">
<label>Sample name<input id="s-name" value="Adaeze Okafor"></label>
<label>Date<input id="s-date" value="14 October"></label>
<label>Group<input id="s-group" value="Class of '98"></label>
<label>Language<select id="s-lang"><option value="en">English</option><option value="fr">French</option></select></label>
<label>Try a photo<input id="s-photo" type="file" accept="image/jpeg,image/png"></label>
<label>Try a logo<input id="s-logo" type="file" accept="image/jpeg,image/png"></label>
<label class="tick" style="flex-direction:row;align-items:center"><input id="s-clean" type="checkbox"> Hide spot outlines</label>
</div>
</div>
<div>
<div class="panel"><h3>Design</h3>
<div class="grid2">
<label>Name<input id="d-label" maxlength="40"></label>
<label>French name<input id="d-labelFr" maxlength="40"></label>
<label>Plans that get it<select id="d-plan">${DESIGN_PLANS.map((p) => `<option value="${p}">${PLAN_LABEL[p]} and up</option>`).join("")}</select></label>
<label>Highlight colour<input id="d-accent" type="color"></label>
</div>
<p class="small">Groups can change the highlight colour with "colour"; anything set to "highlight" follows it.</p>
<label class="tick"><input id="d-active" type="checkbox"> Switched on: groups can pick it</label>
<div class="row" style="margin-top:12px"><button class="btn go" id="save" type="button">Save</button><button class="btn small" id="undo" type="button" disabled title="Undo (Ctrl+Z)">Undo</button><button class="btn small" id="redo" type="button" disabled title="Redo (Ctrl+Y)">Redo</button><span class="status" id="status" role="status"></span></div>
</div>
<div class="panel"><h3>Layers</h3><p class="small">Top of the list is in front. Drag a layer's name up or down the list to move it in front or behind. Drag a spot on the picture to move it, or its corner to resize. Drop a photo on the picture to try it.</p>
<div class="row" style="margin:8px 0"><button class="btn small" type="button" id="add-text">Add text</button><button class="btn small" type="button" id="add-shape">Add shape</button><button class="btn small" type="button" id="add-logo">Add logo spot</button></div>
<div id="layers"></div></div>
<div class="panel"><h3>Shortcut keys</h3>
<dl class="keys">
<dt><kbd>Ctrl</kbd> <kbd>Z</kbd></dt><dd>Undo</dd>
<dt><kbd>Ctrl</kbd> <kbd>Y</kbd> or <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Z</kbd></dt><dd>Redo</dd>
<dt><kbd>Ctrl</kbd> <kbd>S</kbd></dt><dd>Save</dd>
<dt>Arrow keys</dt><dd>Move the chosen spot 1 pixel (with <kbd>Shift</kbd>, 10)</dd>
<dt><kbd>Ctrl</kbd> <kbd>D</kbd></dt><dd>Duplicate the chosen layer</dd>
<dt><kbd>Delete</kbd></dt><dd>Remove the chosen layer</dd>
<dt><kbd>]</kbd> and <kbd>[</kbd></dt><dd>Bring forward, send back</dd>
<dt><kbd>H</kbd></dt><dd>Hide or show the chosen layer</dd>
<dt><kbd>Esc</kbd></dt><dd>Unchoose</dd>
</dl>
<p class="small">On a Mac, use <kbd>Cmd</kbd> for <kbd>Ctrl</kbd>.</p></div>
<div class="panel"><h3>Photoshop file</h3>
<div class="row"><a class="btn" href="/dashboard/designs/${esc(design.id)}/design.psd">Download as Photoshop file</a></div>
<form method="post" action="/dashboard/designs/${esc(design.id)}/version" enctype="multipart/form-data" style="margin-top:12px" class="grid2" data-drop>
<label style="grid-column:1/-1">Upload a new version, or drop it here (keeps the fonts, colours and sizes of spots with the same layer names)<input type="file" name="file" accept=".psd" required></label>
<button class="btn" type="submit">Upload new version</button></form></div>
<div class="panel" id="delete"><h3>Delete</h3>
<form method="post" action="/dashboard/designs/${esc(design.id)}/delete" class="row"><label class="tick"><input type="checkbox" name="confirm"> Yes, delete ${esc(design.label)}</label><button class="btn" type="submit">Delete design</button></form>
<p class="small">${builtIn ? "Groups go back to the built-in version." : "Groups using it go back to the default design."}</p></div>
</div></div>
<script id="design-data" type="application/json">${data}</script>
<script>${DROP_JS}${EDITOR_JS}</script>`;
  return pageShell({
    title: `${design.label} · flyer design`,
    crumb: "Design console",
    heading: esc(design.label),
    badge: design.active ? "Switched on" : "Off",
    nav: `<a href="/dashboard/designs">All designs</a>`,
    body,
    css: CSS,
  });
}

// Drop a file on an upload form instead of picking it, and never let a file
// dropped elsewhere open in the tab (and lose unsaved work).
const DROP_JS = String.raw`
(() => {
  const files = (e) => e.dataTransfer && e.dataTransfer.types.includes('Files');
  addEventListener('dragover', (e) => { if (files(e)) e.preventDefault(); });
  addEventListener('drop', (e) => { if (files(e)) e.preventDefault(); });
  document.querySelectorAll('form[data-drop]').forEach((form) => {
    const input = form.querySelector('input[type=file]');
    const label = form.querySelector('input[name=label]');
    input.addEventListener('change', () => {
      const f = input.files[0];
      if (f && label && !label.value) label.value = f.name.replace(/\.[^.]+$/, '').replace(/[\d_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    });
    form.addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); form.classList.add('drop'); } });
    form.addEventListener('dragleave', (e) => { if (!form.contains(e.relatedTarget)) form.classList.remove('drop'); });
    form.addEventListener('drop', (e) => {
      form.classList.remove('drop');
      const f = e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      const t = new DataTransfer(); t.items.add(f); input.files = t.files;
      input.dispatchEvent(new Event('change'));
    });
  });
})();
`;

// The console's own script: keeps the layers in memory, redraws the preview
// on the server after each change, and saves the whole design at once.
const EDITOR_JS = String.raw`
(() => {
  const D = JSON.parse(document.getElementById('design-data').textContent);
  const doc = D.doc;
  const $ = (id) => document.getElementById(id);
  const stage = $('stage'), img = $('preview'), list = $('layers'), status = $('status');
  let selected = null, dirty = false, timer = null, inflight = null, dragging = false;

  function showDesign() {
    $('d-label').value = D.label; $('d-labelFr').value = D.labelFr; $('d-plan').value = D.plan;
    $('d-accent').value = doc.accent; $('d-active').checked = D.active;
  }
  showDesign();

  // Undo and redo: a snapshot of the design after each change, with quick
  // runs of changes (typing, nudging) counted as one.
  const snap = () => JSON.stringify({ doc, label: D.label, labelFr: D.labelFr, plan: D.plan, active: D.active });
  const past = [], future = [];
  let current = snap(), saved = current, recordTimer = null;
  function record() {
    clearTimeout(recordTimer);
    const s = snap();
    if (s === current) return;
    past.push(current); if (past.length > 200) past.shift();
    current = s; future.length = 0; buttons();
  }
  function step(from, to) {
    record();
    if (!from.length) return;
    to.push(current); current = from.pop();
    const s = JSON.parse(current);
    for (const k of Object.keys(doc)) delete doc[k];
    Object.assign(doc, s.doc);
    D.label = s.label; D.labelFr = s.labelFr; D.plan = s.plan; D.active = s.active;
    showDesign();
    if (!doc.layers.some(l => l.id === selected)) selected = null;
    build(); touch(true, false);
    if (current === saved) { dirty = false; status.textContent = 'Back to the saved version'; }
  }
  const undo = () => step(past, future), redo = () => step(future, past);
  function buttons() { $('undo').disabled = !past.length && snap() === current; $('redo').disabled = !future.length; }
  for (const [id, key] of [['d-label','label'],['d-labelFr','labelFr'],['d-plan','plan']]) $(id).addEventListener('input', () => { D[key] = $(id).value; touch(false); });
  $('d-active').addEventListener('change', () => { D.active = $('d-active').checked; touch(false); });
  $('d-accent').addEventListener('input', () => { doc.accent = $('d-accent').value; touch(true); });
  for (const id of ['s-name','s-date','s-group','s-lang','s-photo','s-logo']) $(id).addEventListener('change', () => redraw());
  $('s-clean').addEventListener('change', () => stage.classList.toggle('clean', $('s-clean').checked));

  const KIND = { art: 'Artwork', shape: 'Shape', photo: 'Photo', logo: 'Logo', text: 'Text' };
  const title = (l) => l.kind === 'text' ? l.content : (l.name || KIND[l.kind]);
  const uid = (base) => { let i = 1; while (doc.layers.some(l => l.id === base + '-' + i)) i++; return base + '-' + i; };

  function touch(preview, remember = true) {
    dirty = true; status.textContent = 'Not saved yet'; status.className = 'status';
    if (preview) { clearTimeout(timer); timer = setTimeout(redraw, 350); }
    if (remember && !dragging) { clearTimeout(recordTimer); recordTimer = setTimeout(record, 600); }
    buttons();
  }

  async function redraw() {
    const f = new FormData();
    f.append('doc', JSON.stringify(doc));
    f.append('name', $('s-name').value); f.append('date', $('s-date').value); f.append('group', $('s-group').value); f.append('lang', $('s-lang').value);
    if ($('s-photo').files[0]) f.append('photo', $('s-photo').files[0]);
    if ($('s-logo').files[0]) f.append('logo', $('s-logo').files[0]);
    if (inflight) inflight.abort();
    inflight = new AbortController();
    try {
      const r = await fetch(location.pathname + '/preview', { method: 'POST', body: f, signal: inflight.signal });
      if (!r.ok) { status.textContent = await r.text(); status.className = 'status bad'; return; }
      const url = URL.createObjectURL(await r.blob());
      img.onload = () => URL.revokeObjectURL(url);
      img.src = url;
    } catch (e) { if (e.name !== 'AbortError') { status.textContent = 'Preview failed. Check your connection.'; status.className = 'status bad'; } }
  }

  // Spot outlines over the picture.
  function boxes() {
    stage.querySelectorAll('.spot').forEach(n => n.remove());
    doc.layers.forEach((l) => {
      if (l.kind === 'art' || l.hidden) return;
      const b = document.createElement('div');
      b.className = 'spot' + (selected === l.id ? ' sel' : '');
      b.dataset.id = l.id;
      place(b, l);
      b.innerHTML = '<span class="tag"></span><span class="grip"></span>';
      b.querySelector('.tag').textContent = title(l).slice(0, 28);
      b.addEventListener('pointerdown', (e) => drag(e, l, e.target.classList.contains('grip')));
      stage.appendChild(b);
    });
  }
  function place(b, l) {
    b.style.left = (l.x / doc.width * 100) + '%'; b.style.top = (l.y / doc.height * 100) + '%';
    b.style.width = (l.w / doc.width * 100) + '%'; b.style.height = (l.h / doc.height * 100) + '%';
  }
  function drag(e, l, resize) {
    e.preventDefault();
    select(l.id);
    const box = e.currentTarget, scale = doc.width / stage.clientWidth;
    const start = { x: e.clientX, y: e.clientY, lx: l.x, ly: l.y, w: l.w, h: l.h };
    box.setPointerCapture(e.pointerId);
    dragging = true;
    const move = (m) => {
      const dx = (m.clientX - start.x) * scale, dy = (m.clientY - start.y) * scale;
      if (resize) { l.w = Math.max(10, Math.round(start.w + dx)); l.h = Math.max(10, Math.round(start.h + dy)); }
      else { l.x = Math.round(start.lx + dx); l.y = Math.round(start.ly + dy); }
      place(box, l); syncFields(l); touch(true);
    };
    const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); dragging = false; record(); };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up);
  }

  function select(id) {
    selected = id;
    list.querySelectorAll('details').forEach(d => { d.open = d.dataset.id === id; });
    highlight();
  }
  function highlight() { stage.querySelectorAll('.spot').forEach(n => n.classList.toggle('sel', n.dataset.id === selected)); }

  // One input bound to a layer property.
  function input(l, key, label, type, opts = {}) {
    const wrap = document.createElement('label');
    if (type === 'check') wrap.className = 'tick';
    let el;
    if (type === 'select') { el = document.createElement('select'); for (const [v, t] of opts.options) { const o = document.createElement('option'); o.value = v; o.textContent = t; el.appendChild(o); } }
    else if (type === 'textarea') { el = document.createElement('textarea'); el.rows = 2; }
    else { el = document.createElement('input'); el.type = type === 'check' ? 'checkbox' : type; if (opts.step) el.step = opts.step; if (opts.min !== undefined) el.min = opts.min; if (opts.max !== undefined) el.max = opts.max; }
    const get = opts.get || (() => l[key]);
    const set = opts.set || ((v) => { l[key] = v; });
    const read = () => type === 'check' ? el.checked : (type === 'number' || type === 'range') ? Number(el.value) : el.value;
    const show = () => { const v = get(); if (type === 'check') el.checked = !!v; else el.value = v === undefined ? '' : v; };
    show();
    el.dataset.key = key; el._show = show;
    el.addEventListener('input', () => { set(read()); if (opts.rebuild) build(); else boxes(); touch(true); });
    if (type === 'check') { wrap.appendChild(el); wrap.append(' ' + label); } else { wrap.append(label); wrap.appendChild(el); }
    return wrap;
  }

  function colour(l, key, label, sub) {
    const holder = sub ? () => l[sub] : () => l;
    const row = document.createElement('div'); row.className = 'grid2';
    row.appendChild(input(l, key + '-c', label, 'color', { get: () => { const v = holder()[key]; return v === 'accent' ? doc.accent : v; }, set: (v) => { holder()[key] = v; } }));
    row.appendChild(input(l, key + '-a', 'Use the highlight colour', 'check', { get: () => holder()[key] === 'accent', set: (v) => { holder()[key] = v ? 'accent' : doc.accent; }, rebuild: true }));
    return row;
  }

  function optional(l, key, label, make, fill) {
    const frag = document.createElement('div'); frag.className = 'fields';
    frag.appendChild(input(l, key + '-on', label, 'check', { get: () => !!l[key], set: (v) => { if (v) l[key] = make(); else delete l[key]; }, rebuild: true }));
    if (l[key]) fill(frag);
    return frag;
  }

  function fieldsFor(l) {
    const f = document.createElement('div'); f.className = 'fields';
    const pos = document.createElement('div'); pos.className = 'grid4';
    for (const k of ['x','y','w','h']) pos.appendChild(input(l, k, { x: 'Left', y: 'Top', w: 'Width', h: 'Height' }[k], 'number', { step: 1 }));
    const top = document.createElement('div'); top.className = 'grid2';
    top.appendChild(input(l, 'hidden', 'Show', 'check', { get: () => !l.hidden, set: (v) => { l.hidden = !v; } }));
    top.appendChild(input(l, 'opacity', 'See-through', 'range', { min: 0, max: 1, step: 0.05, get: () => l.opacity }));
    f.appendChild(top);
    if (l.kind === 'text') {
      f.appendChild(input(l, 'content', 'Words (' + D.fields.map(x => '{' + x + '}').join(' ') + ')', 'textarea', { rebuild: false }));
      f.appendChild(input(l, 'contentFr', 'French words, if different (spots in curly brackets translate themselves)', 'textarea', { get: () => l.contentFr || '', set: (v) => { if (v.trim()) l.contentFr = v; else delete l.contentFr; } }));
      const g = document.createElement('div'); g.className = 'grid2';
      g.appendChild(input(l, 'font', 'Font', 'select', { options: [...new Set([l.font, ...D.fonts])].map(x => [x, x]) }));
      g.appendChild(input(l, 'size', 'Biggest size', 'number', { min: 6, max: 1200 }));
      g.appendChild(input(l, 'align', 'Line up', 'select', { options: [['left','Left'],['center','Centre'],['right','Right']] }));
      g.appendChild(input(l, 'valign', 'In the box', 'select', { options: [['top','Top'],['middle','Middle'],['bottom','Bottom']] }));
      g.appendChild(input(l, 'maxLines', 'Most lines', 'number', { min: 1, max: 12 }));
      g.appendChild(input(l, 'lineHeight', 'Line spacing', 'number', { min: 0.6, max: 5, step: 0.05 }));
      g.appendChild(input(l, 'letterSpacing', 'Letter spacing', 'number', { min: -50, max: 200 }));
      g.appendChild(input(l, 'rotate', 'Turn (degrees)', 'number', { min: -180, max: 180 }));
      f.appendChild(g);
      f.appendChild(input(l, 'uppercase', 'CAPITAL LETTERS', 'check'));
      f.appendChild(input(l, 'ring', 'Repeat round a circle the size of the box', 'check'));
      if (l.gradient) f.appendChild(input(l, 'gradient', 'Metallic fade (turn off to use the colour below)', 'check', { get: () => !!l.gradient, set: (v) => { if (!v) delete l.gradient; }, rebuild: true }));
      f.appendChild(colour(l, 'colour', 'Colour'));
      f.appendChild(optional(l, 'stroke', 'Outline', () => ({ colour: '#000000', width: 3 }), (frag) => { frag.appendChild(colour(l, 'colour', 'Outline colour', 'stroke')); frag.appendChild(input(l.stroke, 'width', 'Outline width', 'number', { min: 1, max: 60 })); }));
      f.appendChild(optional(l, 'shadow', 'Shadow', () => ({ colour: 'rgba(0,0,0,0.5)', blur: 12, x: 0, y: 4 }), (frag) => { const s = document.createElement('div'); s.className = 'grid4'; for (const [k, t] of [['blur','Blur'],['x','Across'],['y','Down']]) s.appendChild(input(l.shadow, k, t, 'number')); s.appendChild(input(l.shadow, 'colour', 'Colour', 'text')); frag.appendChild(s); }));
    } else if (l.kind === 'photo') {
      const shapes = [['rect','Box'],['circle','Circle']]; if (l.mask) shapes.push(['mask','Photoshop shape']);
      f.appendChild(input(l, 'shape', 'Shape', 'select', { options: shapes, rebuild: true }));
      if (l.shape === 'rect') f.appendChild(input(l, 'radius', 'Rounded corners', 'number', { min: 0, max: 2000 }));
      f.appendChild(input(l, 'cutout', 'Stand the person in front (background removed)', 'check'));
      f.appendChild(input(l, 'filter', 'Photo effect, e.g. grayscale(1), sepia(0.3), blur(20px)', 'text'));
      const fx = document.createElement('div'); fx.className = 'grid2';
      fx.appendChild(input(l, 'focusX', 'Keep more of the left (0) or right (1)', 'range', { min: 0, max: 1, step: 0.05 }));
      fx.appendChild(input(l, 'focusY', 'Keep more of the top (0) or bottom (1)', 'range', { min: 0, max: 1, step: 0.05 }));
      f.appendChild(fx);
      if (l.shape !== 'mask') f.appendChild(optional(l, 'ring', 'Ring around it', () => ({ colour: 'accent', width: 12 }), (frag) => { frag.appendChild(colour(l, 'colour', 'Ring colour', 'ring')); frag.appendChild(input(l.ring, 'width', 'Ring width', 'number', { min: 1, max: 200 })); }));
    } else if (l.kind === 'logo') {
      f.appendChild(input(l, 'align', 'Line up', 'select', { options: [['left','Left'],['center','Centre'],['right','Right']] }));
    } else if (l.kind === 'shape') {
      f.appendChild(input(l, 'shape', 'Shape', 'select', { options: [['rect','Box'],['ellipse','Circle or oval']] }));
      if (l.shape === 'rect') f.appendChild(input(l, 'radius', 'Rounded corners', 'number', { min: 0 }));
      if (!l.fill.length) l.fill.push('accent');
      const h = { get fill0() { return l.fill[0]; }, set fill0(v) { l.fill[0] = v; } };
      f.appendChild(colour(h, 'fill0', 'Fill'));
      f.appendChild(optional(l, 'stroke', 'Outline', () => ({ colour: '#ffffff', width: 4 }), (frag) => { frag.appendChild(colour(l, 'colour', 'Outline colour', 'stroke')); frag.appendChild(input(l.stroke, 'width', 'Outline width', 'number', { min: 1 })); }));
    } else if (l.kind === 'art') {
      f.appendChild(input(l, 'blend', 'Blend', 'select', { options: D.blends.map(b => [b, b]) }));
      f.appendChild(input(l, 'background', "A group's own background picture replaces this", 'check'));
    }
    f.appendChild(pos);
    const tools = document.createElement('div'); tools.className = 'row';
    const btn = (t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = t; b.onclick = () => fn(l); tools.appendChild(b); };
    btn('Bring forward', forward);
    btn('Send back', back);
    btn('Duplicate', duplicate);
    if (l.kind !== 'art') btn('Remove', remove);
    f.appendChild(tools);
    return f;
  }

  const at = (l) => doc.layers.indexOf(l);
  // A one-off change (add, remove, reorder) is its own undo step.
  function act(change) { record(); change(); build(); touch(true, false); record(); }
  const forward = (l) => act(() => { const n = at(l); if (n < doc.layers.length - 1) doc.layers.splice(n, 2, doc.layers[n + 1], l); });
  const back = (l) => act(() => { const n = at(l); if (n > 0) doc.layers.splice(n - 1, 2, l, doc.layers[n - 1]); });
  const remove = (l) => act(() => { doc.layers.splice(at(l), 1); if (selected === l.id) selected = null; });
  const duplicate = (l) => act(() => {
    const c = JSON.parse(JSON.stringify(l));
    c.id = uid(l.kind); c.x += 20; c.y += 20;
    doc.layers.splice(at(l) + 1, 0, c); selected = c.id;
  });
  const add = (l) => act(() => { doc.layers.push(l); selected = l.id; });

  function syncFields(l) {
    const d = list.querySelector('details[data-id="' + l.id + '"]');
    if (d) d.querySelectorAll('[data-key]').forEach(el => { if (['x','y','w','h'].includes(el.dataset.key)) el._show(); });
  }

  function build() {
    const open = selected;
    list.innerHTML = '';
    [...doc.layers].reverse().forEach((l) => {
      const d = document.createElement('details');
      d.className = 'layer'; d.dataset.id = l.id; d.open = l.id === open;
      const s = document.createElement('summary');
      s.innerHTML = '<span></span><span class="kind"></span>';
      s.firstChild.textContent = title(l).slice(0, 40) + (l.hidden ? ' (hidden)' : '');
      s.lastChild.textContent = KIND[l.kind];
      s.draggable = true;
      s.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-layer', l.id); e.dataTransfer.effectAllowed = 'move'; });
      const side = (e) => { const r = d.getBoundingClientRect(); return e.clientY < r.top + r.height / 2 ? 'above' : 'below'; };
      d.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('text/x-layer')) return;
        e.preventDefault(); d.classList.remove('above', 'below'); d.classList.add(side(e));
      });
      d.addEventListener('dragleave', (e) => { if (!d.contains(e.relatedTarget)) d.classList.remove('above', 'below'); });
      d.addEventListener('drop', (e) => {
        d.classList.remove('above', 'below');
        const moving = doc.layers.find(x => x.id === e.dataTransfer.getData('text/x-layer'));
        if (!moving) return;
        e.preventDefault();
        if (moving === l) return;
        const where = side(e);
        act(() => {
          doc.layers.splice(at(moving), 1);
          doc.layers.splice(at(l) + (where === 'above' ? 1 : 0), 0, moving);
        });
      });
      d.appendChild(s);
      d.addEventListener('toggle', () => { if (d.open && selected !== l.id) { selected = l.id; highlight(); } });
      d.appendChild(fieldsFor(l));
      list.appendChild(d);
    });
    boxes();
  }

  const mid = () => ({ x: Math.round(doc.width * 0.15), w: Math.round(doc.width * 0.7) });
  $('add-text').onclick = () => { const l = { kind: 'text', id: uid('text'), name: '', ...mid(), y: Math.round(doc.height * 0.45), h: Math.round(doc.height * 0.08), opacity: 1, hidden: false, content: '{happy} {birthday}', font: 'Poppins ExtraBold', size: 80, colour: '#ffffff', align: 'center', valign: 'middle', uppercase: false, letterSpacing: 0, maxLines: 1, lineHeight: 1.2, rotate: 0 }; add(l); };
  $('add-shape').onclick = () => { const l = { kind: 'shape', id: uid('shape'), name: 'Shape', ...mid(), y: Math.round(doc.height * 0.45), h: Math.round(doc.height * 0.1), opacity: 1, hidden: false, shape: 'rect', fill: ['accent'], radius: 0 }; add(l); };
  $('add-logo').onclick = () => { const l = { kind: 'logo', id: uid('logo'), name: '{logo}', x: Math.round(doc.width * 0.4), y: 40, w: Math.round(doc.width * 0.2), h: Math.round(doc.width * 0.12), opacity: 1, hidden: false, align: 'center' }; add(l); };

  async function save() {
    record();
    const sending = current;
    status.textContent = 'Saving…'; status.className = 'status';
    try {
      const r = await fetch(location.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc, label: D.label, labelFr: D.labelFr, plan: D.plan, active: D.active, sortOrder: D.sortOrder }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { status.textContent = j.problem || 'Couldn\'t save. Please try again.'; status.className = 'status bad'; return; }
      saved = sending; dirty = snap() !== saved;
      status.textContent = D.active ? 'Saved. Groups see it from their next message.' : 'Saved. Switch it on when it\'s ready.';
    } catch { status.textContent = 'Couldn\'t save. Check your connection.'; status.className = 'status bad'; }
  }
  $('save').onclick = save;
  $('undo').onclick = undo;
  $('redo').onclick = redo;

  const typing = (t) => t.matches && t.matches('textarea, select, input:not([type=checkbox]):not([type=range]):not([type=color]):not([type=file])');
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 's') { e.preventDefault(); save(); return; }
    if (mod && (k === 'z' || k === 'y')) { e.preventDefault(); (k === 'y' || e.shiftKey) ? redo() : undo(); return; }
    if (typing(e.target) || e.altKey) return;
    if (e.key === 'Escape') { select(null); return; }
    const l = doc.layers.find(x => x.id === selected);
    if (!l) return;
    if (mod && k === 'd') { e.preventDefault(); duplicate(l); return; }
    if (mod) return;
    if (ARROWS[e.key]) {
      e.preventDefault();
      const n = e.shiftKey ? 10 : 1;
      l.x += ARROWS[e.key][0] * n; l.y += ARROWS[e.key][1] * n;
      boxes(); syncFields(l); touch(true);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && l.kind !== 'art') { e.preventDefault(); remove(l); }
    else if (e.key === ']') forward(l);
    else if (e.key === '[') back(l);
    else if (k === 'h') act(() => { l.hidden = !l.hidden; });
  });

  stage.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); stage.classList.add('drop'); } });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop'));
  stage.addEventListener('drop', (e) => {
    stage.classList.remove('drop');
    const f = [...e.dataTransfer.files].find(x => /^image\/(jpeg|png)$/.test(x.type));
    if (!f) return;
    e.preventDefault();
    const t = new DataTransfer(); t.items.add(f); $('s-photo').files = t.files;
    redraw();
  });
  addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  img.addEventListener('load', boxes, { once: true });
  build();
})();
`;
