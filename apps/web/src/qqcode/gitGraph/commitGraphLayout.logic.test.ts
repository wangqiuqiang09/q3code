import { describe, expect, it } from "vite-plus/test";

import { layoutCommitGraph } from "./commitGraphLayout";

describe("layoutCommitGraph", () => {
  it("keeps a linear history on one lane", () => {
    expect(
      layoutCommitGraph([
        { sha: "A", parents: ["B"] },
        { sha: "B", parents: ["C"] },
        { sha: "C", parents: [] },
      ]),
    ).toEqual([
      { sha: "A", lane: 0, laneCount: 1, above: [false], below: [true], joins: [], forks: [] },
      { sha: "B", lane: 0, laneCount: 1, above: [true], below: [true], joins: [], forks: [] },
      { sha: "C", lane: 0, laneCount: 1, above: [true], below: [false], joins: [], forks: [] },
    ]);
  });

  it("draws a merge with a fork lane that joins at the common parent", () => {
    expect(
      layoutCommitGraph([
        { sha: "M", parents: ["A", "B"] },
        { sha: "A", parents: ["C"] },
        { sha: "B", parents: ["C"] },
        { sha: "C", parents: [] },
      ]),
    ).toEqual([
      {
        sha: "M",
        lane: 0,
        laneCount: 2,
        above: [false, false],
        below: [true, true],
        joins: [],
        forks: [1],
      },
      {
        sha: "A",
        lane: 0,
        laneCount: 2,
        above: [true, true],
        below: [true, true],
        joins: [],
        forks: [],
      },
      {
        sha: "B",
        lane: 1,
        laneCount: 2,
        above: [true, true],
        below: [true, true],
        joins: [],
        forks: [],
      },
      {
        sha: "C",
        lane: 0,
        laneCount: 2,
        above: [true, true],
        below: [false, false],
        joins: [1],
        forks: [],
      },
    ]);
  });

  it("gives a second child of the same parent its own lane", () => {
    expect(
      layoutCommitGraph([
        { sha: "B1", parents: ["A"] },
        { sha: "B2", parents: ["A"] },
        { sha: "A", parents: [] },
      ]),
    ).toEqual([
      { sha: "B1", lane: 0, laneCount: 1, above: [false], below: [true], joins: [], forks: [] },
      {
        sha: "B2",
        lane: 1,
        laneCount: 2,
        above: [true, false],
        below: [true, true],
        joins: [],
        forks: [],
      },
      {
        sha: "A",
        lane: 0,
        laneCount: 2,
        above: [true, true],
        below: [false, false],
        joins: [1],
        forks: [],
      },
    ]);
  });

  it("gives every parent of a three-parent merge a lane", () => {
    expect(
      layoutCommitGraph([
        { sha: "O", parents: ["A", "B", "C"] },
        { sha: "A", parents: [] },
        { sha: "B", parents: [] },
        { sha: "C", parents: [] },
      ]),
    ).toEqual([
      {
        sha: "O",
        lane: 0,
        laneCount: 3,
        above: [false, false, false],
        below: [true, true, true],
        joins: [],
        forks: [1, 2],
      },
      {
        sha: "A",
        lane: 0,
        laneCount: 3,
        above: [true, true, true],
        below: [false, true, true],
        joins: [],
        forks: [],
      },
      {
        sha: "B",
        lane: 1,
        laneCount: 3,
        above: [false, true, true],
        below: [false, false, true],
        joins: [],
        forks: [],
      },
      {
        sha: "C",
        lane: 2,
        laneCount: 3,
        above: [false, false, true],
        below: [false, false, false],
        joins: [],
        forks: [],
      },
    ]);
  });

  it("reuses a lane freed by an earlier branch", () => {
    expect(
      layoutCommitGraph([
        { sha: "M", parents: ["A", "B"] },
        { sha: "A", parents: [] },
        { sha: "B", parents: [] },
        { sha: "D", parents: [] },
      ]),
    ).toEqual([
      {
        sha: "M",
        lane: 0,
        laneCount: 2,
        above: [false, false],
        below: [true, true],
        joins: [],
        forks: [1],
      },
      {
        sha: "A",
        lane: 0,
        laneCount: 2,
        above: [true, true],
        below: [false, true],
        joins: [],
        forks: [],
      },
      {
        sha: "B",
        lane: 1,
        laneCount: 2,
        above: [false, true],
        below: [false, false],
        joins: [],
        forks: [],
      },
      { sha: "D", lane: 0, laneCount: 1, above: [false], below: [false], joins: [], forks: [] },
    ]);
  });

  it("leaves the line open below the last commit of a page", () => {
    expect(layoutCommitGraph([{ sha: "M", parents: ["A"] }])).toEqual([
      { sha: "M", lane: 0, laneCount: 1, above: [false], below: [true], joins: [], forks: [] },
    ]);
  });

  it("returns no rows for no commits", () => {
    expect(layoutCommitGraph([])).toEqual([]);
  });

  it("reuses an existing lane when a merge parent is already tracked", () => {
    expect(
      layoutCommitGraph([
        { sha: "F", parents: ["B"] },
        { sha: "M", parents: ["A", "B"] },
        { sha: "A", parents: ["B"] },
        { sha: "B", parents: [] },
      ]),
    ).toEqual([
      { sha: "F", lane: 0, laneCount: 1, above: [false], below: [true], joins: [], forks: [] },
      {
        sha: "M",
        lane: 1,
        laneCount: 2,
        above: [true, false],
        below: [true, true],
        joins: [],
        forks: [0],
      },
      {
        sha: "A",
        lane: 1,
        laneCount: 2,
        above: [true, true],
        below: [true, true],
        joins: [],
        forks: [],
      },
      {
        sha: "B",
        lane: 0,
        laneCount: 2,
        above: [true, true],
        below: [false, false],
        joins: [1],
        forks: [],
      },
    ]);
  });
});
