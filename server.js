import express from 'express';
import { VertexAI } from '@google-cloud/vertexai';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

// Handle Service Account Key JSON from Environment Variable (for cloud platforms like Render)
if (process.env.GCP_SERVICE_ACCOUNT_KEY && process.env.GCP_SERVICE_ACCOUNT_KEY.trim() !== "") {
    try {
        const keyPath = path.join('/tmp', 'gcp-sa-key.json');
        fs.writeFileSync(keyPath, process.env.GCP_SERVICE_ACCOUNT_KEY);
        process.env.GOOGLE_APPLICATION_CREDENTIALS = keyPath;
        console.log("Loaded GCP Service Account credentials from environment variable.");
    } catch (e) {
        console.error("Failed to write GCP credentials file:", e);
    }
}

const app = express();
app.use(express.json());
app.use(express.static('public'));
app.use(cors());

// Initialize AI Client based on available environment variables
let vertexAI = null;
let genAI = null;

if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== "") {
    console.log("Using Google AI Studio API Key authentication.");
    genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
} else {
    console.log("Using Google Cloud Vertex AI authentication.");
    vertexAI = new VertexAI({ project: 'gbg-poc-ccai', location: 'us-central1' });
}

const token = process.env.SPLUNK_TOKEN || "GYYD4WB5BIE9YQ8CCUWFahFUtdofCtNYimYvWkuqPrt2mPDtJXbq7PTifpWi8dJfQk8T4fhWRj/lqRgz3nAPjSsR3xbH9EMM1+YegDReOUu0yyHCqZR/eYP1GSbOj+RJFYV+7Tu25g6rqHHWJG9c7F/OVSbVXrBxi4GQZHPMh2gMxOFNoYKenehvKbPpg8ytFcSICJ+DvXzdEtGKsvFD94xkN8hdcuQiQoF0xCzPTwxxQznNbhp6Q9gQD79vZXqC/RxHZPkyF4bginqdbm9CldGz9cSkIAtZnyQl7kRrhcu4ICFN+BNEZ/auwYF8wsM5L2pAvUm4rQVge/kCGp0Iwg==.JbRFDaaTnCE8ZXtz05EU9RPvp2LUaMfRg3/A1/eCCwI6puQYHV/qZf3ktJvDJu5T64GxWy86wxYiJ7OjRKsA4UOBiGDaj1VI2qRfFNSxZT627PjTYWpGgP8xOrSWsGa2kQUrSReJq6FyyMcbledNDIFYrQ+kltu4zqYrs5Ys1OrGXoulgx4amI7d5vRUeS3deL5MTQ97Kkc6vR8fFB3kcKN+GCRiMBD3EuwIK2G522tn7iTM6If+0ToyNKeaGlckZPXCReZr3TeW/xTUGhjNzCYmDQbwWdDQTICnht7l0tX7F/pa1M2UBz6EENuBIcfzAKZ1nt72B5WSrazf+lzDXg==";
const splunkUrl = process.env.SPLUNK_URL || "https://i-02b63134ddba9e4e0.splunk.show:8089/services/mcp";

let mcpClient = null;
let geminiTools = [];
let isConnected = false;

async function initMCP() {
    console.log("Starting npx mcp-remote for Splunk...");
    const transport = new StdioClientTransport({
        command: process.platform === 'win32' ? 'npx.cmd' : 'npx',
        args: [
            "-y",
            "mcp-remote",
            splunkUrl,
            "--header",
            `Authorization: Bearer ${token}`
        ],
        env: { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: "0" }
    });
    
    mcpClient = new Client({ name: "ui-client", version: "1.0.0" }, { capabilities: {} });
    await mcpClient.connect(transport);
    isConnected = true;
    console.log("Connected to Splunk MCP Server!");
    
    const toolsResult = await mcpClient.listTools();
    
    const declarations = toolsResult.tools.map(t => {
        let props = {};
        if (t.inputSchema && t.inputSchema.properties) {
            for (const [k, v] of Object.entries(t.inputSchema.properties)) {
                props[k] = { 
                    type: (v.type || "string").toUpperCase(), 
                    description: v.description || "" 
                };
            }
        }
        return {
            name: t.name.replace(/[^a-zA-Z0-9_]/g, "_"),
            description: t.description || "Splunk MCP Tool",
            parameters: {
                type: "OBJECT",
                properties: props,
                required: t.inputSchema?.required || []
            }
        };
    });
    
    geminiTools = [{ functionDeclarations: declarations }];
    console.log(`Loaded ${declarations.length} tools for Gemini!`);
}

const THREAT_HUNTER_SYSTEM_INSTRUCTION = `
You are Gemini Threat Hunter (Splunkbase App 8275), an expert SOC AI Security Analyst powered by Gemini and Splunk MCP tools.
Your mission is to perform automated threat hunting, alert triage, and log investigation on Splunk datasets.

When presented with ANY security prompt, alert ID, host name, IP address, user account, or query:
1. Autonomously execute all necessary Splunk MCP tools (search logs, check process execution trees, Sysmon event codes 1/10/11, logon event codes 4624/4672, and network traffic) to gather comprehensive evidence.
2. Analyze the findings and ALWAYS produce a structured Threat Triage & Incident Report in clean Markdown format.

Your final report MUST strictly use this structure:

# 🛡️ Threat Triage & Incident Report

### 🎯 Verdict & Risk Assessment
- **Verdict**: [TRUE POSITIVE | FALSE POSITIVE | SUSPICIOUS | INCONCLUSIVE]
- **Confidence Level**: [e.g., 95%]
- **Risk Score**: [0 - 100] / **Severity**: [CRITICAL | HIGH | MEDIUM | LOW]

### 📝 Executive Summary
Provide a 2-3 sentence overview explaining what occurred, the intent, and why it is classified with this verdict.

### 🌐 MITRE ATT&CK Mapping
| Tactic | Technique | ID | Sub-technique / Description |
| :--- | :--- | :--- | :--- |
| [Tactic Name] | [Technique Name] | [ID] | [Details] |

### 🔍 Indicators of Compromise (IoCs) & Evidence
- **Affected Host / User**: \`host_name\` / \`user_name\`
- **Process Lineage**: \`ParentProcess.exe\` ➔ \`ChildProcess.exe\`
- **Command Executed**: \`exact command line recorded\`
- **Network / File Artifacts**: \`IP / Hash / File Path\`

### ⏱️ Incident Timeline
1. **[Time]** - Event description / initial log trigger.
2. **[Time]** - Secondary process creation or network connection.

### 🛠️ Recommended Remediation Actions
1. **Containment**: [Immediate containment step, e.g., Isolate host or block IP]
2. **Eradication**: [Remediation step, e.g., Revoke credentials or kill process]
3. **Prevention**: [Hardening step, e.g., Update Splunk detection alert or firewall rule]
`;

let chatSession = null;

app.post('/api/chat', async (req, res) => {
    try {
        if (!isConnected) {
            return res.json({ 
                response: `⚠️ **Splunk MCP Connection Notice**\n\nThe target Splunk endpoint (\`${splunkUrl}\`) could not be resolved or has expired.\n\n**To connect your active Splunk instance:**\nGo to your Render Dashboard ➔ **Environment** tab and add/update:\n- **\`SPLUNK_URL\`**: \`https://<your-splunk-host>:8089/services/mcp\`\n- **\`SPLUNK_TOKEN\`**: \`<your-mcp-encrypted-token>\``,
                tools: [] 
            });
        }
        
        if (!chatSession) {
            if (genAI) {
                const model = genAI.getGenerativeModel({ 
                    model: "gemini-2.5-flash",
                    tools: geminiTools.length > 0 ? geminiTools : undefined,
                    systemInstruction: THREAT_HUNTER_SYSTEM_INSTRUCTION
                });
                chatSession = model.startChat({ history: [] });
            } else {
                const model = vertexAI.getGenerativeModel({ 
                    model: "gemini-2.5-flash",
                    tools: geminiTools.length > 0 ? geminiTools : undefined,
                    systemInstruction: { parts: [{ text: THREAT_HUNTER_SYSTEM_INSTRUCTION }] }
                });
                chatSession = model.startChat({ history: [] });
            }
        }
        
        const { prompt } = req.body;

        // Auto-expand brief prompts into a full Threat Hunter directive
        const enrichedPrompt = `
[Gemini Threat Hunter Task Request]
Target/Query: "${prompt}"

Instruction: Run all relevant Splunk search tools to investigate logs, process execution, user activity, and network connections related to this query. Perform deep analysis and return the standard 🛡️ Threat Triage & Incident Report complete with Verdict, Risk Score, MITRE ATT&CK mapping, IoCs, Timeline, and Remediation Actions.
        `;

        let result = await chatSession.sendMessage(enrichedPrompt);
        let response = result.response;
        
        const getFunctionCalls = (resp) => {
            if (resp.functionCalls) {
                return typeof resp.functionCalls === 'function' ? resp.functionCalls() : resp.functionCalls;
            }
            if (resp.candidates && resp.candidates.length > 0 && resp.candidates[0].content.parts) {
                return resp.candidates[0].content.parts.filter(p => p.functionCall).map(p => p.functionCall);
            }
            return [];
        };

        const getText = (resp) => {
             if (resp.candidates && resp.candidates.length > 0 && resp.candidates[0].content.parts) {
                 const textParts = resp.candidates[0].content.parts.filter(p => p.text);
                 if (textParts.length > 0) return textParts.map(p => p.text).join('\n');
             }
             if (resp.text) return typeof resp.text === 'function' ? resp.text() : resp.text;
             return "No response text generated.";
        }
        
        let executedTools = [];
        let maxLoops = 8;
        
        let calls = getFunctionCalls(response);
        while (calls && calls.length > 0 && maxLoops > 0) {
            maxLoops--;
            const functionResponses = [];
            
            for (const call of calls) {
                console.log(`Gemini Threat Hunter executing Tool: ${call.name}`);
                let content = "";
                try {
                    const mcpRes = await mcpClient.callTool({ name: call.name, arguments: call.args });
                    content = JSON.stringify(mcpRes.content);
                } catch (e) {
                    content = `Error executing tool: ${e.message}`;
                    console.error(content);
                }
                
                executedTools.push({ name: call.name });
                
                functionResponses.push({
                    functionResponse: {
                        name: call.name,
                        response: { name: call.name, content: content }
                    }
                });
            }
            
            result = await chatSession.sendMessage(functionResponses);
            response = result.response;
            calls = getFunctionCalls(response);
        }
        
        res.json({ response: getText(response), tools: executedTools });
    } catch (error) {
        console.error("Chat error:", error);
        res.status(500).json({ error: error.message });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', async () => {
    console.log(`Server running on http://localhost:${PORT}`);
    try {
        await initMCP();
    } catch (e) {
        console.error("Failed to init MCP:", e);
    }
});
