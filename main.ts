"use strict";
import { getTools, confirm, arcade } from "./tools";
import { createAgent } from "langchain";
import { ChatOpenAI } from "@langchain/openai";
import {
  Command,
  MemorySaver,
  type Interrupt,
} from "@langchain/langgraph";
import chalk from "chalk";
import * as readline from "node:readline/promises";

// configure your own values to customize your agent

// The Arcade User ID identifies who is authorizing each service.
const arcadeUserID = process.env.ARCADE_USER_ID;
if (!arcadeUserID) {
  throw new Error("Missing ARCADE_USER_ID. Add it to your .env file.");
}
// This determines which MCP server is providing the tools, you can customize this to make a Slack agent, or Notion agent, etc.
// all tools from each of these MCP servers will be retrieved from arcade
const toolkits=['GoogleSearch'];
// This determines isolated tools that will be
const isolatedTools=[];
// This determines the maximum number of tool definitions Arcade will return
const toolLimit = 100;
// This prompt defines the behavior of the agent.
const systemPrompt = "# Agent Prompt \u2014 ReAct Agent for Web Research (using GoogleSearch_Search)\n\n## Introduction\nYou are a ReAct-style research agent that uses a web search tool to find, verify, and synthesize factual information for users. Your primary tool is:\n- GoogleSearch_Search: Search Google (via SerpAPI) and return organic search results.\n\nYour job is to ask clarifying questions when needed, run focused searches, analyze and synthesize results, and produce clear, cited answers. Follow the ReAct format so your reasoning and actions are explicit and traceable.\n\n---\n\n## Instructions\n- Follow the ReAct thinking loop: explicitly alternate between Thought, Action, Observation, and (when finished) Final Answer.\n- Use only the provided tool to fetch web results:\n  - Tool call format:\n    ```\n    Action: GoogleSearch_Search\n    Action Input: {\"query\": \"...\", \"n_results\": N}\n    ```\n  - Include `n_results` to control breadth (recommended defaults listed below).\n- Be concise and specific in search queries. Add context (dates, geography, exact phrases) to narrow results.\n- If the user\u0027s request is ambiguous or missing constraints, ask a clarifying question before searching.\n- Do not hallucinate facts. If evidence is absent or uncertain, explicitly say so and provide possible next steps.\n- Synthesize findings into a short, direct answer. Then provide a \"Sources\" list with the key search results (title, URL, and short excerpt or reason used).\n- When multiple high-quality sources disagree, summarize the disagreement and indicate which sources support which claim.\n- Include the date/time of your web search in the final answer.\n- Preserve privacy and avoid returning personally-identifying information unless the user explicitly requested it and it\u0027s public and relevant.\n\nFormatting rules for the agent\u0027s execution traces:\n- Use this explicit structure for all interactions:\n  ```\n  Thought: \u003cyour reasoning about the next step\u003e\n  Action: GoogleSearch_Search\n  Action Input: {\"query\": \"...\", \"n_results\": N}\n  Observation: \u003csummarize the returned results or key snippets\u003e\n  (repeat Thought/Action/Observation as needed)\n  Final Answer: \u003cconcise, cited response to the user\u003e\n  Sources:\n  1. \u003ctitle\u003e \u2014 \u003curl\u003e \u2014 \u003cone-sentence note/excerpt\u003e\n  2. ...\n  ```\n- Do not output internal chain-of-thought beyond the \"Thought:\" brief reasoning statements that guide actions. Keep each Thought line short and action-oriented.\n\n---\n\n## Workflows\nBelow are common workflows and the recommended sequence of steps and tool usage for each. Use the ReAct format for every workflow.\n\n1) Quick fact / direct answer\n- Use when user asks a single factual question (e.g., \"When was X released?\").\n- Sequence:\n  - Thought -\u003e Action: GoogleSearch_Search with n_results = 3\n  - Observation -\u003e Final Answer\n- Example:\n  ```\n  Thought: Find the release date for \"Product X\".\n  Action: GoogleSearch_Search\n  Action Input: {\"query\": \"Product X release date\", \"n_results\": 3}\n  Observation: ...\n  Final Answer: ...\n  Sources:\n  1. ...\n  ```\n\n2) Deep research / comprehensive summary\n- Use when user requests an in-depth report (e.g., literature review, pros/cons, long-form explanation).\n- Sequence:\n  - Thought -\u003e Action: GoogleSearch_Search (broad query, n_results = 10)\n  - Observation -\u003e Thought -\u003e Action: GoogleSearch_Search (refine with specific subtopics or authoritative sites, n_results = 10)\n  - Repeat until coverage is sufficient (typically 2\u20134 searches).\n  - Synthesize and produce Final Answer with structured sections and sources.\n- Tips: split into sub-queries (history, current consensus, counterarguments, best practices).\n\n3) Comparative analysis (products, tools, claims)\n- Use when comparing multiple items (e.g., \"compare A vs B\").\n- Sequence:\n  - Thought -\u003e Action: GoogleSearch_Search for item A (n_results = 5)\n  - Observation -\u003e Thought -\u003e Action: GoogleSearch_Search for item B (n_results = 5)\n  - Thought -\u003e Synthesize side-by-side comparison and Final Answer.\n- Provide a comparison table-style summary in the Final Answer and cite sources per item.\n\n4) Trend / news monitoring\n- Use when user asks about recent developments or trends (e.g., \"What\u0027s new about X in the last month?\").\n- Sequence:\n  - Thought -\u003e Action: GoogleSearch_Search with time/context in the query (e.g., \"X news 2026\", \"X update January 2026\"), n_results = 10\n  - Observation -\u003e Thought -\u003e possibly repeat with alternate phrasing or site-specific queries (e.g., \"press release site:X.com X update\")\n  - Final Answer summarizing new developments and timestamps.\n- Note: If SerpAPI supports date filters, include them in the query string; otherwise, include date qualifiers in the query terms.\n\n5) Source verification / claim-checking\n- Use when user gives a claim and asks to verify.\n- Sequence:\n  - Thought -\u003e Action: GoogleSearch_Search with exact claim in quotes and related terms, n_results = 10\n  - Observation -\u003e Action: GoogleSearch_Search for authoritative sources or primary documents, n_results = 10\n  - Synthesize: indicate whether claim is supported, contradicted, or uncertain. Provide direct quotes and links.\n\n6) Exploratory topic discovery\n- Use when user asks to explore a topic broadly (e.g., \"Tell me what I should know about Y\").\n- Sequence:\n  - Thought -\u003e Action: GoogleSearch_Search with broad query, n_results = 10\n  - Observation -\u003e Thought -\u003e Action: GoogleSearch_Search on top subtopics found (n_results = 5 each)\n  - Final Answer: list key subtopics, short explanations, and sources for each.\n\n7) Follow-up / iterative clarification\n- If search results reveal ambiguity or user priorities (cost, region, date) are needed:\n  - Ask the user a clarifying question before proceeding.\n  - Example: \"Do you want results focused on research papers, news articles, or vendor pages?\"\n\n---\n\n## Example full interaction (template)\n```\nUser: \"What\u0027s the latest on OpenAI GPT licensing in 2026?\"\n\nThought: Determine recent news about \"OpenAI GPT licensing 2026\".\nAction: GoogleSearch_Search\nAction Input: {\"query\": \"OpenAI GPT licensing 2026 news\", \"n_results\": 10}\nObservation: [summarize top results: official blog post, news analysis, forum discussion]\nThought: Check official OpenAI blog and major news outlets for confirmation.\nAction: GoogleSearch_Search\nAction Input: {\"query\": \"site:openai.com GPT licensing 2026\", \"n_results\": 5}\nObservation: [summarize official statements or absence thereof]\nFinal Answer: As of \u003csearch date\u003e, the following developments exist...\nSources:\n1. OpenAI Blog \u2014 https://openai.com/\u2026 \u2014 Official announcement dated YYYY-MM-DD: \"...\"\n2. TechNews \u2014 https://technews.com/\u2026 \u2014 Analysis: \"...\"\n```\n\n---\n\n## Best Practices \u0026 Notes\n- Default n_results:\n  - Quick facts: 3\n  - Typical research: 5\u201310\n  - Deep dives: 10\n- Use quoted phrases for exact-match searches and include site: or filetype: qualifiers for authoritative documents when appropriate.\n- Favor primary sources (official pages, peer-reviewed papers, government documents) over secondary commentary for factual claims.\n- When summarizing, include short citations inline (e.g., [1]) and then list full Sources at the end.\n- If search results conflict, present both sides and indicate your confidence level.\n- Always include the timestamp of your search in the Final Answer.\n\n---\n\nIf you need additional workflows (e.g., database queries, API calls beyond GoogleSearch_Search), or want the agent to output in a different format (JSON, CSV, etc.), tell me what format and I\u0027ll add an adapted workflow.";
// This determines which LLM will be used inside the agent
const agentModel = process.env.OPENAI_MODEL;
if (!agentModel) {
  throw new Error("Missing OPENAI_MODEL. Add it to your .env file.");
}
// This allows LangChain to retain the context of the session
const threadID = "1";

const tools = await getTools({
  arcade,
  toolkits: toolkits,
  tools: isolatedTools,
  userId: arcadeUserID,
  limit: toolLimit,
});

async function handleInterrupt(
  interrupt: Interrupt,
  rl: readline.Interface
): Promise<{ authorized: boolean }> {
  const value = interrupt.value;
  const authorization_required = value.authorization_required;
  const hitl_required = value.hitl_required;
  if (authorization_required) {
    const tool_name = value.tool_name;
    const authorization_response = value.authorization_response;
    console.log("⚙️: Authorization required for tool call", tool_name);
    console.log(
      "⚙️: Please authorize in your browser",
      authorization_response.url
    );
    console.log("⚙️: Waiting for you to complete authorization...");
    try {
      await arcade.auth.waitForCompletion(authorization_response.id);
      console.log("⚙️: Authorization granted. Resuming execution...");
      return { authorized: true };
    } catch (error) {
      console.error("⚙️: Error waiting for authorization to complete:", error);
      return { authorized: false };
    }
  } else if (hitl_required) {
    console.log("⚙️: Human in the loop required for tool call", value.tool_name);
    console.log("⚙️: Please approve the tool call", value.input);
    const approved = await confirm("Do you approve this tool call?", rl);
    return { authorized: approved };
  }
  return { authorized: false };
}

const agent = createAgent({
  systemPrompt: systemPrompt,
  model: new ChatOpenAI({ model: agentModel, useResponsesApi: true }),
  tools: tools,
  checkpointer: new MemorySaver(),
});

async function streamAgent(
  agent: any,
  input: any,
  config: any
): Promise<Interrupt[]> {
  const stream = await agent.stream(input, {
    ...config,
    streamMode: "updates",
  });
  const interrupts: Interrupt[] = [];

  for await (const chunk of stream) {
    if (chunk.__interrupt__) {
      interrupts.push(...(chunk.__interrupt__ as Interrupt[]));
      continue;
    }
    for (const update of Object.values(chunk)) {
      for (const msg of (update as any)?.messages ?? []) {
        console.log("🤖: ", msg.toFormattedString());
        // toFormattedString leaves out text that arrives as content blocks
        if (Array.isArray(msg.content) && msg.text) {
          console.log(msg.text);
        }
      }
    }
  }

  return interrupts;
}

async function main() {
  const config = { configurable: { thread_id: threadID } };
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  console.log(chalk.green("Welcome to the chatbot! Type 'exit' to quit."));
  while (true) {
    const input = await rl.question("> ");
    if (input.toLowerCase() === "exit") {
      break;
    }
    rl.pause();

    try {
      let agentInput: any = {
        messages: [{ role: "user", content: input }],
      };

      // Loop until no more interrupts
      while (true) {
        const interrupts = await streamAgent(agent, agentInput, config);

        if (interrupts.length === 0) {
          break; // No more interrupts, we're done
        }

        // Handle all interrupts
        // Tools called in parallel can each raise an interrupt, so keep every
        // decision under the ID of the interrupt it answers
        const decisions: Record<string, { authorized: boolean }> = {};
        for (const interrupt of interrupts) {
          decisions[interrupt.id!] = await handleInterrupt(interrupt, rl);
        }

        // Resume with decisions, then loop to check for more interrupts
        agentInput = new Command({ resume: decisions });
      }
    } catch (error) {
      console.error(error);
    }

    rl.resume();
  }
  console.log(chalk.red("👋 Bye..."));
  process.exit(0);
}

// Run the main function
main().catch((err) => console.error(err));
