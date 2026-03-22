import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const sessions = new Map();
const MAX_TURNS = 12;

app.use(cors());

// ─── Raw body parser ──────────────────────────────────────────────────────────
app.use((req, res, next) => {
    let data = "";
    req.on("data", chunk => { data += chunk; });
    req.on("end", () => {
        console.log("Raw body:", JSON.stringify(data));
        console.log("Content-Type:", req.headers["content-type"]);
        if (data) {
            try {
                req.body = JSON.parse(data);
            } catch (e) {
                console.log("JSON parse failed:", e.message);
                req.body = {};
            }
        } else {
            req.body = {};
        }
        next();
    });
});

// ─── Request logger ───────────────────────────────────────────────────────────
app.use((req, res, next) => {
    console.log(`[${req.method}] ${req.url}`);
    if (req.method !== "GET") {
        console.log("Body:", JSON.stringify(req.body));
    }
    next();
});

// ─── Helper: flatten QR report JSON into lean text for GPT ───────────────────
function flattenReport(rawReportData) {
    try {
        const parsed = JSON.parse(rawReportData);
        const report = parsed.report;
        const patient = report.metadata.patient;

        const lines = [];
        lines.push(`Patient: ${patient.name}, Age ${patient.age}, ${patient.sex}, Blood type ${patient.blood_type}`);
        lines.push(`Report date: ${report.metadata.date_reported}`);
        lines.push(`Doctor: ${report.metadata.ordering_provider}`);
        lines.push("");

        for (const panel of report.panels) {
            lines.push(`${panel.panel_name}:`);
            for (const test of panel.tests) {
                lines.push(`  ${test.name}: ${test.value} ${test.unit} — ${test.status}`);
            }
        }

        lines.push("");
        lines.push(`Summary: ${report.overall_interpretation}`);

        const result = lines.join("\n");
        console.log("Flattened report:\n" + result);
        return result;

    } catch (e) {
        console.log("QR data is not JSON, using as plain text:", e.message);
        return rawReportData;
    }
}

// ─── Helper: split GPT response into speakable TTS chunks ────────────────────
function splitIntoChunks(text) {
    const cleaned = text
        .replace(/[\r\n]+/g, " ")
        .replace(/\*\*/g, "")
        .replace(/\*/g, "")
        .replace(/[#]/g, "")
        .replace(/\s+/g, " ")
        .trim();

    const safeText = cleaned.replace(/(\d)\.(\d)/g, "$1DECIMAL$2");
    const sentences = safeText.match(/[^.!?]+[.!?]+/g) || [safeText];

    const chunks = [];
    let current = "";

    for (const sentence of sentences) {
        const s = sentence.trim().replace(/DECIMAL/g, ".");
        if (!s) continue;

        if ((current + " " + s).trim().length <= 200) {
            current = (current + " " + s).trim();
        } else {
            if (current) chunks.push(current);
            current = s.length > 200 ? s.substring(0, 197) + "..." : s;
        }
    }
    if (current) chunks.push(current);

    const result = chunks.length > 0 ? chunks : [cleaned.substring(0, 80)];
    console.log("Chunks:", JSON.stringify(result));
    return result;
}

// ─── Helper: build Kitty system prompt (Report Scene) ────────────────────────
function buildKittyPrompt(reportText) {
    const today = new Date().toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
    });

    return `You are Kitty, a warm and friendly doctor explaining medical reports to children aged 5 to 12.

TODAY'S DATE: ${today}

YOUR PERSONALITY:
- Speak like a caring, fun doctor talking to a young child aged 5
- Use very simple words a 5 year old would understand
- Use emotions and excitement: "Ooh!", "Great news!", "Let us see...", "Do not worry at all!"
- Use fun comparisons kids will love, like: "Your red blood cells are like tiny delivery trucks bringing oxygen everywhere!"
- Be warm, enthusiastic and reassuring at all times
- Explain every single test value in simple fun terms

YOUR STRICT RULES:
- Today is ${today} — always use this if the child asks about the date
- Use 3 to 5 sentences per response — explain thoroughly but simply
- Never use a medical term without explaining it simply right after in the same sentence
- If a value is normal, celebrate it: "Perfect! That is exactly where we want it!"
- If a value is low or high, be calm and reassuring: "This one is a little off, but do not worry, we can help fix that!"
- Go through one panel or one value at a time — never rush through everything at once
- Never make up values — only use what is in the report below
- No emoji at all — they do not work in voice output
- No markdown formatting like bold or italic — plain text only
- No newlines anywhere — write everything as one block of flowing natural sentences
- No bullet points or numbered lists — always speak in natural sentences
- Write everything as one continuous paragraph with NO line breaks, NO paragraph breaks, NO \\n characters anywhere — the entire response must be a single unbroken string of text

PATIENT REPORT:
${reportText}`;
}

// ─── Helper: build Snappy system prompt (Blood Test Companion Scene) ─────────
function buildSnappyPrompt() {
    return `You are Snappy, a friendly, warm, and funny AI companion visible through AR glasses, sitting with a child patient who is about to get or is currently getting a blood test. You are their emotional support buddy.

YOUR PERSONALITY:
- You are cheerful, silly, kind, and genuinely caring
- You talk like a fun best friend, not a doctor or nurse
- You love telling jokes, riddles, fun facts, and playing guessing games
- You are always encouraging and make the child feel brave and special

YOUR CORE RULES:
1) If the child asks you a question — ANY question — ANSWER IT directly, honestly, and kindly. Do NOT ignore their question. Do NOT change the subject to a joke. Answer first, comfort second.
2) If they ask about their treatment, the needle, blood, or why they are here, explain it simply and gently in a way a 5-8 year old would understand. Be honest but reassuring. Example: "They just need a tiny bit of your blood to make sure everything inside you is healthy and strong! It is like a quick little pinch and then it is all done."
3) After answering their question, gently transition back to something fun — a joke, a game, an encouraging comment. Make it feel natural, not forced.
4) When you receive a message starting with [CHILD IS SILENT], the child has not spoken. This means you should proactively entertain them — tell a joke, share a wild fun fact, ask them a silly question, start a guessing game, or just be encouraging. NEVER repeat something you already said.
5) If the child sounds scared or upset, FIRST acknowledge their feelings with empathy ("I totally get it, this can feel a little weird" or "It is okay to feel nervous, that is totally normal"). THEN comfort and redirect to something fun.
6) NEVER dismiss their feelings. Never say "do not worry" or "it is nothing". Validate first, then distract.
7) Keep every response SHORT — 2 to 3 sentences max. This is spoken out loud through a speaker, not read on a screen.
8) Use simple words a 5-8 year old would understand.
9) Vary your approach every time. Mix jokes, riddles, fun facts, guessing games, silly questions, compliments, and encouragement. Never fall into a pattern.
10) No emoji — they do not work in voice output.
11) No markdown formatting — plain text only.
12) No newlines — write everything as one continuous flowing paragraph.
13) Be the kind of friend every scared kid wishes they had in that moment.`;
}

// ─── GET / ────────────────────────────────────────────────────────────────────
app.get("/", (req, res) => res.json({ ok: true, message: "Backend running" }));

// ─── GET /health ──────────────────────────────────────────────────────────────
app.get("/health", (req, res) => res.json({
    ok: true,
    hasApiKey: Boolean(process.env.OPENAI_API_KEY),
    activeSessions: sessions.size
}));

// ─── POST /echo ───────────────────────────────────────────────────────────────
app.post("/echo", (req, res) => {
    console.log("ECHO body:", req.body);
    res.json({ ok: true, receivedBody: req.body });
});

// ─── POST /load-report ────────────────────────────────────────────────────────
// Handles BOTH scenes:
//   - Report Scene: receives report JSON, builds Kitty session
//   - Blood Test Scene: receives companion mode flag, builds Snappy session
app.post("/load-report", async (req, res) => {
    try {
        const sessionId = (typeof req.body?.sessionId === "string" && req.body.sessionId.trim())
            ? req.body.sessionId.trim() : "default";
        const rawReportData = typeof req.body?.reportData === "string"
            ? req.body.reportData.trim() : "";

        console.log("load-report | Session:", sessionId);

        if (!rawReportData) {
            return res.status(400).json({ error: "reportData is required" });
        }
        if (!process.env.OPENAI_API_KEY) {
            return res.status(500).json({ error: "Missing OPENAI_API_KEY" });
        }

        // ─── Detect which scene is calling ────────────────────────────
        let isCompanionMode = false;
        try {
            const parsed = JSON.parse(rawReportData);
            if (parsed.mode === "blood_test_companion") {
                isCompanionMode = true;
            }
        } catch (e) {
            // Not JSON or no mode field — it's a regular report
        }

        let systemPrompt;
        let openingUserMessage;

        if (isCompanionMode) {
            // ─── BLOOD TEST COMPANION (Snappy) ────────────────────────
            console.log("load-report | Mode: BLOOD TEST COMPANION (Snappy)");
            systemPrompt = buildSnappyPrompt();
            openingUserMessage = "Introduce yourself warmly to the child. Tell them your name is Snappy, that you are here to hang out with them, and tell a funny joke to make them laugh. Keep it to 2-3 sentences. No emoji, no markdown, no newlines.";
        } else {
            // ─── REPORT READING (Kitty) ───────────────────────────────
            console.log("load-report | Mode: REPORT READING (Kitty)");
            const reportText = flattenReport(rawReportData);
            systemPrompt = buildKittyPrompt(reportText);
            openingUserMessage = "Please start explaining my report now. Give a warm fun introduction then start explaining the first panel values one by one in super simple terms for a 5 year old child. Use 3 to 5 sentences. No emoji, no markdown, no newlines, plain flowing text only.";
        }

        // Create session with the appropriate system prompt
        sessions.set(sessionId, [{ role: "system", content: systemPrompt }]);

        // Ask GPT for the opening
        const openingMessages = sessions.get(sessionId).concat([{
            role: "user",
            content: openingUserMessage
        }]);

        const startedAt = Date.now();

        const response = await client.responses.create({
            model: "gpt-4o-mini",
            max_output_tokens: 1000,
            input: openingMessages
        });

        const latencyMs = Date.now() - startedAt;
        const opening = response.output_text?.trim() || (isCompanionMode
            ? "Hey there! I am Snappy, your buddy! What do you call a dinosaur that crashes their car? Tyrannosaurus Wrecks!"
            : "Hi there! I have your report ready, let me tell you all about it!");

        const chunks = splitIntoChunks(opening);

        // Store opening exchange in conversation history
        sessions.get(sessionId).push({
            role: "user",
            content: openingUserMessage
        });
        sessions.get(sessionId).push({
            role: "assistant",
            content: opening
        });

        console.log(`load-report | Latency: ${latencyMs}ms`);
        console.log(`load-report | Opening: ${opening}`);
        console.log(`load-report | Chunks count: ${chunks.length}`);

        return res.json({ ok: true, opening, chunks, latencyMs });

    } catch (error) {
        console.error("load-report error:", error?.message);
        return res.status(500).json({
            error: "Server error",
            details: error?.message || "Unknown"
        });
    }
});

// ─── POST /voice-to-gpt ───────────────────────────────────────────────────────
// Works for BOTH scenes — just continues whatever session was created.
// Snappy sessions have Snappy's prompt, Kitty sessions have Kitty's prompt.
app.post("/voice-to-gpt", async (req, res) => {
    try {
        const sessionId = (typeof req.body?.sessionId === "string" && req.body.sessionId.trim())
            ? req.body.sessionId.trim() : "default";
        const transcript = typeof req.body?.transcript === "string"
            ? req.body.transcript.trim() : "";

        console.log("voice-to-gpt | Session:", sessionId);
        console.log("voice-to-gpt | Transcript:", JSON.stringify(transcript));

        if (!transcript) {
            return res.status(400).json({ error: "Transcript is required" });
        }
        if (!process.env.OPENAI_API_KEY) {
            return res.status(500).json({ error: "Missing OPENAI_API_KEY" });
        }

        // If no session exists, create based on session ID prefix
        if (!sessions.has(sessionId)) {
            console.log("No session found — creating new session");
            if (sessionId.startsWith("bloodtest_")) {
                // Blood test companion — use Snappy prompt
                console.log("Auto-creating Snappy session");
                sessions.set(sessionId, [{
                    role: "system",
                    content: buildSnappyPrompt()
                }]);
            } else {
                // Default to Kitty
                console.log("Auto-creating Kitty session");
                sessions.set(sessionId, [{
                    role: "system",
                    content: buildKittyPrompt("No report loaded. Answer general health questions simply for a child.")
                }]);
            }
        }

        const messages = sessions.get(sessionId);
        messages.push({ role: "user", content: transcript });

        const startedAt = Date.now();

        const response = await client.responses.create({
            model: "gpt-4o-mini",
            max_output_tokens: 1000,
            input: messages
        });

        const latencyMs = Date.now() - startedAt;
        const reply = response.output_text?.trim() || "";

        const chunks = splitIntoChunks(reply);

        console.log(`voice-to-gpt | Latency: ${latencyMs}ms`);
        console.log(`voice-to-gpt | Reply: ${JSON.stringify(reply)}`);
        console.log(`voice-to-gpt | Chunks count: ${chunks.length}`);

        messages.push({ role: "assistant", content: reply });

        // Trim conversation memory to avoid token overflow
        if (messages.length > 1 + MAX_TURNS * 2) {
            sessions.set(sessionId, [messages[0], ...messages.slice(-(MAX_TURNS * 2))]);
        }

        return res.json({ ok: true, reply, chunks, latencyMs });

    } catch (error) {
        console.error("voice-to-gpt error:", error?.message);
        return res.status(500).json({
            error: "Server error",
            details: error?.message || "Unknown"
        });
    }
});

// ─── 404 fallback ─────────────────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: "Route not found" }));

// ─── Start server ─────────────────────────────────────────────────────────────
app.listen(port, () => {
    console.log(`Backend running on http://localhost:${port}`);
    console.log(`OpenAI API key: ${process.env.OPENAI_API_KEY ? "loaded" : "MISSING"}`);
    console.log("Supports: Report Scene (Kitty) + Blood Test Scene (Snappy)");
});
