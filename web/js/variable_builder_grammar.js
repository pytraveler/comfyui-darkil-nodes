// Both variable builders expand these expressions after stripping comments.
const TOKEN = /\/\*[\s\S]*?\*\/|(?<!\S)\/\/[^\r\n]*|^#[^\r\n]*|\{\{([^{}]*)\}\}/gm;
const TYPES = {
    variable: "placeholder", fallback: "placeholder", condition: "directiveOpen",
    literal: "blockOpen", input: "toggleOpen", date: "toggleOpen", time: "toggleOpen",
};

function quoted(value) {
    return value.length >= 2 && value.startsWith('"') && value.endsWith('"');
}

function branch(value) {
    const text = value.trim();
    return quoted(text) ? { value: text.slice(1, -1), variable: false } : { value, variable: !!value };
}

function readExpression(raw) {
    const expr = raw.trim();
    const lower = expr.toLowerCase();
    if (["", "default", "_"].includes(lower) || expr === "def") return { kind: "input" };
    if (lower === "date" || lower === "time") return { kind: lower };
    if (/^if(?:not)?:/i.test(expr)) {
        const [operator, condition, onTrue, onFalse = ""] = expr.split(":");
        return {
            kind: "condition", condition, negate: operator.toUpperCase() === "IFNOT",
            onTrue: branch(onTrue ?? ""), onFalse: branch(onFalse), invalid: onTrue === undefined,
        };
    }
    const separator = expr.indexOf("??");
    if (separator >= 0) {
        const fallback = expr.slice(separator + 2).trim();
        return { kind: "fallback", name: expr.slice(0, separator).trim(), fallback: quoted(fallback) ? fallback.slice(1, -1) : fallback };
    }
    if (quoted(expr)) return { kind: "literal", value: expr.slice(1, -1) };
    return { kind: "variable", name: expr };
}

export function tokenizeTemplate(text) {
    return Array.from(text.matchAll(TOKEN), match => {
        const start = match.index;
        const end = start + match[0].length;
        if (match[1] === undefined) return { type: "comment", start, end };
        const meta = readExpression(match[1]);
        return { type: TYPES[meta.kind], start, end, meta };
    });
}

export function validateTemplate(text, tokens, conditionFields, unclosedPlaceholder) {
    const problems = tokens
        .filter(token => token.meta?.invalid)
        .map(({ start, end }) => ({ start, end, severity: "error", message: conditionFields }));
    for (const match of text.matchAll(/\{\{/g)) {
        const start = match.index;
        if (tokens.some(token => token.start <= start && start < token.end)) continue;
        problems.push({ start, end: start + 2, severity: "error", message: unclosedPlaceholder });
        break;
    }
    return problems;
}

export function canReference(name) {
    return !!name && !/[{}\r\n]|\?\?|^if(?:not)?:/i.test(name) && !quoted(name);
}
