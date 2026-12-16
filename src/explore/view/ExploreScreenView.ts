import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { type Bounds2, Vector2, type Vector2Property } from "scenerystack/dot";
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
  Text,
  VBox,
} from "scenerystack/scenery";
import { InfoButton, MeasuringTapeNode, type MeasuringTapeUnits, ResetAllButton } from "scenerystack/scenery-phet";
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
  EXPLORE_MODEL_SETTINGS,
  EXPLORE_SCREEN_VIEW_SETTINGS,
  GRID_SPACING_M,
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
  type PointCharge,
} from "../model/ExploreModel.js";
import { ChargeNode } from "./ChargeNode.js";
import { createFieldSensorDisk, ElectricFieldSensorNode } from "./ElectricFieldSensorNode.js";
import { ExploreScreenSummaryContent } from "./ExploreScreenSummaryContent.js";
import { FieldCanvasNode } from "./FieldCanvasNode.js";
import { FieldLinesInfoDialog } from "./FieldLinesInfoDialog.js";
import { GridScaleNode } from "./GridScaleNode.js";
import { createVoltmeterIcon, VoltmeterNode } from "./VoltmeterNode.js";

export type ExploreScreenViewOptions = ScreenViewOptions;

/** Layout point where the model origin sits, and the board scale (view pixels per metre). */
const ORIGIN_VIEW_POSITION = new Vector2(
  EXPLORE_SCREEN_VIEW_SETTINGS.ORIGIN_VIEW_POSITION_X,
  EXPLORE_SCREEN_VIEW_SETTINGS.ORIGIN_VIEW_POSITION_Y,
);
const VIEW_PIXELS_PER_METRE: number = EXPLORE_SCREEN_VIEW_SETTINGS.VIEW_PIXELS_PER_METRE;

/**
 * Moves a released item back inside the visible field, `margin` metres from its edges. Only assigns
 * when the position actually changes: a drag can end while its position is still notifying listeners.
 */
function clampToBoard(positionProperty: Vector2Property, fieldBounds: Bounds2, margin: number): void {
  const p = positionProperty.value;
  const clamped = new Vector2(
    Math.max(fieldBounds.minX + margin, Math.min(fieldBounds.maxX - margin, p.x)),
    Math.max(fieldBounds.minY + margin, Math.min(fieldBounds.maxY - margin, p.y)),
  );
  if (!clamped.equals(p)) {
    positionProperty.value = clamped;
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
    const boardPress = new PressListener({
      press: (event) => {
        if (!model.drawModeProperty.value) {
          return;
        }
        const p = mvt.viewToModelPosition(this.globalToLocalPoint(event.pointer.point));
        if (model.fieldBoundsProperty.value.containsPoint(p) && !model.isNearCharge(p)) {
          model.addSeed(p);
          this.addAccessibleContextResponse(a11y.responses.fieldLineDrawnStringProperty);
        }
      },
    });
    board.addInputListener(boardPress);
    this.addChild(board);
    this.addChild(new FieldCanvasNode(model, mvt));
    this.addChild(new GridScaleNode(model, mvt));

    // Both boxes are created below; drop handlers only run after construction.
    let chargeBox: Node | null = null;
    let toolBox: Node | null = null;
    const isOver = (box: Node | null, modelPoint: Vector2): boolean =>
      box !== null &&
      this.globalToLocalBounds(box.getGlobalBounds()).containsPoint(mvt.modelToViewPosition(modelPoint));

    // ── Charges ────────────────────────────────────────────────────────────────
    const chargeLayer = new Node();
    const chargeNodes = new Map<PointCharge, ChargeNode>();
    const finishChargeDrag = (charge: PointCharge): void => {
      if (isOver(chargeBox, charge.positionProperty.value)) {
        model.removeCharge(charge);
        return;
      }
      // Charges follow the pointer into the toolbox, but settle inside the field when released elsewhere.
      const margin = model.snapToGridProperty.value ? GRID_SPACING_M : EXPLORE_MODEL_SETTINGS.KEYBOARD_DRAG_MARGIN;
      clampToBoard(charge.positionProperty, model.fieldBoundsProperty.value, margin);
      if (model.snapToGridProperty.value) {
        const snapped = model.snapPosition(charge.positionProperty.value);
        if (!snapped.equals(charge.positionProperty.value)) {
          charge.positionProperty.value = snapped;
        }
      }
    };
    const addChargeNode = (charge: PointCharge): void => {
      const node = new ChargeNode(charge, model, mvt, finishChargeDrag);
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
    const finishSensorDrag = (sensor: ElectricFieldSensor): void => {
      if (isOver(chargeBox, sensor.positionProperty.value)) {
        model.removeSensor(sensor);
        return;
      }
      clampToBoard(
        sensor.positionProperty,
        model.fieldBoundsProperty.value,
        EXPLORE_SCREEN_VIEW_SETTINGS.FINISH_SENSOR_DRAG_MARGIN,
      );
    };
    const addSensorNode = (sensor: ElectricFieldSensor): void => {
      const node = new ElectricFieldSensorNode(sensor, model, mvt, finishSensorDrag);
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
    const voltmeter = new VoltmeterNode(model, mvt, () => {
      if (toolBox?.getGlobalBounds().intersectsBounds(voltmeter.getGlobalBounds())) {
        model.voltmeterActiveProperty.value = false;
        return;
      }
      clampToBoard(
        model.voltmeterPositionProperty,
        model.fieldBoundsProperty.value,
        EXPLORE_SCREEN_VIEW_SETTINGS.VOLTMETER_MARGIN,
      );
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
    const measuringTapeNode = new MeasuringTapeNode(tapeUnitsProperty, {
      visibleProperty: model.measuringTapeActiveProperty,
      modelViewTransform: mvt,
      basePositionProperty: model.measuringTapeBasePositionProperty,
      tipPositionProperty: model.measuringTapeTipPositionProperty,
      textColor: ElectricFieldMapperColors.measuringTapeTextColorProperty,
      textBackgroundColor: ElectricFieldMapperColors.measuringTapeReadoutBackgroundColorProperty,
      significantFigures: 1,
      dragBounds: model.fieldBoundsProperty.value,
    });
    const focusTape = (node: Node): void => {
      const visit = (current: Node): boolean => {
        if (current.focusable) {
          current.focus();
          return true;
        }
        return current.children.some(visit);
      };
      visit(node);
    };
    const putTapeAway = (): void => {
      measuringTapeNode.interruptSubtreeInput();
      model.measuringTapeActiveProperty.value = false;
    };
    const addTapeDelete = (node: Node): void => {
      if (node.focusable) {
        node.addInputListener(
          new KeyboardListener({
            keyStringProperties: REMOVE_ITEM_HOTKEY_DATA.keyStringProperties,
            fire: putTapeAway,
          }),
        );
      }
      for (const child of node.children) {
        addTapeDelete(child);
      }
    };
    addTapeDelete(measuringTapeNode);
    measuringTapeNode.isBaseUserControlledProperty.lazyLink((controlled) => {
      if (controlled) {
        return;
      }
      const baseBounds = measuringTapeNode.localToParentBounds(measuringTapeNode.getLocalBaseBounds());
      if (toolBox && this.globalToLocalBounds(toolBox.getGlobalBounds()).intersectsBounds(baseBounds)) {
        putTapeAway();
        return;
      }
      model.snapMeasuringTape();
    });
    measuringTapeNode.isTipUserControlledProperty.lazyLink((controlled) => {
      if (!controlled) {
        model.snapMeasuringTape("tip");
      }
    });
    this.addChild(measuringTapeNode);

    // ── Toolbox items ──────────────────────────────────────────────────────────
    /** Where keyboard-added items appear, staggered so they do not stack exactly. */
    const nextPosition = (count: number) => ({
      x: Math.min(
        EXPLORE_SCREEN_VIEW_SETTINGS.NEXT_POSITION_X,
        -0.6 + EXPLORE_SCREEN_VIEW_SETTINGS.NEXT_POSITION_X_FACTOR * count,
      ),
      y: Math.min(
        2,
        -0.6 +
          EXPLORE_SCREEN_VIEW_SETTINGS.NEXT_POSITION_Y_FACTOR *
            (count % EXPLORE_SCREEN_VIEW_SETTINGS.NEXT_POSITION_Y_CYCLE),
      ),
    });
    /**
     * A toolbox entry: pressing it creates an item at the icon and forwards the press so the
     * new item is dragged straight away; Enter or Space places one for keyboard users.
     */
    const toolboxItem = (
      icon: Node,
      label: TReadOnlyProperty<string> | null,
      accessibleName: TReadOnlyProperty<string>,
      helpText: TReadOnlyProperty<string>,
      startDrag: (event: PressListenerEvent, modelPoint: Vector2) => void,
      placeWithKeyboard: () => void,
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
      item.addInputListener(new KeyboardListener({ keys: ["enter", "space"], fire: placeWithKeyboard }));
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
          const charge = model.addCharge(q, nextPosition(model.charges.length));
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
        const p = nextPosition(model.sensors.length);
        const sensor = model.addSensor({ x: p.x + EXPLORE_SCREEN_VIEW_SETTINGS.SENSOR_X_OFFSET, y: p.y + 1 });
        sensorNodes.get(sensor)?.focus();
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
        focusTape(measuringTapeNode);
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
      const p = model.voltmeterPositionProperty.value;
      if (!model.isNearCharge(p)) {
        model.addSeed(p);
        this.addAccessibleContextResponse(a11y.responses.fieldLineDrawnStringProperty);
      }
    });
    model.voltmeterActiveProperty.link((enabled) => {
      seedAtVoltmeter.enabled = enabled;
    });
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
    this.addChild(comboListParent);
    // Items dragged out of the boxes must draw above the panel; the voltmeter is the largest, so it goes under sensors.
    voltmeter.moveToFront();
    chargeLayer.moveToFront();
    sensorLayer.moveToFront();
    measuringTapeNode.moveToFront();

    const hint = new Text(ui.hintStringProperty, {
      font: "14px sans-serif",
      fill: ElectricFieldMapperColors.textColorProperty,
    });
    this.addChild(hint);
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
    this.visibleBoundsProperty.link((visibleBounds) => {
      board.setRectBounds(visibleBounds);
      const fieldBounds = mvt.viewToModelBounds(visibleBounds).intersection(ENLARGED_FIELD_BOUNDS);
      model.fieldBoundsProperty.value = fieldBounds;
      model.keepItemsInField();
      measuringTapeNode.setDragBounds(fieldBounds);
      panel.right = visibleBounds.maxX - SCREEN_VIEW_MARGIN;
      panel.top = visibleBounds.minY + SCREEN_VIEW_MARGIN - EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_TOP_OFFSET;
      reset.right = visibleBounds.maxX - SCREEN_VIEW_MARGIN;
      reset.bottom = visibleBounds.maxY - SCREEN_VIEW_MARGIN;
      infoButton.right = reset.left - INFO_RESET_BUTTON_SPACING;
      infoButton.centerY = reset.centerY;
      hint.maxWidth = Math.max(1, panel.left - visibleBounds.minX - 2 * SCREEN_VIEW_MARGIN);
      hint.left = visibleBounds.minX + SCREEN_VIEW_MARGIN;
      hint.bottom = visibleBounds.maxY - SCREEN_VIEW_MARGIN + EXPLORE_SCREEN_VIEW_SETTINGS.CONSTRUCTOR_BOTTOM_OFFSET;
    });
    this.addChild(
      new Node({ pdomOrder: [chargeLayer, sensorLayer, voltmeter, measuringTapeNode, panel, infoButton, reset] }),
    );
  }
}
