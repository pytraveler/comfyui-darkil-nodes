# Custom ComfyUI Nodes

Languages: **English** · [Русский](README_RU.MD)

This repository contains custom nodes for ComfyUI that extend functionality for workflows.

## Available Nodes

### Text Processing Nodes

#### 1. Variable builder [darkilNodes]
![Variable Builder with connected variables and the expanded result](docs/images/node_var_build.png)
- **Category**: darkilNodes/text
- **Description**: Builds text variables from multiple inputs with configurable formatting.
- **Features**:
  - Supports multiple input types (text, integers, floats)
  - Configurable separators and prefixes/suffixes
  - Conditional output based on input presence
  - The template editor highlights expressions and inserts variables, fallbacks, conditions, and date/time shortcuts. Double-click an expression to edit its fields.
- **Inputs**:
  - `switch` (BOOL): node active toggle
  - `out_val_by_switch` (BOOL): return if active
  - `var_name` (STRING): variable name 
  - `var_value` (STRING): variable value
  - `INPUT_VAR` (STRING): other variables input

#### 2. Advanced variable builder [darkilNodes]
![Advanced Variable Builder editing a condition and a fallback](docs/images/node_adv_var_build.png)
- **Category**: darkilNodes/text
- **Description**: Advanced text variable builder with complex formatting options.
- **Features**:
  - Supports multiple input types with custom formatting
  - Configurable separators and prefixes/suffixes
  - Conditional output based on input presence
  - Customizable number formatting for integers and floats
  - The same template editor offers variable names from builders connected to `INPUT_VAR` or `DYNAMIC_*` in the **Vars** menu.
- **Inputs**:
  - `switch` (BOOL): node active toggle
  - `out_val_by_switch` (BOOL): return if active
  - `var_name` (STRING): variable name 
  - `var_text` (STRING): variable value
  - `INPUT_VAR` (STRING): other variables input
  - `DYNAMIC_*` (STRING): dynamic inputs
  - `condition` (BOOLEAN): When True, outputs only if inputs are present
  - `int_format` (STRING): Format string for integers
  - `float_format` (STRING): Format string for floats

#### 3. Dynamic prompt builder [darkilNodes]
![Dynamic Prompt Builder with syntax highlighting, block actions and a saved preset](docs/images/node_prompt_build_1.png)
![Dynamic Prompt Builder variable settings dialog](docs/images/node_prompt_build_2.png)
- **Category**: darkilNodes/text
- **Description**: Builds prompts from a small template language. Placeholders and toggle tags written in the prompt text spawn matching widgets on the node, so one prompt can be reconfigured live without editing the text.
- **Features**:
  - **Placeholders** `{{NAME:TYPE:VALUE:DEFAULT:USE_INPUT}}` create dynamic widgets. `TYPE` = STRING, INT, FLOAT, COMBO, SLIDER, KNOB; `USE_INPUT` (`true`) exposes an input socket for the value.
  - **Toggle tags** `[[TAG]]…[[/TAG]]` keep or drop the wrapped block via a per-tag switch. `[[TAG:GROUP]]` makes tags sharing a `GROUP` mutually exclusive (radio behavior). Tags can be nested.
  - **Extra block** `[%extra%]…[%/extra%]` is compiled to a second output; **Vars block** `[%vars%]…[%/vars%]` is ignored by the backend (a notes/scratch area).
  - **Comments** removed before processing: `// …`, `# …`, `/* … */`.
  - **Spaceless blocks** `{%spaceless%}…{%spaceless stop%}` collapse whitespace, and **formatting directives** (`lower`, `upper`, `title`, `sentence`, `trim`, `dedent`, `list`, `list_and`, …) transform the wrapped text and can be nested.
  - **Syntax-highlighting editor**: color highlighting, an *Insert* / *Vars* menu, caret-context hints, validation underlines, and keyboard autocomplete (EN/RU localized).
  - **Blocks** wraps selected text in an optional section, creates Extra and Notes sections, and jumps to existing blocks. Adjacent blocks can be reordered, and an optional block can be turned into plain text.
  - **Presets** save field values and output switches with the workflow. Apply a preset to restore its values for the same template.
  - **Edit variable** opens when you double-click a variable declaration. The form shows the fields for its type, including numeric bounds and precision, combo options and the input socket. Renaming also updates references in the template.
  - **Compact switch bar**: three inline switches on one row — **EDITOR** (show/hide the editor), **PROMPT** (process the main prompt), **EXTRA** (process the extra block).
- **Inputs**:
  - `prompt` (STRING, multiline): the prompt template with placeholders, tags, blocks and directives
- **UI switches** (client-side, one compact row):
  - **EDITOR**: show/hide the prompt editor widget
  - **PROMPT**: enable/disable processing of the main prompt (`compiled_prompt`)
  - **EXTRA**: enable/disable processing of the extra block (`extra_compiled`)
- **Outputs**:
  - `compiled_prompt` (STRING): the processed main prompt (empty when **PROMPT** is off)
  - `extra_compiled` (STRING): the processed extra block (empty when absent or **EXTRA** is off)

#### 4. Text is empty [darkilNodes]
![Text is empty](docs/images/node_text_is_empty.png)
- **Category**: darkilNodes/text
- **Description**: Checks if a text string is empty or contains only whitespace.
- **Inputs**:
  - `text` (STRING): The text to check
- **Outputs**:
  - `BOOLEAN`: True if the text is empty, False otherwise

#### 5. Text not empty [darkilNodes]
![Text not empty](docs/images/node_text_not_empty.png)
- **Category**: darkilNodes/text
- **Description**: Checks if a text string contains content.
- **Inputs**:
  - `text` (STRING): The text to check
- **Outputs**:
  - `BOOLEAN`: True if the text is not empty, False otherwise

#### 6. Text lines count [darkilNodes]
![Text lines count](docs/images/node_lines_count.png)
- **Category**: darkilNodes/text
- **Description**: Counts the number of lines in a text string.
- **Inputs**:
  - `text` (STRING): The text to count lines for
- **Outputs**:
  - `INT`: Number of lines in the text

#### 7. Strings Joiner [darkilNodes]
![Strings Joiner](docs/images/node_str_joiner.png)
- **Category**: darkilNodes/text
- **Description**: Joins multiple text inputs with a specified separator.
- **Features**:
  - Supports dynamic number of text inputs via DYNAMIC_* slots
  - Escape sequence support (\n for newline, \t for tab)
  - Filters empty/None values before joining
- **Inputs**:
  - `joiner`: Separator string used to join texts (supports escape sequences)
  - `DYNAMIC_*`: Dynamic text inputs to join
- **Outputs**:
  - `joined_text`: Combined text with joiner as separator

### Logic Nodes

#### 1. Multi toggles [darkilNodes]
![Multi Toggles with single selection enabled](docs/images/node_multi_toggle_1.png)
![Editing toggle labels and their output values](docs/images/node_multi_toggle_2.png)
- **Category**: darkilNodes/logic
- **Description**: Provides multiple toggle switches for selecting options.
- **Features**:
  - **Edit list…** opens a dialog for editing the toggle options. Use `label::value` to give an option a separate label and output value.
  - **Single selection** switches to radio behavior and keeps the most recently selected option.
  - Customizable delimiter and last word for string joining
- **UI Configuration Properties**:
  - `text_for_toggles`: Defines toggle options (semicolon or pipe separated)
  - `is_radio_toggles`: Enables radio button behavior
  - `trim_values`: Trims whitespace from values
  - `last_word`: Custom word before final item in joined string
  - `delimiter`: String used to join items

#### 2. Custom combo box [darkilNodes]
![Custom Combo Box with the Edit list button](docs/images/node_combo_1.png)
![Editing the combo options](docs/images/node_combo_2.png)
- **Category**: darkilNodes/logic
- **Description**: Allows selection from a custom combo list.
- **Features**:
  - **Edit list…** opens a dialog for editing the options.
  - Supports semicolon or pipe separated items
  - Outputs selected value and help text
- **UI Configuration Properties**:
  - `text_for_combo`: List of items (semicolon or pipe separated)

#### 3. Diffusion Model Load Later [darkilNodes]
![Diffusion model loader later](docs/images/node_diff_model_later.png)
- **Category**: darkilNodes/logic
- **Description**: Loads the diffusion model into memory later in the workflow chain.
- **Features**:
  - Allows connecting the loader of the model along the chain
  - Allows clearing the model cache
  - Allows unloading models from memory
- **Inputs**:
  - `any_trigger`: Any type as a trigger for loading the diffusion model
  - `unet_name`: Name of the diffusion model to load
  - `weight_dtype`: Weight data type (default, fp8_e4m3fn, fp8_e4m3fn_fast, fp8_e5m2)
  - `empty_cache`: Clears the ComfyUI cache if enabled
  - `gc_collect`: Python gc.collect()
  - `unload_models`: Unloads previously loaded models from memory

#### 4. CLIP Load Later [darkilNodes]
- **Category**: darkilNodes/logic
- **Description**: Loads the CLIP model into memory later in the workflow chain.
- **Features**:
  - Allows connecting the CLIP loader along the execution chain
  - Supports memory cleanup options
- **Inputs**:
  - `any_trigger`: Any type as a trigger for loading the CLIP model
  - Standard CLIP loader inputs (`clip_name`, `type`)
  - `empty_cache`: Clears the ComfyUI cache if enabled
  - `gc_collect`: Python gc.collect()
  - `unload_models`: Unloads previously loaded models from memory

#### 5. DualCLIP Load Later [darkilNodes]
- **Category**: darkilNodes/logic
- **Description**: Loads the DualCLIP model into memory later in the workflow chain.
- **Features**:
  - Allows connecting the DualCLIP loader along the execution chain
  - Supports memory cleanup options
- **Inputs**:
  - `any_trigger`: Any type as a trigger for loading the DualCLIP model
  - Standard DualCLIP loader inputs (`clip_name1`, `clip_name2`, `type`)
  - `empty_cache`: Clears the ComfyUI cache if enabled
  - `gc_collect`: Python gc.collect()
  - `unload_models`: Unloads previously loaded models from memory

#### 6. VAE Load Later [darkilNodes]
- **Category**: darkilNodes/logic
- **Description**: Loads the VAE model into memory later in the workflow chain.
- **Features**:
  - Allows connecting the VAE loader along the execution chain
  - Supports memory cleanup options
- **Inputs**:
  - `any_trigger`: Any type as a trigger for loading the VAE model
  - Standard VAE loader input (`vae_name`)
  - `empty_cache`: Clears the ComfyUI cache if enabled
  - `gc_collect`: Python gc.collect()
  - `unload_models`: Unloads previously loaded models from memory

#### 7. Multi Set [darkilNodes]
![Multi Set and Multi Get sharing a group with string and integer slots](docs/images/node_setget.png)
- **Category**: darkilNodes/logic
- **Description**: Creates a named *group* that dynamically generates matching input and output slots.
- **Features**:
  - Define a group name via widget; the name is kept unique across the graph.
  - When an input slot is connected, the node automatically creates a corresponding output slot with matching type and a generated name (`<type>_<index>`).
  - Each pair can infer its type from a connection on either side. Disconnecting an input preserves the slot while a consumer remains connected.
  - Choose **Convert to Multi Set/Get** on a link, or **Convert selected outputs to Multi Set/Get** on the canvas to group several outputs and keep their destinations. The Multi Set menu can create a paired Multi Get.
  - The link release menu offers **Add Multi Set** from an output and **Add Multi Get…** with compatible group slots from an input.
  - Supports a wildcard placeholder pair that is always kept free for further connections; extra placeholders are removed automatically.
  - Works with both native Multi Set nodes and KJNodes `SetNode` (compatibility mode).
  - Propagates color changes to linked Get nodes.
  - Virtual node – does not affect prompt serialization.

#### 8. Multi Get [darkilNodes]
- **Category**: darkilNodes/logic
- **Description**: Reads a *group* created by a Multi Set node and generates matching output slots dynamically.
- **Features**:
  - Group selector combo box populated with all existing Multi Set groups in the current graph.
  - Automatically rebuilds its outputs to mirror the inputs of the associated Multi Set node (type, order, naming).
  - Preserves existing connections when the group changes or when slots are added/removed.
  - Validates links to avoid type mismatches.
  - Synchronizes node colour with its corresponding Multi Set node.

#### 9. Multi Get AIO [darkilNodes]
- **Category**: darkilNodes/logic
- **Description**: An "All-In-One" version of Multi Get that can pull data from multiple groups at once.
- **Features**:
  - Widget to set the number of groups (1–100) and a combo box for each group to select an existing Multi Set group.
  - Generates output slots for every input of every selected group, naming them as `<type>_<index> [ <group_index> ]`.
  - Maintains connections across re-configuration by mapping old outputs to new ones based on group name and original input index.
  - Supports colour inheritance from each source Multi Set node.
  - Validates and cleans up broken links automatically.
  - Virtual node – does not affect prompt serialization.

> **Multi Set / Multi Get / Multi Get AIO** (`web/js/multi_set_get.js`) are
> derived from [ComfyUI-KJNodes](https://github.com/kijai/ComfyUI-KJNodes)
> (© kijai and contributors) and, unlike the rest of this MIT-licensed package,
> are licensed under **GPL-3.0**. See `web/js/LICENSE.GPL-3.0.txt`.

#### 10. Constant setter [darkilNodes]
![Constant Setter with a slider and its settings button](docs/images/node_constant_setter_1.png)
![Constant Setter numeric settings](docs/images/node_constant_setter_2.png)
![Constant Setter combo settings](docs/images/node_constant_setter_3.png)
- **Category**: darkilNodes/logic
- **Description**: Sets a constant value of various types for use in workflows.
- **Features**:
  - Supports multiple data types: STRING, INT, FLOAT, BOOLEAN, COMBO
  - Slider/Knob controls with configurable min/max ranges
  - Type conversion from input values
  - **Configure constant…** opens a centered form for the data type, default value, numeric bounds and precision, combo options, and conversion input.
- **UI Configuration Properties**:
  - `const_type`: Data type (STRING, INT, FLOAT (FLOAT2-FLOAT5), BOOLEAN, COMBO, SLIDER (SLIDER2-SLIDER5), KNOB (KNOB2-KNOB5))
  - `default_value`: Default constant value
  - `minimum`, `maximum`: Range bounds for numeric types
  - `values`: Semicolon-separated list for COMBO type
  - `input_enable`: Enable input slot for value conversion

#### 11. Any Switch [darkilNodes]
![Any Switch returning the second input with the first disabled](docs/images/node_switch_any.png)
- **Category**: darkilNodes/logic
- **Description**: Passes through the first input that is both connected and enabled. Tolerant like rgthree's Any Switch — it never errors when nothing is connected.
- **Features**:
  - Dynamic `any_*` inputs — a new slot appears once the last one is filled; extra empty slots are trimmed automatically.
  - A per-input checkbox in the right column: uncheck it to skip that input without disconnecting the upstream node.
  - On current ComfyUI builds, enabled inputs are evaluated top to bottom until one produces a value. `0` and empty strings count as values. Branches used only by the switch run on demand.
  - If nothing qualifies, the node outputs `None` instead of raising.
  - Any-type input and output (`*`) — accepts and forwards any data type.
- **Inputs**:
  - `any_1`, `any_2`, … (ANY): the values to switch between (added dynamically)
- **Outputs**:
  - `value` (ANY): the first enabled + connected input (or `None`)

#### 12. Show Any [darkilNodes]
![Show Any comparing text and images in A/B mode](docs/images/node_show_any.png)
- **Category**: darkilNodes/logic
- **Description**: A universal preview node that renders whatever is connected, chosen by the value's runtime type, and passes the value through unchanged on `value`.
- **Features** — renders by detected type:
  - **Text / number** — selectable, copyable text.
  - **JSON** (a dict, or a string that parses as JSON) — a collapsible tree with a **Tree / Raw** toggle.
  - **Boolean** — a large green check / red cross.
  - **Number list** (`[1, 2, 3]`, or a numeric-array string) — a read-only equalizer chart with value labels and auto-range.
  - **Matrix / list of lists** (`[[...], [...]]`) — stacked mini-equalizers, 10 per page with prev/next pagination.
  - **Image(s) / mask** — inline image preview(s); masks are shown as grayscale.
  - **Video** — an HTML `<video>` player.
  - **Audio** — an HTML `<audio>` player.
  - **Markdown** — rendered markdown (choose **Markdown** in the `view` combo).
  - Text / JSON / markdown / image / video panels **fill the node** as it is resized.
  - **History** keeps up to 20 values per node, including a pinned result.
  - **Compare results** with `A` to pin a baseline and `A/B` to compare it with the result selected in history. Scrub the divider for images or read the additions and removals for text and JSON.
  - **Use as reference** copies the selected image or batch item to a new or existing Temp loader, or to a configured Vault loader.
  - **The value survives a redraw.** Coming back to the browser tab, switching workflows, or anything else that makes the frontend rebuild the graph no longer blanks the node: the history is held outside the node, and the last value is written into the node itself, so it comes back after a page reload too. A value restored that way is labeled `restored` until the node runs again.
  - A new value never steals the view while an older one is on screen: the counter turns orange and `>|` goes back to the newest.
  - **Nothing has to leave with the workflow.** `x` in the bar forgets the saved copy along with the older entries, and the right-click menu has *forget the value saved in the workflow*, *forget it on every Show Any node* for the whole graph at once, and *stop keeping the value in the workflow*, after which the node saves nothing at all and its bar says `not saved`. That last one is the node property `showany_keep`, so the properties panel flips it too. The value on screen is left alone by all of them - that copy goes nowhere.
- **UI**:
  - **History bar** above the panel: `<` `>` step one value, `>|` jumps to the newest, `x` forgets everything except the value on screen, the copy stored in the workflow included. The middle of the bar shows the position and the time of the run.
  - `view` (COMBO, shown for strings): **Auto / Text / Markdown / JSON**. Auto shows a JSON tree, or an equalizer for numeric arrays, otherwise plain text.
- **Inputs**:
  - `source` (ANY, optional): the value to display
- **Outputs**:
  - `value` (ANY): the input passed through unchanged

#### 13. Case Of [darkilNodes]

![Case Of matching a scene name and expanding a variable in the result](docs/images/node_case_of.png)

Connect text, a number, a boolean or a combo value to `case_of`. The node compares values as text, using `true` and `false` for booleans. Add rules directly on the node and arrange them in priority order. The first matching rule supplies the result.

- **Equals** matches the entire value. **Contains** searches for a substring. **Regex** searches with a Python regular expression. Use anchors such as `^item-\d+$` to match the entire value.
- Connect Variable Builder, Advanced Variable Builder or Strings Joiner to `variable_1`, `variable_2`, and so on. Use one `name = value` assignment per line and `\n` as the Strings Joiner separator. String lists are accepted too. Later assignments overwrite earlier ones.
- Use `{{name}}` in a rule result or in `default_value`. An undefined name expands to an empty string. `default_value` is used when no rule matches.
- Choose STRING, INT, FLOAT, COMBO or BOOLEAN for the output. INT rounds down like Constant Setter. COMBO sends the resulting text to a combo input. BOOLEAN accepts `true/false`, `1/0`, `yes/no` and `on/off`.

### WAN Nodes

#### 1. I2V Encode with Middle Frame [darkilNodes]
![I2V Encode with Middle Frame](docs/images/node_wanvideowrapper_i2v_.png)
- **Category**: darkilNodes/wan
- **Description**: Clone of WanVideoWrapper's 'WanVideo ImageToVideo Encode' with added middle frame support. Built from code of other custom node projects.
- **Features**:
  - Accepts start_image, middle_image (optional), and end_image (optional)
  - middle_frame_ratio controls the position of the middle frame (0.0 = start, 1.0 = end)
  - middle_latent_strength controls the conditioning strength of the middle frame in latent space
  - motion_amplitude (>1.0) enhances inter-frame motion
  - Supports noise augmentation, tiled VAE encoding, and empty frame padding
- **Based on**:
  - [ComfyUI-Wan22FMLF](https://github.com/wallen0322/ComfyUI-Wan22FMLF)
  - [ComfyUI-PainterI2VforKJ](https://github.com/princepainter/ComfyUI-PainterI2VforKJ)
  - [ComfyUI-WanVideoWrapper](https://github.com/kijai/ComfyUI-WanVideoWrapper)
- **Inputs**:
  - `width`, `height`, `num_frames`
  - `noise_aug_strength`, `start_latent_strength`, `end_latent_strength`, `middle_latent_strength`
  - `middle_frame_ratio`, `motion_amplitude`, `force_offload`
  - `vae` (WANVAE)
  - `start_image`, `middle_image`, `end_image`
  - `clip_embeds`, `control_embeds`, `temporal_mask`, `extra_latents`
  - `tiled_vae`, `fun_or_fl2v_model`, `augment_empty_frames`, `empty_frame_pad_image`
- **Outputs**:
  - `image_embeds` (WANVIDIMAGE_EMBEDS)

#### 2. LoRA list for WanVideoWrapper by Kijai [darkilNodes]
![LoRA list for WanVideoWrapper by Kijai](docs/images/node_wan22.png)
- **Category**: darkilNodes/wan
- **Description**: Parses textual lists of LoRA definitions for WanVideoWrapper nodes by Kijai.
- **Features**:
  - Supports multiple input formats (newlines, semicolons, pipes)
  - Handles comments (both line and block style)
  - Low/high noise model targeting with prefixes
  - Block selection support
  - Merging of LoRAs for efficiency
  - Previous list merging capability
- **Input Format**:
  - `<LoRA name>[:<strength>]`
  - Prefixes: `l<<`, `l<`, `<low:`, `low:` for low-noise model, `h<<`, `h<`, `<high:`, `high:` for high-noise model
- **Special Features**:
  - Supports block comments `/* ... */` and line comments `// ...`
  - Optional merging of multiple LoRAs into a single tensor
  - Low-memory loading option
  - Automatic handling of missing files with error logging

### MiniMax H3 Nodes

#### 1. MiniMax H3 Multi Keyframe [darkilNodes]
- **Category**: darkilNodes/minimax
- **Description**: Anchors a batch of keyframes at specified points of the MiniMax H3 timeline. Returns conditioning, an AV latent and a model.
- **Requires**: a ComfyUI build with MiniMax H3 support (`comfy_extras/nodes_minimax_h3.py`, `comfy/ldm/minimax/model.py`).
- **Features**:
  - `middle_frames` takes a batch of images, one anchor per image
  - `middle_positions` holds one value per image, written as a 0.0-1.0 ratio or as an absolute frame index, or left empty to spread the anchors evenly
  - anchors are clamped to the interior of the clip, and the length is snapped up to the model's 17k+5 frame grid first
  - anchors reach the text encoder as `<Picture N>` in temporal order, so the first picture is the earliest frame
  - `keyframe_noise_aug` sets the condition strength of every anchor; 0.999 is the core value, lower blends noise into the anchors
  - the first and the last anchor are laid out exactly where the core node puts them
- Current ComfyUI builds place the anchors through the same native layout as Add Guide for MiniMax H3. Older first/last-only H3 builds use a compatibility wrapper on the returned model during sampling.
- Connect `clip`, `vae` and `model` as for the core node and pass the `model` output to the sampler or guider for compatibility across builds.
- **Inputs**:
  - `model` (MODEL), `clip` (CLIP), `vae` (VAE)
  - `prompt`, `width`, `height`, `length`
  - `middle_positions`, `position_units` (ratio / frames), `middle_fit` (cover / stretch), `keyframe_noise_aug`
  - `first_frame`, `last_frame`, `middle_frames` (IMAGE, all optional)
- **Outputs**:
  - `positive` (CONDITIONING), `latent` (LATENT), `model` (MODEL)
- **Notes**:
  - H3 was trained with first and last anchors (fl2va), so a middle anchor is outside that distribution. It does hold in practice - a marker drawn on the middle image shows up in the middle of the clip, with the motion around it staying consistent - but the further past three anchors it goes, the less trodden the ground.
  - Each extra anchor adds one condition segment to the packed sequence, about 1000 rows at 1344x768.
  - `keyframe_noise_aug` below 0.999 is the first knob to reach for when the model fights an anchor.

### Conditioning Nodes

#### 1. Krea2 Rebalance Equalizer [darkilNodes]
![Krea2 Rebalance Equalizer](docs/images/node_krea2_cond_rebalance.png)
- **Category**: darkilNodes/conditioning
- **Description**: Per-layer conditioning scaler for the Krea 2 (Qwen3-VL-4B, 12-layer tap) layout. Adjust the gain of each model tap layer with a built-in equalizer, then scale the whole conditioning by a multiplier.
- **Features**:
  - Horizontal equalizer with 12 vertical faders, one per Krea 2 tap layer (labeled 2, 5, 8, … 35), range −2.0 … 10.0
  - `multiplier` rendered as a matching horizontal slider (−10.0 … 10.0)
  - "Reset to defaults" button
  - Presets: save the current profile (multiplier + 12 weights) under a name, load it from a combo box, delete with the red ✖. Presets are stored server-side in `nodes/conditioning/krea2_eq_presets.json` (shared across browsers/workflows on the machine; no extra port — served by the existing ComfyUI server)
  - Fully custom-drawn UI with no external JS dependencies
- **Inputs**:
  - `conditioning` (CONDITIONING): the conditioning to rescale
  - `multiplier` (FLOAT): global scale applied to the whole conditioning
- **Outputs**:
  - `conditioning` (CONDITIONING): the rescaled conditioning
- **Based on**:
  - [ComfyUI-Conditioning-Rebalance](https://github.com/nova452/ComfyUI-ConditioningKrea2Rebalance) (Apache-2.0) — vendored scaling helpers, see `nodes/conditioning/THIRD_PARTY_LICENSES.txt`

### File Handling Nodes

#### 1. Files list from dir [darkilNodes]
![Files list from dir](docs/images/node_files_list.png)
- **Category**: darkilNodes/files
- **Description**: Lists files in a directory based on extension and sorting criteria.
- **Features**:
  - Supports glob patterns for file filtering
  - Multiple sorting options (by date, name, size)
  - Recursive subdirectory search capability
  - Configurable output format (with/without extensions, full paths)
- **Inputs**:
  - `folder_path` (STRING): Path to the directory to scan
  - `files_extension` (STRING): Extension filter; can be a simple extension (e.g., "png") or any glob pattern (e.g., "*.txt")
  - `sort_by` (COMBO): Sorting method – by date, name, size and their descending variants
  - `sub_foldres` (BOOLEAN): If true, search recursively in sub-folders
  - `keep_extensions` (BOOLEAN): Keep file extensions in the output names
  - `keep_full_path` (BOOLEAN): Return full absolute paths instead of just filenames
- **Outputs**:
  - `found_list` (STRING): List of file names/paths
  - `found_as_text` (STRING): Newline-separated string of all files
  - `last_filename` (STRING): Name/path of the last file after sorting
  - `first_filename` (STRING): Name/path of the first file after sorting
  - `files_count` (INT): Total number of files found

#### 2. Erase Metadata [darkilNodes]
- **Category**: darkilNodes/files
- **Description**: Takes the workflow, and every other tag, out of media that passes
  through it. One input, one output, and anything it does not recognise comes out
  exactly as it went in.
- **Read this part first, it decides whether the node is any use to you**: ComfyUI
  does not carry metadata along the links. An `IMAGE` or a `MASK` is a plain tensor,
  `AUDIO` is a waveform and a sample rate, `LATENT` is a tensor as well; none of them
  has anywhere to keep a workflow. The workflow is stamped on at save time, by the
  save node, out of hidden inputs the engine hands it straight from the request.
  Nothing standing upstream of a save node can prevent that. Put this node in front
  of `Save Image` and it will report in the console that there was nothing to remove,
  because there was not. If that is what you wanted, start ComfyUI with
  `--disable-metadata`: it switches the workflow off for every save node at once and
  costs nothing. For the same thing per workflow rather than per server, use
  `Save Image (no metadata)` below.
- **What it does work on**:
  - `VIDEO` - a video object is a wrapper around a real file, tags and all. Worse,
    saving one copies the tags of the source container into the new file, so a video
    that has been through ComfyUI once drags its old workflow along every time it is
    saved again. The node hands on a copy with the container and stream tags gone and
    leaves the file it was given alone.
  - **File names** - any `STRING` naming an existing media file, and any list or tuple
    of them, is cleaned where it lies; the path itself comes back unchanged. This is
    the case that covers images and audio, because the only moment their metadata
    exists is after the file has been written. Packs that hand you their output paths,
    VideoHelperSuite among them, plug straight in. A relative name is looked for in the
    folders ComfyUI writes to, and nowhere else.
  - **Bytes** - an encoded file passed around as `bytes` is cleaned in memory.
- **Formats it takes apart itself, copying the pixels through byte for byte**:
  - PNG - `tEXt`, `zTXt`, `iTXt`, `eXIf`, `tIME`, and anything parked after `IEND`
  - JPEG - EXIF, XMP, IPTC and comments; JFIF, the ICC profile and the Adobe marker
    stay, because dropping those changes the colours
  - WEBP - EXIF and XMP, still and animated, with the `VP8X` flags corrected
  - GIF - comment and application blocks, keeping the loop count so animations still loop
- **Formats it rewrites through a stream copy**, which is lossless but rebuilds the
  file: MP4, MOV, MKV, WEBM, AVI, FLV, TS, MP3, FLAC, WAV, OGG, OPUS, M4A, AAC
- **What it does not touch**: EXR, TIFF, and any container not on that list. A file it
  cannot parse, or one that is truncated, is left alone rather than guessed at.
- **Inputs**:
  - `value` (*): anything at all
- **Outputs**:
  - `value` (*): the same thing, cleaned wherever that was possible
- **Notes**:
  - Files are rewritten into a temporary copy and moved into place, so an interrupted
    run cannot leave you with half a file.
  - Running it twice costs nothing: the second pass finds no tags and does not rewrite.
  - What came out of each file is reported in the ComfyUI console, one line per file.

### Image Nodes

#### 1. Load Image (Temp) [darkilNodes]
![Load Image (Temp)](docs/images/node_load_temp_image.png)
- **Category**: darkilNodes/images
- **Description**: A Load Image whose uploads never reach `ComfyUI/input`. Files are stored in
  `ComfyUI/temp/darkil_temp_images/<bucket>/`, and ComfyUI wipes its whole temp folder both when
  the server starts and when it stops, so the images live exactly as long as the session does.
- **Features**:
  - Upload with a button, by dropping files on the node, or by pasting with ctrl+v
    or `Paste Image` in the node menu, several at a time
  - Prev / next arrows with a counter to step through the images of this node
  - Remove the selected image, or clear the node's whole set
  - Short image info right on the node: size, aspect ratio, format, colour mode, file size
  - Every node instance owns its bucket; a copy of the node shares the same one
- **Inputs**:
  - `image` (COMBO): The selected file, written the way ComfyUI writes image widget values:
    `darkil_temp_images/<bucket>/<name> [temp]`
- **Outputs**:
  - `image` (IMAGE): The decoded image, same conventions as the stock loader
  - `mask` (MASK): Inverted alpha channel, zeros when the image has none
  - `width` (INT), `height` (INT): Pixel size
  - `aspect_ratio` (FLOAT): Width divided by height
  - `aspect_ratio_text` (STRING): The readable form, for example `16:9` or `1.85:1`
  - `format` (STRING): PNG, JPEG, WEBP and so on
  - `info` (STRING): The one line summary shown on the node
  - `help` (STRING): The node help text
- **Note**: After a server restart the temporary files are gone. The node reports the missing file
  and you upload it again.
- **Mask editor**: works on this node. It saves what you paint into `ComfyUI/input` - its own
  behaviour, not something the node controls - and points the node at that copy, so the one image
  you masked does outlive the session. The node says `edited copy, from the input folder` while
  that is what it is pointing at.

#### 2. Load Image (Encrypted Vault) [darkilNodes]
![Load Image (Encrypted Vault)](docs/images/node_load_img_sec_unlocked.png)
- **Category**: darkilNodes/images
- **Description**: Reads images out of a password protected container kept in `ComfyUI/input`.
  One file holds many images, and without the password nothing in it is readable: not the pixels,
  not the file names, not the catalogue itself.
- **Features**:
  - AES-256-CTR with an HMAC-SHA256 tag on every block; the key comes from the password through
    PBKDF2-HMAC-SHA256 with 200000 iterations
  - The password is typed in a dialog and turned into a key that lives only in the running ComfyUI
    process. It is never written to the workflow, to a file, or to the log
  - A lock button forgets the key straight away; restarting ComfyUI forgets it too
  - Add images with a button, by dropping them on the node, or by pasting with ctrl+v
    or `Paste Image` in the node menu; pasting into a locked vault asks for the password first
  - Encrypted thumbnails are stored alongside each image, so browsing does not decrypt full images
  - Short image info right on the node: size, aspect ratio, format, colour mode, file size
  - Adding an image never rewrites what is already in the file; deleting one leaves a gap that is
    reclaimed automatically once gaps pass a quarter of the file
- **Inputs**:
  - `vault_file` (STRING): Name of the container inside `ComfyUI/input`
  - `entry_id` (STRING): Which image is selected, set by the node UI and hidden on the node
- **Outputs**: the same set as Load Image (Temp) above
- **Dependencies**: none required. It uses `cryptography` or `pycryptodome` when either is installed,
  and falls back to a built-in pure Python AES otherwise, which is correct but roughly a megabyte a
  second. All three write the same file format, so a vault moves between machines either way.
- **Mask editor**: works, and the round trip stays inside the vault. The editor reads the URL the
  node is showing, which is this pack's own and decrypts the entry on the way out - the pixels exist
  in memory and in the browser, never as a file on disk. What the editor then saves as a plain PNG
  in `ComfyUI/input` is ComfyUI's own doing and cannot be switched off, so the node takes it right
  back: the file is read, stored as a new encrypted entry `<original>_masked.png`, and its four
  scratch files are deleted. The original entry is left alone.

- **Note on the password in transit**: it travels from the browser to ComfyUI over the same
  connection every other request uses. On a local ComfyUI that is fine. A ComfyUI published on a
  network without TLS sends it in the clear. There is also no password recovery: lose it and the
  images are gone.

Naming a container that is not there yet is how you make one - `unlock` offers to create it:

![Vault file not found](docs/images/node_load_img_sec_locked.png)

![Creating a vault](docs/images/node_load_img_sec_make.png)

After that, and after every restart, the node asks for the password once:

![Unlocking a vault](docs/images/node_load_img_sec_pswd.png)

#### 3. Save Image (no metadata) [darkilNodes]
![Save Image (no metadata)](docs/images/node_save_img_wo_meta.png)
- **Category**: darkilNodes/images
- **Description**: Saves images to the output folder with nothing in them but the
  picture: no prompt, no workflow, no EXIF.
- **How it manages that**: the stock save node asks the engine for the hidden
  `PROMPT` and `EXTRA_PNGINFO` inputs and writes them into the file. This one never
  asks for them, so there is nothing to write even by accident. The encoded bytes
  then go through the same stripper `Erase Metadata` uses, so anything the encoder
  added on its own is taken out as well; when that happens it is reported in the
  console, because it means the encoder did something the node did not expect.
- **Everything else works like the stock node**: the same `filename_prefix`
  formatting including `%date:yyyy-MM-dd%` and `subfolder/name`, the same counter,
  the same `%batch_num%`, and the images come out of the node again so it can sit in
  the middle of a chain rather than only at the end.
- **Inputs**:
  - `images` (IMAGE): the images to save
  - `filename_prefix` (STRING): prefix for the file name, subfolders allowed
  - `format` (COMBO): `png`, `jpeg` or `webp`. PNG and WEBP keep an alpha channel,
    JPEG drops it
  - `quality` (INT, 1-100): JPEG and WEBP only, ignored for PNG. 100 makes WEBP
    lossless, which keeps alpha exactly and still beats PNG on size
- **Outputs**:
  - `images` (IMAGE): the same images, so the node can be chained
- **Note**: JPEG keeps its `APP0`/JFIF segment, which carries the pixel density and
  is not metadata about the picture's origin. Nothing else survives.

## Installation

1. Clone or download this repository into your ComfyUI custom_nodes folder:
   ```
   cd ComfyUI/custom_nodes
   git clone https://github.com/pytraveler/comfyui-darkil-nodes.git
   ```

2. Restart ComfyUI to load the new nodes.

## Usage Examples

### LoRA Management Example
```
Wan22VideoLoraListBuilder → WanVideoSetLoRAs (Kijai)
```

## License

MIT License for the package as a whole — see the LICENSE file for details.

**Component exceptions** (derivative works under their upstream licenses):

- `web/js/multi_set_get.js` (Multi Set / Multi Get / Multi Get AIO) is licensed
  under **GPL-3.0**, derived from
  [ComfyUI-KJNodes](https://github.com/kijai/ComfyUI-KJNodes) (© kijai and
  contributors). Full text: `web/js/LICENSE.GPL-3.0.txt`.
- `nodes/conditioning/rebalance_core.py` — Apache-2.0, see
  `nodes/conditioning/THIRD_PARTY_LICENSES.txt`.
- `nodes/wan/i2v_encode_middle.py` — adapts Apache-2.0 code from WanVideoWrapper
  and related projects (see the node's "Based on" list above).

See the "Component licenses" section of the LICENSE file for the full list.
