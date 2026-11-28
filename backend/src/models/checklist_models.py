"""Strict Pydantic v2 data models mirroring Reonic's checklist.types.ts 1:1."""

from __future__ import annotations

from enum import Enum
from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field


class ChecklistContractModel(BaseModel):
    """Base contract model enforcing strict field validation."""

    model_config = ConfigDict(extra="forbid")


class ChecklistParentType(str, Enum):
    """Project stage in which a Reonic checklist template is filled out."""

    h360Request = "h360Request"
    h360Offer = "h360Offer"
    h360Installation = "h360Installation"
    b360Request = "b360Request"
    b360Offer = "b360Offer"
    b360Installation = "b360Installation"
    electricalRequest = "electricalRequest"
    electricalOffer = "electricalOffer"
    electricalInstallation = "electricalInstallation"


class AllowedAttachmentType(str, Enum):
    """Permitted upload file kinds for an ImagePart slot."""

    Image = "Image"
    Pdf = "Pdf"
    Video = "Video"
    Both = "Both"
    All = "All"


class SolarComponentType(str, Enum):
    """Planned solar, storage, wallbox, and heat-pump component categories."""

    Module = "Module"
    AccessoryToModule = "AccessoryToModule"
    ModuleFrameConstruction = "ModuleFrameConstruction"
    Inverter = "Inverter"
    AccessoryToInverter = "AccessoryToInverter"
    Microinverter = "Microinverter"
    Optimizer = "Optimizer"
    VirtualBattery = "VirtualBattery"
    BatteryStorage = "BatteryStorage"
    AccessoryToBatteryStorage = "AccessoryToBatteryStorage"
    AllInOneEnergyStorageSystem = "AllInOneEnergyStorageSystem"
    Wallbox = "Wallbox"
    AccessoryToWallbox = "AccessoryToWallbox"
    Heatpump = "Heatpump"
    AirHeatpump = "AirHeatpump"
    WarmwaterHeatpump = "WarmwaterHeatpump"
    AccessoryToHeatpump = "AccessoryToHeatpump"
    HeatingStorage = "HeatingStorage"
    WarmwaterStorage = "WarmwaterStorage"
    HeatingRod = "HeatingRod"
    Radiator = "Radiator"
    IndoorUnitAirHeatpump = "IndoorUnitAirHeatpump"
    ServiceFee = "ServiceFee"
    InstallationFee = "InstallationFee"
    McsMountingSystem = "McsMountingSystem"
    HeatpumpPipe = "HeatpumpPipe"
    Other = "Other"


class SolarOptionComponentDrawType(str, Enum):
    """Visual layer categories rendered by PlannedLayout checklist items."""

    Chimney = "Chimney"
    Dormer = "Dormer"
    FullDormer = "FullDormer"
    TriangleLeft = "TriangleLeft"
    TriangleRight = "TriangleRight"
    Roof = "Roof"
    CustomBackgroundImage = "CustomBackgroundImage"
    PanelArea = "PanelArea"
    PanelAreaHorizontal = "PanelAreaHorizontal"
    PanelAreaHorizontalTwoSided = "PanelAreaHorizontalTwoSided"
    Measurement = "Measurement"
    NoPanelArea = "NoPanelArea"
    NoPanelAreaPolygon = "NoPanelAreaPolygon"
    Tree = "Tree"
    Window = "Window"
    BackgroundImage = "BackgroundImage"
    Panel = "Panel"
    HeatPump = "HeatPump"
    Parcel = "Parcel"
    String = "String"
    Inverter = "Inverter"
    Microinverter = "Microinverter"


SigningPersonType = Literal["User", "Customer", "Other"]

ChecklistItemType = Literal[
    "Checkbox",
    "Radio",
    "Image",
    "Freetext",
    "Signature",
    "Title",
    "Description",
    "PlannedLayout",
    "Datasheets",
    "ComponentList",
    "CircuitPlan",
]


class PartFilledCondition(ChecklistContractModel):
    """Condition checking whether an earlier item's part matches ``filled``."""

    type: Literal["partFilled"] = "partFilled"
    filled: bool
    itemId: str
    partId: str


class ConditionalAction(ChecklistContractModel):
    """Visibility rule showing or hiding a block, segment, or item."""

    action: Literal["show", "hide"]
    condition: PartFilledCondition


class CheckboxPart(ChecklistContractModel):
    """Single independently checkable option inside a CheckboxItem."""

    id: str
    text: str
    required: bool


class RadioPart(ChecklistContractModel):
    """Single selectable option inside a RadioItem."""

    id: str
    text: str


class ImagePart(ChecklistContractModel):
    """Single upload slot inside an ImageItem."""

    id: str
    title: str
    description: str
    required: bool
    maxAttachments: int = Field(ge=1, le=50)
    allowedAttachmentType: AllowedAttachmentType


class _ItemBase(ChecklistContractModel):
    """Shared identifier and optional visibility rule across all checklist items."""

    id: str
    conditionalAction: Optional[ConditionalAction] = None


class CheckboxItem(_ItemBase):
    """Checkboxes ticked off independently, where each part is a task."""

    type: Literal["Checkbox"] = "Checkbox"
    title: str
    description: str
    parts: list[CheckboxPart]


class RadioItem(_ItemBase):
    """Single-choice question rendered as radio buttons or dropdown."""

    type: Literal["Radio"] = "Radio"
    title: str
    description: str
    required: bool
    isDropdown: bool
    parts: list[RadioPart]


class ImageItem(_ItemBase):
    """Upload slots for photos, PDFs, or videos."""

    type: Literal["Image"] = "Image"
    title: str
    description: str
    parts: list[ImagePart]


class FreetextItem(_ItemBase):
    """Open Markdown or single-line text answer."""

    type: Literal["Freetext"] = "Freetext"
    title: str
    description: str
    required: bool
    rows: int
    isSingleLine: bool


class SignatureItem(_ItemBase):
    """Human device signature item — never derived from AI-collected data."""

    type: Literal["Signature"] = "Signature"
    title: str
    description: str
    required: bool
    locksSegment: bool
    signingPersonType: SigningPersonType


class TitleItem(_ItemBase):
    """Display-only section heading item."""

    type: Literal["Title"] = "Title"
    title: str


class DescriptionItem(_ItemBase):
    """Display-only explanatory instruction item."""

    type: Literal["Description"] = "Description"
    title: str
    description: str


class PlannedLayoutItem(_ItemBase):
    """Display-only planned roof layout item."""

    type: Literal["PlannedLayout"] = "PlannedLayout"
    title: str
    itemsToShow: list[SolarOptionComponentDrawType]


class DatasheetsItem(_ItemBase):
    """Display-only datasheets, warranties, and instructions item."""

    type: Literal["Datasheets"] = "Datasheets"
    title: str
    datasheetItemsToShow: list[SolarComponentType]
    warrantyItemsToShow: list[SolarComponentType]
    instructionItemsToShow: list[SolarComponentType]


class ComponentListItem(_ItemBase):
    """Display-only planned component list item."""

    type: Literal["ComponentList"] = "ComponentList"
    title: str
    itemsToShow: list[SolarComponentType]


class CircuitPlanItem(_ItemBase):
    """Display-only planned electrical circuit diagram item."""

    type: Literal["CircuitPlan"] = "CircuitPlan"
    title: str


ChecklistItem = Annotated[
    Union[
        CheckboxItem,
        RadioItem,
        ImageItem,
        FreetextItem,
        SignatureItem,
        TitleItem,
        DescriptionItem,
        PlannedLayoutItem,
        DatasheetsItem,
        ComponentListItem,
        CircuitPlanItem,
    ],
    Field(discriminator="type"),
]


class ChecklistSegment(ChecklistContractModel):
    """Ordered group of checklist items completed together as a segment."""

    name: str
    textColor: str
    backgroundColor: str
    conditionalAction: Optional[ConditionalAction] = None
    items: list[ChecklistItem]


class ChecklistBlock(ChecklistContractModel):
    """Top-level section of a checklist containing ordered segments."""

    name: str
    textColor: str
    backgroundColor: str
    conditionalAction: Optional[ConditionalAction] = None
    segments: list[ChecklistSegment]


class Checklist(ChecklistContractModel):
    """Reonic checklist template root containing ordered blocks."""

    name: Optional[str] = None
    type: ChecklistParentType
    blocks: list[ChecklistBlock]
