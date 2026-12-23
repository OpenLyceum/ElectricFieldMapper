import { DerivedProperty, Multilink, type TReadOnlyProperty } from "scenerystack/axon";
import { Vector2, type Vector2Property } from "scenerystack/dot";
import { type EmptySelfOptions, optionize } from "scenerystack/phet-core";
import { ModelViewTransform2, StringUtils } from "scenerystack/phetcommon";
import {
  DragListener,
  HBox,
  KeyboardListener,
  Node,
  PressListener,
  type PressListenerEvent,
  Rectangle,
  RichText,
  Text,
  VBox,
} from "scenerystack/scenery";
import {
  BackgroundNode,
  InfoButton,
  MeasuringTapeNode,
  type MeasuringTapeUnits,
  ResetAllButton,
} from "scenerystack/scenery-phet";
import { ScreenView, type ScreenViewOptions } from "scenerystack/sim";
import { Checkbox, ComboBox, RectangularPushButton } from "scenerystack/sun";
import { Utterance } from "scenerystack/utterance-queue";
import { ChargeRepresentationNode } from "../../common/ChargeRepresentationNode.js";
import {
  ELECTRIC_FIELD_MAPPER_COMBO_BOX_OPTIONS,
  FLAT_BUTTON_APPEARANCE_OPTIONS,
  FLAT_PANEL_PUSH_BUTTON_OPTIONS,
  FLAT_RESET_ALL_BUTTON_OPTIONS,
  LIGHT_SURFACE_TEXT_FILL,
} from "../../common/ElectricFieldMapperButtonOptions.js";
import { ELECTRIC_FIELD_MAPPER_CHECKBOX_OPTIONS } from "../../common/ElectricFieldMapperControlOptions.js";
import { REMOVE_ITEM_HOTKEY_DATA } from "../../common/ElectricFieldMapperHotkeyData.js";
import { ElectricFieldMapperPanel } from "../../common/ElectricFieldMapperPanel.js";
import ElectricFieldMapperColors from "../../ElectricFieldMapperColors.js";
import {
  CHARGE_TOOLBOX_HEIGHT,
  CHARGE_TOOLBOX_ICON_INSET,
  CHARGE_TOOLBOX_ICON_Y,
  CHARGE_TOOLBOX_WIDTH,
  EXPLORE_SCREEN_VIEW_SETTINGS,
  INFO_BUTTON_POINTER_AREA_DILATION,
  INFO_BUTTON_SCALE,
  INFO_RESET_BUTTON_SPACING,
  SCREEN_VIEW_MARGIN,
} from "../../ElectricFieldMapperConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import {
  type ElectricFieldSensor,
  ENLARGED_FIELD_BOUNDS,
  type ExploreModel,
  type LineResult,
  type PointCharge,
} from "../model/ExploreModel.js";
import { ChargeNode } from "./ChargeNode.js";
import { createFieldSensorDisk, ElectricFieldSensorNode } from "./ElectricFieldSensorNode.js";
import { ExploreScreenSummaryContent } from "./ExploreScreenSummaryContent.js";
import { FieldCanvasNode } from "./FieldCanvasNode.js";
import { FieldLinesInfoDialog } from "./FieldLinesInfoDialog.js";
import { GridScaleNode } from "./GridScaleNode.js";
import { lineRefusalStringProperty } from "./lineStrings.js";
import { readMeasuringTape } from "./readings.js";
import { createVoltmeterIcon, VoltmeterNode } from "./VoltmeterNode.js";

export type ExploreScreenViewOptions = ScreenViewOptions;

/** Layout point where the model origin sits, and the board scale (view pixels per metre). */
const ORIGIN_VIEW_POSITION = new Vector2(
  EXPLORE_SCREEN_VIEW_SETTINGS.ORIGIN_VIEW_POSITION_X,
  EXPLORE_SCREEN_VIEW_SETTINGS.ORIGIN_VIEW_POSITION_Y,
);
const VIEW_PIXELS_PER_METRE: number = EXPLORE_SCREEN_VIEW_SETTINGS.VIEW_PIXELS_PER_METRE;

/** Assigns only a different position: a drag can end while its position is still notifying listeners. */
function moveTo(positionProperty: Vector2Property, position: Vector2): void {
  if (!position.equals(positionProperty.value)) {
    positionProperty.value = position;
  }
}

export class ExploreScreenView extends ScreenView {
  public constructor(model: ExploreModel, providedOptions?: ExploreScreenViewOptions) {
    super(
      optionize<ExploreScreenViewOptions, EmptySelfOptions, ScreenViewOptions>()(
        { screenSummaryContent: new ExploreScreenSummaryContent(model) },
        providedOptions,
      ),
    );
    const strings = StringManager.getInstance();
    const ui = strings.getUiStrings();
    const a11y = strings.getExploreA11yStrings();
    // Like Charges and Fields, the board has no frame: it fills the whole window, and the field, grid,
    // and voltage map extend as far as the window shows (up to ENLARGED_FIELD_BOUNDS).
    const board = new Rectangle(this.layoutBounds, {
      fill: ElectricFieldMapperColors.playAreaColorProperty,
      cursor: "crosshair",
      tagName: "div",
      accessibleName: a11y.controls.playAreaStringProperty,
    });
    const mvt = ModelViewTransform2.createSinglePointScaleMapping(
      Vector2.ZERO,
      ORIGIN_VIEW_POSITION,
      VIEW_PIXELS_PER_METRE,
    );
    const announceFieldLine = (result: LineResult): void => {
      this.addAccessibleContextResponse(
        result === "added" ? a11y.responses.fieldLineDrawnStringProperty : lineRefusalStringProperty(result),
      );
    };
    const boardPress = new PressListener({
      press: (event) => {
        if (!model.drawModeProperty.value) {
          return;
        }
        const p = mvt.viewToModelPosition(this.globalToLocalPoint(event.pointer.point));
        if (model.fieldBoundsProperty.value.containsPoint(p)) {
          announceFieldLine(model.addSeed(p));
        }
      },
    });
    board.addInputListener(boardPress);
    this.addChild(board);
    this.addChild(new FieldCanvasNode(model, mvt));
    this.addChild(new GridScaleNode(model, mvt));

    // Instructions, replaced for a moment by the reason when a line cannot be drawn. They wrap beside the
    // panel, on a light backing so that field lines do not cross the words, and lie beneath the movable items.
    const hintStringProperty = new DerivedProperty(
      [
        model.lineRefusalProperty,
        ui.hintStringProperty,
        ui.lineRefusals.noNetChargeStringProperty,
        ui.lineRefusals.onChargeStringProperty,
        ui.lineRefusals.zeroFieldStringProperty,
      ],
      (refusal, instructions, noNetCharge, onCharge, zeroField) =>
        refusal === null ? instructions : { noNetCharge, onCharge, zeroField }[refusal],
    );
    const hintText = new RichText(hintStringProperty, {
      font: "14px sans-serif",
      fill: ElectricFieldMapperColors.textColorProperty,
    });
    const hint = new BackgroundNode(hintText, {
      xMargin: EXPLORE_SCREEN_VIEW_SETTINGS.HINT_X_MARGIN,
      yMargin: EXPLORE_SCREEN_VIEW_SETTINGS.HINT_Y_MARGIN,
      rectangleOptions: {
        fill: ElectricFieldMapperColors.playAreaColorProperty,
        opacity: EXPLORE_SCREEN_VIEW_SETTINGS.HINT_BACKGROUND_OPACITY,
        cornerRadius: EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_CORNER_RADIUS,
      },
      pickable: false,
    });
    this.addChild(hint);

    // Both boxes are created below; drop handlers only run after construction.
    let chargeBox: Node | null = null;
    let toolBox: Node | null = null;
    const isOver = (box: Node | null, modelPoint: Vector2): boolean =>
      box !== null &&
      this.globalToLocalBounds(box.getGlobalBounds()).containsPoint(mvt.modelToViewPosition(modelPoint));

    // ── Charges ────────────────────────────────────────────────────────────────
    const chargeLayer = new Node();
    const chargeNodes = new Map<PointCharge, ChargeNode>();
    const finishChargeDrag = (charge: PointCharge, dropped: boolean): void => {
      // Removing a charge also interrupts its drag.
      if (!model.charges.includes(charge)) {
        return;
      }
      if (dropped && isOver(chargeBox, charge.positionProperty.value)) {
        model.removeCharge(charge);
        return;
      }
      // Charges follow the pointer into the toolbox, but settle inside the field when released elsewhere.
      moveTo(
        charge.positionProperty,
        model.settlePosition(charge.positionProperty.value, undefined, model.snapToGridProperty.value),
      );
    };
    // After removal from the keyboard, focus goes to the toolbox item that would add another.
    const deleteCharge = (charge: PointCharge): void => {
      model.removeCharge(charge);
      (charge.q > 0 ? positiveItem : negativeItem).focus();
    };
    const addChargeNode = (charge: PointCharge): void => {
      const node = new ChargeNode(charge, model, mvt, { release: finishChargeDrag, remove: deleteCharge });
      chargeNodes.set(charge, node);
      chargeLayer.addChild(node);
    };
    const removeChargeNode = (charge: PointCharge): void => {
      const node = chargeNodes.get(charge);
      if (node) {
        chargeLayer.removeChild(node);
        node.dispose();
        chargeNodes.delete(charge);
      }
    };
    model.charges.forEach(addChargeNode);
    model.charges.elementAddedEmitter.addListener(addChargeNode);
    model.charges.elementRemovedEmitter.addListener(removeChargeNode);
    this.addChild(chargeLayer);

    // ── Electric field sensors ─────────────────────────────────────────────────
    const sensorLayer = new Node();
    const sensorNodes = new Map<ElectricFieldSensor, ElectricFieldSensorNode>();
    const finishSensorDrag = (sensor: ElectricFieldSensor, dropped: boolean): void => {
      if (!model.sensors.includes(sensor)) {
        return;
      }
      if (dropped && isOver(chargeBox, sensor.positionProperty.value)) {
        model.removeSensor(sensor);
        return;
      }
      moveTo(
        sensor.positionProperty,
        model.settlePosition(sensor.positionProperty.value, EXPLORE_SCREEN_VIEW_SETTINGS.FINISH_SENSOR_DRAG_MARGIN),
      );
    };
    const deleteSensor = (sensor: ElectricFieldSensor): void => {
      model.removeSensor(sensor);
      sensorItem.focus();
    };
    const addSensorNode = (sensor: ElectricFieldSensor): void => {
      const node = new ElectricFieldSensorNode(sensor, model, mvt, {
        release: finishSensorDrag,
        remove: deleteSensor,
      });
      sensorNodes.set(sensor, node);
      sensorLayer.addChild(node);
    };
    const removeSensorNode = (sensor: ElectricFieldSensor): void => {
      const node = sensorNodes.get(sensor);
      if (node) {
        sensorLayer.removeChild(node);
        node.dispose();
        sensorNodes.delete(sensor);
      }
    };
    model.sensors.forEach(addSensorNode);
    model.sensors.elementAddedEmitter.addListener(addSensorNode);
    model.sensors.elementRemovedEmitter.addListener(removeSensorNode);
    this.addChild(sensorLayer);

    // ── Voltmeter ──────────────────────────────────────────────────────────────
    // The voltmeter is large and usually carried by its body, so any overlap with the toolbox puts it away.
    const voltmeter = new VoltmeterNode(model, mvt, {
      release: (dropped) => {
        // Putting the voltmeter away also interrupts its drag.
        if (!model.voltmeterActiveProperty.value) {
          return;
        }
        if (dropped && toolBox?.getGlobalBounds().intersectsBounds(voltmeter.getGlobalBounds())) {
          model.voltmeterActiveProperty.value = false;
          return;
        }
        moveTo(
          model.voltmeterPositionProperty,
          model.settlePosition(model.voltmeterPositionProperty.value, EXPLORE_SCREEN_VIEW_SETTINGS.VOLTMETER_MARGIN),
        );
      },
      remove: () => {
        model.voltmeterActiveProperty.value = false;
        voltmeterItem.focus();
      },
    });
    this.addChild(voltmeter);

    // ── Measuring tape ─────────────────────────────────────────────────────────
    // Pulled from the toolbox at a fixed length; either end can then be dragged, and the base
    // returns to the toolbox when it is dropped there.
    const tapeUnitsProperty = new DerivedProperty(
      [ui.centimeterUnitStringProperty],
      (name): MeasuringTapeUnits => ({ name, multiplier: 100 }),
    );
    const tapeTipOffset = model.measuringTapeTipPositionProperty.value.minus(
      model.measuringTapeBasePositionProperty.value,
    );
    // True only while handling the release of a pointer drag: keyboard and interrupted drags never put the tape away.
    let tapeDropped = false;
    let tapeOffset = tapeTipOffset;
    const measuringTapeNode = new MeasuringTapeNode(tapeUnitsProperty, {
      visibleProperty: model.measuringTapeActiveProperty,
      modelViewTransform: mvt,
      basePositionProperty: model.measuringTapeBasePositionProperty,
      tipPositionProperty: model.measuringTapeTipPositionProperty,
      textColor: ElectricFieldMapperColors.measuringTapeTextColorProperty,
      textBackgroundColor: ElectricFieldMapperColors.measuringTapeReadoutBackgroundColorProperty,
      significantFigures: 1,
      dragBounds: model.fieldBoundsProperty.value,
      baseDragListenerOptions: {
        release: (event) => {
          tapeDropped = event !== null;
        },
      },
      // The library moves the tip by the requested step even where the base is stopped, which would change
      // the length. Stop both ends together instead.
      baseKeyboardDragListenerOptions: {
        dragSpeed: EXPLORE_SCREEN_VIEW_SETTINGS.TAPE_KEYBOARD_DRAG_SPEED,
        shiftDragSpeed: EXPLORE_SCREEN_VIEW_SETTINGS.TAPE_SHIFT_KEYBOARD_DRAG_SPEED,
        mapPosition: (position) => {
          tapeOffset = model.measuringTapeTipPositionProperty.value.minus(
            model.measuringTapeBasePositionProperty.value,
          );
          return model.fitMeasuringTapeBase(position);
        },
        drag: () => {
          model.measuringTapeTipPositionProperty.value = model.measuringTapeBasePositionProperty.value.plus(tapeOffset);
        },
      },
      tipKeyboardDragListenerOptions: {
        dragSpeed: EXPLORE_SCREEN_VIEW_SETTINGS.TAPE_KEYBOARD_DRAG_SPEED,
        shiftDragSpeed: EXPLORE_SCREEN_VIEW_SETTINGS.TAPE_SHIFT_KEYBOARD_DRAG_SPEED,
        mapPosition: (position) => model.settlePosition(position, 0),
      },
    });
    // The library names both ends in English only and keeps them private, so find them by focusability: base, then tip.
    const tapeEnds: Node[] = [];
    const collectTapeEnds = (node: Node): void => {
      if (node.focusable) {
        tapeEnds.push(node);
      }
      node.children.forEach(collectTapeEnds);
    };
    collectTapeEnds(measuringTapeNode);
    const tapeEndNames = [a11y.controls.measuringTapeStringProperty, a11y.controls.measuringTapeTipStringProperty];
    tapeEnds.forEach((end, index) => {
      const name = tapeEndNames[index] ?? a11y.controls.measuringTapeStringProperty;
      end.innerContent = name;
      end.ariaLabel = name;
      end.addInputListener(
        new KeyboardListener({
          keyStringProperties: REMOVE_ITEM_HOTKEY_DATA.keyStringProperties,
          fire: () => {
            putTapeAway();
            tapeItem.focus();
          },
        }),
      );
    });
    // Hiding the tape also interrupts any drag of it.
    const putTapeAway = (): void => {
      model.measuringTapeActiveProperty.value = false;
    };
    const announceTape = (): void => {
      tapeEnds[0]?.addAccessibleObjectResponse(
        StringUtils.fillIn(a11y.responses.measuringTapeReadingStringProperty.value, {
          distance: readMeasuringTape(model),
        }),
      );
    };
    measuringTapeNode.isBaseUserControlledProperty.lazyLink((controlled) => {
      const dropped = tapeDropped;
      tapeDropped = false;
      if (controlled || !model.measuringTapeActiveProperty.value) {
        return;
      }
      const baseBounds = measuringTapeNode.localToParentBounds(measuringTapeNode.getLocalBaseBounds());
      if (dropped && toolBox && this.globalToLocalBounds(toolBox.getGlobalBounds()).intersectsBounds(baseBounds)) {
        putTapeAway();
        return;
      }
      model.settleMeasuringTape("base");
      model.snapMeasuringTape();
      announceTape();
    });
    measuringTapeNode.isTipUserControlledProperty.lazyLink((controlled) => {
      if (!controlled && model.measuringTapeActiveProperty.value) {
        model.settleMeasuringTape("tip");
        model.snapMeasuringTape("tip");
        announceTape();
      }
    });
    // The tape moves itself to the front of its parent when dragged; its own layer keeps it below the open list.
    const tapeLayer = new Node({ children: [measuringTapeNode] });
    this.addChild(tapeLayer);

    // ── Toolbox items ──────────────────────────────────────────────────────────
    /**
     * A toolbox entry: pressing it creates an item at the icon and forwards the press so the
     * new item is dragged straight away. A click event places one: browsers send it for Enter and Space on a
     * button, and assistive technology sends it directly.
     */
    const toolboxItem = (
      icon: Node,
      label: TReadOnlyProperty<string> | null,
      accessibleName: TReadOnlyProperty<string>,
      helpText: TReadOnlyProperty<string>,
      startDrag: (event: PressListenerEvent, modelPoint: Vector2) => void,
      placeWithClick: () => void,
    ): Node => {
      const item = new Node({
        cursor: "grab",
        tagName: "button",
        focusable: true,
        accessibleName,
        accessibleHelpText: helpText,
        children: [icon],
      });
      if (label) {
        item.addChild(
          new Text(label, {
            font: "13px sans-serif",
            fill: ElectricFieldMapperColors.textColorProperty,
            centerX: 0,
            top: EXPLORE_SCREEN_VIEW_SETTINGS.TOOLBOX_ITEM_TOP,
            maxWidth: EXPLORE_SCREEN_VIEW_SETTINGS.TOOLBOX_ITEM_MAX_WIDTH,
          }),
        );
      }
      item.addInputListener(
        DragListener.createForwardingListener((event) => {
          const viewPoint = this.globalToLocalPoint(icon.localToGlobalPoint(Vector2.ZERO));
          startDrag(event, mvt.viewToModelPosition(viewPoint));
        }),
      );
      item.addInputListener({
        click: (event) => {
          if (event.canStartPress()) {
            placeWithClick();
          }
        },
      });
      return item;
    };
    const chargeItem = (q: 1 | -1): Node =>
      toolboxItem(
        new ChargeRepresentationNode(q),
        q > 0 ? ui.positiveOneNcStringProperty : ui.negativeOneNcStringProperty,
        q > 0 ? a11y.controls.positiveChargeStringProperty : a11y.controls.negativeChargeStringProperty,
        a11y.controls.takeChargeStringProperty,
        (event, modelPoint) => {
          const charge = model.addCharge(q, modelPoint);
          const node = chargeNodes.get(charge);
          if (!node?.dragListener.dragListener.press(event, node)) {
            model.removeCharge(charge);
          }
        },
        () => {
          const charge = model.addCharge(q, model.findOpenPosition("charge"));
          chargeNodes.get(charge)?.focus();
        },
      );
    const sensorItem = toolboxItem(
      createFieldSensorDisk(),
      ui.sensorsStringProperty,
      a11y.controls.fieldSensorStringProperty,
      a11y.controls.takeFieldSensorStringProperty,
      (event, modelPoint) => {
        const sensor = model.addSensor(modelPoint);
        const node = sensorNodes.get(sensor);
        if (!node?.dragListener.dragListener.press(event, node)) {
          model.removeSensor(sensor);
        }
      },
      () => {
        const node = sensorNodes.get(model.addSensor(model.findOpenPosition("sensor")));
        node?.focus();
        node?.announceReading();
      },
    );
    const positiveItem = chargeItem(1);
    const negativeItem = chargeItem(-1);
    positiveItem.translation = new Vector2(CHARGE_TOOLBOX_ICON_INSET, CHARGE_TOOLBOX_ICON_Y);
    negativeItem.translation = new Vector2(CHARGE_TOOLBOX_WIDTH / 2, CHARGE_TOOLBOX_ICON_Y);
    sensorItem.translation = new Vector2(CHARGE_TOOLBOX_WIDTH - CHARGE_TOOLBOX_ICON_INSET, CHARGE_TOOLBOX_ICON_Y);
    chargeBox = new Node({
      children: [
        new Rectangle(0, 0, CHARGE_TOOLBOX_WIDTH, CHARGE_TOOLBOX_HEIGHT, {
          fill: ElectricFieldMapperColors.playAreaColorProperty,
          stroke: ElectricFieldMapperColors.panelBorderColorProperty,
          lineWidth: EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_LINE_WIDTH,
          cornerRadius: EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_CORNER_RADIUS,
        }),
        positiveItem,
        negativeItem,
        sensorItem,
      ],
    });

    // The voltmeter icon's origin is its crosshair, so a pulled-out voltmeter starts right under it.
    const voltmeterIcon = createVoltmeterIcon({ scale: EXPLORE_SCREEN_VIEW_SETTINGS.VOLTMETER_ICON_SCALE });
    const voltmeterItem = toolboxItem(
      voltmeterIcon,
      null,
      a11y.controls.voltmeterStringProperty,
      a11y.controls.takeVoltmeterStringProperty,
      (event, modelPoint) => {
        model.voltmeterPositionProperty.value = modelPoint;
        model.voltmeterActiveProperty.value = true;
        if (!voltmeter.dragListener.dragListener.press(event, voltmeter)) {
          model.voltmeterActiveProperty.value = false;
        }
      },
      () => {
        model.voltmeterPositionProperty.reset();
        model.voltmeterActiveProperty.value = true;
        voltmeter.dragHandle.focus();
        voltmeter.announceReading();
      },
    );
    model.voltmeterActiveProperty.link((active) => {
      voltmeterItem.visible = !active;
    });
    const tapeIcon = MeasuringTapeNode.createIcon({ scale: EXPLORE_SCREEN_VIEW_SETTINGS.TAPE_ICON_SCALE });
    const tapeItem = toolboxItem(
      tapeIcon,
      null,
      a11y.controls.measuringTapeStringProperty,
      a11y.controls.takeMeasuringTapeStringProperty,
      (event) => {
        model.measuringTapeActiveProperty.value = true;
        const initialViewPosition = this.globalToLocalPoint(event.pointer.point).minus(
          measuringTapeNode.getLocalBaseCenter(),
        );
        model.measuringTapeBasePositionProperty.value = mvt.viewToModelPosition(initialViewPosition);
        model.measuringTapeTipPositionProperty.value =
          model.measuringTapeBasePositionProperty.value.plus(tapeTipOffset);
        measuringTapeNode.startBaseDrag(event);
      },
      () => {
        model.measuringTapeBasePositionProperty.reset();
        model.measuringTapeTipPositionProperty.reset();
        model.measuringTapeActiveProperty.value = true;
        measuringTapeNode.setDragBounds(model.fieldBoundsProperty.value);
        tapeEnds[0]?.focus();
        announceTape();
      },
    );
    model.measuringTapeActiveProperty.link((active) => {
      tapeItem.visible = !active;
    });
    const toolsColumn = new VBox({
      spacing: EXPLORE_SCREEN_VIEW_SETTINGS.TOOLS_COLUMN_SPACING,
      align: "center",
      excludeInvisibleChildrenFromBounds: false,
      children: [voltmeterItem, tapeItem],
    });
    const toolBoxHeight = toolsColumn.height + 16;
    toolsColumn.centerX = CHARGE_TOOLBOX_WIDTH / 2;
    toolsColumn.top = EXPLORE_SCREEN_VIEW_SETTINGS.TOOLS_COLUMN_TOP;
    toolBox = new Node({
      children: [
        new Rectangle(0, 0, CHARGE_TOOLBOX_WIDTH, toolBoxHeight, {
          fill: ElectricFieldMapperColors.playAreaColorProperty,
          stroke: ElectricFieldMapperColors.panelBorderColorProperty,
          lineWidth: EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_LINE_WIDTH,
          cornerRadius: EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_CORNER_RADIUS,
        }),
        toolsColumn,
      ],
    });

    // ── Control panel ──────────────────────────────────────────────────────────
    const button = (label: typeof ui.addPositiveStringProperty, action: () => void) =>
      new RectangularPushButton({
        ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
        content: new Text(label, {
          font: "bold 13px sans-serif",
          fill: ElectricFieldMapperColors.controlSurfaceTextColorProperty,
          maxWidth: EXPLORE_SCREEN_VIEW_SETTINGS.BUTTON_MAX_WIDTH,
        }),
        accessibleName: label,
        listener: action,
      });
    const check = (property: typeof model.showLinesProperty, label: typeof ui.showLinesStringProperty) =>
      new Checkbox(
        property,
        new Text(label, {
          font: "14px sans-serif",
          fill: ElectricFieldMapperColors.textColorProperty,
          maxWidth: EXPLORE_SCREEN_VIEW_SETTINGS.CHECK_MAX_WIDTH,
        }),
        { ...ELECTRIC_FIELD_MAPPER_CHECKBOX_OPTIONS, accessibleName: label },
      );
    const heading = (label: typeof ui.chargesStringProperty) =>
      new Text(label, {
        font: "bold 16px sans-serif",
        fill: ElectricFieldMapperColors.textColorProperty,
        maxWidth: EXPLORE_SCREEN_VIEW_SETTINGS.HEADING_MAX_WIDTH,
      });
    const removeLast = button(ui.removeLastStringProperty, () => {
      const last = model.charges[model.charges.length - 1];
      if (last) {
        model.removeCharge(last);
      }
    });
    const clearCharges = button(ui.clearChargesStringProperty, () => {
      for (const charge of [...model.charges]) {
        model.removeCharge(charge);
      }
    });
    const comboListParent = new Node();
    const presetLabels = ui.presets;
    const presetItems = (
      [
        ["custom", presetLabels.customStringProperty],
        ["dipole", presetLabels.dipoleStringProperty],
        ["likePair", presetLabels.likePairStringProperty],
        ["line", presetLabels.lineStringProperty],
        ["alternatingLine", presetLabels.alternatingLineStringProperty],
        ["square", presetLabels.squareStringProperty],
        ["quadrupole", presetLabels.quadrupoleStringProperty],
        ["parallelPlates", presetLabels.parallelPlatesStringProperty],
      ] as const
    ).map(([value, label]) => ({
      value,
      createNode: () => new Text(label, { font: "14px sans-serif", fill: LIGHT_SURFACE_TEXT_FILL }),
      accessibleName: label,
    }));
    const chargePresets = new ComboBox(model.presetProperty, presetItems, comboListParent, {
      ...ELECTRIC_FIELD_MAPPER_COMBO_BOX_OPTIONS,
      accessibleName: a11y.controls.chargePresetsStringProperty,
    });
    const snapToGrid = check(model.snapToGridProperty, ui.snapToGridStringProperty);
    const seedAtVoltmeter = button(ui.seedAtProbeStringProperty, () => {
      announceFieldLine(model.addSeed(model.voltmeterPositionProperty.value));
    });
    Multilink.multilink(
      [model.voltmeterActiveProperty, model.changeCountProperty, model.fieldBoundsProperty],
      (active) => {
        seedAtVoltmeter.enabled = active && model.hasNetCharge();
      },
    );
    const clearLines = button(ui.clearLinesStringProperty, () => {
      model.clearSeeds();
      this.addAccessibleContextResponse(a11y.responses.fieldLinesClearedStringProperty);
    });

    // ── Accessible context responses ──────────────────────────────────────────
    const chargeCountUtterance = new Utterance();
    model.charges.lengthProperty.lazyLink((count) => {
      chargeCountUtterance.alert = StringUtils.fillIn(a11y.responses.chargeCountStringProperty.value, { count });
      this.addAccessibleContextResponse(chargeCountUtterance);
    });
    const presetLabelMap = new Map<string, TReadOnlyProperty<string>>(
      presetItems.map((item) => [item.value, item.accessibleName]),
    );
    const presetUtterance = new Utterance();
    model.presetProperty.lazyLink((preset) => {
      if (preset !== "custom") {
        const labelProperty = presetLabelMap.get(preset);
        if (labelProperty) {
          presetUtterance.alert = StringUtils.fillIn(a11y.responses.presetSelectedStringProperty.value, {
            preset: labelProperty.value,
          });
          this.addAccessibleContextResponse(presetUtterance);
        }
      }
    });
    const panel = new ElectricFieldMapperPanel(
      new VBox({
        align: "left",
        spacing: EXPLORE_SCREEN_VIEW_SETTINGS.PANEL_SPACING,
        children: [
          heading(ui.chargesStringProperty),
          chargeBox,
          new HBox({
            spacing: EXPLORE_SCREEN_VIEW_SETTINGS.PANEL_ITEM_3_SPACING,
            children: [removeLast, clearCharges],
          }),
          new Text(ui.chargePresetsStringProperty, {
            font: "bold 14px sans-serif",
            fill: ElectricFieldMapperColors.textColorProperty,
          }),
          chargePresets,
          snapToGrid,
          heading(ui.displayStringProperty),
          check(model.showVectorsProperty, ui.showVectorsStringProperty),
          check(model.showLinesProperty, ui.showLinesStringProperty),
          check(model.automaticLinesProperty, ui.automaticLinesStringProperty),
          check(model.showVoltageProperty, ui.showVoltageStringProperty),
          check(model.showValuesProperty, ui.showValuesStringProperty),
          check(model.showGridProperty, ui.showGridStringProperty),
          heading(ui.drawStringProperty),
          check(model.drawModeProperty, ui.drawModeStringProperty),
          new HBox({
            spacing: EXPLORE_SCREEN_VIEW_SETTINGS.PANEL_ITEM_16_SPACING,
            children: [seedAtVoltmeter, clearLines],
          }),
          heading(ui.toolsStringProperty),
          toolBox,
        ],
      }),
      { xMargin: EXPLORE_SCREEN_VIEW_SETTINGS.PANEL_X_MARGIN, yMargin: EXPLORE_SCREEN_VIEW_SETTINGS.PANEL_Y_MARGIN },
    );
    this.addChild(panel);
    // Items dragged out of the boxes must draw above the panel; the voltmeter is the largest, so it goes under sensors.
    voltmeter.moveToFront();
    chargeLayer.moveToFront();
    sensorLayer.moveToFront();
    tapeLayer.moveToFront();
    this.addChild(comboListParent);

    const reset = new ResetAllButton({
      ...FLAT_RESET_ALL_BUTTON_OPTIONS,
      listener: () => {
        this.interruptSubtreeInput();
        model.reset();
      },
      accessibleName: a11y.controls.resetStringProperty,
    });
    const infoDialog = new FieldLinesInfoDialog();
    const infoButton = new InfoButton({
      ...FLAT_BUTTON_APPEARANCE_OPTIONS,
      scale: INFO_BUTTON_SCALE,
      touchAreaDilation: INFO_BUTTON_POINTER_AREA_DILATION,
      mouseAreaDilation: INFO_BUTTON_POINTER_AREA_DILATION,
      listener: () => infoDialog.show(),
      accessibleName: a11y.controls.infoStringProperty,
    });
    this.addChild(infoButton);
    this.addChild(reset);

    // A wider or taller window reveals more field, and the controls move out to its edges.
    const placeHint = (): void => {
      const visibleBounds = this.visibleBoundsProperty.value;
      hint.left = visibleBounds.minX + SCREEN_VIEW_MARGIN;
      hint.bottom = visibleBounds.maxY - SCREEN_VIEW_MARGIN + EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_BOTTOM_OFFSET;
    };
    hint.localBoundsProperty.lazyLink(placeHint);
    const layOut = (): void => {
      const visibleBounds = this.visibleBoundsProperty.value;
      board.setRectBounds(visibleBounds);
      panel.right = visibleBounds.maxX - SCREEN_VIEW_MARGIN;
      panel.top = visibleBounds.minY + SCREEN_VIEW_MARGIN - EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_TOP_OFFSET;
      const fieldBounds = mvt.viewToModelBounds(visibleBounds).intersection(ENLARGED_FIELD_BOUNDS);
      model.controlsBoundsProperty.value = mvt.viewToModelBounds(panel.bounds);
      model.fieldBoundsProperty.value = fieldBounds;
      model.keepItemsInField();
      measuringTapeNode.setDragBounds(fieldBounds);
      reset.right = visibleBounds.maxX - SCREEN_VIEW_MARGIN;
      reset.bottom = visibleBounds.maxY - SCREEN_VIEW_MARGIN;
      infoButton.right = reset.left - INFO_RESET_BUTTON_SPACING;
      infoButton.centerY = reset.centerY;
      hintText.lineWrap = Math.max(
        EXPLORE_SCREEN_VIEW_SETTINGS.HINT_MIN_LINE_WRAP,
        panel.left - visibleBounds.minX - 2 * (SCREEN_VIEW_MARGIN + EXPLORE_SCREEN_VIEW_SETTINGS.HINT_X_MARGIN),
      );
      placeHint();
    };
    this.visibleBoundsProperty.link(layOut);
    // The panel's size depends on the language and on icons that load later.
    panel.localBoundsProperty.lazyLink(layOut);
    this.addChild(
      new Node({ pdomOrder: [chargeLayer, sensorLayer, voltmeter, measuringTapeNode, panel, infoButton, reset] }),
    );
  }
}
