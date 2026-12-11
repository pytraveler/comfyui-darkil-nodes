# Changelog

[Русская версия](CHANGELOG_RU.md)

The version in `pyproject.toml`, the git tag and the release on GitHub always say
the same thing: the release workflow refuses a tag that disagrees with
`pyproject.toml`, and it refuses a tag that neither changelog has a section for.
The release notes are exactly those two sections, English first.

A release therefore takes three steps: bump `version` in `pyproject.toml`, add a
`## X.Y.Z - YYYY-MM-DD` section to both changelogs, then push the tag `vX.Y.Z`.
Pushing `pyproject.toml` to `main` also publishes the pack to the ComfyUI
registry, which is a separate workflow and does not need a tag.

Dates are the dates the version was published. Newest first.

## 0.5.0 - 2026-12-12

### Added

- **Case Of.** Add and reorder exact, substring and regular expression rules
  on the node. It takes the first match, expands `{{name}}` in the result or
  fallback, and returns STRING, INT, FLOAT, COMBO or BOOLEAN. Dynamic variable
  inputs accept assignments from both Variable Builders and Strings Joiner.
- **Dynamic Prompt Builder.** Save presets in the workflow, move or wrap
  prompt blocks from the toolbar, and double-click a variable declaration to
  edit its settings in a centered form.
- **Variable Builder and Advanced Variable Builder.** Edit templates with
  syntax highlighting and menus for connected variables, conditions and
  fallbacks. Double-click an expression to edit its fields.
- **Constant Setter, Multi Toggles and Custom Combo Box.** Edit settings and
  option lists from centered dialogs on the nodes. Multi Toggles also has a
  single-selection switch that keeps the last selected option.
- **Show Any.** Pin a history item as A to compare text, JSON or images. Send a
  selected image to a Temp or Vault loader with **Use as reference**.

### Changed

- **Multi Set/Get.** Convert existing wires or selected outputs into a Multi
  Set/Get group while preserving their consumers. Add typed group slots from the
  link-drop menu. Slot types follow their sources and consumers.
- **Any Switch.** Requests enabled inputs lazily in order and stops as soon as
  one produces a value. Disabled inputs are skipped.

### Fixed

- **MiniMax H3 Multi Keyframe.** Use native frame indices on current ComfyUI
  builds. The layout wrapper remains available for older H3 builds.
- **Constant Setter.** Restore the configured value and conversion input from
  saved workflows, including older positional widget layouts.
- Handle Enter and Escape in the active prompt or image loader dialog.

## 0.4.1 - 2026-09-09

### Fixed

- **Pasting a picture into the image loaders.** Neither ctrl+v nor `Paste Image` in
  the node menu did anything, and the two failed for reasons that only look like one.
  ComfyUI hands a pasted image to `pasteFiles` on the node, and neither loader had
  one, so the keystroke and the menu entry had nothing to call - the menu entry is in
  fact shown only for a node that has that function, which is why it was not there at
  all. Separately, the frontend decides *which* node a paste goes to by asking whether
  it is an image node, and a node counts as one only while it is already showing a
  picture. So even with the handler installed, pasting into an empty loader would have
  quietly created a fresh `Load Image` beside it. Both are now set the way the stock
  loader sets them. Pasting into a locked vault asks for the password rather than
  refusing, the same as the add button does, and since the browser calls every pasted
  image `image.png`, it is renamed to `pasted_<date>_<time>.png` so a bucket filled by
  pasting is still readable.

## 0.4.0 - 2026-09-08

### Added

- **Save Image (no metadata): the counterpart Erase Metadata cannot be.** A node
  standing in front of a save node cannot stop it writing the workflow, because the
  save node gets it from hidden inputs the engine fills straight from the request.
  So the answer is a save node that never asks for those inputs in the first place -
  there is then nothing for it to write, by accident or otherwise. PNG, JPEG and
  WEBP, with quality 100 selecting lossless WEBP, and the encoded bytes still go
  through the same stripper Erase Metadata uses, so anything the encoder added on
  its own comes out too and is named in the console. Everything else behaves like
  the stock node: the same filename_prefix formatting and subfolders, the same
  counter, the same %batch_num%, and the images leave the node again so it can sit
  in the middle of a chain. ComfyUI's `--disable-metadata` does the same thing for
  every save node at once; this is the per-workflow version of it.

- **Erase Metadata: one input, one output, and the workflow taken back out of what
  goes through.** ComfyUI writes the workflow into everything it saves, each format
  in its own way, and there is no switch for one node in particular. What this node
  can do about that is narrower than it first looks, and it says so rather than
  pretending: nothing travels along a ComfyUI link carrying metadata. An IMAGE is a
  tensor, AUDIO is a waveform and a sample rate; the workflow is stamped on at save
  time, by the save node, out of hidden inputs the engine hands it straight from the
  request, so no node standing upstream can prevent it. Two things do carry tags,
  though, and those are what the node is for. A VIDEO object is a wrapper around a
  real file, and saving one copies the source container's tags into the new file, so
  a video that has been through ComfyUI once drags its old workflow into every later
  save; the node passes on a copy with the tags gone. And any string naming a media
  file - or a list of them, which is how the packs that expose their output paths
  hand them over - is cleaned where it lies, which is the case that covers images and
  audio, whose metadata only exists once the file is written. PNG, JPEG, WEBP and GIF
  are taken apart chunk by chunk with the pixels copied through byte for byte; MP4,
  MOV, MKV, WEBM, AVI, MP3, FLAC, WAV, OGG and OPUS are rewritten by stream copy.
  Files are replaced through a temporary copy, a second pass finds nothing left to do,
  and a file that cannot be parsed is left alone rather than guessed at. For the case
  the node cannot help with, the answer is ComfyUI's own `--disable-metadata`.

- **Load Image (Temp): uploads that last exactly as long as the session does.**
  The stock loader writes every picture you try into `ComfyUI/input`, where it
  stays until someone remembers to go and delete it, and a workflow shared later
  quietly refers to a file the other machine does not have. This one uploads into
  `ComfyUI/temp` instead - a folder ComfyUI already erases both when the server
  starts and when it stops - so a picture dragged in to check something is gone by
  the next restart without anyone doing anything. Each node owns its own bucket in
  there, with arrows and a counter to step through what it holds, a delete for one
  image and a delete for all of them, and the file list is caught up again whenever
  the node is clicked, so two copies of the node never disagree about what is in
  the bucket they share. When the files really are gone the node says so by name
  rather than failing on a path.

- **The temp loader speaks ComfyUI's own dialect of image widget value, so the
  mask editor works on it.** A node holding a picture is expected to write it down
  as `subfolder/name`, and every tool that wants that picture back re-derives it
  from that string rather than from the preview already on screen - defaulting the
  folder to `input`, because that is where a loaded image normally lives. A temp
  file described that way is looked for in the wrong folder and simply 404s, which
  is what the mask editor hit. The value now carries the folder with it, as
  `darkil_temp_images/<bucket>/<name> [temp]`, which is the same annotation the
  core loader uses. What the mask editor then saves lands in `input`, which is its
  behaviour and not the node's; the node follows the pointer and says
  `edited copy, from the input folder` while it is doing so, rather than quietly
  showing one image and running another.

- **Load Image (Encrypted Vault): one password protected file holding many
  images.** A container in `ComfyUI/input` where nothing is readable without the
  password - not the pixels, not the file names, not even the catalogue saying
  which entries exist. Blocks are AES-256-CTR with an HMAC-SHA256 tag, keyed
  through PBKDF2-HMAC-SHA256 from the password. The password is typed into a
  dialog, turned into a key, and that key lives in the running ComfyUI process and
  nowhere else: not in the workflow JSON, not in a file, not in the log. The lock
  button forgets it on the spot and a restart forgets it anyway, after which the
  node asks again rather than running on something stale.

- **The vault is written so that adding an image cannot damage the ones already
  in it.** New blobs and a fresh catalogue are appended past everything that
  exists, and only then do two eight byte fields in the header start pointing at
  the new catalogue. A crash before that last write leaves rubbish at the end of
  the file and a header still describing the previous state, which reads exactly
  as it did before. Deleting drops an entry from the catalogue and leaves its
  bytes behind; once the holes pass a quarter of the file it is rewritten without
  them. Every entry also carries its own encrypted thumbnail, so paging through a
  vault decrypts a few kilobytes per image rather than the image.

- **The mask editor works on the vault, and what you paint goes back in encrypted.**
  Two things about it are ComfyUI's own design and neither can be argued with: it
  reads whatever URL the node is showing, and it saves the result as a plain PNG in
  the input folder. The first half turns out to cost nothing: the URL the node shows
  is this pack's own, it decrypts the entry on the way out, and the editor is happy
  with it - so the pixels live in memory and in the browser and are never a file on
  disk at all. The second half is not optional, so the node takes it straight back.
  The moment the editor points the node at its result, that file is read, stored as
  a new encrypted entry `<original>_masked.png`, and the four scratch files it left
  in `input` are deleted. The original entry stays where it was, so a bad edit costs
  nothing. Locking now also clears the picture off the node, which needs saying
  because ComfyUI's preview widget keeps drawing the last image it was handed unless
  it is removed outright.

- **No new dependencies for any of it.** The vault uses `cryptography` if it is
  installed, then `pycryptodome`, and otherwise a pure Python AES that ships with
  the pack. The fallback runs at roughly a megabyte a second, which is slow and
  still correct - it is checked against the FIPS-197 vectors on load - and all
  three produce byte identical containers, so a vault made on one machine opens on
  another whatever is installed there.

- **Both loaders report what the image actually is.** Width and height, the aspect
  ratio as a number and in the form people say out loud (`16:9`, `1.85:1`), the
  format, and a one line summary that is both drawn on the node and available as
  an output.

## 0.3.0 - 2026-08-17

### Added

- **MiniMax H3 Multi Keyframe: anchors anywhere on the clip, not only at its
  ends.** The core H3 node takes a first frame and a last frame and nothing
  between them, but the limit is one line in the packed layout rather than
  anything the rest of the path insists on: the conditioning already carries a
  list of keyframes of any length, and the model already lays out one condition
  segment per entry. What was missing is the temporal coordinate of an anchor
  that is neither end, and it turns out to be linear in the frame index - one
  expression that reproduces both core anchors exactly, so first and last come
  out bit identical to what the core node builds and everything in between
  simply follows the same line. Anchors arrive as a batch of images, with
  positions written as a ratio, as frame numbers, or left empty to spread them
  evenly, and they reach the text encoder in the order they happen.

- **The layout patch travels on the model and lives for one sampling run.** A
  node that has to reach inside the model is usually a process-wide monkeypatch
  that outlives whatever needed it, and then owns the behaviour of every other
  graph in the session. This one is handed out as the node's `model` output:
  the wrapper riding on it installs the patch when sampling starts, removes it
  in a `finally` block, and only ever touches keyframes carrying this pack's
  own marker, so a keyframe from any other pack goes to the core code
  untouched. Wiring that output into the sampler is therefore not optional -
  and forgetting it stops the run with the core error about first/last anchors
  rather than quietly piling every anchor onto frame 0.

## 0.2.4 - 2026-08-15

### Added

- **Show Any keeps the last 20 values, and a bar to walk back through them.** A
  preview that only ever holds the current run makes comparing two runs
  impossible: the previous value is gone the moment the next one arrives. The
  bar above the panel steps one value at a time, jumps to the newest and drops
  everything except what is on screen, with the position and the time of the run
  in the middle. It works for every type the node renders, because what is kept
  is the value rather than the drawing. A value arriving while an older one is on
  screen does not steal the view - that moment is exactly when someone is
  comparing two of them - the counter turns orange instead, and the jump button
  goes back to the newest.

- **The value kept in the workflow can be dropped, and can be turned off
  outright.** What the node writes down for the next reload is also what leaves
  with the workflow when the file is handed to someone else, and the last thing
  a node happened to show is not always something to send along. `x` in the bar
  now forgets both copies - the older entries in this tab and the one in the
  file - and leaves the value on screen alone, because that copy goes nowhere.
  The right-click menu does the same for every Show Any node in the graph at
  once, and carries a switch that stops the node writing anything down from then
  on; a node set that way says `not saved` in its bar rather than leaving you to
  guess. The switch is the node property `showany_keep`, so it can also be
  flipped in the properties panel, and it travels with the node.

### Fixed

- **Show Any went blank whenever the frontend rebuilt the graph.** Coming back to
  the browser tab, switching between workflows and undoing a load all throw every
  node object away and build new ones, and the value lived on the node object, so
  there was nothing left to draw and no execution on the way to redraw it. The
  history now lives outside the nodes, under an id that travels with the node in
  the workflow, so a rebuild costs nothing. The last value is written into the
  node as well, which is what brings it back after a page reload; it is labeled
  `restored` until the node runs again, because a preview showing something that
  no longer belongs to the graph should say so rather than pass it off as this
  run's output. Text is cut to 8 KB on the way into the workflow file, and a
  pasted copy of the node starts a history of its own instead of writing into the
  history of the node it was copied from.

- **Show Any took its own properties panel down with it.** Setting any property
  on a node makes LiteGraph walk its widgets reading `options.property` off each
  one, and the widgets this node draws by hand - the boolean, the equalizer, the
  stacked chart - carried no `options` at all, so the read threw and nothing that
  sets a property on this node could finish. It went unnoticed while it only
  happened for three of the value types; the history bar is on the node whatever
  it shows, which made it every time. Every hand-drawn widget now carries the
  object LiteGraph expects to find.

- **Restoring a value is no longer treated as an edit.** The node resized itself
  to fit whatever came back, which is right after a run and wrong on load: the
  size is already in the workflow, and changing it left ComfyUI reporting unsaved
  changes on a workflow whose owner had touched nothing. The saved size now
  stands, and a run resizes as before.

## 0.2.3 - 2026-07-25

### Added

- **Any Switch [darkilNodes]** - passes through the first input that is both
  connected and enabled. The `any_*` slots grow as they are filled, so the node
  is never wider than the wiring needs, and each slot carries a checkbox in the
  right column: unchecking one skips that input without pulling the wire out,
  which is the whole point of having the node instead of rewiring by hand.
  Inputs are read top to bottom, values that are falsy but valid (`0`, an empty
  string) still count as connected, and when nothing qualifies the node returns
  `None` instead of failing the run.
- **Show Any [darkilNodes]** - one preview node for whatever is wired into it,
  rendered by the value's runtime type: text and numbers as copyable text, a
  dict or a JSON string as a collapsible tree with a Tree/Raw toggle, booleans as
  a check or a cross, a numeric list as an equalizer chart, a list of lists as
  stacked mini-equalizers with pagination, images and masks as inline previews,
  audio and video as players, and markdown rendered on request. The value goes
  out unchanged on `value`, so the node can sit in the middle of a chain rather
  than at the end of a branch. Panels fill the node as it is resized.

### Fixed

- **Strings Joiner turned some escapes into the wrong character.** The sequences
  were substituted one rule after another, so text that already contained a
  backslash was rewritten twice and `\\n` became a newline instead of a backslash
  followed by `n`. Each escape is now rewritten once in a single pass, and a
  sequence that is not in the table is left exactly as it was written.
- **Wan22 LoRA list builder picked the wrong file for a short name.** A name was
  matched by substring, so the first LoRA whose path merely contained it won. The
  candidates are now tried in order: the exact file name, then a file whose name
  without the extension matches, and only then a substring match.
- **Constant Setter returned the wrong value with the input off.** The constant
  was read from a node property that was never written to, with the widget value
  only as a fallback; the widget value is now what the node converts and returns.
- **Diffusion Model Load Later logged the wrong thing.** The message printed the
  literal `unet_name` rather than the model being loaded, and it was written at
  warning level for an ordinary load. It now names the model and logs at info.
