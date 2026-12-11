import { app } from "../../scripts/app.js";
import { labeled, makeInput, makeTextarea, openFormDialog } from "./form_dialog.js";
import { attachSyntaxEditor } from "./prompt_builder_editor.js";
import { getStrings } from "./prompt_builder_i18n.js";
import { canReference, tokenizeTemplate, validateTemplate } from "./variable_builder_grammar.js";

const LABELS = {
    en: {
        hint: "Use Insert to add an expression. Double-click one to edit it.",
        insertTitle: "Insert a variable, condition or shortcut",
        varsTitle: "Insert a name from a connected builder or this template",
        noVars: "Use Insert → Variable to enter a name.",
        variable: "Variable",
        fallbackExpr: "Variable with fallback",
        condition: "Condition",
        literal: "Literal text",
        input: "Unnamed input value",
        date: "Current date",
        time: "Current time",
        comment: "Comment",
        edit: "Edit expression",
        name: "Variable name",
        fallback: "Text if empty",
        conditionHint: "Variable name, true/false, or an expression with && or ||",
        onTrue: "When matched",
        onFalse: "Otherwise",
        trueVar: "Read a variable when matched",
        falseVar: "Read a variable otherwise",
        negate: "Negate condition (IFNOT)",
        badName: "Enter a variable name without braces or ??.",
        badCondition: "Enter a condition. Braces and colons are reserved in conditions and branches.",
        badText: "Braces are reserved in expressions. The ?? operator is reserved in literal text.",
        conditionFields: "A condition needs a test and a result.",
        legendRows: { ph: "Variable or fallback", tag: "Date, time or unnamed input", dir: "Condition", block: "Literal text", comment: "Comment" },
    },
    ru: {
        hint: "Добавьте выражение через «Вставить». Двойной щелчок открывает редактирование.",
        insertTitle: "Вставить переменную, условие или подстановку",
        varsTitle: "Вставить имя из подключённого конструктора или текущего шаблона",
        noVars: "Введите имя через «Вставить → Переменная».",
        variable: "Переменная",
        fallbackExpr: "Переменная с запасным значением",
        condition: "Условие",
        literal: "Заданный текст",
        input: "Безымянное значение входа",
        date: "Текущая дата",
        time: "Текущее время",
        comment: "Комментарий",
        edit: "Редактировать выражение",
        name: "Имя переменной",
        fallback: "Текст, если пусто",
        conditionHint: "Имя переменной, true/false или выражение с && или ||",
        onTrue: "Если выполнено",
        onFalse: "Иначе",
        trueVar: "Взять переменную при выполнении",
        falseVar: "Взять переменную иначе",
        negate: "Инвертировать условие (IFNOT)",
        badName: "Введите имя переменной без фигурных скобок и ??.",
        badCondition: "Введите условие. Фигурные скобки и двоеточия зарезервированы в условиях и ветках.",
        badText: "Фигурные скобки зарезервированы в выражениях, а ?? — в заданном тексте.",
        conditionFields: "Для условия нужны проверка и результат.",
        legendRows: { ph: "Переменная или запасное значение", tag: "Дата, время или безымянный вход", dir: "Условие", block: "Заданный текст", comment: "Комментарий" },
    },
};
const WIDGET_NAMES = {
    darkilTextVariableBuilder: "var_value",
    darkilAdvancedVariableBuilder: "var_text",
};

function editExpression(expression, labels, title) {
    const fields = [];
    let focus;
    function add(control, label) {
        focus ??= control;
        const row = labeled(control, label);
        if (control.type === "checkbox") row.className = "darkil-form-checkbox";
        fields.push(row);
        return control;
    }

    let read;
    if (expression.kind === "condition") {
        const condition = add(makeInput("text", expression.condition), labels.condition);
        condition.placeholder = labels.conditionHint;
        const negate = add(makeInput("checkbox", expression.negate), labels.negate);
        const yes = add(makeTextarea(expression.onTrue?.value, 2), labels.onTrue);
        const yesVar = add(makeInput("checkbox", expression.onTrue?.variable), labels.trueVar);
        const no = add(makeTextarea(expression.onFalse?.value, 2), labels.onFalse);
        const noVar = add(makeInput("checkbox", expression.onFalse?.variable), labels.falseVar);
        read = () => {
            const test = condition.value.trim();
            if (!test || [test, yes.value, no.value].some(value => /[:{}]/.test(value))) return { error: labels.badCondition };
            const branch = (input, useVariable) => useVariable.checked ? input.value : '"' + input.value + '"';
            const operator = negate.checked ? "IFNOT" : "IF";
            return { result: "{{" + [operator, test, branch(yes, yesVar), branch(no, noVar)].join(":") + "}}" };
        };
    } else if (expression.kind === "literal") {
        const content = add(makeTextarea(expression.value, 3), labels.literal);
        read = () => /[{}]|\?\?/.test(content.value)
            ? { error: labels.badText }
            : { result: '{{"' + content.value + '"}}' };
    } else {
        const name = add(makeInput("text", expression.name), labels.name);
        const fallback = expression.kind === "fallback" ? add(makeTextarea(expression.fallback, 2), labels.fallback) : null;
        read = () => {
            const variable = name.value.trim();
            if (!canReference(variable)) return { error: labels.badName };
            if (fallback && /[{}]/.test(fallback.value)) return { error: labels.badText };
            return { result: "{{" + variable + (fallback ? '??"' + fallback.value + '"' : "") + "}}" };
        };
    }
    return openFormDialog({ labels: { ...labels, title }, fields, read, focus });
}

function connectedVariableNames(node) {
    const names = [];
    const graph = node.graph;
    for (const input of node.inputs ?? []) {
        if (input.link == null || (input.name !== "INPUT_VAR" && !input.name.startsWith("DYNAMIC_"))) continue;
        const link = graph?.getLink ? graph.getLink(input.link) : graph?.links?.[input.link];
        const source = link && graph.getNodeById(link.origin_id);
        if (link?.origin_slot !== 0 || !Object.hasOwn(WIDGET_NAMES, source?.comfyClass)) continue;
        if (source.inputs?.some(slot => slot.name === "var_name" && slot.link != null)) continue;
        const name = source.widgets?.find(widget => widget.name === "var_name")?.value?.trim();
        if (canReference(name)) names.push(name);
    }
    return names;
}

function attachVariableBuilderEditor(node, name) {
    const widget = node.widgets?.find(w => w.name === name);
    if (!widget) return;
    const locale = app.ui.settings.getSettingValue("Comfy.Locale");
    const L = getStrings(locale);
    const strings = { ...L.ui.variable, ...LABELS[String(locale).slice(0, 2).toLowerCase() === "ru" ? "ru" : "en"] };
    const previousMinHeight = widget.options.getMinHeight;
    widget.options.getMinHeight = () => Math.max(previousMinHeight?.() ?? 0, 108);
    if (!node.inputs?.some(slot => slot.name === name && slot.link != null)) {
        const height = Math.max(node.computeSize()[1] + 20, 258);
        if (node.size[1] < height) node.setSize([node.size[0], height]);
    }
    const editable = new Set(["variable", "fallback", "condition", "literal"]);
    function variables(tokens) {
        const names = connectedVariableNames(node);
        for (const token of tokens) {
            if (canReference(token.meta?.name)) names.push(token.meta.name);
        }
        return [...new Set(names)];
    }
    const editor = attachSyntaxEditor(node, widget, {
        locale,
        hint: strings.hint,
        isActiveNode: () => (app.canvas?.graph || app.graph)?.getNodeById(node.id) === node,
        variableTemplate: {
            tokenize: tokenizeTemplate,
            validate: (text, L, tokens) => validateTemplate(text, tokens, strings.conditionFields, L.v.unclosedPlaceholder()),
            describeToken(token) {
                if (!token.meta) return L.d.comment();
                const { kind, name, invalid } = token.meta;
                if (invalid) return strings.conditionFields;
                const label = kind === "fallback" ? strings.fallbackExpr : strings[kind];
                return (name ? label + " · " + name : label) + (editable.has(kind) ? " · " + strings.edit : "");
            },
            insertTitle: strings.insertTitle,
            varsTitle: strings.varsTitle,
            noVars: strings.noVars,
            legendRows: strings.legendRows,
            variables,
            completionContext(text, caret) {
                const match = /\{\{([^{}\r\n?]*)$/.exec(text.slice(0, caret));
                return match && { kind: "placeholder", prefix: match[1], start: caret - match[1].length };
            },
            suggestions(ctx, tokens) {
                return ctx ? [...new Set([...variables(tokens), "default", "DATE", "TIME"])]
                    .filter(name => name.toLowerCase().startsWith(ctx.prefix.toLowerCase()))
                    .map(value => ({ value, label: "{{" + value + "}}" })) : [];
            },
            commands: [
                [strings.variable + "…", selected => editExpression({ kind: "variable", name: selected.trim() }, strings, strings.variable)],
                [strings.fallbackExpr + "…", selected => editExpression({ kind: "fallback", name: selected.trim() }, strings, strings.fallbackExpr)],
                [strings.condition + "…", selected => editExpression({ kind: "condition", onTrue: { value: selected } }, strings, strings.condition)],
                [strings.literal + "…", selected => editExpression({ kind: "literal", value: selected }, strings, strings.literal)],
                [strings.input, () => "{{default}}"],
                [strings.date, () => "{{DATE}}"],
                [strings.time, () => "{{TIME}}"],
                [strings.comment, selected => "/* " + selected + " */"],
            ],
            edit: (_selected, token) => editable.has(token.meta?.kind) ? editExpression(token.meta, strings, strings.edit) : null,
        },
    });
    const callback = widget.callback;
    widget.callback = function () {
        const result = callback?.apply(this, arguments);
        requestAnimationFrame(editor.refresh);
        return result;
    };
    return () => {
        widget.callback = callback;
        widget.options.getMinHeight = previousMinHeight;
        editor.destroy();
    };
}

app.registerExtension({
    name: "darkil_nodes_text.variable_builder_editor",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (!Object.hasOwn(WIDGET_NAMES, nodeData.name)) return;
        const name = WIDGET_NAMES[nodeData.name];
        const editors = new WeakMap();
        const added = nodeType.prototype.onAdded;
        const removed = nodeType.prototype.onRemoved;
        nodeType.prototype.onAdded = function () {
            const result = added?.apply(this, arguments);
            requestAnimationFrame(() => {
                if (!this.graph || editors.has(this)) return;
                const dispose = attachVariableBuilderEditor(this, name);
                if (dispose) editors.set(this, dispose);
            });
            return result;
        };
        nodeType.prototype.onRemoved = function () {
            editors.get(this)?.();
            editors.delete(this);
            return removed?.apply(this, arguments);
        };
    },
});
