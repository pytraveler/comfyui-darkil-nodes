import { app } from "../../scripts/app.js";
import { makeTextarea, openFormDialog } from "./form_dialog.js";
import { getStrings } from "./prompt_builder_i18n.js";

export function addListEditorButton(node, property, { aliases = false, beforeApply } = {}) {
    const locale = app.ui.settings.getSettingValue("Comfy.Locale");
    const shared = getStrings(locale).ui.variable;
    const labels = String(locale).toLowerCase().startsWith("ru") ? {
        title: "Редактирование списка",
        button: "Редактировать список…",
        separators: "Разделяйте варианты символами «;» или «|».",
        alias: "Чтобы задать подпись и значение отдельно, используйте подпись::значение.",
    } : {
        title: "Edit list",
        button: "Edit list…",
        separators: "Separate options with \";\" or \"|\".",
        alias: "Use label::value to set a separate label and output value.",
    };

    const button = node.addWidget("button", labels.button, null, async () => {
        const graph = node.graph;
        const current = String(node.properties[property] ?? "");
        const items = current.split(/[;|]+/).filter(Boolean);
        const multiline = items.some(item => /[\r\n]/.test(item));
        const textarea = makeTextarea(multiline ? current : items.join("\n"), 7);
        const initial = textarea.value;
        const hint = document.createElement("small");
        const instruction = multiline ? labels.separators : shared.choices + ".";
        hint.textContent = aliases ? instruction + " " + labels.alias : instruction;
        textarea.setAttribute("aria-label", instruction);

        const value = await openFormDialog({
            labels: { ...shared, ...labels },
            fields: [hint, textarea],
            focus: textarea,
            read() {
                if (textarea.value === initial) return { result: current };
                const text = multiline ? textarea.value : textarea.value.split("\n").filter(Boolean).join(";");
                return { result: text };
            },
        });
        if (value === null || value === current || !graph || node.graph !== graph) return;

        graph.beforeChange?.(node);
        try {
            beforeApply?.(value);
            node.setProperty(property, value);
        } finally {
            graph.afterChange?.(node);
        }
    }, { serialize: false });
    button.serialize = false;
}
