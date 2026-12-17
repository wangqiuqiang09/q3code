import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { startOnesTestServer } from "../../packages/issue-tracker-ones/src/server/onesTestServer.ts";
import { runPromise, test, WEB } from "./t3.ts";

test(
  "ONES settings replace a whole-team binding with one project",
  WEB,
  async ({ t3, browser, screen, app }) => {
    await runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const server = yield* startOnesTestServer({
            "GET /openapi/v2/account/teams": { teams: [{ id: "TEAM", name: "Engineering" }] },
            "GET /openapi/v2/project/projects": {
              list: [
                { id: "FIRMWARE", name: "Firmware" },
                { id: "TOOLS", name: "Tooling" },
              ],
              pageInfo: { hasNextPage: false },
            },
          });
          yield* Effect.promise(async () => {
            await t3.project("Local firmware");
            await t3.open("/settings/source-control");

            await screen.getByRole("button", "Toggle ONES details").tap();
            await browser
              .locator('input[id^="issue-tracker-ones-"][id$="-domain"]')
              .fill(server.origin);
            await browser
              .locator('input[id^="issue-tracker-ones-"]:not([id$="-domain"])')
              .fill("ones_fixture");
            await browser.keyboard.press("Enter");

            const picker = screen.getByRole("combobox", "ONES project for Local firmware");
            await picker.tap();
            await screen.getByRole("option", "Engineering (entire team)").tap();
            await browser.keyboard.press("Escape");
            await expect(picker).toHaveText("Engineering (entire team)");

            await picker.tap();
            await screen.getByRole("option", "Firmware · Engineering").tap();
            await browser.keyboard.press("Escape");
            await expect(picker).toHaveText("Firmware · Engineering");
            await t3.open("/settings/source-control");
            await screen.getByRole("button", "Toggle ONES details").tap();
            await expect(picker).toHaveText("Firmware · Engineering");
            await expect(picker).toBeVisible();
            await picker.tap();
            await expect(screen.getByRole("option", "Tooling · Engineering")).toBeVisible();
            await app.screenshot("ones-project-binding");
          });
        }),
      ),
    );
  },
);
