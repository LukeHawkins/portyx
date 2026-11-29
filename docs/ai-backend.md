# AI backend (optional)

portyx ships no AI. If you have an OpenAI-compatible endpoint and a token for it, 2 tools work: **AI Assistant** (a chat) and **Meeting Notes** (a transcript in, tidy notes out).

This is not the same as [customising portyx with your AI](with-ai.md). That needs no backend.

## Connect

1. Open Settings > Advanced > AI backend.
2. **Base URL:** enter the address without `/v1`, for example `http://localhost:8787`. Use `https`, or `http` on this Mac only. portyx adds `/v1/chat/completions` itself. Leave it empty to use `http://127.0.0.1:8787`.
3. **Token:** paste it in the Token field and click Save. The field is write-only. The line under it says "Connected: a token is stored". **Remove token** deletes it.
4. **Add a shortcut for a tool.** In the Shortcuts tile, click **Add a shortcut**. Set the kind to **Tool**. Choose "AI Assistant" or "Meeting Notes". Save.

With no token stored, the Tool kind is hidden in the form. Tool shortcuts that exist stay in your config and come back when you add a token.

## How the token stays safe

The browser never holds the token. It calls the daemon at `/api/ai/v1`. The daemon adds the token and forwards the request. Your prompts go to the endpoint you chose, and only there.

Do not put the token in a command. Shell history keeps it.

## Claude Code gateway (optional)

A local program (`claude-code-proxy`, by i-am-logger) that answers through your Claude Code login. It sends your prompts to Anthropic. It is a separate project under CC BY-NC-SA 4.0 (non-commercial). portyx does not ship it. The setup is in [`DEVOPS.md`](../DEVOPS.md), section "LLM gateway".
