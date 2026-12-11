function ensureStyles() {
    const id = "darkil-form-dialog-style";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = `
.darkil-form-dialog{
    position:fixed; inset:50% auto auto 50%; transform:translate(-50%, -50%); margin:0;
    box-sizing:border-box; width:min(390px, calc(100vw - 32px)); max-height:calc(100vh - 40px); overflow:auto;
    padding:16px; border:1px solid var(--border-color,#505050); border-radius:8px;
    background:var(--comfy-menu-bg,#262626); color:var(--fg-color,#ddd); font:13px/1.35 sans-serif;
}
.darkil-form-dialog::backdrop{ background:rgba(0,0,0,.5); }
.darkil-form-dialog form, .darkil-form-fields{ display:grid; gap:8px; }
.darkil-form-dialog h3, .darkil-form-dialog p{ margin:0; }
.darkil-form-dialog label{ display:grid; grid-template-columns:minmax(105px, 42%) 1fr; gap:8px; align-items:center; }
.darkil-form-dialog input, .darkil-form-dialog select, .darkil-form-dialog textarea, .darkil-form-dialog button{
    min-width:0; border:1px solid var(--border-color,#505050); border-radius:4px; padding:5px 7px;
    background:var(--comfy-input-bg,#202020); color:var(--input-text,#ddd); font:inherit;
}
.darkil-form-dialog input[type=checkbox]{ justify-self:start; }
.darkil-form-dialog textarea{ resize:vertical; }
.darkil-form-dialog .darkil-form-checkbox{ display:flex; flex-direction:row-reverse; justify-content:flex-end; }
.darkil-form-actions{ display:flex; gap:6px; justify-content:flex-end; }
.darkil-form-actions button[type=submit]{ background:#345f91; color:#fff; }
.darkil-form-dialog [role=alert]{ color:#e99a7c; }
.darkil-form-dialog [hidden]{ display:none; }
`;
    document.head.appendChild(style);
}

export function labeled(control, label) {
    const el = document.createElement("label");
    el.textContent = label;
    control.setAttribute("aria-label", label);
    el.appendChild(control);
    return el;
}

export function makeInput(type, value) {
    const el = document.createElement("input");
    el.type = type;
    if (type === "checkbox") el.checked = Boolean(value);
    else el.value = value ?? "";
    return el;
}

export function makeTextarea(value, rows) {
    const el = document.createElement("textarea");
    el.rows = rows;
    el.value = value ?? "";
    return el;
}

export function setOptions(select, values, selected) {
    select.replaceChildren(...values.map(value => new Option(value, value)));
    if (values.includes(selected)) select.value = selected;
}

export function openFormDialog({ labels, fields, read, focus, className = "" }) {
    ensureStyles();
    const dialog = document.createElement("dialog");
    dialog.className = `darkil-form-dialog ${className}`.trim();
    dialog.setAttribute("aria-label", labels.title);
    const form = document.createElement("form");
    const heading = document.createElement("h3");
    heading.textContent = labels.title;
    const error = document.createElement("p");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const actions = document.createElement("div");
    actions.className = "darkil-form-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = labels.cancel;
    const apply = document.createElement("button");
    apply.type = "submit";
    apply.textContent = labels.apply;
    actions.append(cancel, apply);
    form.append(heading, ...fields, error, actions);
    dialog.appendChild(form);
    dialog.addEventListener("keydown", event => event.stopPropagation());
    form.addEventListener("input", () => { error.hidden = true; });

    return new Promise(resolve => {
        function finish(value) {
            dialog.removeEventListener("close", close);
            if (dialog.open) dialog.close();
            dialog.remove();
            resolve(value);
        }
        cancel.addEventListener("click", () => finish(null));
        const close = () => finish(null);
        dialog.addEventListener("close", close);
        form.addEventListener("submit", event => {
            event.preventDefault();
            const checked = read();
            if (checked.error) {
                error.textContent = checked.error;
                error.hidden = false;
                return;
            }
            finish(checked.result);
        });
        document.body.appendChild(dialog);
        dialog.showModal();
        focus?.focus();
    });
}
