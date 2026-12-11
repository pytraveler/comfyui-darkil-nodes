import { app } from "../../scripts/app.js";
import { setLocaleSetting } from "./utils.js";
import { addListEditorButton } from "./list_editor_dialog.js";

const NODE_ID = "darkilCustomCombo";
const LIST_PROPERTY = "text_for_combo";


app.registerExtension({
    name: "darkil_nodes_logic." + NODE_ID,

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== NODE_ID) return;

        const origOnNodeCreated = nodeType.prototype.onNodeCreated;
        const origOnPropChanged = nodeType.prototype.onPropertyChanged;
        
        nodeType.prototype.onNodeCreated = async function () {
            const result = await origOnNodeCreated?.apply(this, arguments);

            const node = this;
            
            this.serialize_widgets = true; 

            const selectorWidget = node.widgets.find(w => w.name === "list_selector");
            if (!selectorWidget) return;
            
            this.properties = this.properties || {};
            this.properties[LIST_PROPERTY] ??= "nope";

            function updateSelectorWidget() {
                const raw = node.properties[LIST_PROPERTY] ?? "";
                const values = raw.split(/[;|]/).map(value => value.trim()).filter(Boolean);
                selectorWidget.options.values = values;
                if (!values.includes(selectorWidget.value)) {
                    selectorWidget.value = values.at(-1) ?? "";
                }
                
                node.setDirtyCanvas(true, true);
            }
                        
            this.onPropertyChanged = function (propName) {
                origOnPropChanged?.apply(this, arguments);
                if (propName === LIST_PROPERTY) {
                    updateSelectorWidget();
                }
            };

            addListEditorButton(node, LIST_PROPERTY);
            
            let comboValueInitialized = false;
            requestAnimationFrame(async () => {
                if (!comboValueInitialized) {
                    comboValueInitialized = true;
                    const _value = node.widgets_values ? node.widgets_values[0] : undefined;
                    if (_value && selectorWidget) selectorWidget.value = _value;
                }
                updateSelectorWidget();
                setLocaleSetting(node);
            });

            return result;
        };

        return nodeType;
    },
});
