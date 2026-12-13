# Nova AI

A human-friendly ChatGPT & Gemini style AI workspace powered by Google's Gemini models.

## Features

- **Real-time SSE Streaming** with stop-generation control and token/latency stats
- **Multi-Model Switcher**: Gemini 4 Hydrogen, Gemini 3.8 Flash, Gemini 3.5 Flash-Lite, Gemini Flash Latest, Gemma 4 31B, plus dynamic API model loading
- **Deep Think Mode**: Collapsible thinking/reasoning accordion for models that emit thought traces
- **Multimodal Attachments**: Drag & drop, paste (`Cmd/Ctrl+V`), or upload images, PDFs, audio, and code/text files
- **Gems & System Personas**: Preset personas (General Assistant, Code Architect, Writing Studio, Socratic Tutor, Concise Analyst) or custom system instructions
- **Live HTML/SVG Canvas Preview**: Preview generated HTML or SVG code blocks directly inside a sandboxed Canvas modal
- **Conversation Management**: Search, Pin, Rename, Delete, Export to Markdown/JSON, Temporary Chat mode, and persistent storage (`data/chats.json` + `localStorage`)
- **Voice & Accessibility**: Voice input (`SpeechRecognition`), Read Aloud (`SpeechSynthesis`), Light/Dark theme toggle, and keyboard shortcuts (`Cmd/Ctrl+K` for New Chat, `Cmd/Ctrl+B` for Sidebar)

## Quick Start

1. Your API key is configured in `.env` (`GEMINI_API_KEY`).
2. Start the server:

```bash
npm start
```

3. Open [http://localhost:3000](http://localhost:3000) in your browser.
