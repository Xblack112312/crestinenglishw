"use client";

import Hls, { type ErrorData } from "hls.js";
import { useCallback, useEffect, useRef, useState } from "react";

import { RefreshCw } from "lucide-react";

interface MuxVideoPlayerProps {
  courseId: string;
  moduleId: string;
  lessonId: string;
  title: string;
  onEnded?: () => void;
}

interface PlaybackResponse {
  playbackId: string;
  playbackToken: string;
  expiresInSeconds: number;
}

type PlayerStatus = "loading" | "ready" | "error";

function isPlaybackResponse(value: unknown): value is PlaybackResponse {
  if (typeof value !== "object" || value === null) return false;

  const data = value as Record<string, unknown>;

  return (
    typeof data.playbackId === "string" &&
    data.playbackId.length > 0 &&
    typeof data.playbackToken === "string" &&
    data.playbackToken.length > 0
  );
}

export default function MuxVideoPlayer({
  courseId,
  moduleId,
  lessonId,
  title,
  onEnded,
}: MuxVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  const hlsRef = useRef<Hls | null>(null);

  const pendingRestoreRef = useRef<{
    time: number;
    wasPlaying: boolean;
  } | null>(null);

  const [status, setStatus] = useState<PlayerStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const requestPlayback = useCallback(
    async (signal: AbortSignal): Promise<PlaybackResponse> => {
      const response = await fetch(
        `/api/courses/${encodeURIComponent(courseId)}/playback`,
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            moduleId,
            lessonId,
          }),
          signal,
        },
      );

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Your session has expired. Please sign in again.");
        }

        if (response.status === 403) {
          throw new Error("You no longer have access to this course.");
        }

        if (response.status === 404) {
          throw new Error("This video is unavailable.");
        }

        throw new Error("Unable to authorize video playback.");
      }

      const data: unknown = await response.json();

      if (!isPlaybackResponse(data)) {
        throw new Error("The playback server returned an invalid response.");
      }

      return {
        ...data,
        expiresInSeconds:
          typeof data.expiresInSeconds === "number" &&
          Number.isFinite(data.expiresInSeconds) &&
          data.expiresInSeconds > 60
            ? data.expiresInSeconds
            : 900,
      };
    },
    [courseId, moduleId, lessonId],
  );

  useEffect(() => {
    const video = videoRef.current;

    if (!video) return;

    const controller = new AbortController();

    let disposed = false;

    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    let hls = hlsRef.current;

    const clearRefreshTimer = () => {
      if (refreshTimer) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
    };

    const handleLoadedMetadata = () => {
      setStatus("ready");

      const pending = pendingRestoreRef.current;

      if (!pending) return;

      pendingRestoreRef.current = null;

      if (pending.time > 0 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(
          pending.time,
          Math.max(0, video.duration - 1),
        );
      }

      if (pending.wasPlaying) {
        void video.play().catch(() => {
          // Browsers may require a fresh user interaction.
        });
      }
    };

    const handleNativeError = () => {
      if (disposed) return;

      if (!Hls.isSupported()) {
        setError("The video stream could not be loaded. Please try again.");
        setStatus("error");
      }
    };

    const handleHlsError = (_event: string, data: ErrorData) => {
      if (disposed || !data.fatal) return;

      setError("The video stream encountered an error. Please retry.");
      setStatus("error");
    };

    video.addEventListener("loadedmetadata", handleLoadedMetadata);
    video.addEventListener("error", handleNativeError);

    const loadPlayback = async (preservePosition = false) => {
      if (disposed) return;

      if (preservePosition) {
        pendingRestoreRef.current = {
          time: video.currentTime || 0,
          wasPlaying: !video.paused,
        };
      } else {
        pendingRestoreRef.current = null;
      }

      try {
        const playback = await requestPlayback(controller.signal);

        if (disposed) return;

        setError(null);

        const source =
          `https://stream.mux.com/` +
          `${encodeURIComponent(playback.playbackId)}.m3u8` +
          `?token=${encodeURIComponent(playback.playbackToken)}`;

        if (Hls.isSupported()) {
          if (!hls) {
            hls = new Hls({
              enableWorker: true,
            });

            hlsRef.current = hls;

            hls.on(Hls.Events.ERROR, handleHlsError);

            hls.attachMedia(video);
          }

          hls.loadSource(source);
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = source;
          video.load();
        } else {
          throw new Error("Your browser does not support HLS playback.");
        }

        setStatus("loading");

        clearRefreshTimer();

        // The playback API currently issues 15-minute tokens.
        // Request a fresh token 90 seconds before expiration.
        const refreshDelay = Math.max(60, playback.expiresInSeconds - 90);

        refreshTimer = setTimeout(() => {
          void loadPlayback(true);
        }, refreshDelay * 1000);
      } catch (err) {
        if (disposed || controller.signal.aborted) return;

        setError(
          err instanceof Error
            ? err.message
            : "Unable to start video playback.",
        );

        setStatus("error");
      }
    };

    void loadPlayback();

    return () => {
      disposed = true;

      controller.abort();

      clearRefreshTimer();

      video.removeEventListener("loadedmetadata", handleLoadedMetadata);

      video.removeEventListener("error", handleNativeError);

      hls?.destroy();

      hlsRef.current = null;

      pendingRestoreRef.current = null;

      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [attempt, requestPlayback]);

  const retry = () => {
    setError(null);
    setStatus("loading");
    setAttempt((previous) => previous + 1);
  };

  return (
    <section className="w-full space-y-4">
      <div className="relative aspect-video overflow-hidden bg-black shadow-2xl shadow-black/10">
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          controlsList="nodownload"
          onEnded={onEnded}
          aria-label={title}
          className="h-full w-full bg-black"
        />

        {status === "loading" && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="flex flex-col items-center gap-3 text-white">
              <div className="size-8 animate-spin rounded-full border-2 border-white/20 border-t-white motion-reduce:animate-none" />
              <p className="text-sm tracking-wide text-white/80">
                Preparing your lesson...
              </p>
            </div>
          </div>
        )}
      </div>

      {status === "ready" && !error && (
        <div className="flex items-center justify-between text-xs text-neutral-500">
          <span>Secure video stream</span>
          <span>Powered by Mux</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm text-red-800">{error}</p>

          <button
            type="button"
            onClick={retry}
            className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-red-900 underline underline-offset-4"
          >
            <RefreshCw className="size-4" />
            Retry
          </button>
        </div>
      )}
    </section>
  );
}
