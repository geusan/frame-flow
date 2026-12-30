import assert from "node:assert/strict";
import { createSender, videoLinks, messageIssue } from "../src/features/director/chat.ts";

const test = globalThis.test ?? (await import("node:test")).test;

test("Korean prompts preserve a URL's query, remove sentence punctuation and deduplicate", () => {
  const a = "https://youtu.be/abc?t=2&si=foo";
  const b = "https://example.org/b.mp4";
  const text = "이 영상 " + a + "처럼 만들어 줘. (" + a + ")\n소재: " + b + ".";
  assert.deepEqual(videoLinks(text), [
    { url: a, role: "reference" },
    { url: b, role: "material" },
  ]);
  assert.equal(videoLinks(text, { [b]: "reference" })[1].role, "reference");
  assert.equal(videoLinks("소재를 아래처럼 편집해 줘 " + a)[0].role, "reference");
  assert.deepEqual(videoLinks("어떤 포맷이 좋을까?"), []);
});

test("check limits and reject invalid or credential-bearing links before uploading", () => {
  assert.ok(messageIssue(videoLinks("https://foo:pass@site.example/file"), 0));
  const links = Array.from({ length: 5 }, (_, i) => ({ url: "https://example.org/" + i, role: "reference" }));
  assert.ok(messageIssue(links, 0));
  assert.equal(messageIssue(links.slice(0, 4), 6), "");
  assert.ok(messageIssue([{ ...links[0], role: "material" }], 6));
});

test("retry a lost response without duplicating a file or first project", async () => {
  let uploads = 0;
  let issued = 0;
  const calls = [];
  const send = createSender(
    {
      upload: async () => ({ id: "art_" + ++uploads }),
      chat: async (data) => {
        calls.push(data);
        if (calls.length === 1) throw new Error("network");
        return { project_id: "project", job_id: "job" };
      },
    },
    () => String(++issued),
  );
  const draft = {
    text: "30초로 편집",
    revision: 1,
    files: [new File(["video"], "a.mp4")],
    limit: 1,
    materials: [],
    links: [],
  };
  await assert.rejects(send(draft), /network/);
  await send(draft);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[1].materials, ["art_1"]);
  assert.equal(uploads, 1);
  await send({ ...draft, project_id: "project", revision: 2, text: "다른 편도 만들어줘" });
  assert.notEqual(calls[1].request_id, calls[2].request_id);
  assert.equal(calls[2].project_id, "project");
});
