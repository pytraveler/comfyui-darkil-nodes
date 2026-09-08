"""HTTP routes backing the darkilNodes image loaders."""

import logging

from . import temp_store


log = logging.getLogger(__name__)


def _item_payload(item, bucket):
    """Everything the node UI needs: metadata plus the /view query parts."""
    return {
        "value": item.get("value") or f"{bucket}/{item['name']}",
        "name": item["name"],
        "subfolder": f"{temp_store.ROOT_SUBDIR}/{bucket}",
        "type": "temp",
        "width": item["width"],
        "height": item["height"],
        "aspect_ratio": item["aspect_ratio"],
        "aspect_ratio_text": item["aspect_ratio_text"],
        "format": item["format"],
        "mode": item["mode"],
        "frames": item["frames"],
        "file_size": item.get("file_size", 0),
        "info_line": item["info_line"],
    }


try:
    from aiohttp import web
    from server import PromptServer

    routes = PromptServer.instance.routes

    @routes.get("/darkil/temp_image/list")
    async def darkil_temp_image_list(request):
        bucket = (request.rel_url.query.get("bucket") or "").strip()
        if not temp_store.is_valid_bucket(bucket):
            return web.json_response({"error": "invalid bucket"}, status=400)
        items = [_item_payload(i, bucket) for i in temp_store.list_items(bucket)]
        return web.json_response({"bucket": bucket, "items": items})

    @routes.post("/darkil/temp_image/upload")
    async def darkil_temp_image_upload(request):
        try:
            post = await request.post()
        except Exception as e:
            log.error("[darkilNodes.temp_image] upload read error: %s", e)
            return web.json_response({"error": "upload too large or malformed"}, status=400)

        bucket = (post.get("bucket") or "").strip()
        if not temp_store.is_valid_bucket(bucket):
            return web.json_response({"error": "invalid bucket"}, status=400)

        uploads = post.getall("image") if hasattr(post, "getall") else []
        if not uploads:
            return web.json_response({"error": "no files"}, status=400)

        saved, failed = [], []
        for upload in uploads:
            filename = getattr(upload, "filename", None)
            file_obj = getattr(upload, "file", None)
            if not filename or file_obj is None:
                continue
            try:
                item = temp_store.save_upload(bucket, filename, file_obj.read())
                saved.append(_item_payload(item, bucket))
            except Exception as e:
                log.warning("[darkilNodes.temp_image] rejected %s: %s", filename, e)
                failed.append({"name": str(filename), "error": str(e)})

        items = [_item_payload(i, bucket) for i in temp_store.list_items(bucket)]
        return web.json_response({
            "bucket": bucket,
            "saved": saved,
            "failed": failed,
            "items": items,
        })

    @routes.post("/darkil/temp_image/delete")
    async def darkil_temp_image_delete(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)

        bucket = (body.get("bucket") or "").strip()
        name = (body.get("name") or "").strip()
        try:
            removed = temp_store.delete_item(bucket, name)
        except temp_store.TempStoreError as e:
            return web.json_response({"error": str(e)}, status=400)

        items = [_item_payload(i, bucket) for i in temp_store.list_items(bucket)]
        return web.json_response({"bucket": bucket, "removed": removed, "items": items})

    @routes.post("/darkil/temp_image/clear")
    async def darkil_temp_image_clear(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)

        bucket = (body.get("bucket") or "").strip()
        try:
            removed = temp_store.clear_bucket(bucket)
        except temp_store.TempStoreError as e:
            return web.json_response({"error": str(e)}, status=400)

        return web.json_response({"bucket": bucket, "removed": removed, "items": []})

    log.info("[darkilNodes] temp image routes registered")

except Exception as e:
    log.error("[darkilNodes] temp image routes not registered: %s", e)


try:
    from aiohttp import web
    from server import PromptServer

    from . import vault_store

    routes = PromptServer.instance.routes

    def _vault_error(e):
        """Map a store failure onto a status code without leaking a traceback."""
        from . import vault_crypto

        if isinstance(e, vault_crypto.BadPassword):
            return 403, "Wrong password"
        if isinstance(e, vault_store.VaultLocked):
            return 401, str(e)
        if isinstance(e, (vault_store.VaultStoreError, vault_crypto.VaultError)):
            return 400, str(e)
        log.error("[darkilNodes.vault] %s: %s", type(e).__name__, e)
        return 500, "Internal error, see the ComfyUI console"

    @routes.get("/darkil/vault/files")
    async def darkil_vault_files(request):
        return web.json_response({"files": vault_store.list_vault_files()})

    @routes.get("/darkil/vault/status")
    async def darkil_vault_status(request):
        name = request.rel_url.query.get("file") or ""
        return web.json_response(vault_store.status(name))

    @routes.get("/darkil/vault/list")
    async def darkil_vault_list(request):
        name = request.rel_url.query.get("file") or ""
        try:
            items = vault_store.list_entries(name)
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)
        return web.json_response({"vault": name, "items": items})

    @routes.post("/darkil/vault/create")
    async def darkil_vault_create(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)
        try:
            result = vault_store.create(body.get("file") or "", body.get("password") or "")
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)
        return web.json_response(result)

    @routes.post("/darkil/vault/unlock")
    async def darkil_vault_unlock(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)
        try:
            result = vault_store.unlock(body.get("file") or "", body.get("password") or "")
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)
        return web.json_response(result)

    @routes.post("/darkil/vault/lock")
    async def darkil_vault_lock(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)

        name = body.get("file") or ""
        if body.get("all"):
            vault_store.lock_all()
            return web.json_response({"locked": True})
        try:
            vault_store.lock(name)
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)
        return web.json_response(vault_store.status(name))

    @routes.post("/darkil/vault/add")
    async def darkil_vault_add(request):
        try:
            post = await request.post()
        except Exception as e:
            log.error("[darkilNodes.vault] upload read error: %s", e)
            return web.json_response({"error": "upload too large or malformed"}, status=400)

        name = (post.get("file") or "").strip()
        uploads = post.getall("image") if hasattr(post, "getall") else []
        if not uploads:
            return web.json_response({"error": "no files"}, status=400)

        saved, failed = [], []
        for upload in uploads:
            filename = getattr(upload, "filename", None)
            file_obj = getattr(upload, "file", None)
            if not filename or file_obj is None:
                continue
            try:
                saved.append(vault_store.add_image(name, filename, file_obj.read()))
            except Exception as e:
                status, message = _vault_error(e)
                if status in (401, 403):
                    return web.json_response({"error": message}, status=status)
                log.warning("[darkilNodes.vault] rejected %s: %s", filename, message)
                failed.append({"name": str(filename), "error": message})

        try:
            items = vault_store.list_entries(name)
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)

        return web.json_response({"vault": name, "saved": saved, "failed": failed, "items": items})

    @routes.post("/darkil/vault/delete")
    async def darkil_vault_delete(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)

        name = body.get("file") or ""
        try:
            removed = vault_store.delete_image(name, body.get("id") or "")
            items = vault_store.list_entries(name)
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)
        return web.json_response({"vault": name, "removed": removed, "items": items})

    @routes.get("/darkil/vault/image")
    async def darkil_vault_image(request):
        """One entry, decrypted in memory and never written to disk.

        The URL carries a `filename` it does not use, because ComfyUI's mask
        editor parses the node's image URL and refuses one without it. Carrying
        it is what lets the editor open an encrypted entry directly, instead of
        needing a decrypted copy left lying in a folder.
        """
        query = request.rel_url.query
        name = query.get("file") or ""
        entry_id = query.get("id") or ""

        try:
            if (query.get("size") or "").lower() == "thumb":
                body = vault_store.read_thumbnail(name, entry_id)
                content_type = "image/jpeg"
            else:
                data, _entry = vault_store.read_image(name, entry_id)
                body, content_type = vault_store.render_channel(data, query.get("channel") or "")
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)

        return web.Response(body=body, content_type=content_type, headers={
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
        })

    @routes.post("/darkil/vault/absorb")
    async def darkil_vault_absorb(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)

        name = body.get("file") or ""
        try:
            result = vault_store.absorb(name, body.get("source") or "", body.get("id") or "")
            result["items"] = vault_store.list_entries(name)
        except Exception as e:
            status, message = _vault_error(e)
            return web.json_response({"error": message}, status=status)
        return web.json_response(result)

    log.info("[darkilNodes] vault image routes registered (AES backend: %s)",
             vault_store.vc.backend_name())

except Exception as e:
    log.error("[darkilNodes] vault image routes not registered: %s", e)
