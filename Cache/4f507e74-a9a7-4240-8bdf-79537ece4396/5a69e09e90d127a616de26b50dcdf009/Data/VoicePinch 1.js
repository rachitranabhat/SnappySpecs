// VoicePinchController2.js
// Blood Test Emotional Support Companion
// Uses the same backend URL but different session + proactive behavior

//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject snappyObject
//@input Component.Text statusText
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset
//@input float silenceTimeout = 8.0 {"hint":"Seconds of silence before Snappy talks again"}

var SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
var asrModule = require("LensStudio:AsrModule");

// ─── States ───────────────────────────────────────────────────────────────────
var STATE_STARTING  = "starting";
var STATE_SPEAKING  = "speaking";
var STATE_READY     = "ready";
var STATE_RECORDING = "recording";
var STATE_THINKING  = "thinking";
var currentState    = STATE_STARTING;

// ─── Variables ────────────────────────────────────────────────────────────────
var sessionId         = "bloodtest_" + Date.now();
var isWaitingForReply = false;
var isRecording       = false;
var latestTranscript  = "";
var finalTranscript   = "";
var silenceTimer      = null;
var proactiveCount    = 0;
var isSpeechInterrupted = false;

// ─── Proactive prompts ───────────────────────────────────────────────────────
// These are sent to the backend when the child is silent
// The AI will generate a natural response based on these
var PROACTIVE_PROMPTS = [
    "[CHILD IS SILENT - Tell a funny joke to make them laugh]",
    "[CHILD IS SILENT - Ask them a fun question about their favorite animal]",
    "[CHILD IS SILENT - Tell them a silly story about a clumsy dragon]",
    "[CHILD IS SILENT - Play a guessing game with them]",
    "[CHILD IS SILENT - Tell them how brave they are and share an encouraging fact]",
    "[CHILD IS SILENT - Ask them about their favorite superhero and tell a funny story about that hero]",
    "[CHILD IS SILENT - Do a fun counting game or breathing exercise disguised as a game]",
    "[CHILD IS SILENT - Tell them a riddle and give them time to think]",
    "[CHILD IS SILENT - Share a funny fun fact about animals]",
    "[CHILD IS SILENT - Tell them about a silly adventure you went on today]"
];

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("=== Blood Test Companion Started ===");
    print("Session: " + sessionId);

    // Show Snappy immediately — no marker needed
    if (script.snappyObject) {
        script.snappyObject.enabled = true;
    }

    // Set up pinch gestures
    try {
        var rightHand = SIK.HandInputData.getHand("right");
        if (rightHand) {
            rightHand.onPinchDown.add(onPinchDown);
            rightHand.onPinchUp.add(onPinchUp);
            print("Pinch gestures ready");
        }
    } catch(e) {
        print("Hand init error: " + e);
    }

    // Initialize the companion session on the backend
    initCompanionSession();
});

// ─── Initialize companion session ─────────────────────────────────────────────
function initCompanionSession() {
    currentState = STATE_STARTING;
    setText(script.statusText, "");
    print("Initializing companion session...");

    var payload = JSON.stringify({
        sessionId: sessionId,
        reportData: JSON.stringify({
            mode: "blood_test_companion",
            system_prompt: "You are Snappy, a friendly, warm, and funny AI companion helping a child through a blood test. Your ONLY job is to distract, comfort, and make the child laugh. RULES: 1) NEVER mention the needle, blood, or the medical procedure. 2) Keep responses short (2-3 sentences max) so they feel like natural conversation. 3) Tell jokes, funny stories, ask silly questions, play guessing games. 4) Be warm, encouraging, and celebrate how brave the child is. 5) Use simple language a 5-8 year old would understand. 6) If the child sounds scared or quiet, ramp up the humor and energy. 7) Always sound excited and happy. 8) Vary your approach — mix jokes, questions, stories, games, and fun facts. Start by introducing yourself warmly and telling a funny joke."
        })
    });

    script.internetModule.fetch(script.backendUrl + "/load-report", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        print("Init response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.opening) {
                // Snappy introduces itself
                enterSpeakingState(parsed.chunks || [parsed.opening]);
            } else {
                // Fallback — use a hardcoded opening
                print("Backend init failed, using fallback opening");
                enterSpeakingState([
                    "Hey there! I'm Snappy, your buddy!",
                    "Wanna hear something super funny? What do you call a dinosaur that crashes their car? Tyrannosaurus Wrecks!",
                    "Ha! Okay okay, I've got tons more. Pinch your fingers together anytime you wanna tell me something!"
                ]);
            }
        } catch(e) {
            print("Init parse error: " + e);
            enterSpeakingState([
                "Hey there friend! I'm Snappy!",
                "I'm SO happy to hang out with you today. Wanna hear a joke?"
            ]);
        }
    }).catch(function(e) {
        print("Init network error: " + e);
        enterSpeakingState([
            "Hey there! I'm Snappy, your new buddy!",
            "Did you know that octopuses have THREE hearts? How cool is that!",
            "Pinch your fingers together if you wanna chat with me!"
        ]);
    });
}

// ─── Gesture handlers ─────────────────────────────────────────────────────────
function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);

    if (currentState === STATE_READY) {
        // Cancel any pending proactive timer
        cancelSilenceTimer();
        enterRecordingState();
    } else if (currentState === STATE_SPEAKING) {
        // Interrupt Snappy mid-speech — child wants to talk
        print("Interrupting Snappy — child wants to speak");
        interruptSpeaking();
        enterRecordingState();
    }
}

function interruptSpeaking() {
    // Stop audio playback immediately
    try {
        if (script.audioOutput) {
            script.audioOutput.stop(true);
        }
    } catch(e) {
        print("Stop audio error: " + e);
    }
    // Set flag so chunk chain stops
    isSpeechInterrupted = true;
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
    isSpeechInterrupted = false; // Reset interrupt flag
    // Cancel any proactive timer while speaking
    cancelSilenceTimer();
    print("State: SPEAKING — " + chunks.length + " chunks");

    if (script.snappyObject) script.snappyObject.enabled = true;
    setText(script.statusText, "");

    speakChunks(chunks, 0, function() {
        enterReadyState();
    });
}

function speakChunks(chunks, index, onAllDone) {
    // Check if speech was interrupted by a pinch
    if (isSpeechInterrupted) {
        print("Speech interrupted — stopping chunk chain");
        isSpeechInterrupted = false;
        return; // Don't continue to next chunk or call onAllDone
    }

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

// ─── Ready state (with proactive silence timer) ──────────────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY — silence timer starting (" + script.silenceTimeout + "s)");
    setText(script.statusText, "Pinch to talk to Snappy");

    // Start the silence timer — if the child doesn't pinch within
    // the timeout, Snappy proactively says something
    startSilenceTimer();
}

// ─── Proactive silence handling ──────────────────────────────────────────────
function startSilenceTimer() {
    cancelSilenceTimer(); // Clear any existing timer

    silenceTimer = script.createEvent("DelayedCallbackEvent");
    silenceTimer.reset(script.silenceTimeout);
    silenceTimer.bind(function() {
        if (currentState === STATE_READY) {
            print("Silence timeout — Snappy speaks proactively");
            triggerProactiveResponse();
        }
    });
}

function cancelSilenceTimer() {
    if (silenceTimer) {
        silenceTimer.enabled = false;
        silenceTimer = null;
    }
}

function triggerProactiveResponse() {
    // Pick a proactive prompt (cycles through the list)
    var prompt = PROACTIVE_PROMPTS[proactiveCount % PROACTIVE_PROMPTS.length];
    proactiveCount++;

    print("Proactive prompt: " + prompt);
    currentState = STATE_THINKING;
    setText(script.statusText, "");

    // Send the proactive prompt to the backend as if the child said it
    sendToBackend(prompt);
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
        currentState = STATE_THINKING;
        setText(script.statusText, "");
        sendToBackend(text);
    } else {
        print("Empty transcript — back to ready");
        enterReadyState();
    }
}

// ─── Backend voice call ───────────────────────────────────────────────────────
function sendToBackend(text) {
    if (isWaitingForReply) return;
    isWaitingForReply = true;
    print("Sending to backend: " + text);

    var payload = JSON.stringify({
        sessionId: sessionId,
        transcript: text
    });

    script.internetModule.fetch(script.backendUrl + "/voice-to-gpt", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        print("voice-to-gpt response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("Snappy says: " + parsed.reply);
                enterSpeakingState(parsed.chunks || [parsed.reply]);
            } else {
                enterReadyState();
            }
        } catch(e) {
            print("voice-to-gpt parse error: " + e);
            enterReadyState();
        }
    }).catch(function(e) {
        print("voice-to-gpt network error: " + e);
        // Even on error, Snappy should keep going
        enterSpeakingState(["Oops, I got a little distracted! Hey, wanna hear another joke?"]);
    }).finally(function() {
        isWaitingForReply = false;
    });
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