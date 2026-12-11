from .nodes.global_utils import class_name_to_node_name as as_node_name

from .nodes.text.strings_joiner import StringsJoiner
from .nodes.text.variable_builder import TextVariableBuilder
from .nodes.text.advanced_variable_builder import AdvancedVariableBuilder
from .nodes.text.prompt_builder import SimplePromptBuilder
from .nodes.text.simple import (
    TextIsEmpty,
    TextNotEmpty,
    TextLinesCount,
)


from .nodes.logic.multi_toggles import MultiToggles
from .nodes.logic.custom_combo import CustomCombo
from .nodes.logic.constant_setter import ConstantSetter
from .nodes.logic.any_switch import AnySwitch
from .nodes.logic.case_of import CaseOf
from .nodes.logic.show_any import ShowAny
from .nodes.logic.model_load_later import (
    UNETLoaderLater,
    CLIPLoaderLater,
    DualCLIPLoaderLater,
    VAELoaderLater,
)

from .nodes.wan.wan22_lora_list_builder import Wan22VideoLoraListBuilder
from .nodes.wan.i2v_encode_middle import WanVideoI2VEncodeMiddle

from .nodes.minimax.h3_multi_keyframe import MiniMaxH3MultiKeyframe

from .nodes.conditioning.krea2_rebalance_eq import Krea2RebalanceEqualizer
from .nodes.conditioning import presets as _krea2_eq_presets  # registers HTTP routes

from .nodes.files.files_list import FilesList
from .nodes.files.erase_metadata import EraseMetadata

from .nodes.images.temp_image_loader import TempImageLoader
from .nodes.images.vault_image_loader import VaultImageLoader
from .nodes.images.save_image_clean import SaveImageNoMeta
from .nodes.images import routes as _images_routes  # registers HTTP routes


NODE_CLASS_MAPPINGS = {
    # TEXTS
    as_node_name(StringsJoiner): StringsJoiner,
    as_node_name(TextVariableBuilder): TextVariableBuilder,
    as_node_name(AdvancedVariableBuilder): AdvancedVariableBuilder,
    as_node_name(SimplePromptBuilder): SimplePromptBuilder,
    as_node_name(TextIsEmpty): TextIsEmpty,
    as_node_name(TextNotEmpty): TextNotEmpty,
    as_node_name(TextLinesCount): TextLinesCount,
    
    # LOGIC
    as_node_name(MultiToggles): MultiToggles,
    as_node_name(CustomCombo): CustomCombo,
    as_node_name(ConstantSetter): ConstantSetter,
    as_node_name(AnySwitch): AnySwitch,
    as_node_name(CaseOf): CaseOf,
    as_node_name(ShowAny): ShowAny,
    as_node_name(UNETLoaderLater): UNETLoaderLater,
    as_node_name(CLIPLoaderLater): CLIPLoaderLater,
    as_node_name(DualCLIPLoaderLater): DualCLIPLoaderLater,
    as_node_name(VAELoaderLater): VAELoaderLater,
    
    # WAN
    as_node_name(Wan22VideoLoraListBuilder): Wan22VideoLoraListBuilder,
    as_node_name(WanVideoI2VEncodeMiddle): WanVideoI2VEncodeMiddle,

    # MINIMAX
    as_node_name(MiniMaxH3MultiKeyframe): MiniMaxH3MultiKeyframe,

    # CONDITIONING
    as_node_name(Krea2RebalanceEqualizer): Krea2RebalanceEqualizer,

    # FILES
    as_node_name(FilesList): FilesList,
    as_node_name(EraseMetadata): EraseMetadata,

    # IMAGES
    as_node_name(TempImageLoader): TempImageLoader,
    as_node_name(VaultImageLoader): VaultImageLoader,
    as_node_name(SaveImageNoMeta): SaveImageNoMeta,
}


NODE_DISPLAY_NAME_MAPPINGS = {
    # TEXTS
    as_node_name(StringsJoiner): "Strings Joiner [darkilNodes]",
    as_node_name(TextVariableBuilder): "Variable builder [darkilNodes]",
    as_node_name(AdvancedVariableBuilder): "Advanced variable builder [darkilNodes]",
    as_node_name(SimplePromptBuilder): "Dynamic prompt builder [darkilNodes]",
    as_node_name(TextIsEmpty): "Text is empty [darkilNodes]",
    as_node_name(TextNotEmpty): "Text not empty [darkilNodes]",
    as_node_name(TextLinesCount): "Text lines count [darkilNodes]",
    
    # LOGIC
    as_node_name(MultiToggles): "Multi toggles [darkilNodes]",
    as_node_name(CustomCombo): "Custom combo box [darkilNodes]",
    as_node_name(ConstantSetter): "Constant Setter [darkilNodes]",
    as_node_name(AnySwitch): "Any Switch [darkilNodes]",
    as_node_name(CaseOf): "Case Of [darkilNodes]",
    as_node_name(ShowAny): "Show Any [darkilNodes]",
    as_node_name(UNETLoaderLater): "Diffusion Model Load Later [darkilNodes]",
    as_node_name(CLIPLoaderLater): "CLIP Load Later [darkilNodes]",
    as_node_name(DualCLIPLoaderLater): "DualCLIP Load Later [darkilNodes]",
    as_node_name(VAELoaderLater): "VAE Load Later [darkilNodes]",

    # WAN
    as_node_name(Wan22VideoLoraListBuilder): "LoRA list for WanVideoWrapper by Kijai [darkilNodes]",
    as_node_name(WanVideoI2VEncodeMiddle): "I2V Encode with Middle Frame [darkilNodes]",

    # MINIMAX
    as_node_name(MiniMaxH3MultiKeyframe): "MiniMax H3 Multi Keyframe [darkilNodes]",

    # CONDITIONING
    as_node_name(Krea2RebalanceEqualizer): "Krea2 Rebalance Equalizer [darkilNodes]",

    # FILES
    as_node_name(FilesList): "Files list from dir [darkilNodes]",
    as_node_name(EraseMetadata): "Erase Metadata [darkilNodes]",

    # IMAGES
    as_node_name(TempImageLoader): "Load Image (Temp) [darkilNodes]",
    as_node_name(VaultImageLoader): "Load Image (Encrypted Vault) [darkilNodes]",
    as_node_name(SaveImageNoMeta): "Save Image (no metadata) [darkilNodes]",
}

WEB_DIRECTORY = "./web/js"


__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
