import { app } from "../../scripts/app.js";
import { setLocaleSetting } from "./utils.js";
import { addListEditorButton } from "./list_editor_dialog.js";

const NODE_ID = "darkilMultiToggles";
const LIST_PROPERTY = "text_for_toggles";
const RADIO_PROPERTY = "is_radio_toggles";
const DEF_LAST_WORD = "";
const DEF_DELIMITER = ", ";


function _get_is_radio_toggle(node) {
    return Boolean(node?.properties?.[RADIO_PROPERTY]);
}
function _get_last_word_prop(node) {
    return node?.properties?.last_word || "";
}
function _get_delimiter_prop(node) {
    return node?.properties?.delimiter || ", ";
}
function _get_trim_values(node) {
    return node?.properties?.trim_values || false;
}

function getOptions(node, text) {
    const trim = _get_trim_values(node);
    const tokens = (text ?? "").split(trim ? /\s*[;|]+\s*/ : /[;|]+/);
    return tokens.filter(Boolean).map(token => {
        const parts = token.split("::");
        if (parts.length === 2) {
            return { label: parts[0].trim(), value: trim ? parts[1].trim() : parts[1] };
        }
        const value = trim ? token.trim() : token;
        return { label: value, value };
    });
}

function _updateWidgets(node, changed_text, hidden_widget, radioWidget) {
    if (!node || !node.widgets) return;

    const radio = _get_is_radio_toggle(node);
    radioWidget.value = radio;
    const oldToggles = node.widgets.filter(w => w.type === "toggle" && w !== radioWidget);
    for (const w of oldToggles) {
        node.removeWidget(w);
    }

    const options = getOptions(node, changed_text);
    let selected = JSON.parse(hidden_widget.value || "[]");
    if (radio && selected.length) {
        const available = new Set(options.map(option => option.value));
        const lastValue = selected.filter(value => available.has(value)).at(-1);
        selected = lastValue === undefined ? [] : [lastValue];
        hidden_widget.value = JSON.stringify(selected);
    }

    const selectedSet = new Set(selected);
    const activeOption = radio && options.find(option => selectedSet.has(option.value));
    const optionWidgets = [];
    for (const option of options) {
        const { label, value } = option;
        const active = radio ? option === activeOption : selectedSet.has(value);
        const w = node.addWidget("toggle", label, active, checked => {
            if (_get_is_radio_toggle(node)) {
                optionWidgets
                    .filter(cw => cw !== w)
                    .forEach(cw => (cw.value = false));
                selectedSet.clear();
            }
            if (checked) selectedSet.add(value);
            else selectedSet.delete(value);

            hidden_widget.value = JSON.stringify([...selectedSet]);

            node.setDirtyCanvas(true, true);
        });

        optionWidgets.push(w);
    }
    node.setDirtyCanvas(true, true);
}


app.registerExtension({ 
	name: "darkil_nodes_logic." + NODE_ID,
    
	async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== NODE_ID) {
            return
        }
        
        const origOnNodeCreated = nodeType.prototype.onNodeCreated;
        const origOnPropChanged = nodeType.prototype.onPropertyChanged;

        nodeType.prototype.onNodeCreated = async function () {            
            const me = origOnNodeCreated?.apply(this);     
            
            this.serialize_widgets = true;
            
            const _default_compute_size = () => [0, -4];

            const hidden_widget = this.addWidget("string", "selected", "[]");
            hidden_widget.hidden = true;
            hidden_widget.computeSize = _default_compute_size;
            
            const hidden_w_last_word = this.addWidget("string", "last_word", DEF_LAST_WORD);
            hidden_w_last_word.hidden = true;
            hidden_w_last_word.computeSize = _default_compute_size;
            
            const hidden_w_delimiter = this.addWidget("string", "delimiter", DEF_DELIMITER);
            hidden_w_delimiter.hidden = true;
            hidden_w_delimiter.computeSize = _default_compute_size;
            
            this.properties = this.properties || {};
            this.properties[LIST_PROPERTY] ??= "nope";
            this.properties[RADIO_PROPERTY] ??= false;
            this.properties.last_word = this.properties.last_word || DEF_LAST_WORD;
            this.properties.delimiter = this.properties.delimiter || DEF_DELIMITER;
            this.properties.trim_values = this.properties.trim_values || false;
            
            const node = this; 
            
            addListEditorButton(node, LIST_PROPERTY, {
                aliases: true,
                beforeApply(text) {
                    const available = new Set(getOptions(node, text).map(option => option.value));
                    const selected = JSON.parse(hidden_widget.value || "[]");
                    hidden_widget.value = JSON.stringify(selected.filter(value => available.has(value)));
                },
            });

            const radioWidget = node.addWidget("toggle", RADIO_PROPERTY, _get_is_radio_toggle(node), checked => {
                if (checked === _get_is_radio_toggle(node)) return;
                const graph = node.graph;
                graph?.beforeChange?.(node);
                try {
                    node.setProperty(RADIO_PROPERTY, checked);
                } finally {
                    graph?.afterChange?.(node);
                }
            }, { serialize: false });
            radioWidget.serialize = false;
            const locale = app.ui.settings.getSettingValue("Comfy.Locale");
            radioWidget.label = String(locale).toLowerCase().startsWith("ru") ? "Один вариант" : "Single selection";

            this.onPropertyChanged = function (propName) {
                origOnPropChanged?.apply(this, arguments);
                if ([LIST_PROPERTY, RADIO_PROPERTY, "trim_values"].includes(propName)) {
                    _updateWidgets(node, node.properties[LIST_PROPERTY], hidden_widget, radioWidget);
                } else if (["last_word", "delimiter"].includes(propName)) {
                    if (propName === "last_word") hidden_w_last_word.value = _get_last_word_prop(node);
                    if (propName === "delimiter") hidden_w_delimiter.value = _get_delimiter_prop(node);
                }
            };
            
            requestAnimationFrame(async () => {
                _updateWidgets(node, node.properties[LIST_PROPERTY], hidden_widget, radioWidget);
                hidden_w_last_word.value = _get_last_word_prop(node);
                hidden_w_delimiter.value = _get_delimiter_prop(node);
                setLocaleSetting(node);
            });
            
            
            return me;
        }
        
        return nodeType;
    },
    
})
