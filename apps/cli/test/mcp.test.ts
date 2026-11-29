import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sniffImageHeader } from "@stiksound/media-web";
import { MyInstantsProvider, TenorGifProvider, type FetchLike } from "@stiksound/providers";
import { MCP_INSTRUCTIONS, createMcpServer } from "../src/mcp/server";
import { FakeCliEngine, makeTinyPng, makeToneWav } from "./support";

const fixturesDir = path.resolve(__dirname, "../../../fixtures/myinstants");

interface ToolReply {
  isError: boolean;
  json: Record<string, any>;
  image: { data: string; mimeType: string } | undefined;
}

let workDir: string;
let outDir: string;
let pngPath: string;
let wavPath: string;
let client: Client;

async function call(name: string, args: Record<string, unknown>): Promise<ToolReply> {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  };
  const text = result.content.find((item) => item.type === "text")?.text ?? "{}";
  const image = result.content.find((item) => item.type === "image");
  return {
    isError: result.isError === true,
    json: JSON.parse(text) as Record<string, any>,
    image: image ? { data: image.data!, mimeType: image.mimeType! } : undefined
  };
}

describe("apps/cli integrated MCP server (`stiksound mcp`)", () => {
  beforeAll(async () => {
    workDir = await mkdtemp(path.join(os.tmpdir(), "stiksound-cli-mcp-"));
    outDir = path.join(workDir, "out");
    pngPath = path.join(workDir, "cat.png");
    wavPath = path.join(workDir, "tone.wav");
    await Promise.all([
      writeFile(pngPath, makeTinyPng(800, 600, true)),
      writeFile(wavPath, makeToneWav(3000))
    ]);

    const html = await readFile(path.join(fixturesDir, "instant-page.html"));
    const searchHtml = await readFile(path.join(fixturesDir, "search-results.html"));
    const fakeMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xfb, 0x90, 0x00, 0x00, 0x00]);
    const fakeFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes("/media/sounds/")) return new Response(Buffer.from(fakeMp3));
      if (url.includes("/search/")) return new Response(Buffer.from(searchHtml));
      return new Response(Buffer.from(html));
    };

    const tinyAnimatedGif = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
      0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x02, 0x00,
      0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x02, 0x00,
      0x3b
    ]);
    const fakeTenorFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://tenor.googleapis.com/")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: "t-1",
                content_description: "Shocked Cat GIF",
                itemurl: "https://tenor.com/view/shocked-cat-t1",
                media_formats: { gif: { url: "https://media.tenor.com/abc/shocked-cat.gif" } }
              },
              {
                id: "t-2",
                content_description: "Happy Cat GIF",
                itemurl: "https://tenor.com/view/happy-cat-t2",
                media_formats: { gif: { url: "https://media1.tenor.com/def/happy-cat.gif" } }
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes("not-a-gif.gif")) {
        // JPEG header bytes
        return new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]));
      }
      return new Response(Buffer.from(tinyAnimatedGif));
    };

    const server = createMcpServer({
      engine: new FakeCliEngine(),
      providers: [new MyInstantsProvider(fakeFetch)],
      gifProvider: new TenorGifProvider(fakeTenorFetch, { getApiKey: () => "test-tenor-key" }),
      outputDir: outDir,
      copyToClipboard: async () => true
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test-client", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  });

  afterAll(async () => {
    await client?.close();
    await rm(workDir, { recursive: true, force: true });
  });

  it("advertises all eight tools with schemas and GIF-first + pack instructions", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "check_environment",
      "create_sound_sticker",
      "create_sticker_pack",
      "export_project",
      "plan_sticker_pack",
      "probe_media",
      "search_meme_gifs",
      "search_sounds"
    ]);

    const createSchema = tools.find((t) => t.name === "create_sound_sticker")?.inputSchema as {
      properties?: Record<string, unknown>;
    };
    expect(createSchema?.properties?.generate).toBeUndefined();
    expect(createSchema?.properties?.prompt).toBeUndefined();

    const instructions = client.getInstructions() ?? MCP_INSTRUCTIONS;
    expect(instructions).toContain("search_meme_gifs");
    expect(instructions).toContain("Do not generate an image or a GIF with an image tool unless the user explicitly asks");
    expect(instructions).toContain("tenor.googleapis.com");
    expect(instructions).toContain("plan_sticker_pack");
    expect(instructions).toContain("create_sticker_pack");
    expect(instructions).toContain("confirm: true");
  });

  it("requires absolute paths in MCP mode (rejects relative paths)", async () => {
    const reply = await call("probe_media", { path: "cat.png" });
    expect(reply.isError).toBe(true);
    expect(reply.json.error).toMatchObject({ code: "invalid-input" });
    expect(reply.json.error.message).toContain("absolute path");
  });

  it("supports single-prompt flow: search_sounds + text-only create_sound_sticker + export_project", async () => {
    const found = await call("search_sounds", { query: "airhorn", limit: 3 });
    expect(found.isError).toBe(false);
    expect(found.json.count).toBe(3);
    const chosenUrl = found.json.results[1].page_url;
    expect(chosenUrl).toBe("https://www.myinstants.com/en/instant/airhorn-classic/");

    const created = await call("create_sound_sticker", {
      text: "LITERALMENTE YO",
      text_style: "meme",
      myinstants_url: chosenUrl,
      trim: "loudest",
      profile: "video-mp4",
      save_project: true
    });
    expect(created.isError).toBe(false);
    expect(created.json).toMatchObject({
      profile: "video-mp4",
      output_px: "512x512",
      sticker: { format: "png", width: 512, height: 512 },
      audio: { source: "myinstants", source_name: "Airhorn Classic" }
    });
    expect(created.json.project_path).toMatch(/\.stiksound\.zip$/);
    expect(created.image?.mimeType).toBe("image/webp");

    // Re-export the text-generated project to transparent WebM
    const reexported = await call("export_project", {
      project_path: created.json.project_path,
      profile: "video-webm-alpha"
    });
    expect(reexported.isError).toBe(false);
    expect(reexported.json.profile).toBe("video-webm-alpha");

    // Static transparent text-only WebP (no audio, no image_path)
    const staticText = await call("create_sound_sticker", {
      text: "NO PUEDE SER",
      transparent_background: true,
      profile: "standard-webp"
    });
    expect(staticText.isError).toBe(false);
    expect(staticText.json.profile).toBe("standard-webp");
    expect(staticText.json.audio).toBeUndefined();

    // Validation: neither image_path nor text, and both image_path and text
    const missingVisual = await call("create_sound_sticker", { profile: "standard-webp" });
    expect(missingVisual.isError).toBe(true);
    expect(missingVisual.json.error.code).toBe("invalid-input");

    const bothVisuals = await call("create_sound_sticker", {
      image_path: pngPath,
      text: "Duplicate",
      profile: "standard-webp"
    });
    expect(bothVisuals.isError).toBe(true);
    expect(bothVisuals.json.error.code).toBe("invalid-input");

    const transparentOnImage = await call("create_sound_sticker", {
      image_path: pngPath,
      background_color: "transparent",
      profile: "standard-webp"
    });
    expect(transparentOnImage.isError).toBe(true);
    expect(transparentOnImage.json.error.code).toBe("invalid-input");
  });

  it("reports local environment via check_environment", async () => {
    const env = await call("check_environment", {});
    expect(env.isError).toBe(false);
    expect(env.json.webp_wasm.available).toBe(true);
    expect(env.json.text_renderer.available).toBe(true);
  });

  it("probes, creates with MyInstants + save_project, and re-exports via MCP", async () => {
    const probed = await call("probe_media", { path: pngPath });
    expect(probed.isError).toBe(false);
    expect(probed.json).toMatchObject({ kind: "image", width: 800, height: 600, output_px: "512x512" });
    expect(probed.image?.mimeType).toBe("image/webp");
    expect(sniffImageHeader(new Uint8Array(Buffer.from(probed.image!.data, "base64")))).toMatchObject({
      format: "webp",
      width: 512,
      height: 512
    });

    const created = await call("create_sound_sticker", {
      image_path: pngPath,
      myinstants_url: "https://www.myinstants.com/en/instant/airhorn-classic/",
      profile: "sound-bundle",
      save_project: true
    });
    expect(created.isError).toBe(false);
    expect(created.json.audio.source).toBe("myinstants");
    expect(created.json.project_path).toMatch(/\.stiksound\.zip$/);

    const exported = await call("export_project", {
      project_path: created.json.project_path,
      profile: "standard-webp"
    });
    expect(exported.isError).toBe(false);
    expect(exported.json.profile).toBe("standard-webp");
    expect(exported.json.audio).toBeUndefined();
  });

  it("supports search_meme_gifs (list, one, random, missing-api-key, and JPEG rejection)", async () => {
    const listed = await call("search_meme_gifs", { query: "shocked cat" });
    expect(listed.isError).toBe(false);
    expect(listed.json.count).toBe(2);
    expect(listed.json.selected).toBeUndefined();
    expect(listed.image).toBeUndefined();

    const saveDir = path.join(workDir, "gif-sources");
    const picked = await call("search_meme_gifs", {
      query: "shocked cat",
      pick: "one",
      save_dir: saveDir
    });
    expect(picked.isError).toBe(false);
    expect(picked.json.title).toBe("Shocked Cat GIF");
    expect(picked.json.path).toContain(saveDir);
    expect(sniffImageHeader(new Uint8Array(await readFile(picked.json.path)))).toMatchObject({
      format: "gif",
      animated: true
    });

    const randomPick = await call("search_meme_gifs", { random: true, save_dir: saveDir });
    expect(randomPick.isError).toBe(false);
    expect(randomPick.json.random).toBe(true);
    expect(randomPick.json.path).toBeTruthy();

    // No-key provider error
    const noKeyServer = createMcpServer({
      engine: new FakeCliEngine(),
      gifProvider: new TenorGifProvider(async () => new Response("{}"), { getApiKey: () => undefined }),
      outputDir: outDir
    });
    const [noKeyCt, noKeySt] = InMemoryTransport.createLinkedPair();
    const noKeyClient = new Client({ name: "no-key", version: "0.0.0" });
    await Promise.all([noKeyServer.connect(noKeySt), noKeyClient.connect(noKeyCt)]);
    const noKeyReply = (await noKeyClient.callTool({
      name: "search_meme_gifs",
      arguments: { query: "cat" }
    })) as { isError?: boolean; content: Array<{ text?: string }> };
    expect(noKeyReply.isError).toBe(true);
    expect(JSON.parse(noKeyReply.content[0]!.text!).error.code).toBe("missing-api-key");
    await noKeyClient.close();

    // Non-GIF payload (JPEG) rejected as unsupported-image
    const jpegServer = createMcpServer({
      engine: new FakeCliEngine(),
      gifProvider: {
        id: "tenor",
        search: async () => [
          {
            id: "bad",
            title: "JPEG Pretender",
            source_page: "https://tenor.com/view/bad",
            media_url: "https://media.tenor.com/bad.gif"
          }
        ],
        download: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
      },
      outputDir: outDir
    });
    const [jCt, jSt] = InMemoryTransport.createLinkedPair();
    const jClient = new Client({ name: "bad-gif", version: "0.0.0" });
    await Promise.all([jpegServer.connect(jSt), jClient.connect(jCt)]);
    const badReply = (await jClient.callTool({
      name: "search_meme_gifs",
      arguments: { query: "cat", pick: "one", save_dir: saveDir }
    })) as { isError?: boolean; content: Array<{ text?: string }> };
    expect(badReply.isError).toBe(true);
    expect(JSON.parse(badReply.content[0]!.text!).error.code).toBe("unsupported-image");
    await jClient.close();
  });

  it("supports plan_sticker_pack and create_sticker_pack with confirm gate and no image previews", async () => {
    // Rejects relative input_dir
    const relPlan = await call("plan_sticker_pack", { input_dir: "relative-dir" });
    expect(relPlan.isError).toBe(true);
    expect(relPlan.json.error.code).toBe("invalid-input");

    const packIn = path.join(workDir, "mcp-pack-in");
    await mkdir(packIn, { recursive: true });
    await writeFile(path.join(packIn, "a.png"), makeTinyPng(100, 100));
    await writeFile(
      path.join(packIn, "b_anim.gif"),
      new Uint8Array([
        0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
        0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x02, 0x00,
        0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x02, 0x00,
        0x3b
      ])
    );
    await writeFile(path.join(packIn, "s1.wav"), makeToneWav(1200));

    // Read-only plan with roulette + seed
    const planned = await call("plan_sticker_pack", {
      input_dir: packIn,
      profile: "video-mp4",
      audio_mode: "roulette",
      seed: 123
    });
    expect(planned.isError).toBe(false);
    expect(planned.image).toBeUndefined();
    expect(planned.json.audio_mode_resolved).toBe("roulette");
    expect(planned.json.seed).toBe(123);

    // Confirm gate rejects confirm: false
    const unconfirmed = await call("create_sticker_pack", {
      input_dir: packIn,
      profile: "standard-webp",
      confirm: false
    });
    expect(unconfirmed.isError).toBe(true);
    expect(unconfirmed.json.error.code).toBe("invalid-input");

    // Partial failure with confirm: true returns isError: false and no image preview blocks
    const partial = await call("create_sticker_pack", {
      input_dir: packIn,
      profile: "standard-webp",
      confirm: true
    });
    expect(partial.isError).toBe(false);
    expect(partial.image).toBeUndefined();
    expect(partial.json.kind).toBe("stiksound-pack");
    expect(partial.json.summary).toMatchObject({ exported: 1, failed: 1 });
  });
});
