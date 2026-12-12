import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomBytes } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import packagedFfmpeg from "ffmpeg-static";

const ffmpeg = process.env.Q6_FFMPEG || packagedFfmpeg;

export class HlsMedia {
  constructor(port, ha) {
    this.port = port;
    this.ha = ha;
  }

  async open(entity, requestId) {
    this.stop();
    const job = { entity, requestId, key: randomBytes(24).toString("hex"), touched: Date.now() };
    this.active = job;
    try {
      if (!ffmpeg) throw new Error("ffmpeg_missing");
      if (entity !== "pattern") job.source = await this.ha.stream(entity);
      if (this.active !== job) throw new Error("cancelled");
      job.directory = await mkdtemp(join(tmpdir(), "ha-tv-"));
      if (this.active !== job) throw new Error("cancelled");
      const source = job.source
        ? ["-protocol_whitelist", "http,tcp", "-rw_timeout", "15000000", "-i",
           "http://127.0.0.1:" + this.port + "/source/" + job.key + "/playlist.m3u8"]
        : ["-re", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25"];
      await this.start(job, source);
      for (let wait = 0; wait < 90; wait++) {
        if (this.active !== job || job.ended) throw new Error("ffmpeg_ended");
        if ((await stat(join(job.directory, "live.m3u8")).catch(() => null))?.size > 0) {
          this.lease = setInterval(() => {
            if (this.active === job && Date.now() - job.touched > 45000) this.stop(job.requestId);
          }, 5000);
          this.lease.unref();
          return { path: "/hls/" + job.key + "/live.m3u8" };
        }
        await pause(250);
      }
      throw new Error("stream_no_segments");
    } catch (error) {
      this.stop(job.requestId);
      if (job.directory && !job.child) await rm(job.directory, { recursive: true, force: true });
      throw error;
    }
  }

  async start(job, source) {
    const child = spawn(ffmpeg, [
      "-nostdin", "-hide_banner", "-loglevel", "error", ...source,
      "-map", "0:v:0", "-an", "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1",
      "-r", "25", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast",
      "-profile:v", "main", "-level:v", "3.1", "-g", "50", "-keyint_min", "50", "-sc_threshold", "0",
      "-f", "hls", "-hls_time", "2", "-hls_list_size", "6", "-hls_flags", "delete_segments+temp_file",
      "-hls_segment_filename", join(job.directory, "segment-%06d.ts"), join(job.directory, "live.m3u8")
    ], { stdio: "ignore" });
    job.child = child;
    job.done = new Promise(resolve => {
      child.once("error", () => { job.ended = true; });
      child.once("close", async () => {
        job.ended = true;
        await rm(job.directory, { recursive: true, force: true }).catch(() => {});
        resolve();
      });
    });
  }

  stop(requestId) {
    const job = this.active;
    if (!job || (requestId && requestId !== job.requestId)) return;
    this.active = undefined;
    clearInterval(this.lease);
    if (job.child && !job.ended) job.child.kill("SIGTERM");
    return job.done;
  }

  async serve(path, local, res) {
    const job = this.active;
    if (!job) return false;
    const upstream = /^\/source\/([a-f0-9]{48})\/(playlist\.m3u8|init\.mp4|segment\/\d+\.m4s)$/.exec(path);
    if (upstream && local && upstream[1] === job.key && job.source) {
      const data = await fetch(new URL(upstream[2], job.source.base), {
        headers: job.source.headers, redirect: "error", signal: AbortSignal.timeout(20000)
      });
      if (!data.ok) throw new Error("ha_source_unavailable");
      res.writeHead(200, { "Content-Type": data.headers.get("content-type") || "application/octet-stream", "Cache-Control": "no-store" });
      await pipeline(Readable.fromWeb(data.body), res);
      return true;
    }
    const downstream = /^\/hls\/([a-f0-9]{48})\/(live\.m3u8|segment-\d+\.ts)$/.exec(path);
    if (!downstream || downstream[1] !== job.key || !job.directory) return false;
    const file = join(job.directory, downstream[2]);
    const info = await stat(file);
    job.touched = Date.now();
    res.writeHead(200, {
      "Content-Type": file.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t",
      "Content-Length": info.size,
      "Cache-Control": "no-store"
    });
    await pipeline(createReadStream(file), res);
    return true;
  }
}
