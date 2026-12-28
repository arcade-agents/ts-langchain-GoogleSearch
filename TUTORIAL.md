---
title: "Build a GoogleSearch agent with LangChain (TypeScript) and Arcade"
slug: "ts-langchain-GoogleSearch"
framework: "langchain-ts"
language: "typescript"
toolkits: ["GoogleSearch"]
tools: []
difficulty: "beginner"
generated_at: "2026-12-28T03:27:25Z"
source_template: "ts_langchain"
agent_repo: ""
tags:
  - "langchain"
  - "typescript"
  - "googlesearch"
---

# Build a GoogleSearch agent with LangChain (TypeScript) and Arcade

In this tutorial you'll build an AI agent using [LangChain](https://js.langchain.com/) with [LangGraph](https://langchain-ai.github.io/langgraphjs/) in TypeScript and [Arcade](https://arcade.dev) that can interact with GoogleSearch tools — with built-in authorization and human-in-the-loop support.

## Prerequisites

- The [Bun](https://bun.com) runtime
- An [Arcade](https://arcade.dev) account and API key
- An OpenAI API key

## Project Setup

First, create a directory for this project, and install all the required dependencies:

````bash
mkdir googlesearch-agent && cd googlesearch-agent
bun install @arcadeai/arcadejs @langchain/langgraph @langchain/core langchain chalk
````

## Start the agent script

Create a `main.ts` script, and import all the packages and libraries. Imports from 
the `"./tools"` package may give errors in your IDE now, but don't worry about those
for now, you will write that helper package later.

````typescript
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
````

## Configuration

In `main.ts`, configure your agent's toolkits, system prompt, and model. Notice
how the system prompt tells the agent how to navigate different scenarios and
how to combine tool usage in specific ways. This prompt engineering is important
to build effective agents. In fact, the more agentic your application, the more
relevant the system prompt to truly make the agent useful and effective at
using the tools at its disposal.

````typescript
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
````

Set the following environment variables in a `.env` file:

````bash
ARCADE_API_KEY=your-arcade-api-key
ARCADE_USER_ID=your-arcade-user-id
OPENAI_API_KEY=your-openai-api-key
OPENAI_MODEL=gpt-5-mini
````

## Implementing the `tools.ts` module

The `tools.ts` module fetches Arcade tool definitions and converts them to LangChain-compatible tools using Arcade's Zod schema conversion:

### Create the file and import the dependencies

Create a `tools.ts` file, and add import the following. These will allow you to build the helper functions needed to convert Arcade tool definitions into a format that LangChain can execute. Here, you also define which tools will require human-in-the-loop confirmation. This is very useful for tools that may have dangerous or undesired side-effects if the LLM hallucinates the values in the parameters. You will implement the helper functions to require human approval in this module.

````typescript
import { Arcade } from "@arcadeai/arcadejs";
import {
  type ToolExecuteFunctionFactoryInput,
  type ZodTool,
  executeZodTool,
  isAuthorizationRequiredError,
  toZod,
} from "@arcadeai/arcadejs/lib/index";
import { type ToolExecuteFunction } from "@arcadeai/arcadejs/lib/zod/types";
import { tool } from "langchain";
import {
  interrupt,
} from "@langchain/langgraph";
import readline from "node:readline/promises";

// This determines which tools require human in the loop approval to run
const TOOLS_WITH_APPROVAL = [];
````

### Create a confirmation helper for human in the loop

The first helper that you will write is the `confirm` function, which asks a yes or no question to the user, and returns `true` if theuser replied with `"yes"` and `false` otherwise.

````typescript
// Prompt user for yes/no confirmation
export async function confirm(question: string, rl?: readline.Interface): Promise<boolean> {
  let shouldClose = false;
  let interface_ = rl;

  if (!interface_) {
      interface_ = readline.createInterface({
          input: process.stdin,
          output: process.stdout,
      });
      shouldClose = true;
  }

  const answer = await interface_.question(`${question} (y/n): `);

  if (shouldClose) {
      interface_.close();
  }

  return ["y", "yes"].includes(answer.trim().toLowerCase());
}
````

Tools that require authorization trigger a LangGraph interrupt, which pauses execution until the user completes authorization in their browser.

### Create the execution helper

This is a wrapper around the `executeZodTool` function. Before you execute the tool, however, there are two logical checks to be made:

1. First, if the tool the agent wants to invoke is included in the `TOOLS_WITH_APPROVAL` variable, human-in-the-loop is enforced by calling `interrupt` and passing the necessary data to call the `confirm` helper. LangChain will surface that `interrupt` to the agentic loop, and you will be required to "resolve" the interrupt later on. For now, you can assume that the reponse of the `interrupt` will have enough information to decide whether to execute the tool or not, depending on the human's reponse.
2. Second, if the tool was approved by the human, but it doesn't have the authorization of the integration to run, then you need to present an URL to the user so they can authorize the OAuth flow for this operation. For this, an execution is attempted, that may fail to run if the user is not authorized. When it fails, you interrupt the flow and send the authorization request for the harness to handle. If the user authorizes the tool, the harness will reply with an `{authorized: true}` object, and the system will retry the tool call without interrupting the flow.

````typescript
export function executeOrInterruptTool({
  zodToolSchema,
  toolDefinition,
  client,
  userId,
}: ToolExecuteFunctionFactoryInput): ToolExecuteFunction<any> {
  const { name: toolName } = zodToolSchema;

  return async (input: unknown) => {
    try {

      // If the tool is on the list that enforces human in the loop, we interrupt the flow and ask the user to authorize the tool

      if (TOOLS_WITH_APPROVAL.includes(toolName)) {
        const hitl_response = interrupt({
          authorization_required: false,
          hitl_required: true,
          tool_name: toolName,
          input: input,
        });

        if (!hitl_response.authorized) {
          // If the user didn't approve the tool call, we don't run it, and tell the LLM why
          return `The user denied permission to call ${toolName} with these arguments. The tool did not run.`;
        }
      }

      // Try to execute the tool
      const result = await executeZodTool({
        zodToolSchema,
        toolDefinition,
        client,
        userId,
      })(input);
      return result;
    } catch (error) {
      // If the tool requires authorization, we interrupt the flow and ask the user to authorize the tool
      if (error instanceof Error && isAuthorizationRequiredError(error)) {
        const response = await client.tools.authorize({
          tool_name: toolName,
          user_id: userId,
        });

        // We interrupt the flow here, and pass everything the handler needs to get the user's authorization
        const interrupt_response = interrupt({
          authorization_required: true,
          authorization_response: response,
          tool_name: toolName,
          url: response.url ?? "",
        });

        // If the user authorized the tool, we retry the tool call without interrupting the flow
        if (interrupt_response.authorized) {
          const result = await executeZodTool({
            zodToolSchema,
            toolDefinition,
            client,
            userId,
          })(input);
          return result;
        } else {
          // If the user didn't authorize the tool, we throw an error, which will be handled by LangChain
          throw new Error(
            `Authorization required for tool call ${toolName}, but user didn't authorize.`
          );
        }
      }
      throw error;
    }
  };
}
````

### Create the tool retrieval helper

The last helper function of this module is the `getTools` helper. This function will take the configurations you defined in the `main.ts` file, and retrieve all of the configured tool definitions from Arcade. Those definitions will then be converted to LangGraph `Function` tools, and will be returned in a format that LangChain can present to the LLM so it can use the tools and pass the arguments correctly. You will pass the `executeOrInterruptTool` helper you wrote in the previous section so all the bindings to the human-in-the-loop and auth handling are programmed when LancChain invokes a tool.


````typescript
// Initialize the Arcade client
export const arcade = new Arcade();

export type GetToolsProps = {
  arcade: Arcade;
  toolkits?: string[];
  tools?: string[];
  userId: string;
  limit?: number;
}


export async function getTools({
  arcade,
  toolkits = [],
  tools = [],
  userId,
  limit = 100,
}: GetToolsProps) {

  if (toolkits.length === 0 && tools.length === 0) {
      throw new Error("At least one tool or toolkit must be provided");
  }

  // Todo(Mateo): Add pagination support
  const from_toolkits = await Promise.all(toolkits.map(async (tkitName) => {
      const definitions = await arcade.tools.list({
          toolkit: tkitName,
          limit: limit
      });
      return definitions.items;
  }));

  const from_tools = await Promise.all(tools.map(async (toolName) => {
      return await arcade.tools.get(toolName);
  }));

  const all_tools = [...from_toolkits.flat(), ...from_tools];
  const unique_tools = Array.from(
      new Map(all_tools.map(tool => [tool.qualified_name, tool])).values()
  );

  const arcadeTools = toZod({
    tools: unique_tools,
    client: arcade,
    executeFactory: executeOrInterruptTool,
    userId: userId,
  });

  // Convert Arcade tools to LangGraph tools
  const langchainTools = arcadeTools.map(({ name, description, execute, parameters }) =>
    (tool as Function)(execute, {
      name,
      description,
      schema: parameters,
    })
  );

  return langchainTools;
}
````

## Building the Agent

Back on the `main.ts` file, you can now call the helper functions you wrote to build the agent.

### Retrieve the configured tools

Use the `getTools` helper you wrote to retrieve the tools from Arcade in LangChain format:

````typescript
const tools = await getTools({
  arcade,
  toolkits: toolkits,
  tools: isolatedTools,
  userId: arcadeUserID,
  limit: toolLimit,
});
````

### Write an interrupt handler

When LangChain is interrupted, it will emit an event in the stream that you will need to handle and resolve based on the user's behavior. For a human-in-the-loop interrupt, you will call the `confirm` helper you wrote earlier, and indicate to the harness whether the human approved the specific tool call or not. For an auth interrupt, you will present the OAuth URL to the user, and wait for them to finishe the OAuth dance before resolving the interrupt with `{authorized: true}` or `{authorized: false}` if an error occurred:

````typescript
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
````

### Create an Agent instance

Here you create the agent using the `createAgent` function. You pass the system prompt, the model, the tools, and the checkpointer. When the agent runs, it will automatically use the helper function you wrote earlier to handle tool calls and authorization requests.

````typescript
const agent = createAgent({
  systemPrompt: systemPrompt,
  model: new ChatOpenAI({ model: agentModel, useResponsesApi: true }),
  tools: tools,
  checkpointer: new MemorySaver(),
});
````

### Write the invoke helper

This last helper function handles the streaming of the agent’s response, and captures the interrupts. When the system detects an interrupt, it adds the interrupt to the `interrupts` array, and the flow interrupts. If there are no interrupts, it will just stream the agent’s to your console.

````typescript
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
````

### Write the main function

Finally, write the main function that will call the agent and handle the user input.

Here the `config` object configures the `thread_id`, which tells the agent to store the state of the conversation into that specific thread. Like any typical agent loop, you:

1. Capture the user input
2. Stream the agent's response
3. Handle any authorization interrupts
4. Resume the agent after authorization
5. Handle any errors
6. Exit the loop if the user wants to quit

````typescript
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
````

## Running the Agent

### Run the agent

```bash
bun run main.ts
```

You should see the agent responding to your prompts like any model, as well as handling any tool calls and authorization requests.

## Next Steps

- Clone the [repository](https://github.com/arcade-agents/ts-langchain-GoogleSearch) and run it
- Add more toolkits to the `toolkits` array to expand capabilities
- Customize the `systemPrompt` to specialize the agent's behavior
- Explore the [Arcade documentation](https://docs.arcade.dev) for available toolkits

