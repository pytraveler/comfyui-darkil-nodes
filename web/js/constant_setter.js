import { app } from "../../scripts/app.js";
import { setLocaleSetting } from "./utils.js";
import { constantSettingsLabels, editConstantSettings } from "./constant_setter_dialog.js";

const NODE_ID = "darkilConstantSetter";
const PROPERTIES_KEY = "nodeProperties";
const VAR_INPUT_NAME = "var_to_convert";
const DEFAULT_PROPERTIES = {
    const_type: "STRING",
    minimum: 0,
    maximum: 100,
    values: "",
    input_enable: false,
    default_value: "",
};

// Helper functions for nodeProperties cache
function getNodePropertiesWidget(node) {
    return node.widgets?.find(w => w.name === PROPERTIES_KEY);
}

function parseNodeProperties(value) {
    try {
        const parsed = JSON.parse(value ?? "{}");
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch (e) {
        console.warn("Bad nodeProperties JSON:", e);
    }
    return {};
}

function getNodePropertiesCache(widget) {
    return parseNodeProperties(widget?.value);
}

function setNodePropertiesCache(widget, obj) {
    widget.value = JSON.stringify(obj);
}

function writeNodePropertyValue(node, name, value) {
    const widget = getNodePropertiesWidget(node);
    if (!widget || !name) return;
    const cache = getNodePropertiesCache(widget);
    node.properties[name] = value;
    cache[name] = value;
    setNodePropertiesCache(widget, cache);
}

// Get precision from type suffix (e.g., FLOAT3 -> 3, SLIDER2 -> 2)
function getNumberPrecision(defType) {
    const lastChar = defType?.slice(-1);
    if (lastChar && !isNaN(lastChar)) {
        return parseInt(lastChar);
    }
    return null;
}

// Map widget type string to internal widget type
function mapWidgetType(t) {
    t = t.toUpperCase();
    if (["COMBO", "CMB"].includes(t)) return "combo";
    if (["INT", "INTEGER"].includes(t)) return "number"; // precision: 0
    
    // FLOAT/REAL with optional precision (FLOAT1-FLOAT5, REAL1-REAL5)
    if (t.startsWith("FLOAT") || t.startsWith("REAL")) {
        return "number";
    }
    
    // SLIDER with optional precision (SLIDER1-SLIDER5)
    if (t.startsWith("SLIDER")) return "slider";
    
    // KNOB with optional precision (KNOB1-KNOB2)
    if (t.startsWith("KNOB")) return "knob";
    
    if (["BOOL", "BOOLEAN"].includes(t)) return "toggle";
    return "text"; // STRING и др.
}

// Map widget type string to output type
function mapOutputType(t) {
    t = t.toUpperCase();
    if (["COMBO", "CMB"].includes(t)) return "combo,string";
    if (["INT", "INTEGER"].includes(t)) return "int";
    
    // FLOAT/REAL types - output as float
    if (t.startsWith("FLOAT") || t.startsWith("REAL")) return "float";
    
    // SLIDER/KNOB types - output as float
    if (t.startsWith("SLIDER") || t.startsWith("KNOB")) return "float";
    
    if (["BOOL", "BOOLEAN"].includes(t)) return "bool";

    return "*"; // STRING и др.
}

// Widget factories based on simple_prompt_builder.js pattern
const widgetFactories = {
    combo(node, name, defVal, callback, options = {}) {
        const opts = { values: options.values || [] };
        const w = node.addWidget("combo", name, defVal, callback, opts);
        w._css_dynamic = true;
        return w;
    },
    number(node, name, defVal, callback, options = {}) {
        const precision = options.precision ?? 2;
        // Calculate step based on precision
        let step = options.step;
        if (step === undefined) {
            step = precision > 0 ? Math.pow(10, -precision) : 1;
        }
        const opts = {
            precision: precision,
            min: options.min ?? -999999,
            max: options.max ?? 999999,
            step: step,
            step2: step
        };
        const w = node.addWidget("number", name, Number(defVal) || 0, callback, opts);
        w._css_dynamic = true;
        return w;
    },
    slider(node, name, defVal, callback, options = {}) {
        const precision = options.precision ?? 0;
        // Calculate step based on precision
        let step = options.step;
        if (step === undefined) {
            step = precision > 0 ? Math.pow(10, -precision) : 1;
        }
        const opts = {
            min: options.min ?? 0,
            max: options.max ?? 100,
            step: step,
            step2: step
        };
        const w = node.addWidget("slider", name, Number(defVal) || 0, callback, opts);
        w._css_dynamic = true;
        return w;
    },
    knob(node, name, defVal, callback, options = {}) {
        const precision = options.precision ?? 0;
        // Calculate step based on precision
        let step = options.step;
        if (step === undefined) {
            step = precision > 0 ? Math.pow(10, -precision) : 1;
        }
        const opts = {
            min: options.min ?? 0,
            max: options.max ?? 100,
            step: step,
            step2: step
        };
        const w = node.addWidget("knob", name, Number(defVal) || 0, callback, opts);
        w._css_dynamic = true;
        return w;
    },
    toggle(node, name, defVal, callback) {
        const def = Boolean(defVal);
        const w = node.addWidget("toggle", name, def, callback, {});
        w._css_dynamic = true;
        return w;
    },
    text(node, name, defVal, callback) {
        const w = node.addWidget("text", name, String(defVal) || "", callback, {});
        w._css_dynamic = true;
        return w;
    }
};

// Get widget type and create appropriate widget
function createDynamicWidget(node, propName, constType, defaultValue) {
    const widgetType = mapWidgetType(constType);
    const factory = widgetFactories[widgetType];
    const constUpper = constType.toUpperCase();
    
    // Get precision from type suffix (e.g., FLOAT3 -> 3)
    const precision = getNumberPrecision(constType);
    
    if (factory) {
        let options = {};
        
        // Add type-specific options
        if (widgetType === "combo") {
            const valuesStr = node.properties?.values || "";
            options.values = valuesStr.split(';').map(v => v.trim()).filter(Boolean);
        } else if (widgetType === "number") {
            if (["INT", "INTEGER"].includes(constUpper)) {
                options.precision = 0;
                options.step = 1;
            } else {
                // FLOAT/REAL with optional precision
                options.precision = precision ?? 2;
                options.step = precision !== null ? Math.pow(10, -precision) : 0.01;
            }
            if (node.properties?.minimum || node.properties?.minimum === 0) options.min = node.properties?.minimum;
            if (node.properties?.maximum || node.properties?.maximum === 0) options.max = node.properties?.maximum;
        } else if (widgetType === "slider" || widgetType === "knob") {
            options.min = node.properties?.minimum ?? 0;
            options.max = node.properties?.maximum ?? 100;
            options.precision = precision ?? 0;
        }
        
        return factory(node, propName, defaultValue, (value) => {
            writeNodePropertyValue(node, "default_value", value);
        }, options);
    }
    
    // Fallback to text widget
    return widgetFactories.text(node, propName, defaultValue, (value) => {
        writeNodePropertyValue(node, "default_value", value);
    });
}

function restoreSettings(node, serialized) {
    const widget = getNodePropertiesWidget(node);
    if (!widget) return;
    const cache = parseNodeProperties(serialized?.widgets_values_named?.[PROPERTIES_KEY] ?? serialized?.widgets_values?.[0]);
    for (const [key, fallback] of Object.entries(DEFAULT_PROPERTIES)) {
        node.properties[key] = cache[key] ?? node.properties[key] ?? fallback;
        cache[key] = node.properties[key];
    }
    setNodePropertiesCache(widget, cache);
    setupWidgets(node);
    updateInputSlot(node);
    setLocaleSetting(node);
}

// Setup all widgets based on current properties
function setupWidgets(node) {
    const valueIndex = node.widgets.findIndex(widget => widget._css_dynamic);
    // Remove existing dynamic widgets
    for (let i = node.widgets.length - 1; i >= 0; i--) {
        const w = node.widgets[i];
        if (w._css_dynamic) {
            node.removeWidget(w);
        }
    }
    
    const constType = node.properties.const_type || "STRING";
    const defaultValue = node.properties.default_value ?? "";
    
    // Create the main value widget
    const valueWidget = createDynamicWidget(node, "default_value", constType, defaultValue);
    if (valueIndex >= 0 && node.widgets[valueIndex] !== valueWidget) {
        node.widgets.pop();
        node.widgets.splice(valueIndex, 0, valueWidget);
    }
    if (node && node.outputs?.[0]) node.outputs[0].type = mapOutputType(constType);
    
    node.setDirtyCanvas(true, true);
}

// Update input slot based on input_enable property
function updateInputSlot(node) {
    const inputEnable = node.properties.input_enable ?? false;
    const hasInput = node.inputs && node.inputs.some(i => i.name === VAR_INPUT_NAME);
    
    if (inputEnable && !hasInput) {
        node.addInput(VAR_INPUT_NAME, "*");
    } else if (!inputEnable && hasInput) {
        const idx = node.findInputSlot(VAR_INPUT_NAME);
        if (idx !== -1) {
            node.removeInput(idx);
        }
    }
}

function addSettingsButton(node) {
    const labels = constantSettingsLabels(app.ui.settings.getSettingValue("Comfy.Locale"));
    const button = node.addWidget("button", labels.button, null, async () => {
        const graph = node.graph;
        const widget = getNodePropertiesWidget(node);
        const current = { ...node.properties, ...getNodePropertiesCache(widget) };
        const linked = node.inputs?.some(slot => slot.name === VAR_INPUT_NAME && slot.link != null);
        const result = await editConstantSettings(current, labels, linked);
        if (!result || !graph || node.graph !== graph) return;

        graph.beforeChange?.(node);
        try {
            Object.assign(node.properties, result);
            setNodePropertiesCache(widget, { ...getNodePropertiesCache(widget), ...result });
            setupWidgets(node);
            updateInputSlot(node);
        } finally {
            graph.afterChange?.(node);
        }
    }, { serialize: false });
    button.serialize = false;
}

app.registerExtension({
    name: "darkilConstantSetter",

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== NODE_ID) return;

        const origOnNodeCreated = nodeType.prototype.onNodeCreated;
        const origConfigure = nodeType.prototype.configure;
        const origOnConfigure = nodeType.prototype.onConfigure;
        const origOnPropChanged = nodeType.prototype.onPropertyChanged;
        const restoring = new WeakSet();

        nodeType.prototype.onNodeCreated = function () {
            const result = origOnNodeCreated?.apply(this, arguments);

            this.serialize_widgets = true;

            // Hidden widget for caching node properties
            const hidden_widget = this.addWidget("string", PROPERTIES_KEY, "{}", () => {});
            hidden_widget.hidden = true;
            hidden_widget.computeSize = () => [0, -4];

            this.properties ??= {};
            restoreSettings(this);
            addSettingsButton(this);
            return result;
        };

        nodeType.prototype.onConfigure = function (serialized) {
            const result = origOnConfigure?.apply(this, arguments);
            restoreSettings(this, serialized);
            return result;
        };

        nodeType.prototype.configure = function () {
            restoring.add(this);
            try {
                const configure = origConfigure ?? LiteGraph.LGraphNode.prototype.configure;
                return configure.apply(this, arguments);
            } finally {
                restoring.delete(this);
            }
        };

        nodeType.prototype.onPropertyChanged = function (propName) {
            const result = origOnPropChanged?.apply(this, arguments);
            if (restoring.has(this) || !Object.hasOwn(DEFAULT_PROPERTIES, propName) || !getNodePropertiesWidget(this)) return result;
            writeNodePropertyValue(this, propName, this.properties[propName]);

            const widget = this.widgets.find(w => w.name === "default_value");
            if (propName === "const_type" || propName === "default_value") {
                setupWidgets(this);
            } else if (propName === "input_enable") {
                updateInputSlot(this);
            } else if (propName === "values" && widget?.type === "combo") {
                const valuesStr = this.properties.values || "";
                widget.options.values = valuesStr.split(';').map(v => v.trim()).filter(Boolean);
                if (!widget.options.values.includes(widget.value)) {
                    widget.value = widget.options.values.at(-1) || "";
                    writeNodePropertyValue(this, "default_value", widget.value);
                }
                this.setDirtyCanvas(true, true);
            } else if ((propName === "minimum" || propName === "maximum") && ["number", "slider", "knob"].includes(widget?.type)) {
                widget.options.min = this.properties.minimum ?? 0;
                widget.options.max = this.properties.maximum ?? 100;
                this.setDirtyCanvas(true, true);
            }
            return result;
        };

        return nodeType;
    },

    getNodeMenuItems(node) {
        if (node.comfyClass !== NODE_ID) return [];

        // Helper to toggle input_enable property
        const toggleInputEnable = () => {
            const widget = getNodePropertiesWidget(node);
            if (!widget) return;
            
            const cache = getNodePropertiesCache(widget);
            cache.input_enable = !cache.input_enable;
            setNodePropertiesCache(widget, cache);
            
            node.properties.input_enable = cache.input_enable;
            updateInputSlot(node);
            
            app.graph.setDirtyCanvas(true);
            app.canvas.setModified(true);
        };

        // Helper to change type
        const changeType = (newType) => {
            const widget = getNodePropertiesWidget(node);
            if (!widget) return;
            
            const cache = getNodePropertiesCache(widget);
            cache.const_type = newType;
            setNodePropertiesCache(widget, cache);
            
            node.properties.const_type = newType;
            setupWidgets(node);
            
            app.graph.setDirtyCanvas(true);
            app.canvas.setModified(true);
        };

        return [
            {
                content: "Switch the input for conversion",
                callback: toggleInputEnable
            },
            {
                content: "Change the conversion type >",
                submenu: {
                    options: [
                        { content: "STRING", callback: () => changeType("STRING") },
                        { content: "INT", callback: () => changeType("INT") },
                        { content: "FLOAT", callback: () => changeType("FLOAT") },
                        { content: "SLIDER", callback: () => changeType("SLIDER") },
                        { content: "KNOB", callback: () => changeType("KNOB") }
                    ]
                }
            }
        ];
    }
});
