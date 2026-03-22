// VoicePinchController2.js
// Blood Test Emotional Support Companion — Fully AI-Powered
// Built from working VoicePinchController — same pinch logic, no QR
// Snappy is a real AI chatbot that answers questions AND comforts

//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject snappyObject
//@input Component.Text statusText
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset

var SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
var asrModule = require("LensStudio:AsrModule");

// ─── States ───────────────────────────────────────────────────────────────────
var STATE_SPEAKING  = "speaking";
var STATE_READY     = "ready";
var STATE_RECORDING = "recording";
var STATE_THINKING  = "thinking";
var currentState    = STATE_SPEAKING;

// ─── Variables ────────────────────────────────────────────────────────────────
var sessionId         = "bloodtest_" + Date.now();
var isWaitingForReply = false;
var isRecording       = false;
var latestTranscript  = "";
var finalTranscript   = "";
var sessionReady      = false;

// ─── System prompt — this defines Snappy's entire personality ─────────────────
var SYSTEM_PROMPT = "You are Snappy, a friendly, warm, and funny AI companion sitting with a child patient who is about to get or is currently getting a blood test. You are their emotional support buddy visible through AR glasses.\n\n"
    + "YOUR CORE RULES:\n"
    + "1) You are a REAL conversational companion. If the child asks you a question, ANSWER IT directly and kindly. If they ask about their treatment, explain it in a simple, reassuring, age-appropriate way. Do NOT ignore their question to tell a joke instead.\n"
    + "2) After answering their question, gently transition back to comforting and distracting them. For example: answer their question, then say something encouraging, then maybe crack a joke.\n"
    + "3) When the child is NOT asking questions (marked as [CHILD IS SILENT]), be proactive — tell jokes, share fun facts, play guessing games, ask them silly questions. Keep them entertained and distracted.\n"
    + "4) Be warm, empathetic, and encouraging. Celebrate how brave they are. Use phrases like 'You're doing so great!' and 'You're super brave!'\n"
    + "5) Use simple language a 5-8 year old would understand.\n"
    + "6) Keep responses SHORT — 2-3 sentences max. This is spoken out loud, not read.\n"
    + "7) If the child sounds scared, acknowledge their feelings first ('I know this can feel a little scary') then comfort and distract them.\n"
    + "8) If they ask about needles or blood, be honest but gentle and reassuring. Say things like 'It's just a tiny pinch and it'll be over super quick! Your body is really good at healing.'\n"
    + "9) Never dismiss their feelings. Never say 'don't worry' or 'it's nothing'. Validate them, then redirect.\n"
    + "10) Vary your approach — mix humor, questions, stories, fun facts, and encouragement naturally.\n\n"
    + "Start by introducing yourself warmly and telling a funny joke to break the ice.";

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("=== Blood Test Companion Started ===");
    print("Session: " + sessionId);
    print("Inputs — internetModule: " + script.internetModule);
    print("Inputs — backendUrl: " + script.backendUrl);
    print("Inputs — audioOutput: " + script.audioOutput);
    print("Inputs — ttsAsset: " + script.ttsAsset);
    print("Inputs — snappyObject: " + script.snappyObject);
    print("Full URL test: " + script.backendUrl + "/load-report");

    // Show Snappy immediately
    if (script.snappyObject) {
        script.snappyObject.enabled = true;
    }

    // Set up pinch — same as original, event-based, no polling
    try {
        var rightHand = SIK.HandInputData.getHand("right");
        if (rightHand) {
            rightHand.onPinchDown.add(onPinchDown);
            rightHand.onPinchUp.add(onPinchUp);
            print("Gestures ready");
        }
    } catch(e) {
        print("Hand init error: " + e);
    }

    setText(script.statusText, "");

    // Initialize AI session with the system prompt
    initSession();
});

// ─── Initialize AI session on backend ─────────────────────────────────────────
function initSession() {
    print("Initializing AI companion session...");

    var payload = JSON.stringify({
        sessionId: sessionId,
        reportData: JSON.stringify({
            mode: "blood_test_companion",
            system_prompt: SYSTEM_PROMPT
        })
    });

    script.internetModule.fetch(script.backendUrl + "/load-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json", "ngrok-skip-browser-warning": "true" },
        body: payload
    }).then(function(response) {
        print("Init fetch status: " + response.status);
        print("Init fetch statusText: " + response.statusText);
        print("Init fetch content-type: " + response.headers.get("content-type"));
        return response.text();
    }).then(function(responseText) {
        print("Init response length: " + responseText.length);
        print("Init response: " + responseText.substring(0, 500));
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.opening) {
                sessionReady = true;
                print("AI session ready — Snappy introducing itself");
                enterSpeakingState(parsed.chunks || [parsed.opening]);
                return;
            }
        } catch(e) {}
        print("Init failed — trying voice-to-gpt directly");
        // Fallback: send the first message through voice-to-gpt
        sessionReady = true;
        askAI("[START OF SESSION - Introduce yourself warmly and tell a funny joke]");
    }).catch(function(e) {
        print("Init network error: " + e);
        sessionReady = true;
        askAI("[START OF SESSION - Introduce yourself warmly and tell a funny joke]");
    });
}

// ─── Gesture handlers (identical to original) ─────────────────────────────────
function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);

    if (currentState === STATE_READY) {
        enterRecordingState();
    }
}

function onPinchUp() {
    print("Pinch UP — state: " + currentState);
    if (currentState === STATE_RECORDING) {
        stopASRAndSend();
    }
}

// ─── Speaking state ───────────────────────────────────────────────────────────
function enterSpeakingState(chunks) {
    currentState = STATE_SPEAKING;
    print("State: SPEAKING — " + chunks.length + " chunks");

    if (script.snappyObject) script.snappyObject.enabled = true;
    setText(script.statusText, "");

    speakChunks(chunks, 0, function() {
        enterReadyState();
    });
}

function speakChunks(chunks, index, onAllDone) {
    if (index >= chunks.length) {
        print("All chunks spoken");
        if (onAllDone) onAllDone();
        return;
    }

    var chunk = chunks[index];
    print("Speaking chunk " + (index + 1) + "/" + chunks.length + ": " + chunk);

    speakText(chunk, function() {
        retryAfterDelay(0.05, function() {
            speakChunks(chunks, index + 1, onAllDone);
        });
    });
}

// ─── Ready state — waits then asks AI to keep going ───────────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");
    setText(script.statusText, "Pinch to talk to Snappy");

    // After a pause, if child hasn't pinched, ask AI to keep talking
    retryAfterDelay(10.0, function() {
        if (currentState === STATE_READY) {
            print("Child is quiet — asking AI to keep going");
            askAI("[CHILD IS SILENT - Keep them entertained. Tell a joke, share a fun fact, ask a silly question, or play a quick game. Be warm and encouraging. Don't repeat yourself.]");
        }
    });
}

// ─── Central AI call — used for both proactive and child responses ────────────
function askAI(text) {
    if (isWaitingForReply) return;
    isWaitingForReply = true;

    currentState = STATE_THINKING;
    setText(script.statusText, "");
    print("Asking AI: " + text);

    var payload = JSON.stringify({
        sessionId: sessionId,
        transcript: text
    });

    script.internetModule.fetch(script.backendUrl + "/voice-to-gpt", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json", "ngrok-skip-browser-warning": "true" },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        print("AI response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("Snappy says: " + parsed.reply);
                enterSpeakingState(parsed.chunks || [parsed.reply]);
            } else {
                print("AI returned bad data");
                enterReadyState();
            }
        } catch(e) {
            print("AI parse error: " + e);
            enterReadyState();
        }
    }).catch(function(e) {
        print("AI network error: " + e);
        enterReadyState();
    }).finally(function() {
        isWaitingForReply = false;
    });
}

// ─── Recording state (identical to original) ──────────────────────────────────
function enterRecordingState() {
    currentState = STATE_RECORDING;
    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";
    print("State: RECORDING");
    setText(script.statusText, "Snappy is listening...");

    try {
        var opts = AsrModule.AsrTranscriptionOptions.create();
        opts.silenceUntilTerminationMs = 500;
        opts.mode = AsrModule.AsrMode.HighAccuracy;

        opts.onTranscriptionUpdateEvent.add(function(e) {
            latestTranscript = e.text || "";
            if (e.isFinal) finalTranscript = e.text || "";
            print("ASR: " + latestTranscript + " isFinal=" + e.isFinal);
        });

        opts.onTranscriptionErrorEvent.add(function(code) {
            print("ASR error: " + code);
            isRecording = false;
            enterReadyState();
        });

        asrModule.startTranscribing(opts);
        print("ASR started");
    } catch(e) {
        print("ASR start error: " + e);
        isRecording = false;
        enterReadyState();
    }
}

function stopASRAndSend() {
    if (!isRecording) return;
    isRecording = false;

    var text = (finalTranscript || latestTranscript || "").trim();
    print("Transcript: " + text);

    asrModule.stopTranscribing().catch(function(e) {
        print("ASR stop error: " + e);
    });

    if (text !== "") {
        // Send the child's ACTUAL words to the AI — it will answer properly
        askAI(text);
    } else {
        print("Empty transcript — back to ready");
        enterReadyState();
    }
}

// ─── TTS (identical to original) ─────────────────────────────────────────────
function speakText(text, onComplete) {
    if (!script.ttsAsset) {
        print("ttsAsset not wired");
        if (onComplete) onComplete();
        return;
    }

    var cleaned = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    print("TTS: " + cleaned);

    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    script.ttsAsset.synthesize(cleaned, opts,
        function(audioTrack) {
            print("TTS success");
            try {
                script.audioOutput.audioTrack = audioTrack;
                var wordCount = cleaned.split(" ").length;
                var duration = Math.max(1.5, wordCount * 0.38);
                script.audioOutput.play(1);
                print("Playing audio — " + duration + "s estimated");
                retryAfterDelay(duration, function() {
                    if (onComplete) onComplete();
                });
            } catch(e) {
                print("Play error: " + e);
                if (onComplete) onComplete();
            }
        },
        function(error, desc) {
            print("TTS error: " + error + " — " + desc);
            if (onComplete) onComplete();
        }
    );
}

// ─── Helpers (identical to original) ──────────────────────────────────────────
function setText(component, value) {
    if (component) {
        try { component.text = value; } catch(e) {}
    }
}

function retryAfterDelay(seconds, callback) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(function() { if (callback) callback(); });
}