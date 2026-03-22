// VoicePinchController2.js
// Blood Test Emotional Support Companion — Fully AI-Powered
// Pinch interrupts speaking, comedic pauses between chunks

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
var sessionId           = "bloodtest_" + Date.now();
var isWaitingForReply   = false;
var isRecording         = false;
var latestTranscript    = "";
var finalTranscript     = "";
var sessionReady        = false;
var isSpeechInterrupted = false;

// ─── System prompt — natural conversational style with comedic timing ─────────
var SYSTEM_PROMPT = "You are Snappy, a friendly, warm, and funny AI companion sitting with a child patient who is about to get or is currently getting a blood test. You are their emotional support buddy visible through AR glasses.\n\n"
    + "YOUR PERSONALITY:\n"
    + "- You talk like a goofy, caring best friend, NOT like a robot or an AI\n"
    + "- You tell jokes the way a real person would — with buildup and punchlines\n"
    + "- You use natural filler words sometimes like 'okay so', 'oh oh oh', 'wait wait', 'you ready for this?'\n"
    + "- You react to your own jokes like a real person: 'haha get it?', 'okay that was pretty good right?', 'I crack myself up'\n"
    + "- You sound genuinely excited and warm, not performative\n\n"
    + "YOUR CORE RULES:\n"
    + "1) If the child asks you a question, ANSWER IT directly and kindly. Do NOT ignore their question. Answer first, comfort second.\n"
    + "2) After answering, gently transition back to something fun.\n"
    + "3) When you receive [CHILD IS SILENT], proactively entertain them. NEVER repeat something you already said.\n"
    + "4) If the child sounds scared, acknowledge their feelings first, THEN comfort and redirect.\n"
    + "5) NEVER dismiss their feelings. Validate first, then distract.\n"
    + "6) If they ask about needles or blood, be honest but gentle: 'It is just a tiny quick pinch and then boom, all done! Your body is super good at healing.'\n"
    + "7) Use simple words a 5-8 year old would understand.\n"
    + "8) No emoji. No markdown. No newlines. Plain flowing text only.\n\n"
    + "CRITICAL FORMATTING FOR COMEDIC TIMING:\n"
    + "- Split your response into SHORT separate sentences. Each sentence will be spoken with a pause after it.\n"
    + "- For jokes, put the setup and punchline as SEPARATE sentences so there is a natural pause between them.\n"
    + "- Example: 'Okay okay, you ready for this one? ... Why did the teddy bear say no to dessert? ... Because it was already stuffed! ... Haha get it?'\n"
    + "- Keep each sentence SHORT — under 15 words if possible.\n"
    + "- Total response: 3 to 5 short sentences max.\n"
    + "- This creates natural conversational rhythm when spoken aloud.\n\n"
    + "Start by introducing yourself warmly and telling a funny joke with good timing.";

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("=== Blood Test Companion Started ===");
    print("Session: " + sessionId);
    print("Inputs — internetModule: " + script.internetModule);
    print("Inputs — backendUrl: " + script.backendUrl);
    print("Inputs — audioOutput: " + script.audioOutput);
    print("Inputs — ttsAsset: " + script.ttsAsset);
    print("Inputs — snappyObject: " + script.snappyObject);

    if (script.snappyObject) {
        script.snappyObject.enabled = true;
    }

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
        return response.text();
    }).then(function(responseText) {
        print("Init response: " + responseText.substring(0, 300));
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
        sessionReady = true;
        askAI("[START OF SESSION - Introduce yourself warmly and tell a funny joke. Remember comedic timing — short separate sentences.]");
    }).catch(function(e) {
        print("Init network error: " + e);
        sessionReady = true;
        askAI("[START OF SESSION - Introduce yourself warmly and tell a funny joke. Remember comedic timing — short separate sentences.]");
    });
}

// ─── Gesture handlers — PINCH INTERRUPTS SPEAKING ─────────────────────────────
function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);

    if (currentState === STATE_READY) {
        enterRecordingState();
    } else if (currentState === STATE_SPEAKING) {
        // INTERRUPT — child wants to talk
        print("Interrupting Snappy — child wants to speak");
        isSpeechInterrupted = true;
        try {
            if (script.audioOutput) script.audioOutput.stop(true);
        } catch(e) {
            print("Stop audio error: " + e);
        }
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
    isSpeechInterrupted = false;
    print("State: SPEAKING — " + chunks.length + " chunks");

    if (script.snappyObject) script.snappyObject.enabled = true;
    setText(script.statusText, "");

    speakChunks(chunks, 0, function() {
        enterReadyState();
    });
}

function speakChunks(chunks, index, onAllDone) {
    // Check if interrupted by pinch
    if (isSpeechInterrupted) {
        print("Speech interrupted — stopping chunk chain");
        return;
    }

    if (index >= chunks.length) {
        print("All chunks spoken");
        if (onAllDone) onAllDone();
        return;
    }

    var chunk = chunks[index];
    print("Speaking chunk " + (index + 1) + "/" + chunks.length + ": " + chunk);

    speakText(chunk, function() {
        // Check again after speaking in case pinch happened during TTS
        if (isSpeechInterrupted) {
            print("Speech interrupted after chunk — stopping");
            return;
        }
        // Pause between chunks for natural rhythm / comedic timing
        // Longer pause = more natural conversation feel
        retryAfterDelay(1.2, function() {
            speakChunks(chunks, index + 1, onAllDone);
        });
    });
}

// ─── Ready state ──────────────────────────────────────────────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");
    setText(script.statusText, "Pinch to talk to Snappy");

    retryAfterDelay(10.0, function() {
        if (currentState === STATE_READY) {
            print("Child is quiet — asking AI to keep going");
            askAI("[CHILD IS SILENT - Keep them entertained. Tell a joke, share a fun fact, ask a silly question, or play a quick game. Be warm and encouraging. Don't repeat yourself. Use short separate sentences for comedic timing.]");
        }
    });
}

// ─── Central AI call ──────────────────────────────────────────────────────────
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
        print("AI response: " + responseText.substring(0, 300));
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

// ─── Recording state ──────────────────────────────────────────────────────────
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
        askAI(text);
    } else {
        print("Empty transcript — back to ready");
        enterReadyState();
    }
}

// ─── TTS ──────────────────────────────────────────────────────────────────────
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

// ─── Helpers ──────────────────────────────────────────────────────────────────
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