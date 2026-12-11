import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { setLocaleSetting } from "./utils.js";
import {
    buildBarWidget,
    buildInfoWidget,
    clearImagePreview,
    getWidget,
    installPaste,
    pickImageFiles,
    randomId,
} from "./image_loader_ui.js";

const NODE_ID = "darkilTempImageLoader";

const LIST_URL = "/darkil/temp_image/list";
const UPLOAD_URL = "/darkil/temp_image/upload";
const DELETE_URL = "/darkil/temp_image/delete";
const CLEAR_URL = "/darkil/temp_image/clear";

const IMAGE_WIDGET = "image";
const NAV_WIDGET = "darkil_temp_nav";
const INFO_WIDGET = "darkil_temp_info";

const PROP_BUCKET = "darkil_temp_bucket";

const MIN_WIDTH = 260;
const LIST_MIN_INTERVAL = 2000;

function getBucket(node) {
    if (!node.properties) node.properties = {};
    if (!node.properties[PROP_BUCKET]) {
        node.properties[PROP_BUCKET] = randomId();
    }
    return node.properties[PROP_BUCKET];
}

function state(node) {
    if (!node.__darkilTemp) {
        node.__darkilTemp = { items: [], loading: false, error: "", listedAt: 0 };
    }
    return node.__darkilTemp;
}

function viewURL(ref) {
    const params = new URLSearchParams({
        filename: ref.filename || ref.name || "",
        subfolder: ref.subfolder || "",
        type: ref.type || "temp",
    });
    const rand = app.getRandParam ? app.getRandParam() : "";
    return api.apiURL(`/view?${params}${rand}`);
}

function parseWidgetValue(value) {
    let path = String(value || "").trim();
    if (!path) return null;

    let type = "";
    const annotated = path.match(/\s*\[(input|output|temp)\]$/);
    if (annotated) {
        type = annotated[1];
        path = path.slice(0, -annotated[0].length);
    }

    const cut = path.lastIndexOf("/");
    return {
        filename: cut === -1 ? path : path.slice(cut + 1),
        subfolder: cut === -1 ? "" : path.slice(0, cut),
        type: type || "input",
    };
}

function isForeignValue(value) {
    return /\s*\[(input|output)\]$/.test(String(value || ""));
}

function currentIndex(node) {
    const value = getWidget(node, IMAGE_WIDGET)?.value || "";
    return state(node).items.findIndex(i => i.value === value);
}

function currentItem(node) {
    const idx = currentIndex(node);
    return idx === -1 ? null : state(node).items[idx];
}

function applyPreview(node) {
    const item = currentItem(node);
    const ref = item || parseWidgetValue(getWidget(node, IMAGE_WIDGET)?.value);
    if (!ref) {
        clearImagePreview(node);
        return;
    }

    const img = new Image();
    img.onload = () => {
        node.imgs = [img];
        node.imageIndex = 0;
        node.setDirtyCanvas(true, true);
    };
    img.onerror = () => {
        clearImagePreview(node);
    };
    img.src = viewURL(ref);
}

function selectValue(node, value) {
    const w = getWidget(node, IMAGE_WIDGET);
    if (!w) return;
    w.value = value || "";
    applyPreview(node);
    node.setDirtyCanvas(true, true);
}

function syncCombo(node) {
    const w = getWidget(node, IMAGE_WIDGET);
    if (!w) return;

    const values = state(node).items.map(i => i.value);
    if (!w.options) w.options = {};
    w.options.values = values.length ? values : [""];
}

function step(node, delta) {
    const items = state(node).items;
    if (!items.length) return;

    let idx = currentIndex(node);
    if (idx === -1) idx = 0;
    else idx = (idx + delta + items.length) % items.length;

    selectValue(node, items[idx].value);
}

async function refreshList(node, keepValue = true) {
    const s = state(node);
    if (s.loading) return;
    const bucket = getBucket(node);
    const wanted = keepValue ? (getWidget(node, IMAGE_WIDGET)?.value || "") : "";

    s.loading = true;
    node.setDirtyCanvas(true, true);
    try {
        const r = await api.fetchApi(`${LIST_URL}?bucket=${encodeURIComponent(bucket)}`);
        const data = await r.json();
        s.items = Array.isArray(data.items) ? data.items : [];
        s.error = "";
    } catch (e) {
        s.items = [];
        s.error = String(e?.message || e);
    } finally {
        s.loading = false;
        s.listedAt = Date.now();
    }

    syncCombo(node);
    if (wanted && (s.items.some(i => i.value === wanted) || isForeignValue(wanted))) {
        selectValue(node, wanted);
    } else {
        selectValue(node, s.items.length ? s.items[0].value : "");
    }
}

export async function uploadFiles(node, files) {
    const list = Array.from(files || []).filter(f => f && f.type.startsWith("image/"));
    if (!list.length) return false;

    const s = state(node);
    const body = new FormData();
    body.append("bucket", getBucket(node));
    for (const file of list) body.append("image", file, file.name);

    s.loading = true;
    node.setDirtyCanvas(true, true);
    try {
        const r = await api.fetchApi(UPLOAD_URL, { method: "POST", body });
        if (!r.ok) throw new Error(`Upload failed (${r.status})`);
        const data = await r.json();
        s.items = Array.isArray(data.items) ? data.items : [];
        s.error = (data.failed || []).length ? `${data.failed.length} file(s) rejected` : "";

        syncCombo(node);
        const first = (data.saved || [])[0];
        selectValue(node, first ? first.value : (s.items[0]?.value || ""));

        for (const bad of data.failed || []) {
            console.warn(`[darkilNodes] upload rejected: ${bad.name} - ${bad.error}`);
        }
        return !!first;
    } catch (e) {
        s.error = String(e?.message || e);
    } finally {
        s.loading = false;
        s.listedAt = Date.now();
        node.setDirtyCanvas(true, true);
    }
    return false;
}

async function removeCurrent(node) {
    const item = currentItem(node);
    if (!item) return;

    const s = state(node);
    try {
        const r = await api.fetchApi(DELETE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bucket: getBucket(node), name: item.name }),
        });
        const data = await r.json();
        s.items = Array.isArray(data.items) ? data.items : [];
        s.error = "";
    } catch (e) {
        s.error = String(e?.message || e);
    }

    syncCombo(node);
    selectValue(node, s.items.length ? s.items[0].value : "");
}

async function clearBucket(node) {
    const s = state(node);
    if (s.items.length && !confirm(`Remove all ${s.items.length} image(s) from this node?`)) return;

    try {
        await api.fetchApi(CLEAR_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bucket: getBucket(node) }),
        });
        s.items = [];
        s.error = "";
    } catch (e) {
        s.error = String(e?.message || e);
    }

    syncCombo(node);
    selectValue(node, "");
}

function buildWidgets(node) {
    buildBarWidget(node, NAV_WIDGET, [
        { side: "left", label: "<", enabled: () => state(node).items.length > 1, onClick: () => step(node, -1) },
        { side: "left", label: ">", enabled: () => state(node).items.length > 1, onClick: () => step(node, 1) },
        { side: "right", label: "xx", enabled: () => state(node).items.length > 0, onClick: () => clearBucket(node) },
        { side: "right", label: "x", enabled: () => currentIndex(node) !== -1, onClick: () => removeCurrent(node) },
    ], () => {
        const s = state(node);
        if (s.error) return { text: s.error, warn: true };
        if (s.loading) return { text: "working..." };
        if (!s.items.length) return { text: "no images" };
        const idx = currentIndex(node);
        return { text: `${idx === -1 ? "?" : idx + 1} / ${s.items.length}` };
    });

    buildInfoWidget(node, INFO_WIDGET, () => {
        const item = currentItem(node);
        if (item) return { main: item.info_line || "", sub: item.name || "" };

        const selected = getWidget(node, IMAGE_WIDGET)?.value || "";
        if (!selected) return { main: "upload an image to start", muted: true };

        if (isForeignValue(selected)) {
            const ref = parseWidgetValue(selected);
            return {
                main: `edited copy, from the ${ref.type} folder`,
                sub: ref.filename,
                muted: true,
            };
        }
        return { main: "selected image is not in this session", muted: true };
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

            const imageWidget = getWidget(node, IMAGE_WIDGET);
            if (imageWidget) {
                const origCallback = imageWidget.callback;
                imageWidget.callback = function (value) {
                    const res = origCallback?.apply(this, arguments);
                    applyPreview(node);
                    return res;
                };
            }

            buildWidgets(node);
            node.addWidget("button", "upload image(s)", null, () => {
                pickImageFiles(files => uploadFiles(node, files));
            });
            installPaste(node, files => uploadFiles(node, files));

            setLocaleSetting(node);

            requestAnimationFrame(() => {
                setLocaleSetting(node);
                refreshList(node, true);
            });

            return ret;
        };

        nodeType.prototype.onSelected = function () {
            const ret = origOnSelected?.apply(this, arguments);
            const s = state(this);
            if (!s.loading && Date.now() - s.listedAt > LIST_MIN_INTERVAL) {
                refreshList(this, true);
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
            uploadFiles(this, files);
            return true;
        };

        return nodeType;
    },
});
