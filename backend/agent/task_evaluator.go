package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"litevar/bret-browser/backend/pkg/logger"

	"github.com/Ingenimax/agent-sdk-go/pkg/memory"
	"github.com/Ingenimax/agent-sdk-go/pkg/multitenancy"
)

const (
	ComplexModeSimple  = "simple"
	ComplexModeMedium  = "medium"
	ComplexModeComplex = "complex"
)

// TaskComplexity 任务复杂度评估结果
type TaskComplexity struct {
	NeedTools      bool   `json:"need_tools"`
	ComplexMode    string `json:"complex_mode"`
	Reasoning      string `json:"reasoning"`
	Confidence     string `json:"confidence"`
	Explanation    string `json:"explanation"`
	DirectResponse string `json:"direct_response,omitempty"`
}

func (am *AgentManager) generateGreeting(ctx context.Context, sessionID, userMessage string, agentInstances *AgentInstances) (string, error) {
	if agentInstances == nil || agentInstances.EvalAgent == nil {
		return "Got it, let me help you with that.", nil
	}

	greetingPrompt := fmt.Sprintf(`Generate a brief, friendly greeting response for the user's request. The greeting should:
1. Acknowledge their request
2. Show understanding of what they want
3. Be warm and professional
4. Be brief (1-2 sentences max)
5. Indicate you're about to help them
6. IMPORTANT: Respond in the SAME LANGUAGE as the user's request

User request: "%s"

Examples of good greetings (match the language):
- For Chinese: 收到，我将帮您查询今天的GitHub热门项目。
- For Chinese: 好的，让我来分析这个网站的性能数据。
- For English: Got it, I'll help you find today's trending GitHub projects.
- For English: Sure, let me analyze the website performance data for you.

Generate ONLY the greeting text (no JSON, no explanation), and respond in the same language as the user's request.`, userMessage)

	greetingCtx := multitenancy.WithOrgID(ctx, "bret")
	greetingCtx = context.WithValue(greetingCtx, memory.ConversationIDKey, sessionID+"_greeting")

	greeting, err := agentInstances.EvalAgent.Run(greetingCtx, greetingPrompt)
	if err != nil {
		logger.Warn(ctx, "[Greeting] Failed to generate greeting: %v, using default", err)
		return "Got it, let me help you with that.", nil
	}

	greeting = strings.TrimSpace(greeting)
	logger.Info(ctx, "[Greeting] Generated greeting: %s", greeting)
	return greeting, nil
}

func (am *AgentManager) evaluateTaskComplexity(ctx context.Context, sessionID, userMessage string) (*TaskComplexity, error) {
	am.mu.RLock()
	agentInstances, ok := am.agents[sessionID]
	am.mu.RUnlock()

	if !ok || agentInstances == nil || agentInstances.EvalAgent == nil {
		return nil, fmt.Errorf("eval agent for session %s is not initialized", sessionID)
	}

	evalPrompt := fmt.Sprintf(`Analyze the following user request and determine:
1. Does it need to use tools (browser automation, web search, calculations, etc.)?
2. If yes, estimate the number of tool calls and classify complexity

User request: "%s"

**STEP 1: Determine if tools are needed**

NO TOOLS NEEDED (need_tools: false):
- Greetings, casual chat, small talk
- General knowledge questions that LLM can answer directly
- Asking for explanations, definitions, or advice

TOOLS NEEDED (need_tools: true):
- Real-time information (weather, news, stock prices)
- Web browsing, clicking, form filling
- Searching the web
- Calculations, data processing

**STEP 2: If tools needed, classify complexity**

**SIMPLE (1-3 tool calls):**
- Single tool call tasks
- Direct web searches or calculations

**MEDIUM (4-7 tool calls):**
- Browser automation with multiple steps

**COMPLEX (8+ tool calls):**
- Multi-page workflows with data processing

Response format (JSON only, no explanation, no markdown):
{
  "need_tools": true/false,
  "complex_mode": "simple/medium/complex",
  "reasoning": "Brief explanation",
  "confidence": "high/medium/low",
  "explanation": "Short user-friendly explanation in same language as user",
  "direct_response": "REQUIRED if need_tools is false: Complete answer"
}

**IMPORTANT:**
- If need_tools is false:
  * Set complex_mode to "none"
  * YOU MUST include "direct_response" with the complete answer
- If need_tools is true:
  * Set complex_mode appropriately (simple/medium/complex)
  * DO NOT include "direct_response"`, userMessage)

	evalCtx := multitenancy.WithOrgID(ctx, "bret")
	evalCtx = context.WithValue(evalCtx, memory.ConversationIDKey, sessionID+"_eval")

	logger.Info(ctx, "[TaskEval] Evaluating task complexity for message: %s", userMessage)

	response, err := agentInstances.EvalAgent.Run(evalCtx, evalPrompt)
	if err != nil {
		logger.Warn(ctx, "[TaskEval] Failed to evaluate task complexity: %v, defaulting to no tools", err)
		return defaultDirectTaskComplexity("Evaluation failed, defaulting to direct response", "评估失败，直接回复"), nil
	}

	logger.Info(ctx, "[TaskEval] Raw response: %s", response)
	if len(response) > 200 {
		logger.Info(ctx, "[TaskEval] Raw response preview (first 200 chars): %s...", response[:200])
	}

	response = strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(response, "```json", ""), "```", ""))
	logger.Info(ctx, "[TaskEval] Cleaned response: %s", response)

	if response == "" {
		logger.Warn(ctx, "[TaskEval] Empty response, defaulting to no tools")
		return defaultDirectTaskComplexity("Empty response, defaulting to direct response", "评估结果为空，直接回复"), nil
	}

	var complexity TaskComplexity
	if err := json.Unmarshal([]byte(response), &complexity); err != nil {
		logger.Warn(ctx, "[TaskEval] Failed to parse JSON response: %v", err)
		logger.Warn(ctx, "[TaskEval] Response content: %s", response)
		return defaultDirectTaskComplexity("Failed to parse evaluation result", "评估结果解析失败，直接回复"), nil
	}

	if complexity.ComplexMode == "" && complexity.Reasoning == "" {
		logger.Warn(ctx, "[TaskEval] LLM returned invalid format, using default")
		return defaultDirectTaskComplexity("LLM returned invalid format", "评估返回格式错误，直接回复"), nil
	}

	logger.Info(ctx, "[TaskEval] ✓ Evaluation result: NeedTools=%v, ComplexMode=%s, Confidence=%s",
		complexity.NeedTools, complexity.ComplexMode, complexity.Confidence)

	return &complexity, nil
}

func defaultDirectTaskComplexity(reasoning, explanation string) *TaskComplexity {
	return &TaskComplexity{
		NeedTools:   false,
		ComplexMode: "none",
		Reasoning:   reasoning,
		Confidence:  "low",
		Explanation: explanation,
	}
}
