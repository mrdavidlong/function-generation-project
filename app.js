import { ChatOpenAI } from "@langchain/openai";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";

// These hooks are defined by the plain script in index.html so early bootstrap errors
// and bundled app events end up in the same on-page debug console.
const bootstrapLog = window.__demoLog || (() => {});
const bootstrapPreview = window.__demoSetApiPreview || (() => {});
const APP_BUNDLE_VERSION = "20260318-2053";

bootstrapLog("bundle", "app.js started");
bootstrapLog("bundle.version", APP_BUNDLE_VERSION);

const els = {
  functionName: document.getElementById("functionName"),
  chatLog: document.getElementById("chatLog"),
  promptInput: document.getElementById("promptInput"),
  sendBtn: document.getElementById("sendBtn"),
  clearChatBtn: document.getElementById("clearChatBtn"),
  status: document.getElementById("status"),
  codeEditor: document.getElementById("codeEditor"),
  argsInput: document.getElementById("argsInput"),
  resultOutput: document.getElementById("resultOutput"),
  runBtn: document.getElementById("runBtn"),
  resetSampleBtn: document.getElementById("resetSampleBtn"),
  apiCallOutput: document.getElementById("apiCallOutput"),
  debugOutput: document.getElementById("debugOutput"),
};

// The chat history is replayed into LangChain messages on each request so the model
// can iteratively refine the generated function.
const conversation = [];

const defaultApiKey = typeof __OPENAI_API_KEY__ === "string" ? __OPENAI_API_KEY__ : "";
const defaultModel = typeof __AI_MODEL__ === "string" ? __AI_MODEL__ : "";

function debugLog(label, details) {
  bootstrapLog(label, details);
}

function stringifyValue(value) {
  if (value === undefined) return "undefined";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function setApiCallPreview(payload) {
  bootstrapPreview(payload);
}

function setStatus(message, isError = false) {
  debugLog("setStatus", `${isError ? "error" : "info"} | ${message}`);
  els.status.textContent = message;
  els.status.classList.toggle("error", isError);
}

function addMessage(role, text) {
  debugLog("addMessage", `${role} | ${text.slice(0, 140)}`);
  conversation.push({ role, text });
  const node = document.createElement("div");
  node.className = `message ${role}`;
  node.textContent = text;
  els.chatLog.appendChild(node);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function clearChat() {
  debugLog("clearChat");
  conversation.length = 0;
  els.chatLog.innerHTML = "";
}

function extractCodeBlock(text) {
  debugLog("extractCodeBlock");
  const match = text.match(/```(?:javascript|js)?\s*([\s\S]*?)```/i);
  if (match) return match[1].trim();
  return text.trim();
}

function extractJsonBlock(text) {
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch) {
    return fencedMatch[1].trim();
  }
  return text.trim();
}

function parseAgentPayload(text) {
  const parsed = JSON.parse(extractJsonBlock(text));
  if (!parsed || typeof parsed !== "object") {
    throw new Error("The model did not return a JSON object.");
  }
  if (typeof parsed.code !== "string" || !parsed.code.trim()) {
    throw new Error("The model response is missing a non-empty 'code' field.");
  }
  if (!Array.isArray(parsed.args)) {
    throw new Error("The model response is missing an 'args' array.");
  }
  return {
    code: extractCodeBlock(parsed.code),
    args: parsed.args,
  };
}

function buildFunctionFactory(source, functionName) {
  return new Function(`
    "use strict";
    ${source}
    if (typeof ${functionName} !== "function") {
      throw new Error("Function '${functionName}' was not found after evaluation.");
    }
    return ${functionName};
  `);
}

function extractFunctionParams(source, functionName) {
  const patterns = [
    new RegExp(`async\\s+function\\s+${functionName}\\s*\\(([^)]*)\\)`),
    new RegExp(`function\\s+${functionName}\\s*\\(([^)]*)\\)`),
    new RegExp(`(?:const|let|var)\\s+${functionName}\\s*=\\s*async\\s*\\(([^)]*)\\)\\s*=>`),
    new RegExp(`(?:const|let|var)\\s+${functionName}\\s*=\\s*\\(([^)]*)\\)\\s*=>`),
    new RegExp(`(?:const|let|var)\\s+${functionName}\\s*=\\s*async\\s*function\\s*\\(([^)]*)\\)`),
    new RegExp(`(?:const|let|var)\\s+${functionName}\\s*=\\s*function\\s*\\(([^)]*)\\)`),
    new RegExp(`(?:const|let|var)\\s+${functionName}\\s*=\\s*([^=()\\s,]+)\\s*=>`),
  ];

  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (!match) continue;
    const rawParams = match[1] || "";
    return rawParams
      .split(",")
      .map((param) => param.trim())
      .filter(Boolean);
  }

  return [];
}

function extractPrimaryParamName(source, functionName) {
  const params = extractFunctionParams(source, functionName);
  if (params.length !== 1) {
    return "";
  }

  return params[0]
    .replace(/^[.\s]*\.\.\./, "")
    .replace(/=.*$/, "")
    .replace(/[{}\[\]\s]/g, "")
    .trim();
}

function sourceLooksLikeArrayFunction(source, functionName) {
  const paramName = extractPrimaryParamName(source, functionName);
  if (!paramName) {
    return false;
  }

  const arrayPatterns = [
    `${paramName}.reduce(`,
    `${paramName}.map(`,
    `${paramName}.filter(`,
    `${paramName}.forEach(`,
    `${paramName}.some(`,
    `${paramName}.every(`,
    `${paramName}.find(`,
    `${paramName}.slice(`,
    `${paramName}.sort(`,
    `${paramName}.join(`,
    `${paramName}.length`,
    `Math.min(...${paramName})`,
    `Math.max(...${paramName})`,
    `for (const value of ${paramName})`,
    `for (const item of ${paramName})`,
    `for (const number of ${paramName})`,
    `Array.isArray(${paramName})`,
  ];

  return arrayPatterns.some((pattern) => source.includes(pattern));
}

function promptLooksLikeArrayFunction(prompt) {
  return /\b(array|list)\b/i.test(prompt);
}

function normalizeArgsToParameterList(source, functionName, args, runtimeParamCount = null) {
  const params = extractFunctionParams(source, functionName);
  const paramCount = runtimeParamCount ?? params.length;
  if (paramCount !== 1 || !Array.isArray(args)) {
    return args;
  }

  if (args.length === 1) {
    return args;
  }

  debugLog("argsInput.normalize", "wrapped sample args to match single-parameter function signature");
  return [args];
}

function normalizeSampleArgs(source, functionName, prompt, args, runtimeParamCount = null) {
  const normalizedArgs = normalizeArgsToParameterList(source, functionName, args, runtimeParamCount);
  if (normalizedArgs !== args) {
    debugLog("argsInput.normalizedValue", stringifyValue(normalizedArgs));
    return normalizedArgs;
  }

  if (
    isFlatScalarArgs(args) &&
    (sourceLooksLikeArrayFunction(source, functionName) || promptLooksLikeArrayFunction(prompt))
  ) {
    const wrappedArgs = [args];
    debugLog("argsInput.normalize", "wrapped generated sample args for inferred array-style function");
    debugLog("argsInput.normalizedValue", stringifyValue(wrappedArgs));
    return wrappedArgs;
  }

  return args;
}

function isFlatScalarArgs(args) {
  return (
    Array.isArray(args) &&
    args.length > 1 &&
    args.every(
      (value) =>
        value === null ||
        ["string", "number", "boolean"].includes(typeof value)
    )
  );
}

function normalizeExecutionArgs(source, functionName, prompt, fn, args) {
  const normalizedArgs = normalizeArgsToParameterList(source, functionName, args, fn.length);
  if (normalizedArgs !== args) {
    debugLog("runFunction.args.normalize", "wrapped args to match single-parameter function signature");
    return normalizedArgs;
  }

  if (isFlatScalarArgs(args) && (fn.length === 1 || sourceLooksLikeArrayFunction(source, functionName) || promptLooksLikeArrayFunction(prompt))) {
    debugLog("runFunction.args.normalize", "wrapped flat args for array-style function execution");
    return [args];
  }

  return args;
}

function isEmptyLikeValue(value) {
  if (value == null) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.length === 0 || value.every(isEmptyLikeValue);
  }

  if (typeof value === "object") {
    const entries = Object.values(value);
    return entries.length === 0 || entries.every(isEmptyLikeValue);
  }

  if (typeof value === "number") {
    return value === 0 || Number.isNaN(value);
  }

  if (typeof value === "string") {
    return value.trim() === "";
  }

  return false;
}

async function invokeFunction(fn, args) {
  const value = fn(...args);
  return value instanceof Promise ? await value : value;
}

async function chooseExecution(fn, source, functionName, prompt, parsedArgs) {
  const directResult = await invokeFunction(fn, parsedArgs);
  let bestArgs = parsedArgs;
  let bestResult = directResult;

  if (isFlatScalarArgs(parsedArgs)) {
    const wrappedArgs = [parsedArgs];
    const wrappedResult = await invokeFunction(fn, wrappedArgs);
    const shouldPreferWrapped =
      extractFunctionParams(source, functionName).length === 1 ||
      (isEmptyLikeValue(directResult) && !isEmptyLikeValue(wrappedResult));

    debugLog(
      "runFunction.args.compare",
      JSON.stringify({
        directEmptyLike: isEmptyLikeValue(directResult),
        wrappedEmptyLike: isEmptyLikeValue(wrappedResult),
      })
    );

    if (shouldPreferWrapped) {
      debugLog("runFunction.args.normalize", "used wrapped args because direct execution looked empty");
      bestArgs = wrappedArgs;
      bestResult = wrappedResult;
    }
  }

  return { args: bestArgs, result: bestResult };
}

async function generateFunction() {
  const apiKey = defaultApiKey.trim();
  const model = defaultModel.trim();
  const prompt = els.promptInput.value.trim();
  const functionName = els.functionName.value.trim() || "generatedFunction";

  debugLog("generateFunction", `model=${model || "(empty)"} functionName=${functionName}`);

  if (!apiKey) {
    setStatus("OPENAI_API_KEY is missing. Add it to .env and rebuild.", true);
    return;
  }
  if (!model) {
    setStatus("AI_MODEL is missing. Add it to .env and rebuild.", true);
    return;
  }
  if (!prompt) {
    setStatus("Enter a prompt for the agent.", true);
    return;
  }

  setStatus("Calling OpenAI...");
  els.sendBtn.disabled = true;
  debugLog("sendBtn", "disabled=true");

  const llm = new ChatOpenAI({
    apiKey,
    model,
    temperature: 0.2,
    // Demo-only: this allows the OpenAI request to be made directly from the browser.
    dangerouslyAllowBrowser: true,
  });

  const systemPrompt = [
    "You are a JavaScript coding agent.",
    `Return exactly one JavaScript function named ${functionName}.`,
    "Return valid JSON only.",
    'The JSON must have exactly two keys: "code" and "args".',
    '"code" must be a string containing only the JavaScript function.',
    '"args" must be a JSON array of arguments appropriate for a sample test run.',
    '"args" represents the outer call arguments to pass into the function.',
    'If the function takes one array parameter, return args like [[1,2,3]], not [1,2,3].',
    "Only generate plain JavaScript compatible with modern browsers.",
    "Add clear, easy-to-read comments above the function.",
    "Include a short function description comment above the function.",
    "Document the input parameters above the function with concise comments or JSDoc-style @param lines.",
    "Do not put explanatory comments inside the function body unless the user explicitly asks for them.",
    "Keep comments useful and brief, not verbose.",
    "The function must be self-contained and deterministic unless the user explicitly asks otherwise.",
    "If helper logic is needed, put it inside the same function or as nested helpers.",
    "Do not include markdown explanations outside the JSON object.",
  ].join(" ");

  try {
    addMessage("user", prompt);

    const messages = [
      new SystemMessage(systemPrompt),
      ...conversation.map((entry) =>
        entry.role === "user" ? new HumanMessage(entry.text) : new AIMessage(entry.text)
      ),
    ];

    // Show the effective payload shape in the UI because LangChain abstracts the raw request.
    setApiCallPreview({
      url: "https://api.openai.com/v1/chat/completions",
      via: "ChatOpenAI",
      model,
      dangerouslyAllowBrowser: true,
      messageCount: messages.length,
      messages: [
        { role: "system", content: systemPrompt },
        ...conversation.map((entry) => ({ role: entry.role, content: entry.text })),
      ],
    });
    debugLog("openai.request", `prepared ${messages.length} messages`);

    const response = await llm.invoke(messages);
    debugLog("openai.response", "received response from OpenAI");
    const rawText = Array.isArray(response.content)
      ? response.content.map((part) => (typeof part === "string" ? part : part.text || "")).join("")
      : response.content;
    const agentPayload = parseAgentPayload(rawText);

    addMessage("assistant", rawText);
    els.codeEditor.value = agentPayload.code;
    let generatedFn = null;
    try {
      generatedFn = buildFunctionFactory(agentPayload.code, functionName)();
      debugLog("generateFunction.factory", "function compiled for sample-arg normalization");
    } catch (error) {
      debugLog("generateFunction.factory", error.message || String(error));
    }
    const normalizedArgs = normalizeSampleArgs(
      agentPayload.code,
      functionName,
      prompt,
      agentPayload.args,
      generatedFn ? generatedFn.length : null
    );
    els.argsInput.value = JSON.stringify(normalizedArgs, null, 2);
    debugLog("codeEditor", `updated ${els.codeEditor.value.length} chars`);
    debugLog("argsInput", `updated ${els.argsInput.value.length} chars`);
    setStatus("Function generated. Running sample input...");
    runFunction();
  } catch (error) {
    console.error(error);
    debugLog("openai.error", error.stack || error.message || String(error));
    setStatus(error.message || "Request failed.", true);
  } finally {
    els.sendBtn.disabled = false;
    debugLog("sendBtn", "disabled=false");
  }
}

async function runFunction() {
  const functionName = els.functionName.value.trim() || "generatedFunction";
  const source = els.codeEditor.value.trim();
  const argsText = els.argsInput.value.trim();
  const prompt = els.promptInput.value.trim();

  debugLog("runFunction", `functionName=${functionName}`);

  if (!source) {
    debugLog("runFunction", "aborted: empty source");
    els.resultOutput.textContent = "No function code to run.";
    return;
  }

  try {
    const parsedArgs = JSON.parse(argsText);
    debugLog("runFunction.args", stringifyValue(parsedArgs));
    if (!Array.isArray(parsedArgs)) {
      throw new Error("Arguments must be a JSON array.");
    }

    // The generated source is evaluated in an isolated factory so the named function
    // can be retrieved and executed with the supplied JSON arguments.
    const fn = buildFunctionFactory(source, functionName)();
    debugLog("runFunction.factory", "function compiled");
    const executionArgs = normalizeExecutionArgs(source, functionName, prompt, fn, parsedArgs);
    const execution = await chooseExecution(fn, source, functionName, prompt, executionArgs);
    if (execution.args !== parsedArgs) {
      els.argsInput.value = JSON.stringify(execution.args, null, 2);
      debugLog("argsInput", `normalized to ${els.argsInput.value.length} chars before execution`);
    }
    debugLog("runFunction.args", stringifyValue(execution.args));
    const result = execution.result;
    debugLog("runFunction.result", stringifyValue(result));
    els.resultOutput.textContent = stringifyValue(result);
    setStatus("Function executed.");
  } catch (error) {
    console.error(error);
    debugLog("runFunction.error", error.stack || error.message || String(error));
    els.resultOutput.textContent = `Error: ${error.message}`;
    setStatus("Execution failed.", true);
  }
}

window.addEventListener("error", (event) => {
  debugLog("window.error", `${event.message} @ ${event.filename || "unknown"}:${event.lineno || 0}`);
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason instanceof Error ? event.reason.stack || event.reason.message : stringifyValue(event.reason);
  debugLog("window.unhandledrejection", reason);
});

els.sendBtn.addEventListener("click", () => {
  debugLog("click", "Generate Function");
  generateFunction();
});

els.clearChatBtn.addEventListener("click", () => {
  debugLog("click", "Clear Chat");
  clearChat();
  setStatus("Chat cleared.");
});

els.runBtn.addEventListener("click", () => {
  debugLog("click", "Run Function");
  runFunction();
});

els.resetSampleBtn.addEventListener("click", () => {
  debugLog("click", "Reset Sample");
  els.promptInput.value =
    "Write a JavaScript function named generatedFunction that takes an array of numbers and returns an object with min, max, sum, and average.";
  els.argsInput.value = "[[1,2,3,4,5]]";
  setStatus("Sample prompt and input restored.");
});

els.promptInput.value =
  "Write a JavaScript function named generatedFunction that takes an array of numbers and returns an object with min, max, sum, and average.";
if (defaultApiKey) {
  debugLog("startup", "API key prefilled from .env at build time");
}
if (defaultModel) {
  debugLog("startup", `Model loaded from .env at build time: ${defaultModel}`);
}

addMessage(
  "assistant",
  "Describe the function you want, then I will generate code for the editor."
);
debugLog("startup", `page loaded from ${window.location.href}`);
if (window.location.protocol === "file:") {
  setStatus("This page is running as file://. Build first, then serve over http://localhost.", true);
} else {
  setStatus("Page loaded. Ready.");
}
