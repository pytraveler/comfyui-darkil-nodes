import { app } from "../../scripts/app.js";

const NODE_ID = "darkilCaseOf";
const VARIABLE_PREFIX = "variable_";
const OUTPUT_TYPES = ["STRING", "INT", "FLOAT", "COMBO", "BOOLEAN"];
const CONFIG_WIDGETS = ["default_value", "output_type", "rules"];
const MIN_WIDTH = 430;
const DEFAULT_WIDTH = 530;
const MODES = ["exact", "contains", "regex"];
const VISIBLE_ROWS = 6;
const ROW_HEIGHT = 29;
const ROW_GAP = 4;

function getLabels() {
    const locale = app.ui.settings.getSettingValue("Comfy.Locale");
    return String(locale).toLowerCase().startsWith("ru") ? {
        pattern: "Условие", result: "Результат", mode: "Тип совпадения", type: "Тип результата",
        exact: "Равно", contains: "Содержит", regex: "Regex",
        add: "Добавить правило", up: "Поднять правило", down: "Опустить правило", remove: "Удалить правило",
        incompatible: "Подключённый вход не принимает этот тип результата.",
    } : {
        pattern: "Match", result: "Result", mode: "Match mode", type: "Output type",
        exact: "Equals", contains: "Contains", regex: "Regex",
        add: "Add rule", up: "Move rule up", down: "Move rule down", remove: "Remove rule",
        incompatible: "A connected input does not accept this result type.",
    };
}

function ensureStyles() {
    if (document.getElementById("darkil-case-of-style")) return;
    const style = document.createElement("style");
    style.id = "darkil-case-of-style";
    style.textContent = `
.darkil-case-editor {
    box-sizing: border-box; height: 100%; display: flex; flex-direction: column; gap: 4px;
    font: 12px/1.35 sans-serif; color: var(--fg-color, #ddd);
}
.darkil-case-editor [hidden] { display: none; }
.darkil-case-columns, .darkil-case-row {
    display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 66px; gap: 4px;
}
.darkil-case-columns { padding: 0 2px; }
.darkil-case-rows {
    display: flex; flex-direction: column; gap: ${ROW_GAP}px; min-height: 0; overflow-y: auto;
    max-height: ${VISIBLE_ROWS * (ROW_HEIGHT + ROW_GAP) - ROW_GAP}px;
}
.darkil-case-row { flex: none; }
.darkil-case-match { display: grid; grid-template-columns: 81px minmax(0, 1fr); gap: 4px; }
.darkil-case-actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; }
.darkil-case-editor textarea, .darkil-case-editor select, .darkil-case-editor button {
    box-sizing: border-box; min-width: 0; height: ${ROW_HEIGHT}px; border-radius: 4px; padding: 4px;
    background: var(--comfy-input-bg, #252525); color: var(--input-text, #ddd);
    border: 1px solid var(--border-color, #555); font: inherit;
}
.darkil-case-editor textarea { width: 100%; resize: none; }
.darkil-case-editor button { cursor: pointer; }
.darkil-case-editor button:disabled { opacity: .4; cursor: default; }
.darkil-case-editor > button { align-self: flex-start; padding-inline: 8px; flex-shrink: 0; }
`;
    document.head.appendChild(style);
}

function ruleButton(text, label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", action);
    return button;
}

function resizeToFit(node, width = MIN_WIDTH, height = node.size[1]) {
    const minimum = node.computeSize();
    const next = [Math.max(width, node.size[0], minimum[0]), Math.max(height, minimum[1])];
    if (next[0] !== node.size[0] || next[1] !== node.size[1]) node.setSize(next);
    node.setDirtyCanvas(true, true);
}

function addRuleEditor(node, labels) {
    ensureStyles();
    let rows = [];
    const editor = document.createElement("section");
    editor.className = "darkil-case-editor";
    const headings = document.createElement("div");
    headings.className = "darkil-case-columns";
    for (const text of [labels.pattern, labels.result]) {
        const heading = document.createElement("span");
        heading.textContent = text;
        headings.appendChild(heading);
    }
    const list = document.createElement("div");
    list.className = "darkil-case-rows";
    editor.addEventListener("keydown", event => event.stopPropagation());

    const panelHeight = () => rows.length ? 72 + Math.min(rows.length, VISIBLE_ROWS) * (ROW_HEIGHT + ROW_GAP) : 50;

    function change(action) {
        const graph = node.graph;
        graph?.beforeChange?.(node);
        try {
            action();
        } finally {
            graph?.afterChange?.(node);
        }
    }

    function editRows(action) {
        change(() => {
            const previousHeight = panelHeight();
            action();
            render();
            resizeToFit(node, MIN_WIDTH, node.size[1] + panelHeight() - previousHeight);
        });
    }

    function textField(row, key, label) {
        const field = document.createElement("textarea");
        field.rows = 1;
        field.value = row[key];
        field.setAttribute("aria-label", label);
        field.addEventListener("input", () => change(() => { row[key] = field.value; }));
        return field;
    }

    function render() {
        headings.hidden = list.hidden = rows.length === 0;
        list.replaceChildren(...rows.map((row, index) => {
            const name = `${index + 1}`;
            const line = document.createElement("div");
            line.className = "darkil-case-row";
            const match = document.createElement("div");
            match.className = "darkil-case-match";
            const mode = document.createElement("select");
            mode.setAttribute("aria-label", `${labels.mode} ${name}`);
            mode.replaceChildren(...MODES.map(key => new Option(labels[key], key)));
            mode.value = row.mode;
            mode.addEventListener("change", () => change(() => { row.mode = mode.value; }));
            match.append(mode, textField(row, "pattern", `${labels.pattern} ${name}`));

            const actions = document.createElement("div");
            actions.className = "darkil-case-actions";
            const move = offset => editRows(() => {
                rows.splice(index, 1);
                rows.splice(index + offset, 0, row);
            });
            const up = ruleButton("↑", `${labels.up} ${name}`, () => move(-1));
            const down = ruleButton("↓", `${labels.down} ${name}`, () => move(1));
            up.disabled = index === 0;
            down.disabled = index === rows.length - 1;
            const remove = ruleButton("×", `${labels.remove} ${name}`, () => editRows(() => rows.splice(index, 1)));
            actions.append(up, down, remove);
            line.append(match, textField(row, "result", `${labels.result} ${name}`), actions);
            return line;
        }));
    }

    const add = ruleButton(labels.add, labels.add, () => {
        editRows(() => rows.push({ mode: "exact", pattern: "", result: "" }));
        list.scrollTop = list.scrollHeight;
        list.lastElementChild?.querySelector("textarea")?.focus({ preventScroll: true });
    });
    editor.append(headings, list, add);
    const widget = node.addDOMWidget("rules", "case-rules", editor, {
        hideOnZoom: false,
        serialize: true,
        getValue: () => JSON.stringify(rows),
        setValue(value) {
            let parsed;
            try { parsed = JSON.parse(value ?? "[]"); } catch { parsed = []; }
            rows = Array.isArray(parsed) ? parsed.filter(row => row && typeof row === "object").map(row => ({
                mode: MODES.includes(row.mode) ? row.mode : "exact",
                pattern: String(row.pattern ?? ""),
                result: String(row.result ?? ""),
            })) : [];
            render();
        },
        getMinHeight: panelHeight,
        getMaxHeight: panelHeight,
    });
    widget.computeLayoutSize = () => ({ minWidth: MIN_WIDTH, minHeight: panelHeight(), maxHeight: panelHeight() });
    render();
}

function refreshVariableInputs(node) {
    const variables = node.inputs.filter(slot => slot.name.startsWith(VARIABLE_PREFIX));
    const lastConnected = variables.findLastIndex(slot => slot.link != null);
    const keep = lastConnected + 2;
    for (let index = variables.length - 1; index >= keep; index--) {
        node.removeInput(node.inputs.indexOf(variables[index]));
    }
    if (variables.length < keep) {
        const index = Number(variables.at(-1)?.name.slice(VARIABLE_PREFIX.length) ?? 0) + 1;
        node.addInput(`${VARIABLE_PREFIX}${index}`, "STRING");
    }
    resizeToFit(node);
}

function outputType(value) {
    return OUTPUT_TYPES.includes(value) ? value : "STRING";
}

function connectedInputs(node) {
    return (node.outputs[0].links ?? []).map(id => {
        const link = node.graph?.getLink?.(id) ?? node.graph?.links?.[id];
        return link && node.graph?.getNodeById(link.target_id)?.inputs?.[link.target_slot];
    }).filter(Boolean);
}

app.registerExtension({
    name: "darkil_nodes_logic.darkilCaseOf",

    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_ID) return;
        const onCreated = nodeType.prototype.onNodeCreated;
        const configure = nodeType.prototype.configure;
        const onConfigure = nodeType.prototype.onConfigure;
        const onConnectionsChange = nodeType.prototype.onConnectionsChange;

        nodeType.prototype.onNodeCreated = function () {
            const result = onCreated?.apply(this, arguments);
            const node = this;
            const labels = getLabels();
            const kind = node.addWidget("combo", "output_type", "STRING", value => {
                const next = outputType(value);
                const output = node.outputs[0];
                if (connectedInputs(node).some(input => !LiteGraph.isValidConnection(next, input.type))) {
                    kind.value = outputType(output.type);
                    app.extensionManager.toast.add({ severity: "warn", summary: "Case Of", detail: labels.incompatible });
                    return;
                }
                output.type = next;
                node.setDirtyCanvas(true, true);
            }, { values: OUTPUT_TYPES });
            kind.label = labels.type;
            addRuleEditor(node, labels);
            node.outputs[0].type = outputType(kind.value);
            resizeToFit(node, DEFAULT_WIDTH);
            return result;
        };

        nodeType.prototype.configure = function (serialized, ...args) {
            if (!Array.isArray(serialized?.widgets_values) || serialized.widgets_values_named) {
                return configure.call(this, serialized, ...args);
            }
            // The frontend's positional fallback only knows about widgets from the node definition.
            const values = serialized.widgets_values.slice(0, CONFIG_WIDGETS.length);
            const named = Object.fromEntries(values.map((value, index) => [CONFIG_WIDGETS[index], value]));
            return configure.call(this, { ...serialized, widgets_values_named: named }, ...args);
        };

        nodeType.prototype.onConfigure = function () {
            const result = onConfigure?.apply(this, arguments);
            this.outputs[0].type = outputType(this.widgets.find(widget => widget.name === "output_type")?.value);
            requestAnimationFrame(() => refreshVariableInputs(this));
            return result;
        };

        nodeType.prototype.onConnectionsChange = function (type, index) {
            const result = onConnectionsChange?.apply(this, arguments);
            if (type === LiteGraph.INPUT && this.inputs[index]?.name.startsWith(VARIABLE_PREFIX)) {
                requestAnimationFrame(() => refreshVariableInputs(this));
            }
            return result;
        };
    },
});
