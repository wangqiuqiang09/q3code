import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { run } from "./shell.ts";
import { runPromise, test, WEB } from "./t3.ts";

test(
  "Git graph runs repository actions and recovers a merge conflict",
  WEB,
  async ({ t3, screen, app }) => {
    const cwd = await t3.project("Graph actions fixture", { "shared.txt": "original\n" });
    const git = (...args: string[]) => run("git", args, { cwd });
    const write = (text: string) =>
      FileSystem.FileSystem.pipe(
        Effect.flatMap((fs) => fs.writeFileString(`${cwd}/shared.txt`, text)),
      );
    await runPromise(
      Effect.gen(function* () {
        yield* git("switch", "-c", "incoming");
        yield* write("incoming\n");
        yield* git("commit", "-am", "Incoming change");
        yield* git("switch", "main");
        yield* write("current\n");
        yield* git("commit", "-am", "Current change");
        yield* write("uncommitted\n");
      }),
    );

    const choose = async (label: string) => {
      await screen.getByRole("combobox", "Git operation", { exact: true }).tap();
      await screen.getByRole("option", label, { exact: true }).tap();
    };
    const repositoryActions = screen.getByRole("button", "Repository actions", { exact: true });
    const submit = screen.getByRole("button", "Run Git operation", { exact: true });
    const dialog = screen.getByRole("dialog", "Repository actions", { exact: true });
    await t3.open("/git-graph");
    await repositoryActions.tap();
    await choose("Stash changes");
    await screen.getByRole("textbox", "Stash message", { exact: true }).fill("graph fixture");
    await submit.tap();
    await expect(dialog).toHaveCount(0);
    expect((await runPromise(git("stash", "list"))).stdout).toContain("graph fixture");

    await screen.getByRole("button", /Incoming change/).tap();
    await repositoryActions.tap();
    await choose("Merge into current branch");
    await submit.tap();
    await expect(dialog).toBeVisible();
    await screen.getByRole("alert").waitFor();
    expect((await runPromise(git("rev-parse", "--verify", "MERGE_HEAD"))).stdout.trim()).toMatch(
      /^[0-9a-f]+$/,
    );
    await screen.getByRole("button", "Cancel", { exact: true }).tap();

    await t3.open("/git-graph");
    await screen.getByRole("button", "Git operation in progress", { exact: true }).tap();
    await choose("Abort Git operation");
    await app.screenshot("git-graph-abort-merge");
    await submit.tap();
    await expect(dialog).toHaveCount(0);
    expect((await runPromise(git("diff", "--name-only", "--diff-filter=U"))).stdout.trim()).toBe(
      "",
    );

    await repositoryActions.tap();
    await choose("Pop stash");
    await submit.tap();
    await expect(dialog).toHaveCount(0);
    expect((await runPromise(git("stash", "list"))).stdout.trim()).toBe("");
    expect((await runPromise(git("diff", "--", "shared.txt"))).stdout).toContain("+uncommitted");
  },
);
