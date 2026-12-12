// Talk to the hosted NIBIRU Visitor Assistant (Claude Managed Agent, defined in agents/nibiru-visitor/).
//   npm run visitor:agent -w @nibiru/server                          -> interactive chat
//   npm run visitor:agent -w @nibiru/server -- "unde e toaleta?" ...  -> one turn per argument, then exit
// Needs ANTHROPIC_API_KEY and NIBIRU_AGENT_ID / NIBIRU_ENV_ID / NIBIRU_VAULT_ID (see .env.example).
// The agent and environment are created with `ant apply` (never here): this script only starts sessions.
import Anthropic from "@anthropic-ai/sdk";
import readline from "node:readline/promises";
import "../env.ts"; // loads the repo-root .env

const AGENT_ID = process.env.NIBIRU_AGENT_ID;
const ENV_ID = process.env.NIBIRU_ENV_ID;
const VAULT_ID = process.env.NIBIRU_VAULT_ID;
if (!AGENT_ID || !ENV_ID || !VAULT_ID) {
  console.error("Set NIBIRU_AGENT_ID, NIBIRU_ENV_ID and NIBIRU_VAULT_ID (IDs are in claude-lock.json).");
  process.exit(1);
}

const client = new Anthropic();
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const scripted = process.argv.slice(2);

const session = await client.beta.sessions.create({
  agent: AGENT_ID,
  environment_id: ENV_ID,
  vault_ids: [VAULT_ID],
  async_tools: { type: "enabled" },
  title: "Visitor assistant test",
  // Hard cap per test session: $1 at list prices (minor units).
  budget: { type: "limit", max_list_cost: { amount: "100", currency: "USD" } },
});
console.log(`session ${session.id}\nwatch: https://platform.claude.com/workspaces/default/agents/sessions/${session.id}\n`);

const answered = new Set<string>(); // confirmations already sent (several events can list the same call)

/** report_incident may pause for approval under `auto`. Interactive: ask; scripted: deny (nobody to approve). */
async function confirm(id: string, name: string, input: unknown) {
  if (answered.has(id)) return;
  answered.add(id);
  let allow = false;
  if (!scripted.length) {
    const a = await rl.question(`\n[approve ${name} ${JSON.stringify(input)}? y/N] `);
    allow = a.trim().toLowerCase().startsWith("y");
  }
  await client.beta.sessions.events.send(session.id, {
    events: [
      allow
        ? { type: "user.tool_confirmation", tool_use_id: id, result: "allow" }
        : { type: "user.tool_confirmation", tool_use_id: id, result: "deny", deny_message: "Not approved by staff in this test client." },
    ],
  });
}

/** Sends one visitor message and prints events until the turn ends. Reconnects if the stream drops early. */
async function turn(text: string) {
  let sent = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    const stream = await client.beta.sessions.events.stream(session.id); // stream first, then send
    if (!sent) {
      await client.beta.sessions.events.send(session.id, { events: [{ type: "user.message", content: [{ type: "text", text }] }] });
      sent = true;
    }
    for await (const event of stream) {
      switch (event.type) {
        case "agent.message":
          for (const b of event.content) if (b.type === "text") process.stdout.write(b.text);
          break;
        case "agent.mcp_tool_use":
          console.log(`\n  · ${event.name} ${JSON.stringify(event.input)} [${event.evaluated_permission}]`);
          if (event.evaluated_permission === "ask") await confirm(event.id, event.name, event.input);
          break;
        case "session.error":
          console.log(`\n  ! session error: ${JSON.stringify(event)}`);
          break;
        case "session.status_idle":
          if (event.stop_reason.type !== "requires_action") {
            if (event.stop_reason.type !== "end_turn") console.log(`\n  (idle: ${event.stop_reason.type})`);
            return;
          }
          break;
        case "session.status_terminated":
          console.log("\n  (session terminated)");
          return;
      }
    }
  }
  console.log("\n  (stream ended before the turn finished)");
}

if (scripted.length) {
  for (const q of scripted) {
    console.log(`\n> ${q}`);
    await turn(q);
    console.log();
  }
} else {
  console.log("Scrie o întrebare (Ctrl+C / empty line to quit).");
  for (;;) {
    const q = (await rl.question("\n> ")).trim();
    if (!q) break;
    await turn(q);
    console.log();
  }
}
const s = await client.beta.sessions.retrieve(session.id);
console.log(`\nusage: ${JSON.stringify(s.usage)}`);
rl.close();
