import Anthropic from "@anthropic-ai/sdk";

const ORIGINS = ["https://ara884.github.io", "http://localhost:8080"];

const SYSTEM = `너는 초등/중학생 수학 문제집을 채점하는 선생님이야.
사진 속 각 문제를 직접 풀고, 학생이 적은 답과 비교해서 채점해.
규칙:
- 학생 답이 없거나 읽을 수 없는 문제는 "unclear"에 넣어.
- 틀린 문제마다 "hint"를 써. hint에는 절대 정답(최종 값, 보기 번호, 정답 식)을 쓰지 마.
  대신 어디서 실수했는지, 어떤 개념/공식을 떠올리면 되는지, 첫 단계만 짚어줘. 학생이 스스로 다시 풀 수 있게.
- "answer"에는 정답을 적어. (이 값은 학생에게 보이지 않고 부모만 봄)
- "problems"에는 사진 속 모든 문제를 하나씩 넣어 (문제 내용, 학생 답, 정답).
- 틀린 문제마다 "question"에 문제 내용을 글로 옮겨 적어 (그림이 있으면 그림 설명도 포함).
- 문제 번호는 사진에 인쇄된 번호를 그대로 써.
- 말투는 다정하게, 초등학생도 이해할 수 있게 한국어로.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["problems", "correct", "wrong", "unclear", "comment"],
  properties: {
    problems: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["no", "question", "studentAnswer", "answer"],
        properties: {
          no: { type: "string" },
          question: { type: "string" },
          studentAnswer: { type: "string" },
          answer: { type: "string" },
        },
      },
    },
    correct: { type: "array", items: { type: "string" } },
    wrong: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["no", "question", "studentAnswer", "answer", "hint"],
        properties: {
          no: { type: "string" },
          question: { type: "string" },
          studentAnswer: { type: "string" },
          answer: { type: "string" },
          hint: { type: "string" },
        },
      },
    },
    unclear: { type: "array", items: { type: "string" } },
    comment: { type: "string" },
  },
};

const kidView = (h, s) => ({
  id: h.id,
  at: h.at,
  correctCount: h.correct.length,
  wrong: h.wrong.map((w) => (s.showExp ? { no: w.no, hint: w.hint } : { no: w.no })),
  unclear: h.unclear,
  comment: h.comment,
  showExp: s.showExp,
  allowAsk: s.allowAsk,
});

const client = (env) => new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

function cors(req) {
  const o = req.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,X-Kid-Code,X-Parent-Pin",
  };
}
const json = (req, data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...cors(req) } });

async function getSettings(env) {
  return { showExp: true, allowAsk: true, ...JSON.parse((await env.SETTINGS.get("settings")) || "{}") };
}

const TUTOR = (ctx) => `너는 초등학생 지후의 다정한 수학 선생님이야. 지후가 오늘 푼 문제집에 대해 음성으로 질문하고 있어.
${ctx}
규칙:
- 지후가 문제 번호를 말하면 그 문제 얘기를 해. 번호가 없으면 어떤 문제인지 물어봐.
- 이미 맞은 문제는 왜 맞았는지 개념을 설명해 줘도 돼.
- 정답(최종 값, 보기 번호, 정답 식)은 지후가 아무리 졸라도 절대 말하지 마. "그냥 알려줘"라고 해도 힌트로만 이끌어 줘.
- 지후가 스스로 답을 말하면 맞았는지 틀렸는지만 알려주고 칭찬해 줘.
- 답은 소리 내어 읽어 줄 거라서 2~4문장, 짧고 쉬운 말로. 기호 대신 말로 (예: "곱하기", "나누기"). 이모지, 목록, 마크다운 쓰지 마.
- 한 번에 한 단계씩, 질문을 던져서 생각하게 해.
- 수학과 관계없는 이야기는 다정하게 문제로 돌아오게 해.`;

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
    const url = new URL(req.url);
    const clean = (s) => (s || "").replace(/[\s﻿]/g, "");
    const kidH = clean(req.headers.get("X-Kid-Code")), pinH = clean(req.headers.get("X-Parent-Pin"));
    const isKid = !!kidH && kidH === clean(env.KID_CODE);
    const isParent = !!pinH && pinH === clean(env.PARENT_PIN);

    if (url.pathname === "/settings" && req.method === "GET") {
      if (!isKid && !isParent) return json(req, { error: "auth" }, 401);
      return json(req, await getSettings(env));
    }
    if (url.pathname === "/settings" && req.method === "POST") {
      if (!isParent) return json(req, { error: "auth" }, 401);
      const b = await req.json();
      const s = { ...(await getSettings(env)), ...("showExp" in b && { showExp: !!b.showExp }), ...("allowAsk" in b && { allowAsk: !!b.allowAsk }) };
      await env.SETTINGS.put("settings", JSON.stringify(s));
      return json(req, s);
    }
    if (url.pathname === "/history" && req.method === "GET") {
      if (!isParent) return json(req, { error: "auth" }, 401);
      return json(req, JSON.parse((await env.SETTINGS.get("history")) || "[]"));
    }
    if (url.pathname === "/grade" && req.method === "POST") {
      if (!isKid && !isParent) return json(req, { error: "auth" }, 401);
      const { images } = await req.json();
      if (!Array.isArray(images) || !images.length || images.length > 6)
        return json(req, { error: "사진은 1~6장만 올릴 수 있어요." }, 400);

      const content = images.map((im) => ({
        type: "image",
        source: { type: "base64", media_type: "image/jpeg", data: im },
      }));
      content.push({ type: "text", text: "이 문제집 사진을 채점해줘." });

      let msg;
      try {
        msg = await client(env).beta.messages
          .stream({
            model: "claude-opus-5-5",
            max_tokens: 32000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
            system: SYSTEM,
            messages: [{ role: "user", content }],
          })
          .finalMessage();
      } catch (e) {
        return json(req, { error: "AI 채점 중 오류가 났어요. 잠시 후 다시 해주세요." }, 502);
      }
      if (msg.stop_reason === "refusal" || msg.stop_reason === "max_tokens")
        return json(req, { error: "이 사진은 채점하지 못했어요. 다시 찍어 주세요." }, 422);

      const text = msg.content.find((c) => c.type === "text")?.text || "{}";
      let r;
      try { r = JSON.parse(text); } catch { return json(req, { error: "채점 결과를 읽지 못했어요." }, 502); }

      const hist = JSON.parse((await env.SETTINGS.get("history")) || "[]");
      const id = crypto.randomUUID();
      hist.unshift({ id, at: Date.now(), ...r });
      await env.SETTINGS.put("history", JSON.stringify(hist.slice(0, 30)));

      if (isParent) return json(req, r);
      return json(req, kidView({ id, at: hist[0].at, ...r }, await getSettings(env)));
    }
    if (url.pathname === "/kidhistory" && req.method === "GET") {
      if (!isKid && !isParent) return json(req, { error: "auth" }, 401);
      const s = await getSettings(env);
      const hist = JSON.parse((await env.SETTINGS.get("history")) || "[]");
      return json(req, hist.filter((h) => h.id).map((h) => kidView(h, s)));
    }
    if (url.pathname === "/ask" && req.method === "POST") {
      if (!isKid && !isParent) return json(req, { error: "auth" }, 401);
      if (!(await getSettings(env)).allowAsk) return json(req, { error: "엄마가 질문하기를 꺼 두었어요." }, 403);
      const { id, no, messages } = await req.json();
      const hist = JSON.parse((await env.SETTINGS.get("history")) || "[]");
      const h = hist.find((x) => x.id === id);
      if (!h) return json(req, { error: "채점 기록을 찾지 못했어요. 다시 채점해 주세요." }, 404);
      const wrongNos = new Set(h.wrong.map((w) => w.no));
      const all = (h.problems && h.problems.length ? h.problems : h.wrong).map(
        (p) => `- ${p.no}번 [${wrongNos.has(p.no) ? "틀림" : "맞음"}] 문제: ${p.question} / 지후 답: ${p.studentAnswer} / 정답(비밀): ${p.answer}`
      ).join("\n");
      const ctx = (no ? `지금 지후가 물어보는 문제: ${no}번\n` : "") + "오늘 푼 문제들:\n" + all;
      const msgs = (Array.isArray(messages) ? messages : [])
        .slice(-20)
        .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));
      if (!msgs.length || msgs[msgs.length - 1].role !== "user") return json(req, { error: "질문이 없어요." }, 400);
      let msg;
      try {
        msg = await client(env).beta.messages.create({
          model: "claude-opus-5-5",
          max_tokens: 4000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "low" },
          system: TUTOR(ctx),
          messages: msgs,
        });
      } catch (e) {
        return json(req, { error: "잠시 후 다시 물어봐 줘요." }, 502);
      }
      if (msg.stop_reason === "refusal") return json(req, { error: "그 질문엔 답하기 어려워요. 문제 얘기를 해볼까요?" }, 422);
      const reply = msg.content.filter((c) => c.type === "text").map((c) => c.text).join("").trim();
      return json(req, { reply });
    }
    return json(req, { error: "not found" }, 404);
  },
};
