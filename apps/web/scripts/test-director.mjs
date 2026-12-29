import assert from "node:assert/strict";
import test from "node:test";
import { needsRefresh, project, rangeIssue, time, timeline } from "../src/features/director/story.ts";

const shot = (source, start_ms, end_ms) => ({
  source,
  start_ms,
  end_ms,
  role: "hook",
  caption: "",
  reason: "intro",
  rules: [],
  look: { zoom: 1, font_size: 40, outline: 0, color: "#ffffff" },
});
const episode = {
  run_id: "run",
  version: 1,
  progress: 100,
  status: "SUCCEEDED",
  error: null,
  artifact_id: "result",
  materials: ["first", "second"],
  plan: {
    title: "test",
    angle: "angle",
    scenes: [shot(1, 12000, 67000), shot(0, 4000, 9000)],
  },
};

test("feedback times refer to the edited video even when the source order changes", () => {
  const [intro, reveal] = timeline(episode);
  assert.equal(intro.sourceId, "second");
  assert.equal(reveal.sourceId, "first");
  assert.equal(time(reveal.start), "00:55");
  assert.equal(time(reveal.end), "01:00");
  assert.equal(time(60120), "01:00.12");
  assert.equal(rangeIssue(episode, 55000, 60000), "");
  assert.equal(rangeIssue(episode, 54800, 55500), "");
  for (const [a, b] of [
    [-1, 500],
    [0, 0],
    [0, 60001],
    [54999, 56000],
    [55000, 55001],
  ])
    assert.ok(rangeIssue(episode, a, b));
  const full = { ...episode, plan: { ...episode.plan, scenes: Array(11).fill(intro) } };
  assert.ok(rangeIssue(full, 0, 300));
  assert.equal(rangeIssue(full, 0, 300, true), "");
  assert.ok(rangeIssue(full, -1, 300, true));
  assert.equal(rangeIssue(full, 0, 55000), "");
});

test("poll while any render or project planning task is pending and stop after terminal states", () => {
  const data = project.parse({
    id: "test",
    revision: 1,
    name: "test",
    prompt: "",
    model_alias: "alias",
    active_job_id: null,
    workflow_id: "workflow",
    format_prompt: "",
    rules: [],
    references: [],
    jobs: [
      {
        id: "job",
        state: "ready",
        kind: "produce",
        stale: false,
        summary: "",
        created_at: "",
        order: {},
        cost: { amount_usd: null, call_count: 1 },
        snapshot: { model: "model", revision: 1, format_prompt: "" },
        episodes: [episode, episode],
      },
    ],
  });
  assert.equal(needsRefresh(data), false);
  assert.equal(needsRefresh({ ...data, active_job_id: "job2" }), true);
  const second = data.jobs[0].episodes[1];
  second.status = "RUNNING";
  assert.equal(needsRefresh(data), true);
  second.status = "FAILED";
  assert.equal(needsRefresh(data), false);
  second.plan.scenes.length = 0;
  assert.equal(project.safeParse(data).success, false);
});
