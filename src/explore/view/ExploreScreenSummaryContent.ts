import { DerivedProperty, PatternStringProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { StringUtils } from "scenerystack/phetcommon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { StringManager } from "../../i18n/StringManager.js";
import type { ExploreModel } from "../model/ExploreModel.js";
import { readField, readMeasuringTape, readVoltmeter } from "./readings.js";

export class ExploreScreenSummaryContent extends ScreenSummaryContent {
  public constructor(model: ExploreModel) {
    const a11y = StringManager.getInstance().getExploreA11yStrings();
    const states = a11y.detailStates;
    const describeState = (
      activeProperty: TReadOnlyProperty<boolean>,
      activeStringProperty: TReadOnlyProperty<string>,
      inactiveStringProperty: TReadOnlyProperty<string>,
    ) =>
      new DerivedProperty(
        [activeProperty, activeStringProperty, inactiveStringProperty],
        (active, activeText, inactiveText) => (active ? activeText : inactiveText),
      );
    // Readings stay current here, away from the focused tool, so they can be reread after a charge moves.
    // They read whole-model state such as every charge position, which the change counts stand for.
    const sensorReadingsProperty = new DerivedProperty(
      [
        model.sensorChangeCountProperty,
        model.changeCountProperty,
        model.fieldBoundsProperty,
        states.sensorReadingStringProperty,
        a11y.responses.fieldSensorReadingStringProperty,
        a11y.responses.fieldSensorZeroStringProperty,
        a11y.responses.fieldSensorOnChargeStringProperty,
      ],
      (_sensorChanges, _changes, _bounds, pattern) =>
        model.sensors
          .map((sensor, index) => {
            const reading = readField(model, sensor.positionProperty.value).description;
            return ` ${StringUtils.fillIn(pattern, { number: index + 1, reading })}`;
          })
          .join(""),
    );
    const voltmeterStateProperty = new DerivedProperty(
      [
        model.voltmeterActiveProperty,
        states.voltmeterOnBoardStringProperty,
        states.voltmeterInToolboxStringProperty,
        model.voltmeterPositionProperty,
        model.changeCountProperty,
        model.fieldBoundsProperty,
      ],
      (active, onBoard, inToolbox) =>
        active ? StringUtils.fillIn(onBoard, { value: readVoltmeter(model) }) : inToolbox,
    );
    const measuringTapeStateProperty = new DerivedProperty(
      [
        model.measuringTapeActiveProperty,
        states.measuringTapeOnBoardStringProperty,
        states.measuringTapeInToolboxStringProperty,
        model.measuringTapeBasePositionProperty,
        model.measuringTapeTipPositionProperty,
        StringManager.getInstance().getUiStrings().centimeterUnitStringProperty,
      ],
      (active, onBoard, inToolbox) =>
        active ? StringUtils.fillIn(onBoard, { distance: readMeasuringTape(model) }) : inToolbox,
    );
    const voltageMapState = describeState(
      model.showVoltageProperty,
      states.voltageMapShownStringProperty,
      states.voltageMapHiddenStringProperty,
    );
    const valuesState = describeState(
      model.showValuesProperty,
      states.valuesShownStringProperty,
      states.valuesHiddenStringProperty,
    );
    const fieldLineCountProperty = new DerivedProperty([model.changeCountProperty], () => model.seedPoints.length);
    const equipotentialCountProperty = new DerivedProperty(
      [model.changeCountProperty],
      () => model.equipotentialSeeds.length,
    );
    const details = new PatternStringProperty(a11y.currentDetailsStringProperty, {
      chargeCount: model.charges.lengthProperty,
      sensorCount: model.sensors.lengthProperty,
      sensorReadings: sensorReadingsProperty,
      voltmeterState: voltmeterStateProperty,
      measuringTapeState: measuringTapeStateProperty,
      voltageMapState,
      valuesState,
      fieldLineCount: fieldLineCountProperty,
      equipotentialCount: equipotentialCountProperty,
    });
    super({
      playAreaContent: a11y.screenSummary.playAreaStringProperty,
      controlAreaContent: a11y.screenSummary.controlAreaStringProperty,
      currentDetailsContent: details,
      interactionHintContent: a11y.screenSummary.interactionHintStringProperty,
    });
    this.disposeEmitter.addListener(() => {
      details.dispose();
      for (const property of [
        sensorReadingsProperty,
        voltmeterStateProperty,
        measuringTapeStateProperty,
        voltageMapState,
        valuesState,
        fieldLineCountProperty,
        equipotentialCountProperty,
      ]) {
        property.dispose();
      }
    });
  }
}
