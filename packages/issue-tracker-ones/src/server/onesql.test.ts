import { describe, expect, it } from "@effect/vitest";
import type * as OnesApi from "./OnesApi.ts";
import {
  buildIssueListQuery,
  findIssueFieldIds,
  type OnesIssueFieldIds,
  type OnesListQueryInput,
} from "./onesql.ts";

const FIELDS: ReadonlyArray<OnesApi.OnesIssueField> = [
  { id: "field099", name: "标题", fieldType: "text" },
  { id: "field001", name: "标题", fieldType: "name" },
  { id: "field005", name: "状态", fieldType: "status" },
  { id: "field004", name: "负责人", fieldType: "assign" },
  { id: "field003", name: "创建者", fieldType: "creator" },
  { id: "field009", name: "创建时间", fieldType: "create_time" },
  { id: "field010", name: "更新时间", fieldType: "update_time" },
  { id: "field903", name: "展示编号", fieldType: "display_id" },
  { id: "field100", name: "无关字段", fieldType: "number" },
];

const FIELD_IDS: OnesIssueFieldIds = {
  title: "field001",
  status: "field005",
  assignee: "field004",
  creator: "field003",
  createdAt: "field009",
  updatedAt: "field010",
  displayId: "field903",
};

const SELECT_COLUMNS =
  "select uuid, uid(field001), uid(field003.uuid, field003.name), uid(field004.uuid, field004.name), uid(field005.name, field005.category), uid(field009), uid(field010), uid(field903) from issue";

const baseInput: OnesListQueryInput = {
  fields: FIELD_IDS,
  statusIds: { open: ["VXPHWboV", "LY15nTix"], closed: ["DmXn9rjp"] },
  state: "all",
  involvement: { involvement: "all" },
  sort: "updated",
  limit: 20,
};

describe("findIssueFieldIds", () => {
  it("resolves the seven field ids by fieldType rather than by name", () => {
    expect(findIssueFieldIds(FIELDS)).toEqual(FIELD_IDS);
  });

  it("returns null when any field is missing", () => {
    const missingStatus = FIELDS.filter((field) => field.fieldType !== "status");
    expect(findIssueFieldIds(missingStatus)).toBeNull();
    const missingDisplayId = FIELDS.filter((field) => field.fieldType !== "display_id");
    expect(findIssueFieldIds(missingDisplayId)).toBeNull();
    expect(findIssueFieldIds([])).toBeNull();
  });
});

describe("buildIssueListQuery", () => {
  it("selects the list projection and pages with the updated-at cursor by default", () => {
    const result = buildIssueListQuery(baseInput);
    expect(result.query).toBe(
      `${SELECT_COLUMNS} where v$cursor > '' order by field010 desc limit 0, 20`,
    );
    expect(result.variables).toEqual([]);
  });

  it("filters assigned and authored issues with currentUser and omits it for all", () => {
    const assigned = buildIssueListQuery({
      ...baseInput,
      involvement: { involvement: "assigned", viewer: "user_1" },
    });
    expect(assigned.query).toContain("uid(field004) in (currentUser())");
    expect(assigned.query).toContain("where uid(field004) in (currentUser()) and v$cursor > ''");

    const authored = buildIssueListQuery({
      ...baseInput,
      involvement: { involvement: "authored", viewer: "user_1" },
    });
    expect(authored.query).toContain("uid(field003) in (currentUser())");

    const all = buildIssueListQuery(baseInput);
    expect(all.query).not.toContain("currentUser()");
  });

  it("filters by state status ids and escapes status ids in the quoted list", () => {
    const open = buildIssueListQuery({ ...baseInput, state: "open" });
    expect(open.query).toContain('uid(field005) in ("VXPHWboV", "LY15nTix")');
    expect(open.query).toContain('where uid(field005) in ("VXPHWboV", "LY15nTix") and');

    const closed = buildIssueListQuery({ ...baseInput, state: "closed" });
    expect(closed.query).toContain('uid(field005) in ("DmXn9rjp")');
    expect(closed.query).toContain('where uid(field005) in ("DmXn9rjp") and');

    const all = buildIssueListQuery({ ...baseInput, state: "all" });
    expect(all.query).not.toContain("uid(field005)");

    const emptyOpen = buildIssueListQuery({
      ...baseInput,
      state: "open",
      statusIds: { open: [], closed: ["DmXn9rjp"] },
    });
    expect(emptyOpen.query).toContain('uid(field005) in ("")');

    const escaped = buildIssueListQuery({
      ...baseInput,
      state: "open",
      statusIds: { open: ['a"b\\c'], closed: [] },
    });
    expect(escaped.query).toContain('uid(field005) in ("a\\"b\\\\c")');
  });

  it("sorts by updated or created time and uses the input limit", () => {
    const updated = buildIssueListQuery({ ...baseInput, sort: "updated", limit: 20 });
    expect(updated.query).toContain("order by field010 desc");
    expect(updated.query).toContain("limit 0, 20");

    const created = buildIssueListQuery({ ...baseInput, sort: "created", limit: 7 });
    expect(created.query).toContain("order by field009 desc");
    expect(created.query).toContain("limit 0, 7");
  });

  it("binds the trimmed keyword and cursor in WHERE order", () => {
    const keyword = buildIssueListQuery({ ...baseInput, query: " 登录 " });
    expect(keyword.query).toContain("uid(field001) ~ ?");
    expect(keyword.variables).toEqual(["登录"]);

    const blank = buildIssueListQuery({ ...baseInput, query: "   " });
    expect(blank.query).not.toContain("~ ?");
    expect(blank.variables).toEqual([]);

    const noQuery = buildIssueListQuery(baseInput);
    expect(noQuery.query).not.toContain("~ ?");
    expect(noQuery.query).toContain("v$cursor > ''");
    expect(noQuery.variables).toEqual([]);

    const cursor = buildIssueListQuery({ ...baseInput, cursor: "abc" });
    expect(cursor.query).toContain("v$cursor > ?");
    expect(cursor.variables).toEqual(["abc"]);

    const both = buildIssueListQuery({ ...baseInput, query: " 登录 ", cursor: "abc" });
    expect(both.variables).toEqual(["登录", "abc"]);
  });

  it("joins involvement, state, keyword, and cursor conditions in order", () => {
    const result = buildIssueListQuery({
      ...baseInput,
      involvement: { involvement: "assigned", viewer: "user_1" },
      state: "open",
      query: " 登录 ",
      cursor: "abc",
    });
    const involvementAt = result.query.indexOf("uid(field004) in (currentUser())");
    const stateAt = result.query.indexOf('uid(field005) in ("VXPHWboV", "LY15nTix")');
    const keywordAt = result.query.indexOf("uid(field001) ~ ?");
    const cursorAt = result.query.indexOf("v$cursor > ?");
    expect(involvementAt).toBeGreaterThan(-1);
    expect(stateAt).toBeGreaterThan(involvementAt);
    expect(keywordAt).toBeGreaterThan(stateAt);
    expect(cursorAt).toBeGreaterThan(keywordAt);
    expect(result.query).toContain(
      'where uid(field004) in (currentUser()) and uid(field005) in ("VXPHWboV", "LY15nTix") and uid(field001) ~ ? and v$cursor > ? order by field010 desc limit 0, 20',
    );
    expect(result.variables).toEqual(["登录", "abc"]);
  });
});
