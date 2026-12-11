import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { setLocaleSetting } from "./utils.js";
import {
    askPassword,
    buildBarWidget,
    buildInfoWidget,
    clearImagePreview,
    getWidget,
    installPaste,
    pickImageFiles,
} from "./image_loader_ui.js";

const NODE_ID = "darkilVaultImageLoader";

const FILES_URL = "/darkil/vault/files";
const STATUS_URL = "/darkil/vault/status";
const LIST_URL = "/darkil/vault/list";
const IMAGE_URL = "/darkil/vault/image";
const CREATE_URL = "/darkil/vault/create";
const UNLOCK_URL = "/darkil/vault/unlock";
const LOCK_URL = "/darkil/vault/lock";
const ADD_URL = "/darkil/vault/add";
const DELETE_URL = "/darkil/vault/delete";

const ABSORB_URL = "/darkil/vault/absorb";

const FILE_WIDGET = "vault_file";
const ENTRY_WIDGET = "entry_id";
const LOCK_BAR = "darkil_vault_lock";
const NAV_BAR = "darkil_vault_nav";
const INFO_WIDGET = "darkil_vault_info";

const MIN_WIDTH = 300;
const STATUS_MIN_INTERVAL = 2000;

function state(node) {
    if (!node.__darkilVault) {
        node.__darkilVault = {
            status: { exists: false, is_vault: false, unlocked: false, count: 0, error: "" },
            items: [],
            loading: false,
            error: "",
            checkedAt: 0,
            absorbing: false,
            absorbed: "",
        };
    }
    return node.__darkilVault;
}

function vaultName(node) {
    return String(getWidget(node, FILE_WIDGET)?.value || "").trim();
}

function entryId(node) {
    return String(getWidget(node, ENTRY_WIDGET)?.value || "").trim();
}

function currentIndex(node) {
    const id = entryId(node);
    return state(node).items.findIndex(i => i.id === id);
}

function currentItem(node) {
    const idx = currentIndex(node);
    return idx === -1 ? null : state(node).items[idx];
}

async function readError(response) {
    try {
        const data = await response.json();
        return data.error || `HTTP ${response.status}`;
    } catch (e) {
        return `HTTP ${response.status}`;
    }
}

function imageURL(node, item, extra = {}) {
    const params = new URLSearchParams({
        file: vaultName(node),
        id: item.id,
        filename: item.name || `${item.id}.png`,
        t: String(item.added_at || 0),
        ...extra,
    });
    return api.apiURL(`${IMAGE_URL}?${params}`);
}

function showImage(node, url) {
    const img = new Image();
    img.onload = () => {
        node.imgs = [img];
        node.imageIndex = 0;
        node.setDirtyCanvas(true, true);
    };
    img.onerror = () => {
        clearImagePreview(node);
    };
    img.src = url;
}

function refreshPreview(node) {
    const s = state(node);
    const item = currentItem(node);
    if (!item || !s.status.unlocked) {
        clearImagePreview(node);
        return;
    }
    node.images = null;
    showImage(node, imageURL(node, item));
}

function selectEntry(node, id) {
    const w = getWidget(node, ENTRY_WIDGET);
    if (!w) return;
    w.value = id || "";
    clearImagePreview(node);
    refreshPreview(node);
}

function step(node, delta) {
    const items = state(node).items;
    if (!items.length) return;

    let idx = currentIndex(node);
    if (idx === -1) idx = 0;
    else idx = (idx + delta + items.length) % items.length;

    selectEntry(node, items[idx].id);
}

function forgetContents(node) {
    const s = state(node);
    s.items = [];
    clearImagePreview(node);
}

async function absorbEdit(node, source) {
    const s = state(node);
    if (s.absorbing) return;
    s.absorbing = true;
    s.absorbed = source.replace(/\s*\[[a-z]+\]$/, "").split("/").pop();
    s.loading = true;
    node.setDirtyCanvas(true, true);

    try {
        const r = await api.fetchApi(ABSORB_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ file: vaultName(node), source, id: entryId(node) }),
        });
        if (!r.ok) {
            s.error = await readError(r);
            node.images = null;
            return;
        }

        const data = await r.json();
        s.items = Array.isArray(data.items) ? data.items : s.items;
        s.status.count = s.items.length;
        s.error = "";
        node.images = null;
        selectEntry(node, data.entry?.id || "");
        console.log(`[darkilNodes] mask edit stored as "${data.entry?.name}", ` +
                    `removed ${(data.removed || []).length} plaintext file(s)`);
    } catch (e) {
        s.error = String(e?.message || e);
        node.images = null;
    } finally {
        s.absorbing = false;
        s.loading = false;
        node.setDirtyCanvas(true, true);
    }
}

function pendingEdit(node) {
    const s = state(node);
    if (s.absorbing) return "";

    const ref = node.images?.[0];
    if (!ref?.filename || ref.filename === s.absorbed) return "";

    const type = ref.type || "input";
    return ref.subfolder
        ? `${ref.subfolder}/${ref.filename} [${type}]`
        : `${ref.filename} [${type}]`;
}

function strandedEdit(node) {
    return !state(node).status.unlocked && !!pendingEdit(node);
}

async function refreshList(node, keepSelection = true) {
    const s = state(node);
    const wanted = keepSelection ? entryId(node) : "";

    try {
        const r = await api.fetchApi(`${LIST_URL}?file=${encodeURIComponent(vaultName(node))}`);
        if (!r.ok) {
            s.items = [];
            s.error = await readError(r);
        } else {
            const data = await r.json();
            s.items = Array.isArray(data.items) ? data.items : [];
            s.error = "";
        }
    } catch (e) {
        s.items = [];
        s.error = String(e?.message || e);
    }

    if (wanted && s.items.some(i => i.id === wanted)) {
        selectEntry(node, wanted);
    } else {
        selectEntry(node, s.items.length ? s.items[0].id : "");
    }
}

async function refreshStatus(node, withList = true) {
    const s = state(node);
    s.loading = true;
    node.setDirtyCanvas(true, true);

    try {
        const r = await api.fetchApi(`${STATUS_URL}?file=${encodeURIComponent(vaultName(node))}`);
        s.status = await r.json();
        s.error = s.status.error || "";
    } catch (e) {
        s.status = { exists: false, is_vault: false, unlocked: false, count: 0, error: "" };
        s.error = String(e?.message || e);
    } finally {
        s.loading = false;
        s.checkedAt = Date.now();
    }

    if (s.status.unlocked && withList) {
        await refreshList(node, true);
    } else if (!s.status.unlocked) {
        forgetContents(node);
    }

    node.setDirtyCanvas(true, true);
}

async function doUnlock(node) {
    const s = state(node);
    const name = vaultName(node);
    if (!name) {
        s.error = "Set a vault file name first";
        return;
    }

    if (!s.status.exists) {
        await doCreate(node);
        return;
    }
    if (!s.status.is_vault) {
        s.error = s.status.error || "Not a vault file";
        return;
    }

    let problem = "";
    for (;;) {
        const password = await askPassword({
            title: "Unlock vault",
            message: name,
            error: problem,
        });
        if (password === null) return;

        try {
            const r = await api.fetchApi(UNLOCK_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ file: name, password }),
            });
            if (r.ok) {
                s.status = await r.json();
                s.error = "";
                await refreshList(node, true);
                node.setDirtyCanvas(true, true);
                return;
            }
            problem = await readError(r);
        } catch (e) {
            problem = String(e?.message || e);
        }
    }
}

async function doCreate(node) {
    const s = state(node);
    const name = vaultName(node);

    const password = await askPassword({
        title: "Create a new vault",
        message: `${name} does not exist yet. It will be created in the input folder. ` +
                 "There is no way to recover this password - if it is lost, so are the images.",
        confirm: true,
    });
    if (password === null) return;

    try {
        const r = await api.fetchApi(CREATE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ file: name, password }),
        });
        if (!r.ok) {
            s.error = await readError(r);
        } else {
            s.status = await r.json();
            s.error = "";
            forgetContents(node);
        }
    } catch (e) {
        s.error = String(e?.message || e);
    }
    node.setDirtyCanvas(true, true);
}

async function doLock(node) {
    const s = state(node);
    try {
        const r = await api.fetchApi(LOCK_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ file: vaultName(node) }),
        });
        s.status = r.ok ? await r.json() : s.status;
        s.status.unlocked = false;
        s.error = "";
    } catch (e) {
        s.error = String(e?.message || e);
    }
    forgetContents(node);
}

export async function addFiles(node, files) {
    const list = Array.from(files || []).filter(f => f && f.type.startsWith("image/"));
    if (!list.length) return false;

    const s = state(node);
    if (!s.status.unlocked) {
        await doUnlock(node);
        if (!state(node).status.unlocked) return false;
    }

    const body = new FormData();
    body.append("file", vaultName(node));
    for (const file of list) body.append("image", file, file.name);

    s.loading = true;
    node.setDirtyCanvas(true, true);
    try {
        const r = await api.fetchApi(ADD_URL, { method: "POST", body });
        if (!r.ok) {
            s.error = await readError(r);
        } else {
            const data = await r.json();
            s.items = Array.isArray(data.items) ? data.items : [];
            s.error = (data.failed || []).length ? `${data.failed.length} file(s) rejected` : "";
            s.status.count = s.items.length;

            const first = (data.saved || [])[0];
            selectEntry(node, first ? first.id : (s.items[0]?.id || ""));

            for (const bad of data.failed || []) {
                console.warn(`[darkilNodes] vault rejected: ${bad.name} - ${bad.error}`);
            }
            return !!first;
        }
    } catch (e) {
        s.error = String(e?.message || e);
    } finally {
        s.loading = false;
        node.setDirtyCanvas(true, true);
    }
    return false;
}

async function removeCurrent(node) {
    const item = currentItem(node);
    if (!item) return;
    if (!confirm(`Remove "${item.name}" from the vault? This cannot be undone.`)) return;

    const s = state(node);
    try {
        const r = await api.fetchApi(DELETE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ file: vaultName(node), id: item.id }),
        });
        if (!r.ok) {
            s.error = await readError(r);
        } else {
            const data = await r.json();
            s.items = Array.isArray(data.items) ? data.items : [];
            s.status.count = s.items.length;
            s.error = "";
        }
    } catch (e) {
        s.error = String(e?.message || e);
    }

    selectEntry(node, s.items.length ? s.items[0].id : "");
}

function statusText(node) {
    const s = state(node);
    if (s.error) return { text: s.error, warn: true };
    if (s.loading) return { text: "working..." };
    if (!vaultName(node)) return { text: "no vault file set", warn: true };
    if (!s.status.exists) return { text: "not found - unlock creates it" };
    if (!s.status.is_vault) return { text: "not a vault file", warn: true };
    if (!s.status.unlocked) {
        return strandedEdit(node)
            ? { text: "locked - unlock to store the mask edit", warn: true }
            : { text: "locked" };
    }
    return { text: `unlocked - ${s.status.count} image(s)` };
}

function buildWidgets(node) {
    buildBarWidget(node, LOCK_BAR, [
        {
            side: "left",
            label: "unlock",
            width: 56,
            enabled: () => !state(node).status.unlocked,
            onClick: () => doUnlock(node),
        },
        {
            side: "left",
            label: "lock",
            width: 44,
            enabled: () => state(node).status.unlocked,
            onClick: () => doLock(node),
        },
        {
            side: "right",
            label: "refresh",
            width: 52,
            enabled: () => true,
            onClick: () => refreshStatus(node, true),
        },
    ], () => statusText(node));

    buildBarWidget(node, NAV_BAR, [
        { side: "left", label: "<", enabled: () => state(node).items.length > 1, onClick: () => step(node, -1) },
        { side: "left", label: ">", enabled: () => state(node).items.length > 1, onClick: () => step(node, 1) },
        { side: "right", label: "x", enabled: () => currentIndex(node) !== -1, onClick: () => removeCurrent(node) },
    ], () => {
        const s = state(node);
        if (!s.status.unlocked) return { text: "-" };
        if (!s.items.length) return { text: "vault is empty" };
        const idx = currentIndex(node);
        return { text: `${idx === -1 ? "?" : idx + 1} / ${s.items.length}` };
    });

    buildInfoWidget(node, INFO_WIDGET, () => {
        const s = state(node);
        if (!s.status.unlocked) {
            return { main: "enter the password to see what is inside", muted: true };
        }
        const item = currentItem(node);
        if (item) return { main: item.info_line || "", sub: item.name || "" };
        return { main: "add an image to start", muted: true };
    });
}

app.registerExtension({
    name: `darkil_nodes_images.${NODE_ID}`,

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== NODE_ID) return;

        const origOnNodeCreated = nodeType.prototype.onNodeCreated;
        const origOnSelected = nodeType.prototype.onSelected;

        nodeType.prototype.onNodeCreated = function () {
            const ret = origOnNodeCreated?.apply(this, arguments);
            const node = this;

            node.serialize_widgets = true;
            node.size[0] = Math.max(node.size[0] || 0, MIN_WIDTH);

            const entryWidget = getWidget(node, ENTRY_WIDGET);
            if (entryWidget) {
                entryWidget.hidden = true;
                entryWidget.computeSize = () => [0, -4];
            }

            const fileWidget = getWidget(node, FILE_WIDGET);
            if (fileWidget) {
                const origCallback = fileWidget.callback;
                fileWidget.callback = function (value) {
                    const res = origCallback?.apply(this, arguments);
                    forgetContents(node);
                    refreshStatus(node, true);
                    return res;
                };
            }

            buildWidgets(node);
            node.addWidget("button", "add image(s)", null, () => {
                pickImageFiles(files => addFiles(node, files));
            });
            installPaste(node, files => addFiles(node, files));

            setLocaleSetting(node);

            requestAnimationFrame(() => {
                setLocaleSetting(node);
                refreshStatus(node, true);
            });

            return ret;
        };

        const origGetExtraMenuOptions = nodeType.prototype.getExtraMenuOptions;

        nodeType.prototype.getExtraMenuOptions = function (canvas, options) {
            const ret = origGetExtraMenuOptions?.apply(this, arguments);
            const node = this;

            options.push({
                content: "Pick a vault file...",
                callback: async () => {
                    let files = [];
                    try {
                        const r = await api.fetchApi(FILES_URL);
                        files = (await r.json()).files || [];
                    } catch (e) {
                        state(node).error = String(e?.message || e);
                        node.setDirtyCanvas(true, true);
                        return;
                    }

                    if (!files.length) {
                        state(node).error = "no vault files in the input folder";
                        node.setDirtyCanvas(true, true);
                        return;
                    }

                    const ContextMenu = window.LiteGraph?.ContextMenu;
                    if (!ContextMenu) {
                        console.log("[darkilNodes] vault files in input:", files);
                        return;
                    }

                    new ContextMenu(files, {
                        title: "Vault files in input",
                        callback: (picked) => {
                            const w = getWidget(node, FILE_WIDGET);
                            if (!w) return;
                            w.value = picked;
                            forgetContents(node);
                            refreshStatus(node, true);
                        },
                    });
                },
            });

            return ret;
        };

        const origOnDrawForeground = nodeType.prototype.onDrawForeground;

        nodeType.prototype.onDrawForeground = function (ctx, canvas) {
            const ret = origOnDrawForeground?.apply(this, arguments);
            const pending = state(this).status.unlocked ? pendingEdit(this) : "";
            if (pending) absorbEdit(this, pending);
            return ret;
        };

        nodeType.prototype.onSelected = function () {
            const ret = origOnSelected?.apply(this, arguments);

            const pending = state(this).status.unlocked ? pendingEdit(this) : "";
            if (pending) absorbEdit(this, pending);
            const s = state(this);
            if (!s.loading && Date.now() - s.checkedAt > STATUS_MIN_INTERVAL) {
                refreshStatus(this, true);
            }
            return ret;
        };

        nodeType.prototype.onDragOver = function (e) {
            const types = e?.dataTransfer?.types;
            return !!(types && Array.from(types).includes("Files"));
        };

        nodeType.prototype.onDragDrop = function (e) {
            const files = e?.dataTransfer?.files;
            if (!files || !files.length) return false;
            addFiles(this, files);
            return true;
        };

        return nodeType;
    },
});
