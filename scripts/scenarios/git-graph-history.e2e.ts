import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { run } from "./shell.ts";
import { runPromise, test, WEB } from "./t3.ts";

test(
  "Git graph browses and compares divergent history",
  WEB,
  async ({ t3, browser, screen, app }) => {
    const project = await t3.project("Git graph fixture", { "sample.txt": "original\n" });
    const git = (...args: string[]) => run("git", args, { cwd: project });
    await runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* git("switch", "-c", "topic-alpha");
        yield* fs.writeFileString(`${project}/sample.txt`, "alpha endpoint\n");
        yield* git("commit", "-am", "Alpha change");
        yield* git("switch", "-c", "topic-beta", "main");
        yield* fs.writeFileString(`${project}/sample.txt`, "beta endpoint\n");
        yield* git("commit", "-am", "Beta change");
        yield* git("update-ref", "refs/remotes/origin/alpha", "topic-alpha");
        yield* fs.writeFileString(`${project}/sample.txt`, "uncommitted endpoint\n");
      }),
    );
    await t3.open("/git-graph");
    const alpha = screen.getByRole("button", /Alpha change/);
    const beta = screen.getByRole("button", /Beta change/);
    await expect(alpha).toBeVisible();
    await expect(beta).toBeVisible();
    const scope = screen.getByRole("button", "History scope", { exact: true });
    await scope.tap();
    await screen.getByRole("button", "Current branch history", { exact: true }).tap();
    await expect(alpha).toHaveCount(0);
    await expect(beta).toBeVisible();
    await scope.tap();
    await screen.getByRole("checkbox", "topic-alpha", { exact: true }).tap();
    await screen.getByRole("checkbox", "topic-beta", { exact: true }).tap();
    await browser.keyboard.press("Escape");
    await expect(alpha).toBeVisible();
    await expect(beta).toBeVisible();
    expect((await runPromise(git("branch", "--show-current"))).stdout.trim()).toBe("topic-beta");

    const search = screen.getByRole("searchbox", "Find in loaded commits", { exact: true });
    await search.fill("Beta change");
    await browser.keyboard.press("Enter");
    await expect(beta).toHaveAttribute("aria-pressed", "true");
    await browser.evaluate(() => {
      const row = [...document.querySelectorAll("button")].find((button) =>
        button.textContent?.includes("Alpha change"),
      );
      if (!row) throw new Error("Alpha change row is missing");
      const bounds = row.getBoundingClientRect();
      row.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: bounds.left + 24,
          clientY: bounds.top + 10,
        }),
      );
      return null;
    });
    await screen.getByRole("menuitem", "Compare with selected commit", { exact: true }).tap();
    await expect(screen.getByRole("button", "Swap commits", { exact: true })).toBeVisible();
    await expect(screen.getByRole("button", /sample\.txt/)).toBeVisible();
    const patch = async () =>
      browser.evaluate(() => {
        const container = document.querySelector("diffs-container");
        return container?.shadowRoot?.textContent ?? "";
      });
    await expect.poll(patch).toContain("alpha endpoint");
    await expect.poll(patch).toContain("beta endpoint");
    await app.screenshot("git-graph-compare");
    await screen.getByRole("button", "Swap commits", { exact: true }).tap();
    await expect(alpha).toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("button", "Clear comparison", { exact: true }).tap();
    for (const [kind, name, prefix] of [
      ["branch", "from-alpha", "heads"],
      ["tag", "tag-alpha", "tags"],
    ] as const) {
      await screen.getByRole("button", `Create ${kind} here`, { exact: true }).tap();
      await screen.getByRole("textbox", "New ref name", { exact: true }).fill(name);
      await screen.getByRole("button", "Create", { exact: true }).tap();
      await expect(screen.getByRole("dialog")).toHaveCount(0);
      const created = await runPromise(git("rev-parse", `refs/${prefix}/${name}`));
      const selected = await runPromise(git("rev-parse", "topic-alpha"));
      expect(created.stdout.trim()).toBe(selected.stdout.trim());
    }
    await screen.getByRole("button", "Uncommitted changes", { exact: true }).tap();
    await expect.poll(patch).toContain("uncommitted endpoint");
    await expect.poll(patch).toContain("beta endpoint");

    await runPromise(
      FileSystem.FileSystem.pipe(
        Effect.flatMap((fs) => fs.writeFileString(`${project}/sample.txt`, "refreshed endpoint\n")),
      ),
    );
    const refresh = screen.getByRole("button", "Refresh", { exact: true });
    await refresh.tap();
    await expect.poll(patch).toContain("refreshed endpoint");
    await alpha.tap();
    await screen
      .getByRole("button", "Compare working tree with this commit", { exact: true })
      .tap();
    await expect.poll(patch).toContain("alpha endpoint");
    await expect.poll(patch).toContain("refreshed endpoint");
    await screen.getByRole("button", "Clear comparison", { exact: true }).tap();

    const remotePath = `${project}/.git/graph-scenario-remote.git`;
    await runPromise(
      Effect.gen(function* () {
        yield* git("init", "--bare", remotePath);
        const remote = yield* git(
          "commit-tree",
          "main^{tree}",
          "-p",
          "main",
          "-m",
          "Remote-only change",
        );
        yield* git("push", remotePath, `${remote.stdout.trim()}:refs/heads/remote-only`);
        yield* git("remote", "add", "fixture", remotePath);
      }),
    );
    await scope.tap();
    await screen.getByRole("button", "All branches", { exact: true }).tap();
    const remoteOnly = screen.getByRole("button", /Remote-only change/);
    await expect(remoteOnly).toHaveCount(0);
    await screen.getByRole("button", "Fetch remotes", { exact: true }).tap();
    await expect(remoteOnly).toBeVisible();
    await scope.tap();
    await screen.getByRole("checkbox", "Include remote branches in all histories").tap();
    await browser.keyboard.press("Escape");
    await expect(remoteOnly).toHaveCount(0);
    await expect(alpha).toBeVisible();

    await beta.tap();
    await screen.getByRole("button", "Start review", { exact: true }).tap();
    await screen.getByRole("button", "Mark as reviewed", { exact: true }).tap();
    await t3.open("/git-graph");
    await beta.tap();
    await expect(screen.getByRole("button", "Mark as unreviewed", { exact: true })).toBeVisible();
    await screen.getByRole("button", "End review", { exact: true }).tap();
    await expect(screen.getByRole("button", "Start review", { exact: true })).toBeVisible();

    await browser.evaluate(() => {
      Object.defineProperty(navigator, "windowControlsOverlay", {
        configurable: true,
        value: Object.assign(new EventTarget(), {
          visible: true,
          getTitlebarAreaRect: () => new DOMRect(0, 0, 600, 44),
        }),
      });
      return null;
    });
    await search.fill("Initial commit");
    await expect
      .poll(() =>
        browser.evaluate(
          () =>
            document.querySelector('button[aria-label="Refresh"]')?.getBoundingClientRect().top ??
            0,
        ),
      )
      .toBeGreaterThanOrEqual(44);
    await app.screenshot("git-graph-with-native-caption");
    const divider = screen.getByRole("separator", "Resize commit history", { exact: true });
    await expect(divider).toBeVisible();
    await screen.getByRole("button", "Hide details", { exact: true }).tap();
    await expect(divider).toHaveCount(0);
    await expect(beta).toBeVisible();
    await screen.getByRole("button", "Show details", { exact: true }).tap();
    await browser.evaluate(() => {
      const divider = document.querySelector<HTMLElement>('[aria-label="Resize commit history"]');
      const graph = document.querySelector<HTMLElement>('[aria-label="Git graph"]');
      if (graph) {
        graph.style.maxWidth = "729px";
        graph.style.maxHeight = "667px";
      }
      divider?.focus();
      return null;
    });
    await browser.keyboard.press("End");
    await expect(divider).toHaveAttribute("aria-valuenow", "76");
    await browser.keyboard.press("ArrowUp");
    await expect(divider).toHaveAttribute("aria-valuenow", "72");
    for (let step = 0; step < 4; step++) await browser.keyboard.press("ArrowUp");
    await expect(divider).toHaveAttribute("aria-valuenow", "56");
    await beta.tap();
    await expect.poll(patch).toContain("beta endpoint");
    await app.screenshot("git-graph-resized-history");

    await runPromise(git("restore", "--", "sample.txt"));
    await browser
      .locator('[data-slot="combobox-trigger"][aria-label="Switch working branch"]')
      .tap();
    await screen.getByRole("option", "topic-alpha", { exact: true }).tap();
    await screen.getByRole("button", "Switch branch", { exact: true }).tap();
    await expect
      .poll(async () => (await runPromise(git("branch", "--show-current"))).stdout.trim())
      .toBe("topic-alpha");
  },
);
