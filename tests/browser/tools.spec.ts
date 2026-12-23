import { expect, type Page, test } from "@playwright/test";
import type { ExploreModel } from "../../src/explore/model/ExploreModel.js";

type Kind = "charge" | "sensor" | "voltmeter" | "tape";
type Xy = { x: number; y: number };

const KINDS: readonly { kind: Kind; button: string; end: string }[] = [
  { kind: "charge", button: "Positive one nanocoulomb charge", end: "Positive one nanocoulomb charge" },
  { kind: "sensor", button: "Electric field sensor", end: "Electric field sensor" },
  { kind: "voltmeter", button: "Voltmeter", end: "Voltmeter" },
  { kind: "tape", button: "Measuring tape", end: "Measuring tape" },
];

const open = async (page: Page, query = "&preset=custom"): Promise<void> => {
  await page.goto(`/?ea${query}`);
  await page.waitForSelector("#sim");
  await expect(page.getByRole("button", { name: "Voltmeter", exact: true })).toBeAttached();
};

/** The position of every item of one kind that is out on the board. */
const positions = (page: Page, kind: Kind): Promise<Xy[]> =>
  page.evaluate((itemKind) => {
    const model = window.phet["joist"].sim.screens[0]?.model as ExploreModel;
    const active = {
      charge: () => model.charges.map((charge) => charge.positionProperty.value),
      sensor: () => model.sensors.map((sensor) => sensor.positionProperty.value),
      voltmeter: () => (model.voltmeterActiveProperty.value ? [model.voltmeterPositionProperty.value] : []),
      tape: () => (model.measuringTapeActiveProperty.value ? [model.measuringTapeBasePositionProperty.value] : []),
    }[itemKind]();
    return active.map(({ x, y }) => ({ x, y }));
  }, kind);

const only = async (page: Page, kind: Kind): Promise<Xy> => {
  const [position, ...others] = await positions(page, kind);
  if (!position || others.length > 0) {
    throw new Error(`Expected exactly one ${kind}`);
  }
  return position;
};

const toolboxButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Text sent to the live regions since the page opened. */
const recordAnnouncements = (page: Page) =>
  page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { announcements: log });
    new MutationObserver((mutations) => {
      for (const { target } of mutations) {
        const element = target instanceof Element ? target : target.parentElement;
        const text = element?.closest("[aria-live]")?.textContent;
        if (text) {
          log.push(text);
        }
      }
    }).observe(document, { childList: true, characterData: true, subtree: true });
  });
const announcements = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { announcements: string[] }).announcements.join(" | "));

/** Converts a model position to page coordinates through the live view, whatever the window size. */
const toPage = (page: Page, point: Xy): Promise<Xy> =>
  page.evaluate(({ x, y }) => {
    const { screens } = window.phet["joist"].sim;
    const view = screens[0]?.view as unknown as {
      localToGlobalPoint: (p: unknown) => Xy;
      layoutBounds: { center: { copy: () => { setXY: (vx: number, vy: number) => unknown } } };
    };
    const global = view.localToGlobalPoint(view.layoutBounds.center.copy().setXY(369 + 83 * x, 284 + 83 * y));
    return { x: global.x, y: global.y };
  }, point);

for (const { kind, button, end } of KINDS) {
  test(`${kind}: Enter, Space, and click each place exactly one`, async ({ page }) => {
    for (const activate of ["Enter", "Space", "click"]) {
      await open(page);
      const item = toolboxButton(page, button);
      if (activate === "click") {
        await item.evaluate((element: HTMLElement) => element.click());
      } else {
        await item.focus();
        await page.keyboard.press(activate);
      }
      await only(page, kind);
      await expect(page.locator(":focus")).toHaveText(end);
    }
  });

  test(`${kind}: arrow keys never remove it, and Delete returns focus to the toolbox`, async ({ page }) => {
    await open(page);
    await toolboxButton(page, button).focus();
    await page.keyboard.press("Enter");
    await only(page, kind);
    for (const key of ["ArrowRight", "ArrowDown", "ArrowRight", "ArrowUp"]) {
      await page.keyboard.down(key);
      // biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: holds the key down long enough to reach the panel.
      await page.waitForTimeout(kind === "charge" || kind === "tape" ? 1500 : 5000);
      await page.keyboard.up(key);
      const position = await only(page, kind);
      const covered = await page.evaluate(({ x, y }) => {
        const model = window.phet["joist"].sim.screens[0]?.model as ExploreModel;
        const bounds = model.controlsBoundsProperty.value;
        return bounds !== null && x > bounds.minX && x < bounds.maxX && y > bounds.minY && y < bounds.maxY;
      }, position);
      expect(covered).toBe(false);
    }
    await page.keyboard.press("Delete");
    expect(await positions(page, kind)).toHaveLength(0);
    await expect(toolboxButton(page, button)).toBeFocused();
  });

  test(`${kind}: a cancelled touch leaves it on the board`, async ({ page, context }) => {
    await open(page);
    await toolboxButton(page, button).focus();
    await page.keyboard.press("Enter");
    const start = await toPage(page, await only(page, kind));
    // The tape base is drawn up and to the left of its measuring point.
    const grab = kind === "tape" ? { x: start.x - 15, y: start.y - 15 } : start;
    const client = await context.newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [grab] });
    for (const y of [grab.y - 40, 60, 5, -60]) {
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: grab.x, y }] });
    }
    const dragged = await only(page, kind);
    expect(dragged.y).toBeLessThan(-3);
    await client.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect
      .poll(async () => {
        const { x, y } = await only(page, kind);
        return page.evaluate(
          (p) => {
            const model = window.phet["joist"].sim.screens[0]?.model as ExploreModel;
            const { minX, minY, maxX, maxY } = model.fieldBoundsProperty.value;
            return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
          },
          { x, y },
        );
      })
      .toBe(true);
  });
}

test("a pointer drop on the panel settles beside it, and a drop on the box removes the charge", async ({ page }) => {
  await open(page);
  const plus = toolboxButton(page, "Positive one nanocoulomb charge");
  await plus.focus();
  await page.keyboard.press("Enter");
  const panel = await page.evaluate(() => {
    const model = window.phet["joist"].sim.screens[0]?.model as ExploreModel;
    const bounds = model.controlsBoundsProperty.value;
    if (!bounds) {
      throw new Error("The view must report the panel");
    }
    return { minX: bounds.minX, maxX: bounds.maxX, minY: bounds.minY, maxY: bounds.maxY };
  });
  const drag = async (to: Xy): Promise<void> => {
    const from = await toPage(page, await only(page, "charge"));
    const target = await toPage(page, to);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 5 });
    await page.mouse.up();
  };
  await drag({ x: (panel.minX + panel.maxX) / 2, y: 0.6 });
  expect((await only(page, "charge")).x).toBeLessThan(panel.minX);
  // The charge box is just under the panel's first heading.
  await drag({ x: (panel.minX + panel.maxX) / 2, y: panel.minY + 0.9 });
  expect(await positions(page, "charge")).toHaveLength(0);
});

test("moving the tape base against each edge keeps its length", async ({ page }) => {
  await open(page);
  await toolboxButton(page, "Measuring tape").focus();
  await page.keyboard.press("Enter");
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"]) {
    await page.keyboard.down(key);
    // biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: holds the key down long enough to reach the edge.
    await page.waitForTimeout(1500);
    await page.keyboard.up(key);
    const length = await page.evaluate(() => {
      const model = window.phet["joist"].sim.screens[0]?.model as ExploreModel;
      return model.measuringTapeBasePositionProperty.value.distance(model.measuringTapeTipPositionProperty.value);
    });
    expect(length).toBeCloseTo(0.5, 6);
  }
});

test("readings are announced on placement and release, and refused lines give a reason", async ({ page }) => {
  await recordAnnouncements(page);
  await open(page, "&preset=likePair");
  await toolboxButton(page, "Measuring tape").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => announcements(page)).toContain("Distance 50.0 cm");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveText("Measuring tape tip");
  await page.keyboard.press("ArrowRight", { delay: 100 });
  await expect.poll(() => announcements(page)).toMatch(/Distance (?!50\.0)[\d.]+ cm/);
  await toolboxButton(page, "Electric field sensor").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => announcements(page)).toContain("Field strength");
  await toolboxButton(page, "Voltmeter").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => announcements(page)).toContain("Potential");
  await page.evaluate(() => {
    const model = window.phet["joist"].sim.screens[0]?.model as ExploreModel;
    model.voltmeterPositionProperty.value = model.voltmeterPositionProperty.value.copy().setXY(0, 0);
  });
  await page.getByRole("button", { name: "Plot equipotential line through the crosshair" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => announcements(page)).toContain("No line drawn: the field is zero here.");
  expect(await announcements(page)).not.toContain("Equipotential line plotted.");
  await toolboxButton(page, "Clear all").focus();
  await page.keyboard.press("Enter");
  await expect(toolboxButton(page, "Line at voltmeter")).toBeDisabled();
});

test("both tape ends are named in the current language", async ({ page }) => {
  await page.goto("/?locale=fr&ea");
  await page.waitForSelector("#sim");
  await toolboxButton(page, "Ruban à mesurer").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(":focus")).toHaveAttribute("aria-label", "Ruban à mesurer");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAttribute("aria-label", "Extrémité du ruban à mesurer");
});
