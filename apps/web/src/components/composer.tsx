"use client";

/** The post composer: choose or upload a video, pick the TikTok account, set the post, publish. */
import { useState } from "react";
import { EmptyState, Card, Label, Select, buttonClass } from "@/components/ui";
import { PostStatus } from "@/components/post-status";
import { TikTokPanel } from "@/components/tiktok-panel";
import { VideoUpload, type UploadedVideo } from "@/components/video-upload";

export interface ComposerVideo {
  id: string;
  label: string;
  durationSec: number;
}
export interface ComposerAccount {
  id: string;
  displayName: string;
  status: string;
}

export function Composer({ videos: initialVideos, accounts }: { videos: ComposerVideo[]; accounts: ComposerAccount[] }) {
  const [videos, setVideos] = useState(initialVideos);
  const [videoId, setVideoId] = useState(initialVideos[0]?.id ?? "");
  const active = accounts.filter((a) => a.status === "ACTIVE");
  const [accountId, setAccountId] = useState(active[0]?.id ?? "");
  const [postId, setPostId] = useState<string | null>(null);
  const [round, setRound] = useState(0); // bumps to give the next post a fresh form and request id

  const video = videos.find((v) => v.id === videoId) ?? null;

  if (postId) {
    return (
      <PostStatus
        postId={postId}
        onNewPost={() => {
          setPostId(null);
          setRound((r) => r + 1);
        }}
      />
    );
  }

  if (accounts.length === 0) {
    return (
      <EmptyState
        title="Connect TikTok to start posting"
        action={
          <a href="/api/oauth/tiktok/start" className={buttonClass("primary")}>
            Connect TikTok
          </a>
        }
      >
        Vywal posts to the TikTok accounts you connect.
      </EmptyState>
    );
  }

  function addUploaded(v: UploadedVideo) {
    const entry = { id: v.id, label: v.name, durationSec: v.durationSec };
    setVideos((list) => [entry, ...list.filter((x) => x.id !== v.id)]);
    setVideoId(v.id);
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <h2 className="text-lg font-semibold">1. Video</h2>
        <div className="mt-3 flex flex-col gap-3">
          {videos.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="video-select">Choose an uploaded video</Label>
              <Select id="video-select" value={videoId} onChange={(e) => setVideoId(e.target.value)}>
                {videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <VideoUpload onUploaded={addUploaded} />
          {/* (g) Plain preview of the user's own file: no watermark or overlay added by us */}
          {video ? (
            <video
              key={video.id}
              src={`/api/videos/${video.id}/preview`}
              controls
              playsInline
              preload="metadata"
              className="mx-auto max-h-[60vh] w-full rounded-lg bg-black"
              aria-label="Video preview"
            />
          ) : null}
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">2. TikTok</h2>
        <div className="mt-3 flex flex-col gap-4">
          {active.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="account-select">TikTok account</Label>
              <Select id="account-select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.displayName}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          {accountId ? (
            <TikTokPanel
              key={`${accountId}:${round}`}
              accountId={accountId}
              video={video ? { id: video.id, durationSec: video.durationSec } : null}
              onPublished={setPostId}
            />
          ) : (
            <EmptyState
              title="Your TikTok connection needs renewing"
              action={
                <a href="/api/oauth/tiktok/start" className={buttonClass("primary")}>
                  Reconnect TikTok
                </a>
              }
            />
          )}
        </div>
      </Card>
    </div>
  );
}
