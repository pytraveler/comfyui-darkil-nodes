// Syntax-highlighting overlay for the prompt and variable builders.
// Augments the existing STRING widget's <textarea> in place (transparent text +
// highlight backdrop + a header toolbar + a caret-context help strip) so the
// original widget stays the sole owner of value/serialization/callback/restore.

import {
    tokenize,
    validate,
    describeToken,
    renderHighlightHTML,
    buildInsertion,
    collectPromptBlocks,
    variableReference,
    collectVariables,
    autocompleteContext,
    autocompleteSuggestions,
    buildCompletion,
    RESERVED_NAMES,
    SNIPPETS,
    DIRECTIVE_SNIPPETS,
} from "./prompt_builder_grammar.js";
import { getStrings } from "./prompt_builder_i18n.js";
import { askText } from "./image_loader_ui.js";
import { editVariableDeclaration } from "./prompt_builder_variable_dialog.js";

const STYLE_ID = "darkil-spb-editor-style";
const HEADER_H = 22;
const HELP_H = 20;
const editorOwners = new WeakMap();

const LEGEND_KEYS = [
    ["spb-tok-ph", "ph"],
    ["spb-tok-tag", "tag"],
    ["spb-tok-dir", "dir"],
    ["spb-tok-block", "block"],
    ["spb-tok-comment", "comment"],
    ["spb-tok-reserved", "reserved"],
];

function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
.spb-ed-backdrop{
    position:absolute; inset:0; margin:0; overflow:hidden;
    white-space:pre-wrap; word-break:break-word; pointer-events:none;
    color:var(--input-text,#c9d1d9); background:transparent; z-index:0;
}
.spb-ed-host{ position:relative; }
textarea.spb-ed-input{ position:relative; z-index:1; background:transparent !important; }
.spb-tok-ph{ color:#4aa3df; color:light-dark(#0a66c2,#4aa3df); }
.spb-tok-tag{ color:#5bbf6a; color:light-dark(#2f8a3f,#5bbf6a); }
.spb-tok-dir{ color:#c08be6; color:light-dark(#8250df,#c08be6); }
.spb-tok-block{ color:#e0913a; color:light-dark(#bc4c00,#e0913a); }
.spb-tok-comment{ color:#7d8a99; color:light-dark(#6e7781,#7d8a99); font-style:italic; }
.spb-tok-error{ text-decoration:underline wavy #e0533a; text-underline-offset:2px; }
.spb-tok-reserved{ color:#e0533a; text-decoration:line-through; }
.spb-ed-header{
    position:absolute; top:0; left:0; right:0; z-index:3; box-sizing:border-box;
    display:flex; gap:4px; align-items:center; justify-content:flex-end;
    padding:2px 6px; min-height:${HEADER_H}px;
    background:var(--comfy-menu-bg,#14161a); border-bottom:1px solid var(--border-color,#333a44);
    pointer-events:auto; font:11px/1.4 sans-serif;
}
.spb-ed-btn{
    background:var(--comfy-input-bg,#2b2f36); color:var(--input-text,#c9d1d9); border:1px solid var(--border-color,#444c56); border-radius:4px;
    padding:1px 7px; cursor:pointer; user-select:none; font:inherit;
}
.spb-ed-btn:hover{ background:#3a404a; background:light-dark(#e2e6ea,#3a404a); }
.spb-ed-help{
    position:absolute; left:0; right:0; bottom:0; z-index:3; box-sizing:border-box;
    padding:2px 8px; min-height:${HELP_H - 2}px; font:11px/1.4 sans-serif;
    color:var(--descrip-text,#9aa5b1); background:var(--comfy-menu-bg,#14161a); border-top:1px solid var(--border-color,#333a44);
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none;
}
.spb-ed-help.spb-ed-warn{ color:#e0a04a; }
.spb-ed-pop{
    position:fixed; z-index:9000; overflow:auto; overscroll-behavior:contain;
    background:var(--comfy-menu-bg,#22262c); border:1px solid var(--border-color,#444c56); border-radius:6px; padding:4px 0;
    box-shadow:0 6px 18px rgba(0,0,0,0.45); font:12px/1.5 sans-serif; min-width:180px;
    pointer-events:auto;
}
.spb-ed-pop .sec{ padding:3px 10px 1px; color:#6e7681; text-transform:uppercase; font-size:10px; letter-spacing:.05em; }
.spb-ed-pop .item{ padding:3px 12px; color:var(--input-text,#c9d1d9); cursor:pointer; }
.spb-ed-pop button.item{ display:block; width:100%; background:transparent; border:0; text-align:left; font:inherit; }
.spb-ed-pop .item:hover{ background:#31363f; background:light-dark(#f0f3f6,#31363f); }
.spb-ed-pop .item small{ color:#7d8a99; margin-left:6px; }
.spb-ed-pop .muted{ padding:3px 12px; color:#6e7681; font-style:italic; }
.spb-ed-legrow{ display:flex; align-items:center; gap:6px; padding:2px 12px; white-space:nowrap; }
.spb-ed-legrow i{ width:10px; height:10px; border-radius:2px; display:inline-block; background:currentColor; }
.spb-ed-tip{
    position:absolute; z-index:25; max-width:380px; pointer-events:none; display:none;
    background:var(--comfy-menu-bg,#22262c); border:1px solid var(--border-color,#444c56); border-radius:5px; padding:4px 8px;
    box-shadow:0 4px 14px rgba(0,0,0,0.45); font:11px/1.5 sans-serif; color:var(--input-text,#c9d1d9);
    white-space:normal;
}
.spb-ed-ac{
    position:absolute; z-index:30; max-height:200px; overflow:auto; display:none;
    background:var(--comfy-menu-bg,#22262c); border:1px solid var(--border-color,#444c56); border-radius:6px; padding:3px 0;
    box-shadow:0 6px 18px rgba(0,0,0,0.45); font:12px/1.5 sans-serif; min-width:160px;
    pointer-events:auto;
}
.spb-ed-ac .item{ padding:2px 10px; color:var(--input-text,#c9d1d9); cursor:pointer; white-space:nowrap; }
.spb-ed-ac .item.sel{ background:#314560; background:light-dark(#d8e6f6,#314560); }
.spb-ed-ac .item:hover{ background:#31363f; background:light-dark(#f0f3f6,#31363f); }
.spb-ed-ac .item small{ color:#7d8a99; margin-left:6px; }
`;
    document.head.appendChild(style);
}

const COPIED_STYLES = [
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing",
    "textTransform", "tabSize", "paddingTop", "paddingRight", "paddingLeft", "paddingBottom", "textIndent",
];

function syncBackdropStyle(ta, backdrop) {
    const cs = getComputedStyle(ta);
    for (const p of COPIED_STYLES) backdrop.style[p] = cs[p];
}

function escapeText(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// The DOM-widget wrapper is scaled with CSS transform (canvas zoom), so screen
// (client) coordinates must be converted into the wrapper's local space before
// being used for absolutely-positioned children.
function localPoint(wrapper, clientX, clientY) {
    const wr = wrapper.getBoundingClientRect();
    const scale = wrapper.offsetWidth ? (wr.width / wrapper.offsetWidth) : 1;
    return {
        x: (clientX - wr.left) / scale,
        y: (clientY - wr.top) / scale,
        scale,
    };
}

// Find the (textNode, offset) pair at a character index inside the backdrop and
// return its caret rect, or null when unavailable (non-browser environments).
function rectAtIndex(backdrop, index) {
    if (typeof document.createRange !== "function" || !backdrop.childNodes) return null;
    let remaining = index;
    const walk = (el) => {
        for (const n of el.childNodes) {
            if (n.nodeType === 3) {
                const len = n.textContent.length;
                if (remaining <= len) return { node: n, offset: remaining };
                remaining -= len;
            } else if (n.childNodes && n.childNodes.length) {
                const r = walk(n);
                if (r) return r;
            }
        }
        return null;
    };
    const found = walk(backdrop);
    if (!found) return null;
    try {
        const range = document.createRange();
        range.setStart(found.node, found.offset);
        range.setEnd(found.node, found.offset);
        return range.getBoundingClientRect();
    } catch (e) {
        return null;
    }
}

// ---------------------------------------------------------------------------

export function attachSyntaxEditor(node, promptWidget, opts = {}) {
    ensureStyles();

    const L = getStrings(opts.locale);
    const template = opts.variableTemplate;
    const parse = template?.tokenize ?? tokenize;
    const check = template?.validate ?? validate;
    const describe = template?.describeToken ?? describeToken;

    const state = {
        visible: true, ta: null, backdrop: null, header: null, help: null,
        pop: null, menu: null, docHandler: null, frame: null,
        tokens: [], tip: null, ac: null, acItems: [], acSel: 0, acCtx: null,
    };

    function render() {
        const { ta, backdrop } = state;
        if (!ta?.parentElement || !backdrop) return;
        if (backdrop.parentElement !== ta.parentElement) ta.parentElement.appendChild(backdrop);
        const top = ta.offsetParent === ta.parentElement ? ta.offsetTop : 0;
        backdrop.style.top = state.header.style.top = `${top}px`;
        const text = ta.value ?? "";
        if (state.renderedText !== text) {
            state.renderedText = text;
            state.tokens = parse(text);
            state.problems = check(text, L, state.tokens);
            backdrop.innerHTML = renderHighlightHTML(text + "\n", state.problems, state.tokens);
        }
        backdrop.scrollTop = ta.scrollTop;
        backdrop.scrollLeft = ta.scrollLeft;
        updateHelp();
    }

    function updateHelp() {
        const { ta, help } = state;
        if (!ta || !help) return;
        const idx = ta.selectionStart ?? 0;
        const token = state.tokens.find(t => t.start <= idx && idx <= t.end);
        const desc = token ? describe(token, L) : "";
        if (desc) {
            help.textContent = desc;
            help.classList.remove("spb-ed-warn");
            return;
        }
        const issues = state.problems.filter(p => p.severity === "error" || p.severity === "reserved");
        if (issues.length) {
            help.textContent = L.ui.issues(issues.length, issues[0].message);
            help.classList.add("spb-ed-warn");
        } else {
            help.textContent = opts.hint || L.ui.hint;
            help.classList.remove("spb-ed-warn");
        }
    }

    function applyInsertion(finalText, selStart, selEnd) {
        const { ta } = state;
        if (!ta) return;
        const s = ta.selectionStart ?? ta.value.length;
        const e = ta.selectionEnd ?? s;
        replaceText(s, e, finalText, selStart, selEnd);
    }

    function replaceText(s, e, finalText, selStart, selEnd) {
        const { ta } = state;
        ta.focus();
        ta.setRangeText(finalText, s, e, "end");
        ta.setSelectionRange(s + selStart, s + selEnd);
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        render();
    }

    function insert(template) {
        const { ta } = state;
        if (!ta) return;
        const s = ta.selectionStart ?? ta.value.length;
        const e = ta.selectionEnd ?? s;
        const selected = ta.value.slice(s, e);
        const { text, selStart, selEnd } = buildInsertion(template, selected);
        applyInsertion(text, selStart, selEnd);
    }

    function insertVar(name) {
        const ref = variableReference(name);
        applyInsertion(ref, ref.length, ref.length);
    }

    async function applyTemplateAction(action, token, event) {
        const { ta } = state;
        if (!ta || state.editingVariable) return;
        const text = ta.value;
        const start = token?.start ?? ta.selectionStart;
        const end = token?.end ?? ta.selectionEnd;
        const result = action(text.slice(start, end), token);
        if (result == null) return;
        event?.preventDefault();
        event?.stopPropagation();
        closePopup();
        hideAutocomplete();
        state.editingVariable = true;
        try {
            const replacement = await result;
            if (replacement == null || state.ta !== ta || ta.value !== text || !ta.isConnected) return;
            replaceText(start, end, replacement, replacement.length, replacement.length);
        } finally {
            state.editingVariable = false;
        }
    }

    function onDoubleClick(event) {
        if (!template) return openVariableEditor(event);
        const pos = state.ta.selectionStart;
        const token = parse(state.ta.value).find(t => t.start <= pos && pos < t.end);
        if (token) applyTemplateAction(template.edit, token, event);
    }

    async function openVariableEditor(event) {
        const { ta } = state;
        if (state.editingVariable) return;
        const text = ta.value;
        const tokens = tokenize(text);
        const hit = tokens.find(token => token.type === "placeholder" && ta.selectionStart >= token.start && ta.selectionStart < token.end);
        if (!hit?.meta?.name) return;
        const definitions = tokens.filter(token => token.type === "placeholder" && !token.meta.short && token.meta.name === hit.meta.name);
        const definition = hit.meta.short ? (definitions.length === 1 ? definitions[0] : null) : hit;
        if (!definition || definition.meta.fields < 4) return;

        event.preventDefault();
        event.stopPropagation();
        closePopup();
        hideAutocomplete();
        const current = definition.meta;
        const labels = L.ui.variable;
        function validate(result) {
            if (!result.name || /[:{}\r\n]/.test(result.name) || RESERVED_NAMES.has(result.name)
                || Object.hasOwn(Object.prototype, result.name)) return labels.badName;
            if (result.name !== current.name && (definitions.length > 1
                || tokens.some(token => token.meta?.name?.trim() === result.name))) return labels.badName;
            if (opts.canEditVariable?.(current, result) === false) return labels.incompatible;
            return "";
        }

        state.editingVariable = true;
        try {
            const result = await editVariableDeclaration(current, labels, { linked: opts.hasVariableLink?.(current.name), validate });
            if (!result || state.ta !== ta || ta.value !== text) return;
            const declaration = `{{${result.name}:${result.type}:${result.value}:${result.def}:${result.useInput}}}`;
            opts.prepareVariableEdit?.(current, result);
            if (result.name === current.name) {
                replaceText(definition.start, definition.end, declaration, 0, declaration.length);
            } else {
                let updated = "";
                let end = 0;
                let startOfDefinition = 0;
                for (const token of tokens) {
                    if (token.type !== "placeholder" || token.meta.name !== current.name) continue;
                    updated += text.slice(end, token.start);
                    if (token === definition) {
                        startOfDefinition = updated.length;
                        updated += declaration;
                    } else {
                        const raw = text.slice(token.start + 2, token.end - 2);
                        updated += `{{${result.name}${raw.includes(":") ? raw.slice(raw.indexOf(":")) : ""}}}`;
                    }
                    end = token.end;
                }
                replaceText(0, text.length, updated + text.slice(end), startOfDefinition, startOfDefinition + declaration.length);
            }
        } finally {
            state.editingVariable = false;
        }
    }

    function closePopup() {
        if (state.pop) { state.pop.remove(); state.pop = null; }
        state.menu = null;
        if (state.docHandler) { document.removeEventListener("mousedown", state.docHandler); state.docHandler = null; }
    }

    function makePopup() {
        closePopup();
        hideAutocomplete();
        const pop = document.createElement("div");
        pop.className = "spb-ed-pop";
        const anchor = state.header.getBoundingClientRect();
        const below = window.innerHeight - anchor.bottom - 6;
        const above = anchor.top - 6;
        const openUp = below < 160 && above > below;
        pop.style.right = `${Math.max(4, window.innerWidth - anchor.right)}px`;
        pop.style.maxWidth = `${Math.max(180, anchor.right - 8)}px`;
        pop.style.maxHeight = `${Math.max(40, Math.min(280, openUp ? above : below))}px`;
        if (openUp) pop.style.bottom = `${window.innerHeight - anchor.top + 2}px`;
        else pop.style.top = `${anchor.bottom + 2}px`;
        pop.addEventListener("wheel", event => event.stopPropagation());
        document.body.appendChild(pop);
        state.pop = pop;
        state.docHandler = (ev) => {
            if (state.pop && !state.pop.contains(ev.target) && !state.header.contains(ev.target)) closePopup();
        };
        document.addEventListener("mousedown", state.docHandler);
        return pop;
    }

    function addSection(pop, title) { const d = document.createElement("div"); d.className = "sec"; d.textContent = title; pop.appendChild(d); }
    function addItem(pop, label, desc, onPick) {
        const d = document.createElement("button");
        d.type = "button";
        d.className = "item";
        d.textContent = label;
        if (desc) {
            const detail = document.createElement("small");
            detail.textContent = desc;
            d.append(" ", detail);
        }
        d.addEventListener("mousedown", (ev) => ev.preventDefault());
        d.addEventListener("click", (ev) => { ev.stopPropagation(); closePopup(); onPick(); });
        pop.appendChild(d);
    }

    const snipLabel = (label) => L.ui.snip[label] || label;

    function openInsertMenu() {
        const pop = makePopup();
        if (template) {
            for (const [label, action] of template.commands) addItem(pop, label, "", () => applyTemplateAction(action));
            return;
        }
        addSection(pop, L.ui.sec.placeholder);
        for (const s of SNIPPETS.placeholders) addItem(pop, snipLabel(s.label), "", () => insert(s.template));
        addSection(pop, L.ui.sec.toggle);
        for (const s of SNIPPETS.toggles) addItem(pop, snipLabel(s.label), "", () => insert(s.template));
        addSection(pop, L.ui.sec.directive);
        for (const s of DIRECTIVE_SNIPPETS) addItem(pop, s.label, L.dir[s.label] || s.desc, () => insert(s.template));
        addSection(pop, L.ui.sec.block);
        for (const s of SNIPPETS.blocks) addItem(pop, snipLabel(s.label), "", () => insert(s.template));
        addSection(pop, L.ui.sec.other);
        addItem(pop, snipLabel(SNIPPETS.comment.label), "", () => insert(SNIPPETS.comment.template));
    }

    function openVarsMenu() {
        const pop = makePopup();
        addSection(pop, L.ui.sec.insertVar);
        const vars = template ? template.variables(state.tokens) : collectVariables(state.ta?.value ?? "");
        if (!vars.length) {
            const d = document.createElement("div"); d.className = "muted"; d.textContent = template?.noVars ?? L.ui.noVars;
            pop.appendChild(d);
            return;
        }
        for (const name of vars) addItem(pop, `{{${name}}}`, "", () => insertVar(name));
    }

    function selectBlock(block) {
        state.ta.focus();
        state.ta.setSelectionRange(block.bodyStart, block.bodyEnd);
        updateHelp();
    }

    function wrapBlock(kind, text, start, end, blocks) {
        const tokens = tokenize(text);
        const inside = (pos, span) => pos > span.start && pos < span.end;
        const cutsSyntax = tokens.some(token => inside(start, token) || inside(end, token));
        const cutsBlock = blocks.some(block => inside(start, block) !== inside(end, block));
        const nestedSection = kind !== "optional" && blocks.some(block => inside(start, block));
        const existingSection = kind !== "optional" && tokens.some(token => token.type === "blockOpen" && token.meta.name === kind);
        if (cutsSyntax || cutsBlock || nestedSection || existingSection) {
            opts.notify?.(L.ui.blocks.badRange);
            return;
        }

        const ta = state.ta;
        const body = text.slice(start, end);
        const wrap = (open, close) => replaceText(start, end, open + body + close, open.length, open.length + body.length);
        if (kind !== "optional") {
            wrap(`[%${kind}%]\n`, `\n[%/${kind}%]`);
            if (kind === "extra") opts.enableExtra?.();
            return;
        }
        askText({ title: L.ui.blocks.name, placeholder: L.ui.blocks.nameHint }).then(result => {
            if (result === null || state.ta !== ta || ta.value !== text || !ta.isConnected) return;
            const name = result.trim();
            const used = tokens.some(token => token.meta?.name?.trim() === name);
            if (!/^[\p{L}\p{N}_][\p{L}\p{N}_ -]{0,59}$/u.test(name)
                || used || RESERVED_NAMES.has(name) || Object.hasOwn(Object.prototype, name)) {
                opts.notify?.(L.ui.blocks.badName);
                return;
            }
            wrap(`[[${name}]]`, `[[/${name}]]`);
        });
    }

    function openBlocksMenu() {
        const { ta } = state;
        const { value: text, selectionStart: start, selectionEnd: end } = ta;
        const labels = L.ui.blocks;
        const blocks = collectPromptBlocks(text);
        const pop = makePopup();
        addSection(pop, labels.add);
        for (const kind of ["optional", "extra", "vars"]) {
            if (kind !== "optional" && blocks.some(block => block.kind === kind)) continue;
            addItem(pop, labels[kind], labels.wrap, () => wrapBlock(kind, text, start, end, blocks));
        }

        const current = blocks.findLast(block => start >= block.start && end <= block.end);
        if (current) {
            addSection(pop, current.kind === "optional" ? current.name : labels[current.kind]);
            const siblings = blocks.filter(block => block.parent === current.parent);
            const index = siblings.indexOf(current);
            const previous = siblings[index - 1];
            const next = siblings[index + 1];
            const content = text.slice(current.start, current.end);
            const bodyStart = current.bodyStart - current.start;
            const bodyEnd = current.bodyEnd - current.start;
            if (previous) {
                const gap = text.slice(previous.end, current.start);
                if (/^[\s,]*$/.test(gap)) addItem(pop, labels.earlier, "", () => {
                    const replacement = content + gap + text.slice(previous.start, previous.end);
                    replaceText(previous.start, current.end, replacement, bodyStart, bodyEnd);
                });
            }
            if (next) {
                const gap = text.slice(current.end, next.start);
                if (/^[\s,]*$/.test(gap)) addItem(pop, labels.later, "", () => {
                    const first = text.slice(next.start, next.end) + gap;
                    replaceText(current.start, next.end, first + content, first.length + bodyStart, first.length + bodyEnd);
                });
            }
            if (current.kind === "optional") addItem(pop, labels.unwrap, "", () => {
                const body = text.slice(current.bodyStart, current.bodyEnd);
                replaceText(current.start, current.end, body, 0, body.length);
            });
        }

        if (blocks.length) addSection(pop, labels.find);
        for (const block of blocks) {
            const label = block.kind === "optional" ? block.name : labels[block.kind];
            addItem(pop, label, "", () => selectBlock(block));
        }
    }

    function openLegend() {
        const pop = makePopup();
        addSection(pop, L.ui.sec.legend);
        const rows = template?.legendRows ?? L.ui.legendRows;
        for (const [cls, key] of LEGEND_KEYS) {
            if (!rows[key]) continue;
            const row = document.createElement("div");
            row.className = "spb-ed-legrow " + cls;
            const sw = document.createElement("i");
            row.appendChild(sw);
            const txt = document.createElement("span"); txt.textContent = rows[key];
            row.appendChild(txt);
            pop.appendChild(row);
        }
    }

    function toggleMenu(fn) {
        if (state.menu === fn) closePopup();
        else {
            fn();
            state.menu = fn;
        }
    }

    function makeButton(label, title, onClick) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "spb-ed-btn";
        b.textContent = label;
        if (title) b.title = title;
        b.addEventListener("mousedown", (ev) => { ev.preventDefault(); ev.stopPropagation(); });
        b.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(); });
        return b;
    }

    // ---------------- hover tooltips ----------------

    function hideTip() { if (state.tip) state.tip.style.display = "none"; }

    function onHover(ev) {
        const { backdrop, tip, ta } = state;
        if (!backdrop || !tip || !ta || typeof backdrop.querySelectorAll !== "function") return;
        const wrapper = ta.parentElement;
        if (!wrapper || typeof wrapper.getBoundingClientRect !== "function") return;
        const spans = backdrop.querySelectorAll("span[data-ti]");
        let hit = null;
        for (const sp of spans) {
            for (const r of sp.getClientRects()) {
                if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
                    hit = sp;
                    break;
                }
            }
            if (hit) break;
        }
        if (!hit) { hideTip(); return; }
        const token = state.tokens[Number(hit.dataset.ti)];
        const desc = token ? describe(token, L) : "";
        if (!desc) { hideTip(); return; }
        const p = localPoint(wrapper, ev.clientX, ev.clientY);
        tip.textContent = desc;
        tip.style.display = "block";
        tip.style.left = Math.max(4, Math.min(p.x + 12, wrapper.clientWidth - 200)) + "px";
        tip.style.top = (p.y + 16) + "px";
    }

    // ---------------- autocomplete ----------------

    function hideAutocomplete() {
        if (state.ac) state.ac.style.display = "none";
        state.acItems = [];
        state.acCtx = null;
        state.acSel = 0;
    }

    function renderAcSelection() {
        const children = state.ac ? Array.from(state.ac.children) : [];
        children.forEach((el, i) => {
            if (i === state.acSel) el.classList.add("sel");
            else el.classList.remove("sel");
        });
    }

    function acceptAutocomplete() {
        const { ta, acCtx, acItems, acSel } = state;
        if (!ta || !acCtx || !acItems.length) return false;
        const choice = acItems[acSel] || acItems[0];
        const caret = ta.selectionStart ?? ta.value.length;
        const { start, end, insert: ins, caretTo } = buildCompletion(ta.value, caret, acCtx, choice.value);
        ta.focus();
        if (typeof ta.setRangeText === "function") ta.setRangeText(ins, start, end, "end");
        else ta.value = ta.value.slice(0, start) + ins + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = caretTo;
        hideAutocomplete();
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        render();
        return true;
    }

    function updateAutocomplete() {
        const { ta, ac, backdrop } = state;
        if (!ta || !ac) return;
        const caret = ta.selectionStart ?? 0;
        if (caret !== ta.selectionEnd) { hideAutocomplete(); return; }
        const ctx = template ? template.completionContext(ta.value, caret) : autocompleteContext(ta.value ?? "", caret);
        const items = template ? template.suggestions(ctx, state.tokens) : autocompleteSuggestions(ta.value ?? "", ctx, L);
        if (!ctx || !items.length) { hideAutocomplete(); return; }
        state.acCtx = ctx;
        state.acItems = items;
        state.acSel = 0;
        ac.innerHTML = "";
        items.slice(0, 12).forEach((it, i) => {
            const d = document.createElement("div");
            d.className = "item" + (i === 0 ? " sel" : "");
            d.innerHTML = `${escapeText(it.label)}${it.desc ? `<small>${escapeText(it.desc)}</small>` : ""}`;
            d.addEventListener("mousedown", (ev) => { ev.preventDefault(); state.acSel = i; acceptAutocomplete(); });
            ac.appendChild(d);
        });
        ac.style.display = "block";
        // Position near the caret when we can measure it; else under the header.
        const wrapper = ta.parentElement;
        const rect = backdrop ? rectAtIndex(backdrop, caret) : null;
        if (rect && wrapper && typeof wrapper.getBoundingClientRect === "function") {
            const p = localPoint(wrapper, rect.left, rect.bottom);
            ac.style.left = Math.max(4, Math.min(p.x, wrapper.clientWidth - 180)) + "px";
            ac.style.top = (p.y + 4) + "px";
            ac.style.right = "auto";
        } else {
            ac.style.left = "8px";
            ac.style.top = (HEADER_H + 4) + "px";
            ac.style.right = "auto";
        }
    }

    function onKeyDown(ev) {
        if (!state.ac || state.ac.style.display !== "block") return;
        if (ev.key === "ArrowDown") {
            state.acSel = Math.min(state.acSel + 1, Math.min(state.acItems.length, 12) - 1);
            renderAcSelection();
        } else if (ev.key === "ArrowUp") {
            state.acSel = Math.max(state.acSel - 1, 0);
            renderAcSelection();
        } else if (ev.key === "Enter" || ev.key === "Tab") {
            if (!acceptAutocomplete()) return;
        } else if (ev.key === "Escape") {
            hideAutocomplete();
        } else {
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();
    }

    // ---------------- setup ----------------

    function setup(ta) {
        editorOwners.get(ta)?.();
        editorOwners.set(ta, detach);
        const wrapper = ta.parentElement;
        ta.dataset.spbEditor = "1";
        state.ta = ta;
        state.renderedText = undefined;
        const makeHost = getComputedStyle(wrapper).position === "static";
        if (makeHost) wrapper.classList.add("spb-ed-host");
        ta.classList.add("spb-ed-input");

        const backdrop = document.createElement("div");
        backdrop.className = "spb-ed-backdrop";
        wrapper.insertBefore(backdrop, ta);
        state.backdrop = backdrop;

        const header = document.createElement("div");
        header.className = "spb-ed-header";
        if (!template) {
            const blocks = makeButton(L.ui.blocks.menu, L.ui.blocks.title, () => toggleMenu(openBlocksMenu));
            blocks.style.marginRight = "auto";
            header.appendChild(blocks);
        }
        header.appendChild(makeButton(L.ui.insert, template?.insertTitle ?? L.ui.insertTitle, () => toggleMenu(openInsertMenu)));
        header.appendChild(makeButton(L.ui.vars, template?.varsTitle ?? L.ui.varsTitle, () => toggleMenu(openVarsMenu)));
        header.appendChild(makeButton(L.ui.legendBtn, L.ui.legendTitle, () => toggleMenu(openLegend)));
        wrapper.appendChild(header);
        state.header = header;

        const help = document.createElement("div");
        help.className = "spb-ed-help";
        wrapper.appendChild(help);
        state.help = help;

        const tip = document.createElement("div");
        tip.className = "spb-ed-tip";
        wrapper.appendChild(tip);
        state.tip = tip;

        const ac = document.createElement("div");
        ac.className = "spb-ed-ac";
        wrapper.appendChild(ac);
        state.ac = ac;

        const cs0 = getComputedStyle(ta);
        const previousStyle = {
            paddingTop: ta.style.paddingTop, paddingBottom: ta.style.paddingBottom,
            color: ta.style.color, caretColor: ta.style.caretColor,
        };
        ta.style.paddingTop = `calc(${cs0.paddingTop} + ${HEADER_H}px)`;
        ta.style.paddingBottom = `calc(${cs0.paddingBottom} + ${HELP_H}px)`;
        syncBackdropStyle(ta, backdrop);
        ta.style.color = "transparent";
        ta.style.caretColor = cs0.getPropertyValue("--input-text") || "#e6edf3";

        const onInput = () => { render(); updateAutocomplete(); };
        const onScroll = () => { backdrop.scrollTop = ta.scrollTop; backdrop.scrollLeft = ta.scrollLeft; hideTip(); hideAutocomplete(); };
        const onCaret = () => { updateHelp(); };
        const onClick = () => { updateHelp(); hideAutocomplete(); };
        const onLeave = () => hideTip();
        const onBlur = () => setTimeout(() => { if (document.activeElement !== ta) hideAutocomplete(); }, 150);
        ta.addEventListener("input", onInput);
        ta.addEventListener("scroll", onScroll);
        ta.addEventListener("keyup", onCaret);
        ta.addEventListener("click", onClick);
        ta.addEventListener("dblclick", onDoubleClick);
        ta.addEventListener("select", onCaret);
        ta.addEventListener("mousemove", onHover);
        ta.addEventListener("mouseleave", onLeave);
        ta.addEventListener("keydown", onKeyDown);
        ta.addEventListener("blur", onBlur);
        state.cleanup = () => {
            ta.removeEventListener("input", onInput);
            ta.removeEventListener("scroll", onScroll);
            ta.removeEventListener("keyup", onCaret);
            ta.removeEventListener("click", onClick);
            ta.removeEventListener("dblclick", onDoubleClick);
            ta.removeEventListener("select", onCaret);
            ta.removeEventListener("mousemove", onHover);
            ta.removeEventListener("mouseleave", onLeave);
            ta.removeEventListener("keydown", onKeyDown);
            ta.removeEventListener("blur", onBlur);
            Object.assign(ta.style, previousStyle);
            ta.classList.remove("spb-ed-input");
            if (makeHost) wrapper.classList.remove("spb-ed-host");
            delete ta.dataset.spbEditor;
        };

        render();
    }

    function detach() {
        closePopup();
        if (state.ta && editorOwners.get(state.ta) === detach) editorOwners.delete(state.ta);
        state.cleanup?.();
        state.cleanup = null;
        for (const key of ["backdrop", "header", "help", "tip", "ac"]) {
            state[key]?.remove();
            state[key] = null;
        }
        state.ta = null;
    }

    function attach() {
        state.frame = null;
        if (!state.visible) return;
        if (opts.isActiveNode && !opts.isActiveNode()) {
            if (state.ta) detach();
            return;
        }
        if (state.ta?.isConnected && state.backdrop?.parentElement === state.ta.parentElement) return;
        if (state.ta) detach();

        const original = promptWidget.element || promptWidget.inputEl;
        const id = CSS.escape(`node-body-${node.id}`);
        const name = CSS.escape(promptWidget.name);
        const ta = original?.isConnected ? original : document.querySelector(`[data-testid="${id}"] [data-widget-name="${name}"] textarea`);
        if (ta?.parentElement) {
            try {
                setup(ta);
            } catch (err) {
                console.warn("[PromptBuilder] editor attach failed:", err);
                detach();
            }
        }
    }

    function scheduleAttach() {
        const active = !opts.isActiveNode || opts.isActiveNode();
        if (active && state.ta?.isConnected && state.backdrop?.parentElement === state.ta.parentElement) return;
        if (!active && !state.ta) return;
        if (state.visible && state.frame === null) state.frame = requestAnimationFrame(attach);
    }

    const observer = new MutationObserver(scheduleAttach);
    observer.observe(document.body, { childList: true, subtree: true });
    attach();

    return {
        refresh: () => render(),
        setVisible: (v) => {
            state.visible = !!v;
            if (v) scheduleAttach();
            else detach();
        },
        destroy: () => {
            observer.disconnect();
            if (state.frame !== null) cancelAnimationFrame(state.frame);
            detach();
        },
    };
}
