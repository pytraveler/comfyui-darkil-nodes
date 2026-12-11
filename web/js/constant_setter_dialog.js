import { labeled, makeInput, makeTextarea, openFormDialog, setOptions } from "./form_dialog.js";
import { getStrings } from "./prompt_builder_i18n.js";

const TYPES = ["STRING", "INT", "FLOAT", "SLIDER", "KNOB", "COMBO", "BOOLEAN"];
const DECIMAL_TYPES = new Set(["FLOAT", "SLIDER", "KNOB"]);
const DIGITS = ["", ...Array.from({ length: 10 }, (_, i) => String(i))];

export function constantSettingsLabels(locale) {
    const shared = getStrings(locale).ui.variable;
    const ru = String(locale).toLowerCase().startsWith("ru");
    return {
        ...shared,
        ...(ru ? {
            button: "Настроить константу…", title: "Настройки константы", value: "Значение по умолчанию",
            socket: "Включить вход для преобразования", unrounded: "Без округления", whole: "Целое число",
            badDefault: "Укажите значение в пределах диапазона с подходящей точностью.",
            badChoices: "Добавьте хотя бы один вариант. Размещайте варианты без точки с запятой на отдельных строках.",
        } : {
            button: "Configure constant…", title: "Constant settings", value: "Default value",
            socket: "Enable conversion input", unrounded: "No rounding", whole: "Whole number",
            badDefault: "Enter a default within the range using the selected number format.",
            badChoices: "Enter at least one option. Put each option on its own line without semicolons.",
        }),
    };
}

export function editConstantSettings(current, labels, linked) {
    const originalType = String(current.const_type || "STRING");
    const upper = originalType.toUpperCase();
    const originalKind = (upper.match(/^(FLOAT|REAL|SLIDER|KNOB)/)?.[0] ?? upper)
        .replace("REAL", "FLOAT").replace(/^INTEGER$/, "INT");
    const originalDigits = upper.match(/\d$/)?.[0] ?? "";
    const type = document.createElement("select");
    setOptions(type, TYPES.includes(originalKind) ? TYPES : [...TYPES, originalKind], originalKind);
    const precision = document.createElement("select");
    const digitsField = labeled(precision, labels.precision);

    const min = makeInput("number", current.minimum);
    const max = makeInput("number", current.maximum);
    const number = makeInput("number", Number.isFinite(Number(current.default_value)) ? Number(current.default_value) : 0);
    min.step = max.step = number.step = "any";
    const numberFields = [labeled(min, labels.min), labeled(max, labels.max), labeled(number, labels.value)];
    const choices = makeTextarea(String(current.values ?? "").split(";").join("\n"), 4);
    const combo = document.createElement("select");
    const comboFields = [labeled(choices, labels.choices), labeled(combo, labels.defaultChoice)];
    const flag = makeInput("checkbox", /^(true|yes|on|1)$/i.test(String(current.default_value).trim()));
    const flagField = labeled(flag, labels.value);
    const text = makeTextarea(current.default_value, 2);
    const textField = labeled(text, labels.value);
    const input = makeInput("checkbox", current.input_enable);
    const inputField = labeled(input, labels.socket);
    inputField.className = "darkil-form-checkbox";
    const note = document.createElement("small");
    note.textContent = labels.linked;

    function options() {
        return choices.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    }

    function refreshFields() {
        const kind = type.value;
        const decimal = DECIMAL_TYPES.has(kind);
        const numeric = decimal || kind === "INT";
        if (decimal) {
            setOptions(precision, DIGITS, kind === originalKind ? originalDigits : "");
            precision.options[0].textContent = kind === "FLOAT" ? labels.unrounded : labels.whole;
        }
        digitsField.hidden = !decimal;
        for (const field of numberFields) field.hidden = !numeric;
        for (const field of comboFields) field.hidden = kind !== "COMBO";
        flagField.hidden = kind !== "BOOLEAN";
        textField.hidden = numeric || kind === "COMBO" || kind === "BOOLEAN";
        note.hidden = !linked || input.checked;
    }

    function read() {
        const kind = type.value;
        const decimal = DECIMAL_TYPES.has(kind);
        const suffix = decimal ? precision.value : "";
        const unchanged = kind === originalKind && (!decimal || suffix === originalDigits);
        const result = {
            const_type: unchanged ? originalType : kind + suffix,
            minimum: current.minimum,
            maximum: current.maximum,
            values: current.values,
            input_enable: input.checked,
            default_value: text.value,
        };
        if (kind === "BOOLEAN") result.default_value = flag.checked;
        if (kind === "COMBO") {
            const values = options();
            if (!values.length || values.some(value => value.includes(";"))) return { error: labels.badChoices };
            result.values = values.join(";");
            result.default_value = combo.value;
        }
        if (decimal || kind === "INT") {
            const minimum = min.valueAsNumber;
            const maximum = max.valueAsNumber;
            const value = number.valueAsNumber;
            if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum > maximum) return { error: labels.badRange };
            const integer = kind === "INT" || (kind !== "FLOAT" && !Number(suffix));
            if (!Number.isFinite(value) || value < minimum || value > maximum || (integer && !Number.isInteger(value))) {
                return { error: labels.badDefault };
            }
            Object.assign(result, { minimum, maximum, default_value: value });
        }
        return { result };
    }

    type.addEventListener("change", refreshFields);
    input.addEventListener("change", () => { note.hidden = !linked || input.checked; });
    choices.addEventListener("input", () => setOptions(combo, options(), combo.value));
    setOptions(combo, options(), current.default_value);
    refreshFields();
    const fields = [labeled(type, labels.type), ...numberFields.slice(0, 2), digitsField, numberFields[2],
        ...comboFields, flagField, textField, inputField, note];
    return openFormDialog({ labels, fields, read, focus: type });
}
