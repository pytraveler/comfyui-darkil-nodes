import { TYPE_LOOKUP } from "./prompt_builder_grammar.js";
import { labeled, makeInput, makeTextarea, openFormDialog, setOptions } from "./form_dialog.js";

const TYPES = { string: "STRING", int: "INT", float: "FLOAT", combo: "COMBO", slider: "SLIDER", knob: "KNOB", bool: "BOOL" };
const NUMERIC = new Set(["int", "float", "slider", "knob"]);
const BOOLEAN_TRUE = /^(true|yes|on|1|\+|t|check)$/i;

export function editVariableDeclaration(current, labels, { linked, validate } = {}) {
    const name = makeInput("text", current.name);
    name.required = true;
    const kind = document.createElement("select");
    const originalType = current.type.toUpperCase();
    const initialKind = TYPE_LOOKUP[originalType]?.kind || "string";
    const initialPrecision = originalType.match(/[1-5]$/)?.[0] ?? (initialKind === "float" ? "1" : "0");
    for (const [value, label] of Object.entries(TYPES)) kind.add(new Option(label, value));
    kind.value = initialKind;
    const fields = document.createElement("div");
    fields.className = "darkil-form-fields";
    const socket = makeInput("checkbox", BOOLEAN_TRUE.test(current.useInput));
    const socketField = labeled(socket, labels.socket);
    socketField.className = "darkil-form-checkbox";
    const formFields = [labeled(name, labels.name), labeled(kind, labels.type), fields, socketField];
    if (linked) {
        const note = document.createElement("small");
        note.textContent = labels.linked;
        formFields.push(note);
    }

    let value;
    let fallback;
    let precision;
    function renderFields() {
        const sameKind = kind.value === initialKind;
        const valueText = sameKind ? current.value : "";
        const fallbackText = sameKind ? current.def : "";
        fields.replaceChildren();
        precision = null;
        if (kind.value === "combo") {
            value = makeTextarea(valueText.split(";").join("\n"), 4);
            fallback = document.createElement("select");
            const refreshOptions = selected => setOptions(fallback, choices(), selected);
            value.addEventListener("input", () => refreshOptions(fallback.value));
            refreshOptions(fallbackText);
            fields.append(labeled(value, labels.choices), labeled(fallback, labels.defaultChoice));
        } else if (NUMERIC.has(kind.value)) {
            value = makeInput("number", sameKind ? valueText : "0");
            fallback = makeInput("number", sameKind ? fallbackText : "1");
            value.step = fallback.step = kind.value === "int" ? "1" : "any";
            fields.append(labeled(value, labels.min), labeled(fallback, labels.max));
            if (kind.value !== "int") {
                precision = document.createElement("select");
                const digits = kind.value === "float" ? ["1", "2", "3", "4", "5"] : ["0", "1", "2", "3", "4", "5"];
                setOptions(precision, digits, sameKind ? initialPrecision : digits[0]);
                const updateStep = () => { value.step = fallback.step = precision.value === "0" ? "1" : "any"; };
                precision.addEventListener("change", updateStep);
                updateStep();
                fields.appendChild(labeled(precision, labels.precision));
            }
        } else {
            const field = kind.value === "bool" ? text => makeInput("checkbox", BOOLEAN_TRUE.test(text)) : text => makeTextarea(text, 2);
            value = field(valueText);
            fallback = field(fallbackText);
            fields.append(labeled(value, labels.value), labeled(fallback, labels.fallback));
        }
    }

    function choices() {
        return value.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    }

    function readDeclaration() {
        const selected = kind.value;
        const unchangedType = selected === initialKind && (!precision || precision.value === initialPrecision);
        const type = unchangedType ? current.type : TYPES[selected] + (precision && precision.value !== "0" ? precision.value : "");
        const result = { name: name.value.trim(), type, value: value.value.trim(), def: fallback.value.trim(), useInput: socket.checked };
        if (selected === "bool") {
            result.value = String(value.checked);
            result.def = String(fallback.checked);
        }
        if (selected === "combo") {
            const options = choices();
            if (!options.length || options.some(option => /[:;{}]/.test(option))) return { error: labels.badChoices };
            result.value = options.join(";");
        }
        if (NUMERIC.has(selected) && result.value !== "" && result.def !== "" && Number(result.value) > Number(result.def)) {
            return { error: labels.badRange };
        }
        if (/[:{}]/.test(result.value) || /[{}]/.test(result.def)) return { error: labels.badText };
        return { result, error: validate?.(result) };
    }

    kind.addEventListener("change", renderFields);
    renderFields();
    const result = openFormDialog({ labels, fields: formFields, read: readDeclaration, focus: name, className: "spb-variable-dialog" });
    name.select();
    return result;
}
