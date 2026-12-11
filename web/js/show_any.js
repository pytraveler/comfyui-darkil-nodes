import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { diffText } from "./show_any_diff.js";
import { uploadFiles } from "./temp_image_loader.js";
import { addFiles } from "./vault_image_loader.js";

const NODE_ID = "darkilShowAny";
const MIN_WIDTH = 260;
const DISPLAY_NAME = "showany_display";
const VIEW_MODE_NAME = "view_mode";
const VIEW_COMBO_NAME = "view";
const BOOL_HEIGHT = 96;
const EQ_HEIGHT = 150;
const EQ_MARGIN = 14;
const EQ_PAD_TOP = 18;
const EQ_PAD_BOTTOM = 16;
const STACK_ROW_H = 64;
const STACK_PAGE = 10;
const STACK_BTN_H = 24;
const BAR_NAME = "showany_history";
const BAR_HEIGHT = 26;
const HISTORY_LIMIT = 20;
const HISTORY_NODES = 64;
const PERSIST_TEXT = 8192;
const PERSIST_POINTS = 512;
const PERSIST_SERIES = 32;
const PROP_ID = "showany_id";
const PROP_LAST = "showany_last";
const PROP_KEEP = "showany_keep";
const TEMP_LOADER = "darkilTempImageLoader";
const VAULT_LOADER = "darkilVaultImageLoader";

const history = new Map();
const claimed = new Map();

function viewURL(info) {
    const params = new URLSearchParams({
        filename: info.filename || "",
        subfolder: info.subfolder || "",
        type: info.type || "temp",
    });
    const rand = app.getRandParam ? app.getRandParam() : "";
    return api.apiURL(`/view?${params}${rand}`);
}

function fmtNum(v) {
    if (!isFinite(v)) return String(v);
    if (v !== 0 && (Math.abs(v) >= 100000 || Math.abs(v) < 0.001)) return v.toExponential(1);
    return String(Math.round(v * 1000) / 1000);
}

function asCanvasWidget(w) {
    if (!w.options) w.options = {};
    Object.defineProperty(w, "width", { configurable: true, get() {}, set() {} });
    return w;
}

function getWidget(node, name) {
    return node.widgets?.find(w => w.name === name);
}

function newId() {
    try {
        if (crypto?.randomUUID) return crypto.randomUUID();
    } catch (e) {}
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isLive(node) {
    try {
        return !!node && (node.graph || app.graph)?.getNodeById?.(node.id) === node;
    } catch (e) {
        return false;
    }
}

function nodeKey(node) {
    if (!node.properties) node.properties = {};
    let id = node.properties[PROP_ID];
    const owner = id ? claimed.get(id) : null;
    if (!id || (owner && owner !== node && isLive(owner))) {
        id = newId();
        node.properties[PROP_ID] = id;
    }
    claimed.set(id, node);
    return id;
}

function getHistory(node) {
    const key = nodeKey(node);
    let h = history.get(key);
    if (!h) {
        h = { entries: [], index: -1, baseline: null, compare: false };
        history.set(key, h);
        while (history.size > HISTORY_NODES) {
            const oldest = history.keys().next().value;
            if (oldest === undefined) break;
            history.delete(oldest);
        }
    }
    return h;
}

function currentEntry(node) {
    const h = getHistory(node);
    return h.index >= 0 ? h.entries[h.index] : null;
}

function shrink(payload) {
    const p = { ...payload };
    if (typeof p.text === "string" && p.text.length > PERSIST_TEXT) {
        p.text = p.text.slice(0, PERSIST_TEXT);
        p.truncated = true;
    }
    if (Array.isArray(p.values) && p.values.length > PERSIST_POINTS) {
        p.values = p.values.slice(0, PERSIST_POINTS);
        p.truncated = true;
    }
    if (Array.isArray(p.series)) {
        const rows = p.series.slice(0, PERSIST_SERIES);
        p.series = rows.map(r => (Array.isArray(r) ? r.slice(0, PERSIST_POINTS) : r));
        if (rows.length < payload.series.length) p.truncated = true;
    }
    return p;
}

function keeps(node) {
    return node.properties?.[PROP_KEEP] !== false;
}

function forget(node) {
    const had = node.properties?.[PROP_LAST] !== undefined;
    if (node.properties) delete node.properties[PROP_LAST];
    return had;
}

function forgetEverywhere() {
    let count = 0;
    for (const node of app.graph?._nodes || []) {
        if (node?.comfyClass === NODE_ID && forget(node)) {
            count++;
            rebuild(node, false);
        }
    }
    return count;
}

function persist(node, payload, at) {
    if (!keeps(node)) {
        forget(node);
        return;
    }
    try {
        if (!node.properties) node.properties = {};
        node.properties[PROP_LAST] = JSON.stringify({ v: 1, at, payload: shrink(payload) });
    } catch (e) {
    }
}

function remember(node, payload) {
    const h = getHistory(node);
    const following = h.index < 0 || h.index >= h.entries.length - 1;
    const at = Date.now();
    h.entries.push({ payload, at, restored: false });

    if (h.entries.length > HISTORY_LIMIT) {
        const oldest = h.entries[0] === h.baseline ? 1 : 0;
        h.entries.splice(oldest, 1);
        if (h.index > oldest) h.index--;
    }
    if (following) h.index = h.entries.length - 1;

    persist(node, payload, at);
    return h;
}

function restoreState(node) {
    const reg = node.__showAny;
    if (!reg || reg.restored) return;
    reg.restored = true;

    const h = getHistory(node);
    if (!h.entries.length) {
        const saved = node.properties?.[PROP_LAST];
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed?.payload) {
                    h.entries.push({ payload: parsed.payload, at: parsed.at || 0, restored: true });
                    h.index = 0;
                }
            } catch (e) {}
        }
    }
    if (h.index >= 0) rebuild(node, false);
}

function fmtTime(ms) {
    if (!ms) return "";
    try {
        const d = new Date(ms);
        const p = (n) => String(n).padStart(2, "0");
        return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    } catch (e) {
        return "";
    }
}

function textHeight(text) {
    const lines = (String(text ?? "").match(/\n/g) || []).length + 1;
    return Math.min(360, Math.max(80, lines * 16 + 18));
}

function clearDisplay(node) {
    const reg = node.__showAny;
    if (!reg) return;
    for (const w of reg.widgets) {
        if (node.widgets?.includes(w)) node.removeWidget(w);
        try { w.element?.remove?.(); } catch (e) {}
    }
    reg.widgets = [];
    node.imgs = undefined;
    node.images = undefined;
}

function fitNode(node) {
    const reg = node.__showAny;
    const apply = () => {
        const min = node.computeSize();
        const w = Math.max(node.size[0], MIN_WIDTH, min[0]);
        const h = reg && reg.fill ? Math.max(node.size[1], min[1]) : min[1];
        node.setSize([w, h]);
        node.setDirtyCanvas(true, true);
    };
    apply();
    requestAnimationFrame(apply);
}

function addDomDisplay(node, el, h, type, fill, name = DISPLAY_NAME) {
    el.style.width = "100%";
    el.style.height = "100%";
    const w = node.addDOMWidget(name, type || "div", el, {
        serialize: false,
        hideOnZoom: false,
    });
    w.serialize = false;
    w.computeLayoutSize = fill
        ? () => ({ minHeight: h, minWidth: 0 })
        : () => ({ minHeight: h, maxHeight: h, minWidth: 0 });
    node.__showAny.fill = !!fill;
    node.__showAny.widgets.push(w);
    return w;
}

function addCopyButton(node, getText) {
    const btn = node.addWidget("button", "Copy", null, () => {
        try { navigator.clipboard?.writeText(String(getText() ?? "")); } catch (e) {}
    });
    btn.serialize = false;
    node.__showAny.widgets.push(btn);
}

function makeCopyBar(getText) {
    const btn = document.createElement("button");
    btn.textContent = "Copy";
    btn.style.cssText = "flex:0 0 auto;height:22px;margin-top:4px;cursor:pointer;"
        + "background:#2b2b2b;color:#ddd;border:1px solid #3a3a3a;border-radius:4px;font:12px Arial;";
    btn.onclick = () => {
        try { navigator.clipboard?.writeText(String(getText() ?? "")); } catch (e) {}
    };
    return btn;
}

function buildText(node, text) {
    const box = document.createElement("div");
    box.style.cssText = "width:100%;box-sizing:border-box;display:flex;flex-direction:column;";
    const ta = document.createElement("textarea");
    ta.readOnly = true;
    ta.spellcheck = false;
    ta.value = String(text ?? "");
    ta.style.cssText = "flex:1 1 auto;width:100%;box-sizing:border-box;resize:none;"
        + "background:#1c1c1c;color:#ddd;border:1px solid #3a3a3a;border-radius:4px;"
        + "font:12px monospace;padding:6px;outline:none;";
    box.appendChild(ta);
    box.appendChild(makeCopyBar(() => ta.value));
    addDomDisplay(node, box, textHeight(text) + 26, "text", true);
}

function replaceWithNote(el, text) {
    const note = document.createElement("div");
    note.textContent = text;
    note.style.cssText = "flex:1 1 auto;display:flex;align-items:center;justify-content:center;"
        + "min-height:40px;padding:8px;color:#999;font:12px Arial;text-align:center;";
    el.replaceWith(note);
}

function noteWhenMissing(el, text) {
    el.onerror = () => replaceWithNote(el, text);
    return el;
}

function makeSmallBtn(label, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "height:20px;padding:0 8px;cursor:pointer;background:#2b2b2b;color:#ddd;"
        + "border:1px solid #3a3a3a;border-radius:4px;font:11px Arial;";
    b.onclick = onClick;
    return b;
}

function jsonValStr(v) {
    if (v === null) return "null";
    if (typeof v === "string") return `"${v}"`;
    return String(v);
}

function jsonValColor(v) {
    if (v === null) return "#999";
    if (typeof v === "string") return "#c8e6c9";
    if (typeof v === "number") return "#e0a458";
    if (typeof v === "boolean") return "#c58af9";
    return "#ddd";
}

function jsonNode(key, value) {
    if (value !== null && typeof value === "object") {
        const details = document.createElement("details");
        details.open = true;
        details.style.cssText = "margin-left:10px;";
        const summary = document.createElement("summary");
        summary.style.cssText = "cursor:pointer;color:#9ecbff;";
        const isArr = Array.isArray(value);
        const n = isArr ? value.length : Object.keys(value).length;
        summary.textContent = (key !== null ? key + " " : "") + (isArr ? `[${n}]` : `{${n}}`);
        details.appendChild(summary);
        const entries = isArr ? value.map((v, i) => [i, v]) : Object.entries(value);
        for (const [k, v] of entries) details.appendChild(jsonNode(k, v));
        return details;
    }
    const row = document.createElement("div");
    row.style.cssText = "margin-left:22px;white-space:normal;word-break:break-word;";
    if (key !== null) {
        const ks = document.createElement("span");
        ks.style.color = "#9ecbff";
        ks.textContent = key + ": ";
        row.appendChild(ks);
    }
    const vs = document.createElement("span");
    vs.style.color = jsonValColor(value);
    vs.textContent = jsonValStr(value);
    row.appendChild(vs);
    return row;
}

function buildJson(node, text) {
    const reg = node.__showAny;
    if (reg.jsonRaw === undefined) reg.jsonRaw = false;

    let obj = null;
    let parsed = false;
    let pretty = String(text ?? "");
    try { obj = JSON.parse(pretty); pretty = JSON.stringify(obj, null, 2); parsed = true; } catch (e) {}

    const box = document.createElement("div");
    box.style.cssText = "width:100%;box-sizing:border-box;display:flex;flex-direction:column;";

    const bar = document.createElement("div");
    bar.style.cssText = "flex:0 0 auto;display:flex;gap:4px;margin-bottom:4px;";

    const content = document.createElement("div");
    content.style.cssText = "flex:1 1 auto;overflow:auto;background:#1c1c1c;border:1px solid #3a3a3a;"
        + "border-radius:4px;padding:6px;font:12px monospace;color:#c8e6c9;";

    const render = () => {
        content.textContent = "";
        if (!parsed || reg.jsonRaw) {
            content.style.whiteSpace = "pre";
            const pre = document.createElement("pre");
            pre.style.cssText = "margin:0;white-space:pre;";
            pre.textContent = pretty;
            content.appendChild(pre);
        } else {
            content.style.whiteSpace = "normal";
            content.appendChild(jsonNode(null, obj));
        }
    };

    if (parsed) {
        const toggle = makeSmallBtn(reg.jsonRaw ? "Tree" : "Raw", () => {
            reg.jsonRaw = !reg.jsonRaw;
            toggle.textContent = reg.jsonRaw ? "Tree" : "Raw";
            render();
        });
        bar.appendChild(toggle);
    }
    bar.appendChild(makeSmallBtn("Copy", () => {
        try { navigator.clipboard?.writeText(pretty); } catch (e) {}
    }));

    render();
    box.appendChild(bar);
    box.appendChild(content);
    addDomDisplay(node, box, textHeight(pretty) + 30, "json", true);
}

function drawBoolean(ctx, width, y, value) {
    const size = 56;
    const cx = width / 2;
    const x = cx - size / 2;
    const ry = y + (BOOL_HEIGHT - size) / 2 - 6;
    const r = 12;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x + r, ry);
    ctx.arcTo(x + size, ry, x + size, ry + size, r);
    ctx.arcTo(x + size, ry + size, x, ry + size, r);
    ctx.arcTo(x, ry + size, x, ry, r);
    ctx.arcTo(x, ry, x + size, ry, r);
    ctx.closePath();
    ctx.fillStyle = value ? "#2f7d3f" : "#8a2f2f";
    ctx.fill();
    ctx.strokeStyle = value ? "#4a9d5b" : "#b45151";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (value) {
        ctx.moveTo(x + size * 0.26, ry + size * 0.54);
        ctx.lineTo(x + size * 0.44, ry + size * 0.72);
        ctx.lineTo(x + size * 0.76, ry + size * 0.30);
    } else {
        ctx.moveTo(x + size * 0.30, ry + size * 0.30);
        ctx.lineTo(x + size * 0.70, ry + size * 0.70);
        ctx.moveTo(x + size * 0.70, ry + size * 0.30);
        ctx.lineTo(x + size * 0.30, ry + size * 0.70);
    }
    ctx.stroke();

    ctx.fillStyle = "#dddddd";
    ctx.font = "12px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(value ? "True" : "False", cx, ry + size + 16);
    ctx.restore();
}

function buildBoolean(node, value) {
    const w = {
        name: DISPLAY_NAME,
        type: "custom",
        value: "",
        serialize: false,
        computeSize() { return [node.size[0], BOOL_HEIGHT]; },
        draw(ctx, n, width, wy) {
            drawBoolean(ctx, width, wy, value);
        },
    };
    node.widgets.push(asCanvasWidget(w));
    node.__showAny.widgets.push(w);
    node.__showAny.fill = false;
}

function imagePicker(count) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Image in batch");
    select.hidden = count < 2;
    for (let i = 0; i < count; i++) select.add(new Option(`${i + 1} / ${count}`, String(i)));
    return select;
}

function referenceControls(node, picker, getImage) {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;gap:4px;padding-top:4px;";
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Reference destination");
    select.style.minWidth = "0";
    const targets = new Map();
    function listTargets() {
        const selected = select.value;
        targets.clear();
        select.replaceChildren(new Option("New Temp loader", "new"));
        for (const other of node.graph?._nodes || []) {
            const type = other.comfyClass || other.type;
            if (type !== TEMP_LOADER && type !== VAULT_LOADER) continue;
            const id = String(other.id);
            const file = type === VAULT_LOADER ? getWidget(other, "vault_file")?.value : "";
            if (type === VAULT_LOADER && !file) continue;
            targets.set(id, { node: other, type, file });
            const label = file ? `Vault: ${file}` : `Temp #${id}`;
            select.add(new Option(label, id));
        }
        if (targets.has(selected)) select.value = selected;
    }
    listTargets();
    select.addEventListener("focus", listTargets);

    const button = makeSmallBtn("Use as reference", async () => {
        const info = getImage();
        const graph = node.graph;
        if (!info || !graph) return;
        const selection = select.value;
        const existing = targets.get(selection);
        button.disabled = true;
        button.textContent = "Sending…";
        try {
            const response = await fetch(viewURL(info));
            if (!response.ok) throw new Error("This image is no longer available on the server.");
            const blob = await response.blob();
            if (!blob.type.startsWith("image/")) throw new Error("Could not read the image from the server.");
            if (node.graph !== graph) return;

            let target = existing?.node;
            if (target && target.graph !== graph) throw new Error("The selected loader was removed.");
            if (existing?.file && getWidget(target, "vault_file")?.value !== existing.file) {
                throw new Error("The selected vault changed. Choose the destination again.");
            }
            if (!target) {
                target = window.LiteGraph?.createNode(TEMP_LOADER);
                if (!target) throw new Error("The Temp loader is unavailable.");
                target.pos = [node.pos[0] + node.size[0] + 30, node.pos[1]];
                graph.add(target);
            }
            const file = new File([blob], info.filename, { type: blob.type });
            const save = existing?.type === VAULT_LOADER ? addFiles : uploadFiles;
            if (await save(target, [file])) {
                listTargets();
                select.value = String(target.id);
                button.textContent = "Reference ready";
                return;
            }
            button.textContent = "Use as reference";
        } catch (error) {
            app.extensionManager?.toast?.add({ severity: "warn", summary: "Show Any", detail: error.message });
            button.textContent = "Use as reference";
        } finally {
            button.disabled = false;
        }
    });
    row.append(picker, select, button);
    return row;
}

function buildImages(node, images) {
    const list = images || [];
    if (!list.length) {
        buildText(node, "(no image)");
        return;
    }
    const single = list.length === 1;
    const container = document.createElement("div");
    container.style.cssText = "display:flex;flex-direction:column;";
    const picker = imagePicker(list.length);
    const box = document.createElement("div");
    box.style.cssText = "flex:1;min-height:0;box-sizing:border-box;overflow:auto;"
        + "display:flex;flex-wrap:wrap;gap:4px;align-content:flex-start;justify-content:center;"
        + "background:#1c1c1c;border:1px solid #3a3a3a;border-radius:4px;padding:4px;";
    for (const [index, info] of list.entries()) {
        const im = document.createElement("img");
        im.src = viewURL(info);
        im.alt = `Image ${index + 1}`;
        im.style.cssText = single
            ? "max-width:100%;max-height:100%;object-fit:contain;border-radius:3px;"
            : "width:calc(50% - 3px);height:auto;object-fit:contain;border-radius:3px;";
        noteWhenMissing(im, "(the image of this run is no longer on the server)");
        box.appendChild(im);
    }
    container.append(box, referenceControls(node, picker, () => list[Number(picker.value)]));
    addDomDisplay(node, container, single ? 262 : 282, "images", true);
}

function buildImageComparison(node, a, b) {
    const el = document.createElement("div");
    el.style.cssText = "display:flex;flex-direction:column;gap:4px;";
    const stage = document.createElement("div");
    stage.style.cssText = "position:relative;flex:1;min-height:0;background:#191919;overflow:hidden;border-radius:4px;";
    const before = document.createElement("img");
    const after = document.createElement("img");
    before.alt = "A: reference image";
    after.alt = "B: selected image";
    for (const img of [after, before]) {
        img.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;";
        stage.appendChild(img);
    }
    before.style.background = "#191919";
    const picker = imagePicker(Math.min(a.length, b.length));
    const status = document.createElement("output");
    before.onerror = () => { status.textContent = "Image A is no longer available."; };
    after.onerror = () => { status.textContent = "Image B is no longer available."; };
    const setImages = () => {
        status.textContent = "";
        const index = Number(picker.value);
        before.src = viewURL(a[index]);
        after.src = viewURL(b[index]);
    };
    const row = document.createElement("label");
    row.style.cssText = "display:flex;align-items:center;gap:6px;";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.value = "50";
    slider.style.flex = "1";
    slider.setAttribute("aria-label", "Image comparison divider");
    const setClip = () => { before.style.clipPath = `inset(0 ${100 - Number(slider.value)}% 0 0)`; };
    slider.addEventListener("input", setClip);
    row.append("A", slider, "B");
    picker.addEventListener("change", setImages);
    setImages();
    setClip();
    el.append(stage, row, status, referenceControls(node, picker, () => b[Number(picker.value)]));
    addDomDisplay(node, el, 280, "image-comparison", true);
}

function comparableText(payload) {
    if (payload.kind === "numlist" || payload.kind === "numlists") {
        return JSON.stringify(payload.values ?? payload.series, null, 2) ?? null;
    }
    if (payload.kind === "boolean") return String(payload.value);
    if (typeof payload.text !== "string") return null;
    if (payload.json_ok && !payload.truncated) {
        try { return JSON.stringify(JSON.parse(payload.text), null, 2); } catch (e) {}
    }
    return payload.text;
}

function buildTextComparison(node, a, b) {
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:4px;";
    const legend = document.createElement("div");
    legend.style.font = "11px Arial";
    legend.textContent = "A − removed  ·  B + added";
    const diff = document.createElement("pre");
    diff.style.cssText = "flex:1;min-height:0;margin:0;padding:6px;overflow:auto;white-space:pre-wrap;"
        + "overflow-wrap:anywhere;background:#1c1c1c;color:#ddd;border:1px solid #3a3a3a;border-radius:4px;";
    for (const part of diffText(a, b)) {
        if (part.kind === "same") {
            diff.append(part.text);
            continue;
        }
        const added = part.kind === "added";
        const change = document.createElement(added ? "ins" : "del");
        change.style.backgroundColor = added ? "#254d34" : "#623537";
        change.textContent = part.text;
        diff.appendChild(change);
    }
    box.append(legend, diff);
    addDomDisplay(node, box, Math.max(textHeight(a), textHeight(b)) + 24, "text-comparison", true);
}

function buildAudio(node, refs) {
    const list = refs || [];
    if (!list.length) {
        buildText(node, "(no audio)");
        return;
    }
    const box = document.createElement("div");
    box.style.cssText = "width:100%;box-sizing:border-box;display:flex;flex-direction:column;"
        + "gap:4px;justify-content:center;";
    const shown = list.slice(0, 8);
    for (const info of shown) {
        const au = document.createElement("audio");
        au.controls = true;
        au.src = viewURL(info);
        au.style.cssText = "width:100%;";
        noteWhenMissing(au, "(the audio of this run is no longer on the server)");
        box.appendChild(au);
    }
    addDomDisplay(node, box, shown.length * 40 + 8, "audio", false);
}

function buildVideo(node, refs) {
    const list = refs || [];
    if (!list.length) {
        buildText(node, "(no video)");
        return;
    }
    const v = document.createElement("video");
    v.controls = true;
    v.loop = true;
    v.playsInline = true;
    v.src = viewURL(list[0]);
    v.style.cssText = "width:100%;height:100%;object-fit:contain;background:#000;border-radius:4px;";
    noteWhenMissing(v, "(the video of this run is no longer on the server)");
    addDomDisplay(node, v, 240, "video", true);
}

function drawBars(ctx, values, x, y, width, height, labels) {
    const textColor = window.LiteGraph?.WIDGET_TEXT_COLOR || "#ddd";
    const secondaryColor = window.LiteGraph?.WIDGET_SECONDARY_TEXT_COLOR || "#999";

    let lo = Math.min(0, ...values);
    let hi = Math.max(0, ...values);
    if (hi === lo) { hi += 1; lo -= 1; }
    const span = (hi - lo) * 0.08;
    lo -= span; hi += span;

    const trackTop = y + EQ_PAD_TOP;
    const trackH = height - EQ_PAD_TOP - EQ_PAD_BOTTOM;
    const n = values.length;
    const colW = (width - 2 * EQ_MARGIN) / n;
    const valToY = (v) => trackTop + (1 - (v - lo) / (hi - lo)) * trackH;
    const zeroY = valToY(0);
    const barW = Math.max(2, Math.min(16, colW * 0.5));
    const showLabels = labels !== false && colW >= 22;

    ctx.strokeStyle = "#3a3a3a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + EQ_MARGIN, zeroY);
    ctx.lineTo(x + width - EQ_MARGIN, zeroY);
    ctx.stroke();

    for (let i = 0; i < n; i++) {
        const cx = x + EQ_MARGIN + colW * (i + 0.5);
        const v = values[i];
        const vy = valToY(v);
        ctx.fillStyle = v >= 0 ? "#4a9d5b" : "#b45151";
        ctx.fillRect(cx - barW / 2, Math.min(vy, zeroY), barW, Math.max(1, Math.abs(vy - zeroY)));
        if (showLabels) {
            ctx.fillStyle = textColor;
            ctx.font = "9px Arial";
            ctx.textAlign = "center";
            ctx.fillText(fmtNum(v), cx, v >= 0 ? Math.min(vy, zeroY) - 3 : Math.max(vy, zeroY) + 10);
            ctx.fillStyle = secondaryColor;
            ctx.fillText(String(i), cx, y + height - 4);
        }
    }

    ctx.fillStyle = secondaryColor;
    ctx.font = "9px Arial";
    ctx.textAlign = "left";
    ctx.fillText(fmtNum(hi), x + 3, trackTop + 7);
    ctx.fillText(fmtNum(lo), x + 3, trackTop + trackH);
}

function buildEqualizer(node, values) {
    const vals = (values || []).map(Number).filter(v => isFinite(v));
    const w = {
        name: DISPLAY_NAME,
        type: "custom",
        value: "",
        serialize: false,
        computeSize() { return [node.size[0], EQ_HEIGHT]; },
        draw(ctx, n, width, wy) {
            drawBars(ctx, vals.length ? vals : [0], 0, wy, width, EQ_HEIGHT, true);
        },
    };
    node.widgets.push(asCanvasWidget(w));
    node.__showAny.widgets.push(w);
    node.__showAny.fill = false;
    addCopyButton(node, () => JSON.stringify(values));
}

function escapeHtml(s) {
    return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function mdInline(s) {
    s = s.replace(/`([^`]+)`/g, (m, c) => `<code style="background:#333;padding:1px 3px;border-radius:3px;">${c}</code>`);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
        if (/^https?:\/\//i.test(u) || /^\//.test(u) || /^#/.test(u)) {
            return `<a href="${u}" target="_blank" rel="noopener noreferrer" style="color:#9ecbff;">${t}</a>`;
        }
        return t;
    });
    return s;
}

function mdToHtml(src) {
    const lines = String(src).replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0;
    let list = null;
    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };

    while (i < lines.length) {
        const line = lines[i];
        if (/^```/.test(line)) {
            closeList();
            const buf = [];
            i++;
            while (i < lines.length && !/^```/.test(lines[i])) { buf.push(escapeHtml(lines[i])); i++; }
            i++;
            out.push(`<pre style="background:#111;border:1px solid #3a3a3a;border-radius:4px;padding:6px;overflow:auto;"><code>${buf.join("\n")}</code></pre>`);
            continue;
        }
        const h = /^(#{1,6})\s+(.*)$/.exec(line);
        if (h) {
            closeList();
            const lvl = h[1].length;
            out.push(`<h${lvl} style="margin:6px 0;">${mdInline(escapeHtml(h[2]))}</h${lvl}>`);
            i++; continue;
        }
        if (/^(\*\*\*|---|___)\s*$/.test(line)) {
            closeList();
            out.push(`<hr style="border:none;border-top:1px solid #3a3a3a;">`);
            i++; continue;
        }
        const bq = /^>\s?(.*)$/.exec(line);
        if (bq) {
            closeList();
            out.push(`<blockquote style="border-left:3px solid #3a3a3a;margin:4px 0;padding-left:8px;color:#aaa;">${mdInline(escapeHtml(bq[1]))}</blockquote>`);
            i++; continue;
        }
        const ul = /^[\-\*\+]\s+(.*)$/.exec(line);
        if (ul) {
            if (list !== "ul") { closeList(); out.push(`<ul style="margin:4px 0 4px 18px;">`); list = "ul"; }
            out.push(`<li>${mdInline(escapeHtml(ul[1]))}</li>`);
            i++; continue;
        }
        const ol = /^\d+\.\s+(.*)$/.exec(line);
        if (ol) {
            if (list !== "ol") { closeList(); out.push(`<ol style="margin:4px 0 4px 18px;">`); list = "ol"; }
            out.push(`<li>${mdInline(escapeHtml(ol[1]))}</li>`);
            i++; continue;
        }
        if (/^\s*$/.test(line)) {
            closeList();
            i++; continue;
        }
        closeList();
        out.push(`<p style="margin:4px 0;">${mdInline(escapeHtml(line))}</p>`);
        i++;
    }
    closeList();
    return out.join("\n");
}

function buildMarkdown(node, text) {
    const box = document.createElement("div");
    box.style.cssText = "width:100%;box-sizing:border-box;display:flex;flex-direction:column;";
    const md = document.createElement("div");
    md.style.cssText = "flex:1 1 auto;width:100%;box-sizing:border-box;overflow:auto;"
        + "background:#1c1c1c;color:#ddd;border:1px solid #3a3a3a;border-radius:4px;"
        + "padding:8px;font:13px/1.5 sans-serif;";
    md.innerHTML = mdToHtml(text);
    box.appendChild(md);
    box.appendChild(makeCopyBar(() => text));
    addDomDisplay(node, box, Math.min(420, textHeight(text) + 60) + 26, "markdown", true);
}

function drawPager(ctx, width, y, page, pages) {
    const textColor = window.LiteGraph?.WIDGET_TEXT_COLOR || "#ddd";
    ctx.fillStyle = "#2b2b2b";
    ctx.fillRect(EQ_MARGIN, y + 2, width - 2 * EQ_MARGIN, STACK_BTN_H - 4);
    ctx.fillStyle = textColor;
    ctx.font = "11px Arial";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText("< prev", EQ_MARGIN + 8, y + STACK_BTN_H / 2);
    ctx.textAlign = "center";
    ctx.fillText(`${page + 1} / ${pages}`, width / 2, y + STACK_BTN_H / 2);
    ctx.textAlign = "right";
    ctx.fillText("next >", width - EQ_MARGIN - 8, y + STACK_BTN_H / 2);
    ctx.textBaseline = "alphabetic";
}

function buildStacked(node, series) {
    const data = (series || []).map(row => (row || []).map(Number).filter(v => isFinite(v)));
    const pages = Math.max(1, Math.ceil(data.length / STACK_PAGE));
    const secondary = () => window.LiteGraph?.WIDGET_SECONDARY_TEXT_COLOR || "#999";

    const w = {
        name: DISPLAY_NAME,
        type: "custom",
        value: "",
        serialize: false,
        _page: 0,
        _btnY: 0,
        computeSize() {
            const rows = Math.min(STACK_PAGE, Math.max(1, data.length - this._page * STACK_PAGE));
            return [node.size[0], rows * STACK_ROW_H + (pages > 1 ? STACK_BTN_H : 0) + 4];
        },
        draw(ctx, n, width, wy) {
            const start = this._page * STACK_PAGE;
            const rows = data.slice(start, start + STACK_PAGE);
            for (let i = 0; i < rows.length; i++) {
                const ry = wy + i * STACK_ROW_H;
                drawBars(ctx, rows[i].length ? rows[i] : [0], 0, ry, width, STACK_ROW_H, false);
                ctx.fillStyle = secondary();
                ctx.font = "9px Arial";
                ctx.textAlign = "left";
                ctx.fillText(`#${start + i}`, 3, ry + 10);
            }
            if (pages > 1) {
                this._btnY = wy + rows.length * STACK_ROW_H + 2;
                drawPager(ctx, width, this._btnY, this._page, pages);
            }
        },
        mouse(event, pos, n) {
            if (pages <= 1) return false;
            if (!(event.type || "").endsWith("down")) return false;
            if (pos[1] < this._btnY || pos[1] > this._btnY + STACK_BTN_H) return false;
            this._page = pos[0] < node.size[0] / 2
                ? (this._page - 1 + pages) % pages
                : (this._page + 1) % pages;
            node.setSize([node.size[0], node.computeSize()[1]]);
            node.setDirtyCanvas(true, true);
            return true;
        },
    };
    node.widgets.push(asCanvasWidget(w));
    node.__showAny.widgets.push(w);
    node.__showAny.fill = false;
    addCopyButton(node, () => JSON.stringify(series));
}

function buildHistoryBar(node) {
    const h = getHistory(node);
    const last = h.entries.length - 1;
    const entry = h.entries[h.index];
    const bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;gap:3px;white-space:nowrap;";
    function button(symbol, label, disabled, action, pressed) {
        const el = makeSmallBtn(symbol, () => {
            action();
            rebuild(node);
        });
        el.style.padding = "0 5px";
        el.title = label;
        el.setAttribute("aria-label", label);
        el.disabled = disabled;
        if (disabled) el.style.opacity = "0.45";
        if (pressed !== undefined) el.setAttribute("aria-pressed", String(pressed));
        if (pressed) el.style.backgroundColor = "#315575";
        return el;
    }
    const position = document.createElement("span");
    const parts = [`${h.index + 1}/${h.entries.length}`, fmtTime(entry.at)];
    if (!keeps(node)) parts.push("not saved");
    else if (entry.restored) parts.push("restored");
    position.textContent = parts.filter(Boolean).join("  ");
    position.title = h.baseline ? `${position.textContent}  ·  A ${fmtTime(h.baseline.at)}` : position.textContent;
    position.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;font:11px Arial;";
    if (h.index < last) position.style.color = "#e0a458";

    const isBaseline = h.baseline === entry;
    bar.append(
        button("‹", "Previous result", h.index === 0, () => h.index--),
        button("›", "Next result", h.index === last, () => h.index++),
        button("›|", "Latest result", h.index === last, () => { h.index = last; }),
        position,
        button("A", isBaseline ? "Unpin A" : "Pin result as A", false, () => {
            h.baseline = isBaseline ? null : entry;
            h.compare = !isBaseline;
        }, isBaseline),
        button("A/B", "Compare with A", !h.baseline, () => { h.compare = !h.compare; }, h.compare),
        button("×", "Clear history and saved result", last === 0 && !h.baseline && node.properties?.[PROP_LAST] === undefined, () => {
            forget(node);
            h.entries = [entry];
            h.index = 0;
            h.baseline = null;
            h.compare = false;
        }),
    );
    addDomDisplay(node, bar, BAR_HEIGHT, "history", false, BAR_NAME);
}

function toggleViewCombo(node, show) {
    const combo = getWidget(node, VIEW_COMBO_NAME);
    if (!combo) return;
    combo.hidden = !show;
    if (show) {
        delete combo.computeSize;
    } else {
        combo.computeSize = () => [0, -4];
    }
}

function resolveStringMode(node, payload) {
    const mode = (getWidget(node, VIEW_MODE_NAME)?.value || "auto").toLowerCase();
    if (mode === "text") return "text";
    if (mode === "markdown") return "markdown";
    if (mode === "json") return "json";
    if (payload.values) return "numlist";
    if (payload.series) return "numlists";
    return payload.json_ok ? "json" : "text";
}

function rebuild(node, fit = true) {
    const reg = node.__showAny;
    if (!reg) return;

    const entry = currentEntry(node);
    if (entry) reg.lastPayload = entry.payload;
    if (!reg.lastPayload) return;

    clearDisplay(node);
    const payload = reg.lastPayload;
    let kind = payload.kind;

    const isString = kind === "string";
    toggleViewCombo(node, isString);
    if (isString) kind = resolveStringMode(node, payload);

    if (entry) buildHistoryBar(node);

    const h = getHistory(node);
    const baseline = h.compare && h.baseline !== entry ? h.baseline?.payload : null;
    const aText = baseline ? comparableText(baseline) : null;
    const bText = baseline ? comparableText(payload) : null;
    if (baseline?.images?.length && payload.images?.length) kind = "image-comparison";
    else if (aText !== null && bText !== null) kind = "text-comparison";

    switch (kind) {
        case "image-comparison":
            buildImageComparison(node, baseline.images, payload.images);
            break;
        case "text-comparison":
            buildTextComparison(node, aText, bText);
            break;
        case "json":
            buildJson(node, payload.text ?? "");
            break;
        case "boolean":
            buildBoolean(node, !!payload.value);
            break;
        case "number":
            buildText(node, payload.text ?? String(payload.value ?? ""));
            break;
        case "image":
            buildImages(node, payload.images);
            break;
        case "audio":
            buildAudio(node, payload.audio);
            break;
        case "video":
            buildVideo(node, payload.video);
            break;
        case "numlist":
            buildEqualizer(node, payload.values);
            break;
        case "numlists":
            buildStacked(node, payload.series);
            break;
        case "markdown":
            buildMarkdown(node, payload.text ?? "");
            break;
        case "text":
        default:
            buildText(node, payload.text ?? "");
            break;
    }

    if (fit) {
        fitNode(node);
    } else {
        node.setDirtyCanvas(true, true);
    }
}

function handleExecuted(node, message) {
    if (!node.__showAny) node.__showAny = { widgets: [], lastPayload: null, lastMessage: null };
    if (node.__showAny.lastMessage === message) return;
    const raw = message?.darkil_show;
    const s = Array.isArray(raw) ? raw[0] : raw;
    if (s === undefined || s === null) return;

    let payload;
    try { payload = JSON.parse(s); } catch (e) { payload = { kind: "text", text: String(s) }; }
    if (!payload) return;

    node.__showAny.lastMessage = message;
    remember(node, payload);
    rebuild(node);
}

function ensureViewMode(node) {
    if (!getWidget(node, VIEW_MODE_NAME)) {
        const w = node.addWidget("string", VIEW_MODE_NAME, "auto", () => {});
        w.hidden = true;
        w.computeSize = () => [0, -4];
    }
    if (!getWidget(node, VIEW_COMBO_NAME)) {
        const combo = node.addWidget(
            "combo",
            VIEW_COMBO_NAME,
            "Auto",
            (v) => {
                const hw = getWidget(node, VIEW_MODE_NAME);
                if (hw) hw.value = String(v).toLowerCase();
                rebuild(node);
            },
            { values: ["Auto", "Text", "Markdown", "JSON"] }
        );
        combo.serialize = false;
        combo.hidden = true;
        combo.computeSize = () => [0, -4];
    }
}

function restoreViewMode(node) {
    const hw = getWidget(node, VIEW_MODE_NAME);
    if (!hw) return;
    const idx = node.widgets ? node.widgets.indexOf(hw) : -1;
    const saved = (node.widgets_values && idx !== -1) ? node.widgets_values[idx] : undefined;
    const mode = (typeof saved === "string" ? saved : hw.value || "auto").toLowerCase();
    hw.value = mode;
    const combo = getWidget(node, VIEW_COMBO_NAME);
    if (combo) combo.value = mode.charAt(0).toUpperCase() + mode.slice(1);
}

app.registerExtension({
    name: `darkil_nodes_logic.${NODE_ID}`,

    setup() {
        api.addEventListener("executed", ({ detail }) => {
            if (!detail?.output?.darkil_show || !detail.workflow_id) return;
            queueMicrotask(() => {
                const root = app.rootGraph || app.graph;
                if (root?.id !== detail.workflow_id) return;
                let graph = root;
                let node;
                for (const id of String(detail.display_node || detail.node).split(":")) {
                    node = graph?.getNodeById(id);
                    graph = node?.subgraph;
                }
                if (node?.comfyClass === NODE_ID) handleExecuted(node, detail.output);
            });
        });
    },

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== NODE_ID) return;

        const origCreated = nodeType.prototype.onNodeCreated;
        const origExecuted = nodeType.prototype.onExecuted;
        const origRemoved = nodeType.prototype.onRemoved;
        const origConfigure = nodeType.prototype.onConfigure;
        const origAdded = nodeType.prototype.onAdded;
        const origMenu = nodeType.prototype.getExtraMenuOptions;

        nodeType.prototype.onNodeCreated = function () {
            const r = origCreated?.apply(this, arguments);
            this.serialize_widgets = true;
            this.__showAny = { widgets: [], lastPayload: null, lastMessage: null };

            if (!this.properties) this.properties = {};
            if (this.properties[PROP_KEEP] === undefined) this.properties[PROP_KEEP] = true;

            ensureViewMode(this);
            this.size[0] = Math.max(this.size[0] || 0, MIN_WIDTH);

            const node = this;
            requestAnimationFrame(() => {
                restoreViewMode(node);
                node.setDirtyCanvas(true, true);
            });
            return r;
        };

        nodeType.prototype.onConfigure = function (info) {
            const r = origConfigure?.apply(this, arguments);
            const node = this;
            requestAnimationFrame(() => restoreState(node));
            return r;
        };

        nodeType.prototype.onAdded = function (graph) {
            const r = origAdded?.apply(this, arguments);
            const node = this;
            requestAnimationFrame(() => restoreState(node));
            return r;
        };

        nodeType.prototype.onExecuted = function (message) {
            const r = origExecuted?.apply(this, arguments);
            handleExecuted(this, message);
            return r;
        };

        nodeType.prototype.getExtraMenuOptions = function (canvas, options) {
            const r = origMenu?.apply(this, arguments);
            const node = this;
            if (!Array.isArray(options)) return r;

            options.push(
                null,
                {
                    content: keeps(node)
                        ? "Show Any: stop keeping the value in the workflow"
                        : "Show Any: keep the value in the workflow",
                    callback: () => {
                        if (!node.properties) node.properties = {};
                        const on = !keeps(node);
                        node.properties[PROP_KEEP] = on;
                        if (!on) forget(node);
                        rebuild(node, false);
                    },
                },
                {
                    content: "Show Any: forget the value saved in the workflow",
                    callback: () => {
                        forget(node);
                        rebuild(node, false);
                    },
                },
                {
                    content: "Show Any: forget it on every Show Any node",
                    callback: () => {
                        forgetEverywhere();
                        app.graph?.setDirtyCanvas?.(true, true);
                    },
                },
            );
            return r;
        };

        nodeType.prototype.onRemoved = function () {
            clearDisplay(this);
            return origRemoved?.apply(this, arguments);
        };

        return nodeType;
    },
});
