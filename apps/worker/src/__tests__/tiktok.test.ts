import { describe, expect, it, vi } from "vitest";
import type { PlatformErrorType, PublishInput, PublishStage } from "@vywal/shared";
import { createMockTikTokApi, planChunks, type TikTokApi } from "@vywal/shared/server";
import { TikTokAdapter, readPlannedChunks, toPostInfo } from "../adapters/tiktok";
import { createTikTokMockAdapter } from "../adapters/tiktok.mock";

const MB = 1024 * 1024;
const OPTIONS = { privacyLevel: "SELF_ONLY", userConsented: true };

function input(caption: string, over: Partial<PublishInput> = {}, sizeBytes = 1000): PublishInput {
  return {
    target: { postTargetId: "t1", idempotencyKey: "idem_tt", caption, platformOptions: OPTIONS },
    video: { signedUrl: "https://storage.example/v.mp4?sig", mimeType: "video/mp4", sizeBytes, durationSec: 30 },
    account: { socialAccountId: "a1", externalAccountId: "oid", accessToken: "tt_ACCESS_SECRET", refreshToken: "tt_REFRESH_SECRET" },
    ...over,
  };
}

function progressLog() {
  const stages: [PublishStage, string | undefined][] = [];
  return { stages, onProgress: async (s: PublishStage, i?: { externalPostId?: string }) => void stages.push([s, i?.externalPostId]) };
}

describe("TikTok mock adapter", () => {
  const fast = { sleep: vi.fn(async () => {}), stageMs: 0 };

  it("goes UPLOADING -> PROCESSING (with a publish id) -> published", async () => {
    const p = progressLog();
    const r = await createTikTokMockAdapter(fast).publish(input("hello", { onProgress: p.onProgress }));
    expect(p.stages).toEqual([
      ["UPLOADING", undefined],
      ["PROCESSING", "v_pub_mock_idem_tt"],
    ]);
    expect(r.externalPostId).toBe("mock_idem_tt");
  });

  it.each([
    ["[fail:auth]", "AUTH_EXPIRED", []],
    ["[fail:rate]", "RATE_LIMITED", []],
    ["[fail:media]", "INVALID_MEDIA", ["UPLOADING", "PROCESSING"]],
    ["[fail:down]", "PLATFORM_DOWN", ["UPLOADING", "PROCESSING"]],
  ] as [string, PlatformErrorType, PublishStage[]][])("%s throws %s after stages %j", async (tag, type, stages) => {
    const p = progressLog();
    await expect(createTikTokMockAdapter(fast).publish(input(`clip ${tag}`, { onProgress: p.onProgress }))).rejects.toMatchObject({
      name: "PlatformError",
      type,
    });
    expect(p.stages.map(([s]) => s)).toEqual(stages);
  });

  it("transient tags fail N times then succeed; [slow] waits", async () => {
    const sleep = vi.fn(async () => {});
    const a = createTikTokMockAdapter({ sleep, stageMs: 0 });
    await expect(a.publish(input("x [fail:down:2] [slow]"))).rejects.toMatchObject({ type: "PLATFORM_DOWN" });
    await expect(a.publish(input("x [fail:down:2] [slow]"))).rejects.toMatchObject({ type: "PLATFORM_DOWN" });
    await expect(a.publish(input("x [fail:down:2] [slow]"))).resolves.toMatchObject({ externalPostId: "mock_idem_tt" });
    expect(sleep).toHaveBeenCalledWith(5_000);
  });

  it("resumes from a publish id without uploading again", async () => {
    const p = progressLog();
    await createTikTokMockAdapter(fast).publish(input("x", { onProgress: p.onProgress, resumeExternalId: "v_pub_earlier" }));
    expect(p.stages).toEqual([["PROCESSING", "v_pub_earlier"]]);
  });

  it("rotates the refresh token on refresh", async () => {
    const t = await createTikTokMockAdapter(fast).refreshToken(input("").account);
    expect(t.refreshToken).toMatch(/^mock_refresh_/);
  });
});

describe("toPostInfo", () => {
  const creator = { nickname: "n", privacyLevelOptions: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], commentDisabled: true, duetDisabled: false, stitchDisabled: false, maxVideoDurationSec: 600, canPostNow: true };
  const target = (o: object) => ({ postTargetId: "t", idempotencyKey: "k", caption: "cap", platformOptions: { ...OPTIONS, ...o } });

  it("disables interactions unless ticked AND allowed by the creator", () => {
    expect(toPostInfo(target({ allowComment: true, allowDuet: true }), creator)).toMatchObject({
      title: "cap",
      privacyLevel: "SELF_ONLY",
      disableComment: true, // creator disabled comments
      disableDuet: false,
      disableStitch: true, // not ticked
    });
  });

  it("maps the disclosure choices to TikTok's two toggles", () => {
    expect(toPostInfo(target({ privacyLevel: "PUBLIC_TO_EVERYONE", commercialContent: true, yourBrand: true, brandedContent: true }), creator)).toMatchObject({
      brandOrganicToggle: true,
      brandContentToggle: true,
    });
  });

  it("refuses a privacy level the creator doesn't offer", () => {
    expect(() => toPostInfo(target({ privacyLevel: "MUTUAL_FOLLOW_FRIENDS" }), creator)).toThrow(expect.objectContaining({ type: "INVALID_MEDIA" }));
  });
});

describe("readPlannedChunks", () => {
  it("re-slices arbitrary stream pieces into exactly the planned chunks", async () => {
    const size = 12 * MB + 5;
    const plan = planChunks(size, 5 * MB); // 5 MB, then 7 MB + 5 bytes
    const bytes = new Uint8Array(size).map((_, i) => i % 251);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < size; i += 777_777) c.enqueue(bytes.subarray(i, Math.min(size, i + 777_777)));
        c.close();
      },
    });
    const out = [];
    for await (const chunk of readPlannedChunks(stream, plan)) out.push(chunk);
    expect(out.map((c) => [c.start, c.end, c.body.byteLength])).toEqual([
      [0, 5 * MB - 1, 5 * MB],
      [5 * MB, size - 1, 7 * MB + 5],
    ]);
    expect(Buffer.compare(Buffer.concat(out.map((c) => c.body)), Buffer.from(bytes))).toBe(0);
  });

  it("fails if storage returns fewer bytes than the plan", async () => {
    const plan = planChunks(100);
    const stream = new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(new Uint8Array(50)), c.close()) });
    await expect(async () => {
      for await (const _ of readPlannedChunks(stream, plan)) void _;
    }).rejects.toMatchObject({ type: "UNKNOWN" });
  });
});

describe("TikTokAdapter (real flow against the mock TikTok API, faked storage fetch)", () => {
  function setup(api: TikTokApi = createMockTikTokApi(), size = 1000) {
    const fetchVideo = vi.fn(async () => new Response(new Uint8Array(size)));
    const sleep = vi.fn(async () => {});
    const adapter = new TikTokAdapter({ api, fetch: fetchVideo as unknown as typeof fetch, sleep, pollIntervalMs: 1 });
    return { adapter, fetchVideo, sleep };
  }

  it("checks creator_info, uploads in chunks, then reports PROCESSING with the publish id", async () => {
    const api = createMockTikTokApi();
    const spy = { put: vi.spyOn(api, "putChunk"), init: vi.spyOn(api, "initFileUpload"), info: vi.spyOn(api, "creatorInfo") };
    const size = 25 * MB;
    const { adapter, fetchVideo } = setup(api, size);
    const p = progressLog();
    const r = await adapter.publish(input("cap", { onProgress: p.onProgress }, size));
    expect(spy.info).toHaveBeenCalledOnce();
    expect(spy.init.mock.calls[0]![2]).toMatchObject({ videoSize: size, totalChunkCount: 2 });
    expect(spy.put.mock.calls.map(([, c]) => `${c.start}-${c.end}/${c.total}`)).toEqual([
      `0-${10 * MB - 1}/${size}`,
      `${10 * MB}-${size - 1}/${size}`,
    ]);
    expect(fetchVideo).toHaveBeenCalledWith("https://storage.example/v.mp4?sig");
    expect(p.stages[0]).toEqual(["UPLOADING", undefined]);
    expect(p.stages[1]![0]).toBe("PROCESSING");
    expect(p.stages[1]![1]).toMatch(/^v_pub_mock_/);
    expect(r.externalPostId).toMatch(/^mock_post_/);
  });

  it("uploads a 10 to 20 MB video in two chunks and logs the plan as numbers only", async () => {
    const api = createMockTikTokApi();
    const put = vi.spyOn(api, "putChunk");
    const size = 17_735_495; // the size TikTok rejected with "The chunk size is invalid"
    const logged: [string, Record<string, number>][] = [];
    const fetchVideo = vi.fn(async () => new Response(new Uint8Array(size)));
    const adapter = new TikTokAdapter({
      api,
      fetch: fetchVideo as unknown as typeof fetch,
      sleep: async () => {},
      pollIntervalMs: 1,
      log: (msg, fields) => logged.push([msg, fields]),
    });
    await adapter.publish(input("cap", {}, size));
    expect(put.mock.calls.map(([, c]) => [c.start, c.end, c.body.byteLength])).toEqual([
      [0, 8_867_746, 8_867_747],
      [8_867_747, size - 1, 8_867_748],
    ]);
    expect(logged).toEqual([
      ["tiktok: upload plan", { video_size: size, chunk_size: 8_867_747, total_chunk_count: 2, last_chunk_size: 8_867_748 }],
    ]);
    for (const [, fields] of logged) for (const v of Object.values(fields)) expect(typeof v).toBe("number");
  });

  it("resumes from resumeExternalId: no creator_info, no init, no upload", async () => {
    const api = createMockTikTokApi();
    const { publishId } = await api.initFileUpload("t", toPostInfo(input("c").target, await api.creatorInfo("t")), planChunks(1000));
    await api.putChunk(`mock://upload/${publishId}`, { start: 0, end: 999, total: 1000, body: new Uint8Array(1000), contentType: "video/mp4" });
    const spy = { init: vi.spyOn(api, "initFileUpload"), info: vi.spyOn(api, "creatorInfo") };
    const { adapter, fetchVideo } = setup(api);
    await adapter.publish(input("c", { resumeExternalId: publishId }));
    expect(spy.init).not.toHaveBeenCalled();
    expect(spy.info).not.toHaveBeenCalled();
    expect(fetchVideo).not.toHaveBeenCalled();
  });

  it("polls until done, maps a FAILED status, and times out as PLATFORM_DOWN", async () => {
    const statuses = ["PROCESSING_UPLOAD", "PROCESSING_DOWNLOAD", "PUBLISH_COMPLETE"];
    const api = { ...createMockTikTokApi(), fetchStatus: vi.fn(async () => ({ status: statuses.shift()!, publicPostIds: ["7300000000000000123"] })) } as unknown as TikTokApi;
    const { adapter, sleep } = setup(api);
    await expect(adapter.publish(input("c", { resumeExternalId: "p1" }))).resolves.toEqual({ externalPostId: "7300000000000000123" });
    expect(sleep).toHaveBeenCalledTimes(2);

    const failed = { ...createMockTikTokApi(), fetchStatus: async () => ({ status: "FAILED", failReason: "frame_rate_check_failed", publicPostIds: [] }) } as unknown as TikTokApi;
    await expect(setup(failed).adapter.publish(input("c", { resumeExternalId: "p1" }))).rejects.toMatchObject({ type: "INVALID_MEDIA" });

    let t = 0;
    const stuck = { ...createMockTikTokApi(), fetchStatus: async () => ({ status: "PROCESSING_UPLOAD", publicPostIds: [] }) } as unknown as TikTokApi;
    const slow = new TikTokAdapter({ api: stuck, sleep: async (ms) => void (t += ms), now: () => t, pollIntervalMs: 5_000, pollTimeoutMs: 60_000 });
    await expect(slow.publish(input("c", { resumeExternalId: "p1" }))).rejects.toMatchObject({ type: "PLATFORM_DOWN", platformCode: "processing_timeout" });
  });

  it("stops before uploading when the creator can't post or the video is too long", async () => {
    const busy = createMockTikTokApi({ creatorInfo: { canPostNow: false } });
    await expect(setup(busy).adapter.publish(input("c"))).rejects.toMatchObject({ type: "RATE_LIMITED" });
    const short = createMockTikTokApi({ creatorInfo: { maxVideoDurationSec: 10 } });
    await expect(setup(short).adapter.publish(input("c"))).rejects.toMatchObject({ type: "INVALID_MEDIA" });
  });

  it("refresh returns the rotated refresh token", async () => {
    const r = await setup().adapter.refreshToken({ ...input("").account, refreshToken: "mock_refresh_x" });
    expect(r.refreshToken).toMatch(/^mock_refresh_/);
    expect(r.refreshToken).not.toBe("mock_refresh_x");
  });
});
