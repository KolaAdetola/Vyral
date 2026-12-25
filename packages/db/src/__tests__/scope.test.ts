/** The workspace rule behind workspaceDb(), checked without a database (CLAUDE.md rule 1). */
import { describe, expect, it } from "vitest";
import { scopeToWorkspace } from "../index";

const WS = "ws_a";

describe("scopeToWorkspace", () => {
  it("forces workspaceId into every read, update and delete, overriding a caller's value", () => {
    for (const op of ["findMany", "findFirst", "findUnique", "count", "aggregate", "groupBy", "update", "updateMany", "updateManyAndReturn", "delete", "deleteMany"]) {
      const out = scopeToWorkspace("Video", op, { where: { id: "v1", workspaceId: "ws_b" } }, WS) as { where: object };
      expect(out.where, op).toEqual({ id: "v1", workspaceId: WS });
    }
  });

  it("treats the hashtag tables as tenant tables", () => {
    for (const model of ["HashtagSet", "RecentHashtag"]) {
      expect(scopeToWorkspace(model, "findMany", undefined, WS), model).toEqual({ where: { workspaceId: WS } });
    }
  });

  it("adds a where clause when the caller gave none", () => {
    expect(scopeToWorkspace("Post", "findMany", undefined, WS)).toEqual({ where: { workspaceId: WS } });
  });

  it("stamps workspaceId on created rows, single and many", () => {
    expect(scopeToWorkspace("Post", "create", { data: { workspaceId: "ws_b", videoId: "v" } }, WS)).toEqual({ data: { workspaceId: WS, videoId: "v" } });
    for (const op of ["createMany", "createManyAndReturn"]) {
      const out = scopeToWorkspace("Metric", op, { data: [{ views: 1 }, { views: 2, workspaceId: "ws_b" }] }, WS) as { data: object[] };
      expect(out.data, op).toEqual([{ views: 1, workspaceId: WS }, { views: 2, workspaceId: WS }]);
    }
  });

  it("scopes both halves of an upsert", () => {
    const out = scopeToWorkspace("SocialAccount", "upsert", { where: { id: "a" }, create: { platform: "YOUTUBE" }, update: {} }, WS);
    expect(out).toMatchObject({ where: { id: "a", workspaceId: WS }, create: { platform: "YOUTUBE", workspaceId: WS } });
  });

  it("refuses an operation it doesn't know instead of running it unscoped", () => {
    expect(() => scopeToWorkspace("Video", "findRaw", {}, WS)).toThrow(/can't scope Video.findRaw/);
  });

  it("refuses an empty workspace id", () => {
    expect(() => scopeToWorkspace("Video", "findMany", {}, "")).toThrow(/needs a workspaceId/);
  });

  it("leaves non-tenant models alone", () => {
    const args = { where: { id: "u1" } };
    expect(scopeToWorkspace("User", "findUnique", args, WS)).toBe(args);
    expect(scopeToWorkspace("Workspace", "update", args, WS)).toBe(args);
  });

  it("doesn't change the caller's args object", () => {
    const args = { where: { id: "v1" } };
    scopeToWorkspace("Video", "findFirst", args, WS);
    expect(args).toEqual({ where: { id: "v1" } });
  });
});
