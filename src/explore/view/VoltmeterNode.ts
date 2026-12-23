import { Vector2 } from "scenerystack/dot";
import { Shape } from "scenerystack/kite";
import { type ModelViewTransform2, StringUtils } from "scenerystack/phetcommon";
import {
  Circle,
  HBox,
  KeyboardListener,
  Node,
  type NodeOptions,
  Path,
  Rectangle,
  RichDragListener,
  Text,
  VBox,
} from "scenerystack/scenery";
import { EraserButton } from "scenerystack/scenery-phet";
import { RectangularPushButton } from "scenerystack/sun";
import { REMOVE_ITEM_HOTKEY_DATA } from "../../common/ElectricFieldMapperHotkeyData.js";
import { asVoltageScale } from "../../common/model/FieldDisplayOptions.js";
import ElectricFieldMapperColors from "../../ElectricFieldMapperColors.js";
import { VOLTMETER_CROSSHAIR_RADIUS, VOLTMETER_NODE_SETTINGS } from "../../ElectricFieldMapperConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { ExploreModel } from "../model/ExploreModel.js";
import { electricPotential, potentialSaturation } from "../model/FieldPhysics.js";
import { lineRefusalStringProperty } from "./lineStrings.js";
import { potentialCSS } from "./potentialColor.js";
import { readVoltmeter } from "./readings.js";

const R = VOLTMETER_CROSSHAIR_RADIUS;
const BODY_WIDTH: number = VOLTMETER_NODE_SETTINGS.BODY_WIDTH;

/** Crosshair ring and the mount below it; the origin is the measuring point. */
function createCrosshair(): { node: Node; ring: Circle } {
  const ring = new Circle(R, {
    lineWidth: VOLTMETER_NODE_SETTINGS.RING_LINE_WIDTH,
    stroke: ElectricFieldMapperColors.voltmeterCrosshairColorProperty,
  });
  const crosshair = new Path(new Shape().moveTo(-R, 0).lineTo(R, 0).moveTo(0, -R).lineTo(0, R), {
    stroke: ElectricFieldMapperColors.voltmeterCrosshairColorProperty,
  });
  const mount = new Rectangle(-0.2 * R, R, 0.4 * R, 0.4 * R, {
    fill: ElectricFieldMapperColors.voltmeterCrosshairColorProperty,
  });
  return { node: new Node({ children: [mount, ring, crosshair] }), ring };
}

function createBody(content: Node): Node {
  const background = new Rectangle(
    0,
    0,
    BODY_WIDTH,
    Math.max(40, content.height + 16),
    VOLTMETER_NODE_SETTINGS.BACKGROUND_CORNER_X,
    VOLTMETER_NODE_SETTINGS.BACKGROUND_CORNER_Y,
    {
      fill: ElectricFieldMapperColors.voltmeterBodyColorProperty,
      stroke: ElectricFieldMapperColors.voltmeterBodyStrokeColorProperty,
      lineWidth: VOLTMETER_NODE_SETTINGS.BACKGROUND_LINE_WIDTH,
      centerX: 0,
      top: VOLTMETER_NODE_SETTINGS.BACKGROUND_TOP_FACTOR * R,
    },
  );
  content.center = background.center;
  return new Node({ children: [background, content] });
}

/** A small pencil, drawn tip-down-left, for the "plot equipotential" button. */
function createPencilIcon(): Node {
  const body = new Rectangle(
    0,
    VOLTMETER_NODE_SETTINGS.BODY_Y,
    VOLTMETER_NODE_SETTINGS.BODY_WIDTH_SEGMENT_2,
    VOLTMETER_NODE_SETTINGS.BODY_HEIGHT,
    {
      fill: ElectricFieldMapperColors.pencilBodyColorProperty,
      stroke: ElectricFieldMapperColors.pencilOutlineColorProperty,
      lineWidth: 1,
    },
  );
  const eraser = new Rectangle(
    VOLTMETER_NODE_SETTINGS.ERASER_X,
    VOLTMETER_NODE_SETTINGS.ERASER_Y,
    VOLTMETER_NODE_SETTINGS.ERASER_WIDTH,
    VOLTMETER_NODE_SETTINGS.ERASER_HEIGHT,
    {
      fill: ElectricFieldMapperColors.pencilEraserColorProperty,
      stroke: ElectricFieldMapperColors.pencilOutlineColorProperty,
      lineWidth: 1,
    },
  );
  const tip = new Path(
    new Shape()
      .moveTo(0, VOLTMETER_NODE_SETTINGS.TIP_Y)
      .lineTo(VOLTMETER_NODE_SETTINGS.TIP_X, 0)
      .lineTo(0, VOLTMETER_NODE_SETTINGS.TIP_Y_SEGMENT_2)
      .close(),
    {
      fill: ElectricFieldMapperColors.pencilTipColorProperty,
      stroke: ElectricFieldMapperColors.pencilOutlineColorProperty,
      lineWidth: 1,
    },
  );
  const lead = new Path(
    new Shape()
      .moveTo(VOLTMETER_NODE_SETTINGS.LEAD_X, VOLTMETER_NODE_SETTINGS.LEAD_Y)
      .lineTo(VOLTMETER_NODE_SETTINGS.LEAD_X_SEGMENT_2, 0)
      .lineTo(VOLTMETER_NODE_SETTINGS.LEAD_X, VOLTMETER_NODE_SETTINGS.LEAD_Y_SEGMENT_2)
      .close(),
    {
      fill: ElectricFieldMapperColors.pencilLeadColorProperty,
    },
  );
  return new Node({ children: [body, eraser, tip, lead], rotation: -Math.PI / 4 });
}

/** Static picture of the voltmeter for the toolbox. */
export function createVoltmeterIcon(options?: NodeOptions): Node {
  const { node } = createCrosshair();
  const body = createBody(
    new Rectangle(
      0,
      0,
      BODY_WIDTH - 24,
      VOLTMETER_NODE_SETTINGS.BODY_HEIGHT_SEGMENT_2,
      VOLTMETER_NODE_SETTINGS.BODY_CORNER_X,
      VOLTMETER_NODE_SETTINGS.BODY_CORNER_Y,
      {
        fill: ElectricFieldMapperColors.voltmeterReadoutBackgroundColorProperty,
        stroke: ElectricFieldMapperColors.voltmeterReadoutTextColorProperty,
      },
    ),
  );
  return new Node({ children: [node, body], ...options });
}

export type VoltmeterNodeCallbacks = {
  /** A pointer drag ended; `dropped` is false when it was cancelled or interrupted instead of released. */
  release: (dropped: boolean) => void;
  /** Delete or Backspace was pressed. */
  remove: () => void;
};

/**
 * Draggable electric potential sensor. The crosshair ring is tinted with the voltage-map colour,
 * the readout shows V at the crosshair, and the buttons plot or erase equipotential lines.
 */
export class VoltmeterNode extends Node {
  public readonly dragListener: RichDragListener;
  /**
   * The focusable, draggable part (crosshair, body, readout). The buttons sit beside it rather than
   * inside it, so keys pressed on a focused button never start a keyboard drag of the voltmeter.
   */
  public readonly dragHandle: Node;
  /** Announces the current reading to screen readers. */
  public readonly announceReading: () => void;

  public constructor(model: ExploreModel, mvt: ModelViewTransform2, callbacks: VoltmeterNodeCallbacks) {
    const strings = StringManager.getInstance();
    const a11y = strings.getExploreA11yStrings();
    const ui = strings.getUiStrings();
    super();
    const dragHandle = new Node({
      cursor: "grab",
      tagName: "div",
      focusable: true,
      focusHighlight: Shape.circle(0, 0, R + 5),
      accessibleName: a11y.controls.voltmeterStringProperty,
      accessibleHelpText: a11y.controls.moveVoltmeterStringProperty,
    });
    this.dragHandle = dragHandle;

    const { node: crosshair, ring } = createCrosshair();
    const title = new Text(ui.voltmeterStringProperty, {
      font: "bold 13px sans-serif",
      fill: ElectricFieldMapperColors.voltmeterTitleColorProperty,
      maxWidth: BODY_WIDTH - VOLTMETER_NODE_SETTINGS.TITLE_MAX_WIDTH_OFFSET,
    });
    const readout = new Text("", {
      font: "14px sans-serif",
      fill: ElectricFieldMapperColors.voltmeterReadoutTextColorProperty,
      maxWidth: BODY_WIDTH - VOLTMETER_NODE_SETTINGS.READOUT_MAX_WIDTH_OFFSET,
    });
    const readoutBackground = new Rectangle(
      0,
      0,
      BODY_WIDTH - 24,
      VOLTMETER_NODE_SETTINGS.READOUT_BACKGROUND_HEIGHT,
      VOLTMETER_NODE_SETTINGS.READOUT_BACKGROUND_CORNER_X,
      VOLTMETER_NODE_SETTINGS.READOUT_BACKGROUND_CORNER_Y,
      {
        fill: ElectricFieldMapperColors.voltmeterReadoutBackgroundColorProperty,
        stroke: ElectricFieldMapperColors.voltmeterReadoutTextColorProperty,
      },
    );
    const readoutBox = new Node({ children: [readoutBackground, readout] });
    const clearButton = new EraserButton({
      baseColor: ElectricFieldMapperColors.voltmeterButtonColorProperty,
      iconWidth: 20,
      accessibleName: a11y.controls.clearEquipotentialsStringProperty,
      listener: () => {
        model.clearEquipotentials();
        clearButton.addAccessibleContextResponse(a11y.responses.equipotentialsClearedStringProperty);
      },
    });
    const plotButton = new RectangularPushButton({
      baseColor: ElectricFieldMapperColors.voltmeterButtonColorProperty,
      content: createPencilIcon(),
      xMargin: VOLTMETER_NODE_SETTINGS.PLOT_BUTTON_X_MARGIN,
      yMargin: VOLTMETER_NODE_SETTINGS.PLOT_BUTTON_Y_MARGIN,
      accessibleName: a11y.controls.plotEquipotentialStringProperty,
      listener: () => {
        const result = model.addEquipotentialAtVoltmeter();
        plotButton.addAccessibleContextResponse(
          result === "added" ? a11y.responses.equipotentialPlottedStringProperty : lineRefusalStringProperty(result),
        );
      },
    });
    const buttons = new HBox({ spacing: VOLTMETER_NODE_SETTINGS.BUTTONS_SPACING, children: [clearButton, plotButton] });
    // Lay the body out around a placeholder, then put the real buttons over it as a sibling of the handle.
    const buttonSpace = new Rectangle(0, 0, buttons.width, buttons.height);
    const body = createBody(
      new VBox({ spacing: VOLTMETER_NODE_SETTINGS.BODY_SPACING, children: [title, readoutBox, buttonSpace] }),
    );
    buttons.translation = buttonSpace.localToGlobalPoint(Vector2.ZERO).minus(body.localToGlobalPoint(Vector2.ZERO));
    dragHandle.children = [crosshair, body];
    this.children = [dragHandle, buttons];

    const update = (): void => {
      const position = model.voltmeterPositionProperty.value;
      this.translation = mvt.modelToViewPosition(position);
      const charges = model.getSnapshot();
      const potential = electricPotential(charges, position);
      readout.string = readVoltmeter(model);
      readout.center = readoutBackground.center;
      const saturation = potentialSaturation(
        asVoltageScale(model.voltageScaleProperty.value),
        charges,
        model.fieldBoundsProperty.value,
      );
      ring.fill = potentialCSS(potential, 0.5, saturation);
      plotButton.enabled = charges.length > 0;
    };
    model.voltmeterPositionProperty.link(update);
    model.changeCountProperty.lazyLink(update);
    model.voltageScaleProperty.link(update);
    model.fieldBoundsProperty.link(update);
    ElectricFieldMapperColors.playAreaColorProperty.lazyLink(update);
    ElectricFieldMapperColors.potentialPositiveColorProperty.lazyLink(update);
    ElectricFieldMapperColors.potentialNegativeColorProperty.lazyLink(update);

    // Announce the reading once released; changing PDOM content mid-drag would interrupt a keyboard drag.
    this.announceReading = (): void => {
      if (model.voltmeterActiveProperty.value) {
        dragHandle.addAccessibleObjectResponse(
          StringUtils.fillIn(a11y.responses.voltmeterReadingStringProperty.value, { value: readVoltmeter(model) }),
        );
      }
    };
    this.dragListener = new RichDragListener({
      positionProperty: model.voltmeterPositionProperty,
      transform: mvt,
      // Grabbing the body keeps the crosshair offset rather than snapping it to the pointer. The offset
      // is measured on this whole node, which carries the translation, not on the inner handle.
      dragListenerOptions: {
        targetNode: this,
        end: (event) => {
          callbacks.release(event !== null);
          this.announceReading();
        },
      },
      keyboardDragListenerOptions: {
        dragSpeed: 90,
        shiftDragSpeed: 30,
        mapPosition: (position) => model.settlePosition(position),
        end: this.announceReading,
      },
    });
    dragHandle.addInputListener(this.dragListener);
    dragHandle.addInputListener(
      new KeyboardListener({
        keyStringProperties: REMOVE_ITEM_HOTKEY_DATA.keyStringProperties,
        fire: callbacks.remove,
      }),
    );
    model.voltmeterActiveProperty.link((active) => {
      // Putting the voltmeter away mid-drag (Delete, toolbox, reset) must end that drag cleanly.
      if (!active) {
        this.interruptSubtreeInput();
      }
      this.visible = active;
    });
  }
}
