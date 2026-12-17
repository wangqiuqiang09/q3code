export interface CommitGraphNode {
  readonly sha: string;
  readonly parents: ReadonlyArray<string>;
}

export interface CommitGraphRow {
  readonly sha: string;
  readonly lane: number;
  readonly laneCount: number;
  readonly above: ReadonlyArray<boolean>;
  readonly below: ReadonlyArray<boolean>;
  readonly joins: ReadonlyArray<number>;
  readonly forks: ReadonlyArray<number>;
}

function activeLength(lanes: ReadonlyArray<string | null>): number {
  let end = lanes.length;
  while (end > 0 && lanes[end - 1] === null) {
    end -= 1;
  }
  return end;
}

export function layoutCommitGraph(
  commits: ReadonlyArray<CommitGraphNode>,
): ReadonlyArray<CommitGraphRow> {
  const lanes: Array<string | null> = [];
  const firstFree = (): number => {
    const free = lanes.indexOf(null);
    return free === -1 ? lanes.length : free;
  };

  return commits.map((commit) => {
    const before = [...lanes];
    const waiting: number[] = [];
    lanes.forEach((sha, index) => {
      if (sha === commit.sha) {
        waiting.push(index);
      }
    });

    const lane = waiting[0] ?? firstFree();
    const joins = waiting.slice(1);
    for (const index of joins) {
      lanes[index] = null;
    }

    const forks: number[] = [];
    const [firstParent, ...otherParents] = commit.parents;
    if (firstParent === undefined) {
      lanes[lane] = null;
    } else {
      lanes[lane] = firstParent;
      for (const parent of otherParents) {
        const existing = lanes.indexOf(parent);
        if (existing !== -1) {
          if (existing !== lane && !forks.includes(existing)) {
            forks.push(existing);
          }
        } else {
          const target = firstFree();
          lanes[target] = parent;
          forks.push(target);
        }
      }
    }

    const after = [...lanes];
    const laneCount = Math.max(lane + 1, activeLength(before), activeLength(after));
    const lines = (state: ReadonlyArray<string | null>): boolean[] =>
      Array.from(
        { length: laneCount },
        (_, index) => index < state.length && state[index] !== null,
      );

    return {
      sha: commit.sha,
      lane,
      laneCount,
      above: lines(before),
      below: lines(after),
      joins,
      forks,
    };
  });
}
