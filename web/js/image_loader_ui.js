export const NAV_HEIGHT = 26;
export const INFO_HEIGHT = 34;
export const SIDE_MARGIN = 12;
export const BTN_W = 26;

export function textColor() {
    return window.LiteGraph?.WIDGET_TEXT_COLOR || "#ddd";
}

export function secondaryColor() {
    return window.LiteGraph?.WIDGET_SECONDARY_TEXT_COLOR || "#999";
}

export function getWidget(node, name) {
    return node.widgets?.find(w => w.name === name);
}

export function asCanvasWidget(w) {
    if (!w.options) w.options = {};
    Object.defineProperty(w, "width", { configurable: true, get() {}, set() {} });
    return w;
}

const PREVIEW_WIDGET = "$$canvas-image-preview";

export function clearImagePreview(node) {
    node.imgs = null;
    node.imageIndex = null;
    node.images = null;

    const index = node.widgets?.findIndex(w => w.name === PREVIEW_WIDGET) ?? -1;
    if (index > -1) {
        try {
            node.widgets[index].onRemove?.();
        } catch (e) {
            console.warn("[darkilNodes] preview widget removal:", e);
        }
        node.widgets.splice(index, 1);
    }

    node.setDirtyCanvas(true, true);
}

export function randomId(length = 16) {
    try {
        if (crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, "").slice(0, length);
    } catch (e) {}
    return `b${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function drawButton(ctx, zone, y, height, label, enabled) {
    const [x0, x1] = zone;
    ctx.fillStyle = enabled ? "#3a3a3a" : "#262626";
    ctx.fillRect(x0, y + 3, x1 - x0, height - 6);
    ctx.fillStyle = enabled ? textColor() : "#5a5a5a";
    ctx.font = "12px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, (x0 + x1) / 2, y + height / 2);
}

export function buildBarWidget(node, name, buttons, status) {
    const w = {
        name,
        type: "custom",
        value: "",
        serialize: false,
        _y: 0,
        _zones: [],
        computeSize() { return [node.size[0], NAV_HEIGHT]; },
        draw(ctx, n, width, wy) {
            this._y = wy;
            this._zones = [];

            let left = SIDE_MARGIN;
            let right = width - SIDE_MARGIN;

            ctx.save();
            ctx.fillStyle = "#232323";
            ctx.fillRect(SIDE_MARGIN, wy + 2, width - 2 * SIDE_MARGIN, NAV_HEIGHT - 4);

            for (const button of buttons) {
                const bw = button.width || BTN_W;
                let zone;
                if (button.side === "right") {
                    zone = [right - bw, right];
                    right -= bw + 2;
                } else {
                    zone = [left, left + bw];
                    left += bw + 2;
                }
                const enabled = button.enabled ? !!button.enabled() : true;
                drawButton(ctx, zone, wy, NAV_HEIGHT, button.label, enabled);
                this._zones.push({ zone, button, enabled });
            }

            const info = (status ? status() : null) || {};
            ctx.fillStyle = info.warn ? "#d06a6a" : secondaryColor();
            ctx.font = "11px Arial";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(info.text || "", (left + right) / 2, wy + NAV_HEIGHT / 2);
            ctx.textBaseline = "alphabetic";
            ctx.restore();
        },
        mouse(event, pos) {
            if (!(event.type || "").endsWith("down")) return false;
            if (pos[1] < this._y || pos[1] > this._y + NAV_HEIGHT) return false;

            for (const { zone, button, enabled } of this._zones) {
                if (pos[0] >= zone[0] && pos[0] <= zone[1]) {
                    if (enabled) button.onClick();
                    node.setDirtyCanvas(true, true);
                    return true;
                }
            }
            return false;
        },
    };
    node.widgets.push(asCanvasWidget(w));
    return w;
}

export function buildInfoWidget(node, name, lines) {
    const w = {
        name,
        type: "custom",
        value: "",
        serialize: false,
        computeSize() { return [node.size[0], INFO_HEIGHT]; },
        draw(ctx, n, width, wy) {
            const { main = "", sub = "", muted = false } = lines() || {};

            ctx.save();
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";

            if (sub) {
                ctx.fillStyle = muted ? secondaryColor() : textColor();
                ctx.font = "12px Arial";
                ctx.fillText(main, SIDE_MARGIN, wy + 11);
                ctx.fillStyle = secondaryColor();
                ctx.font = "10px Arial";
                ctx.fillText(sub, SIDE_MARGIN, wy + 25);
            } else {
                ctx.fillStyle = muted ? secondaryColor() : textColor();
                ctx.font = muted ? "11px Arial" : "12px Arial";
                ctx.fillText(main, SIDE_MARGIN, wy + INFO_HEIGHT / 2);
            }

            ctx.textBaseline = "alphabetic";
            ctx.restore();
        },
    };
    node.widgets.push(asCanvasWidget(w));
    return w;
}

export function pickImageFiles(onFiles) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/bmp,image/gif,image/tiff";
    input.multiple = true;
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", async () => {
        try {
            await onFiles(input.files);
        } finally {
            input.remove();
        }
    });
    input.click();
}

function styled(tag, css, text) {
    const el = document.createElement(tag);
    el.style.cssText = css;
    if (text !== undefined) el.textContent = text;
    return el;
}

export function askPassword({ title, message = "", confirm = false, error = "" } = {}) {
    return new Promise((resolve) => {
        const overlay = styled("div",
            "position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.6);" +
            "display:flex;align-items:center;justify-content:center;");

        const box = styled("div",
            "background:var(--comfy-menu-bg,#353535);color:var(--fg-color,#ddd);" +
            "border:1px solid var(--border-color,#4e4e4e);border-radius:8px;" +
            "padding:18px 20px;min-width:320px;font-family:sans-serif;" +
            "box-shadow:0 8px 32px rgba(0,0,0,0.5);");

        box.appendChild(styled("div", "font-size:15px;font-weight:600;margin-bottom:6px;", title));
        if (message) {
            box.appendChild(styled("div",
                "font-size:12px;opacity:0.75;margin-bottom:12px;line-height:1.4;", message));
        }

        const fieldCss =
            "width:100%;box-sizing:border-box;margin-bottom:10px;padding:7px 9px;" +
            "background:var(--comfy-input-bg,#222);color:var(--input-text,#ddd);" +
            "border:1px solid var(--border-color,#4e4e4e);border-radius:4px;font-size:13px;";

        const first = styled("input", fieldCss);
        first.type = "password";
        first.placeholder = confirm ? "New password" : "Password";
        first.autocomplete = "off";
        box.appendChild(first);

        let second = null;
        if (confirm) {
            second = styled("input", fieldCss);
            second.type = "password";
            second.placeholder = "Repeat password";
            second.autocomplete = "off";
            box.appendChild(second);
        }

        const problem = styled("div",
            "font-size:12px;color:#d06a6a;min-height:16px;margin-bottom:8px;", error);
        box.appendChild(problem);

        const row = styled("div", "display:flex;gap:8px;justify-content:flex-end;");
        const btnCss =
            "padding:6px 14px;border-radius:4px;border:1px solid var(--border-color,#4e4e4e);" +
            "background:var(--comfy-input-bg,#222);color:var(--input-text,#ddd);" +
            "cursor:pointer;font-size:13px;";
        const cancel = styled("button", btnCss, "Cancel");
        const ok = styled("button", btnCss + "background:#3a6ea5;border-color:#3a6ea5;color:#fff;", "OK");
        row.appendChild(cancel);
        row.appendChild(ok);
        box.appendChild(row);
        overlay.appendChild(box);

        const close = (value) => {
            document.removeEventListener("keydown", onKey, true);
            overlay.remove();
            resolve(value);
        };

        const submit = () => {
            const value = first.value;
            if (!value) {
                problem.textContent = "The password cannot be empty";
                return;
            }
            if (second && second.value !== value) {
                problem.textContent = "The two passwords do not match";
                return;
            }
            close(value);
        };

        const onKey = (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close(null);
            } else if (e.key === "Enter" && overlay.contains(document.activeElement)) {
                e.preventDefault();
                e.stopPropagation();
                submit();
            }
        };

        document.addEventListener("keydown", onKey, true);
        overlay.addEventListener("mousedown", (e) => {
            if (e.target === overlay) close(null);
        });
        cancel.addEventListener("click", () => close(null));
        ok.addEventListener("click", submit);

        document.body.appendChild(overlay);
        first.focus();
    });
}

export function askText({ title, message = "", value = "", placeholder = "" } = {}) {
    return new Promise((resolve) => {
        const overlay = styled("div",
            "position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.6);" +
            "display:flex;align-items:center;justify-content:center;");
        const box = styled("div",
            "background:var(--comfy-menu-bg,#353535);color:var(--fg-color,#ddd);" +
            "border:1px solid var(--border-color,#4e4e4e);border-radius:8px;" +
            "padding:18px 20px;min-width:320px;font-family:sans-serif;");

        box.appendChild(styled("div", "font-size:15px;font-weight:600;margin-bottom:6px;", title));
        if (message) {
            box.appendChild(styled("div",
                "font-size:12px;opacity:0.75;margin-bottom:12px;line-height:1.4;", message));
        }

        const field = styled("input",
            "width:100%;box-sizing:border-box;margin-bottom:12px;padding:7px 9px;" +
            "background:var(--comfy-input-bg,#222);color:var(--input-text,#ddd);" +
            "border:1px solid var(--border-color,#4e4e4e);border-radius:4px;font-size:13px;");
        field.type = "text";
        field.value = value;
        field.placeholder = placeholder;
        box.appendChild(field);

        const row = styled("div", "display:flex;gap:8px;justify-content:flex-end;");
        const btnCss =
            "padding:6px 14px;border-radius:4px;border:1px solid var(--border-color,#4e4e4e);" +
            "background:var(--comfy-input-bg,#222);color:var(--input-text,#ddd);" +
            "cursor:pointer;font-size:13px;";
        const cancel = styled("button", btnCss, "Cancel");
        const ok = styled("button", btnCss + "background:#3a6ea5;border-color:#3a6ea5;color:#fff;", "OK");
        row.appendChild(cancel);
        row.appendChild(ok);
        box.appendChild(row);
        overlay.appendChild(box);

        const close = (result) => {
            document.removeEventListener("keydown", onKey, true);
            overlay.remove();
            resolve(result);
        };
        const onKey = (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close(null);
            } else if (e.key === "Enter" && overlay.contains(document.activeElement)) {
                e.preventDefault();
                e.stopPropagation();
                close(field.value.trim() || null);
            }
        };

        document.addEventListener("keydown", onKey, true);
        overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(null); });
        cancel.addEventListener("click", () => close(null));
        ok.addEventListener("click", () => close(field.value.trim() || null));

        document.body.appendChild(overlay);
        field.focus();
        field.select();
    });
}

export function namePastedFile(file) {
    if (!file || !/^(image|pasted-image)\.[a-z0-9]+$/i.test(file.name || "")) {
        return file;
    }
    const ext = (file.name.split(".").pop() || "png").toLowerCase();
    const now = new Date();
    const pad = (n, width) => String(n).padStart(width, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1, 2)}${pad(now.getDate(), 2)}`
        + `_${pad(now.getHours(), 2)}${pad(now.getMinutes(), 2)}${pad(now.getSeconds(), 2)}`;
    try {
        return new File([file], `pasted_${stamp}.${ext}`, {
            type: file.type,
            lastModified: file.lastModified,
        });
    } catch (e) {
        return file;
    }
}

export function installPaste(node, onFiles) {
    node.previewMediaType = "image";

    const handler = function (files) {
        const list = Array.from(files || [])
            .filter(f => f && typeof f.type === "string" && f.type.startsWith("image/"))
            .map(namePastedFile);
        if (!list.length) return false;
        onFiles(list);
        return true;
    };
    node.pasteFiles = handler;

    const origOnRemoved = node.onRemoved;
    node.onRemoved = function () {
        const ret = origOnRemoved?.apply(this, arguments);
        if (this.pasteFiles === handler) this.pasteFiles = undefined;
        return ret;
    };
}
