"use strict";
// The chat for visitors who are not signed in to Claude. It has the same call shape as the
// sampler on claude.ai, and talks to the server in guide/. The server owns the instructions,
// so the first message, which carries them on claude.ai, is not sent.
const GUIDE_URL = "";   // the address of the deployed guide server; empty keeps the chat off
const GUIDE_TURNS = 8;

function publicGuide() {
  if (!GUIDE_URL) return null;
  const sample = async ([, ...turns], { tools = [], onText, signal } = {}) => {
    const context = { place: askPlace(), layer: curLens.id, language: askLanguage() };
    const messages = [...turns];
    for (let n = 0; n < GUIDE_TURNS; n++) {
      const { content, stop_reason } = await guideCall({ context, messages }, onText, signal);
      const text = content.filter(b => b.type === "text").map(b => b.text).join("").trim();
      if (stop_reason === "refusal") throw { code: "refused" };
      const calls = content.filter(b => b.type === "tool_use");
      if (stop_reason !== "tool_use" || !calls.length) {
        if (!text) throw { code: "empty_completion" };
        return { text, truncated: stop_reason === "max_tokens" };
      }
      messages.push({ role: "assistant", content });
      const results = [];
      for (const call of calls) {
        const tool = tools.find(t => t.name === call.name), result = { type: "tool_result", tool_use_id: call.id };
        try { result.content = JSON.stringify(await tool.execute(call.input)); }
        catch (e) { result.content = tool ? String(e?.message || e) : "Unknown tool"; result.is_error = true; }
        results.push(result);
      }
      messages.push({ role: "user", content: results });
    }
    throw { code: "empty_completion" };
  };
  sample.limits = async () => ({ tools: { maxCount: 20 } });
  return sample;
}
async function guideCall(body, onText, signal) {
  let res;
  try { res = await fetch(GUIDE_URL + "/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal }); }
  catch (e) { throw { code: signal?.aborted ? "cancelled" : "busy" }; }
  if (!res.ok) throw { code: (await res.json().catch(() => ({}))).error || "failed" };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "", text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + value).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        const part = JSON.parse(line);
        if (part.error) throw { code: part.error };
        if (part.message) return part.message;
        text += part.text; onText?.({ text });
      }
    }
  } catch (e) { throw signal?.aborted ? { code: "cancelled" } : e; }
  throw { code: "failed" };
}
