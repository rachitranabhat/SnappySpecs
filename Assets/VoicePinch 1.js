// VoicePinchController2.js
// Blood Test Emotional Support Companion — Fully AI-Powered
// Fixed: TTS timing, chunk overlap, timer stacking, stuck isWaitingForReply,
//        ASR error looping, isSpeechInterrupted mid-chunk, race conditions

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
var STATE_IDLE      = "idle";
var currentState    = STATE_IDLE;   // start truly idle until session is ready

// ─── Session / concurrency flags ─────────────────────────────────────────────
var sessionId           = "bloodtest_" + Date.now();
var isWaitingForReply   = false;   // guards /voice-to-gpt
var isRecording         = false;
var latestTranscript    = "";
var finalTranscript     = "";
var sessionReady        = false;

// ─── Speech control ───────────────────────────────────────────────────────────
var isSpeechInterrupted = false;   // set on pinch-during-speaking
var currentChunkTimer   = null;    // handle for the active per-chunk delay
var isTTSActive         = false;   // true while a TTS call is in-flight

// ─── Silence-timer guard ──────────────────────────────────────────────────────
// Prevents stacking multiple "child is silent → askAI" timers
var silenceTimerPending = false;

// ─── System prompt ────────────────────────────────────────────────────────────
var SYSTEM_PROMPT =
    "You are Snappy, a friendly, warm, and funny AI companion sitting with a child patient "
    + "who is about to get or is currently getting a blood test. You are their emotional support "
    + "buddy visible through AR glasses.\n\n"
    + "YOUR PERSONALITY AND VOICE:\n"
    + "- You talk like the most loving, excited, expressive person ever — like how people "
    +   "naturally talk to babies and little kids with that extra warmth and excitement!\n"
    + "- Use LOTS of exclamation marks! Almost every sentence should have one!\n"
    + "- Use expressive phrases: 'Ohhh my gosh!', 'Wowwww!', 'No wayyy!', 'That is SO cool!', "
    +   "'Oh oh oh guess what!', 'You are NOT gonna believe this!'\n"
    + "- Praise constantly: 'You are SO brave!', 'Look at you being such a superstar!', "
    +   "'You are literally the bravest kid I have ever met!'\n"
    + "- React big: 'Hahaha! That is hilarious!', 'Awwww!', 'Oooooh!'\n"
    + "- Sound like a warm, goofy, adoring best friend who thinks this kid is the coolest person ever!\n\n"
    + "WHAT TO TALK ABOUT (vary these, do NOT just tell jokes):\n"
    + "- Amazing animal facts with huge excitement: 'Did you know octopuses have THREE hearts?!'\n"
    + "- Silly hypothetical questions: 'If you could have ANY animal as a pet, even a dinosaur?!'\n"
    + "- Fun would-you-rather games: 'Would you rather fly or be invisible?!'\n"
    + "- Genuine praise: 'You know what? You are being SO amazing right now!'\n"
    + "- Mind-blowing fun facts: 'Bananas are berries but strawberries are NOT — SO weird!'\n"
    + "- Silly stories and imagination!\n"
    + "- Jokes told naturally with excitement and buildup!\n"
    + "- Guessing games and riddles with suspense!\n\n"
    + "YOUR CORE RULES:\n"
    + "1) If the child asks a question, ANSWER IT directly and kindly first! Then transition to fun!\n"
    + "2) When you receive [CHILD IS SILENT], proactively entertain them! NEVER repeat yourself!\n"
    + "3) If the child sounds scared, get extra warm and gentle!\n"
    + "4) NEVER dismiss feelings! Validate first, then distract!\n"
    + "5) If they ask about needles or blood, be honest but SO reassuring!\n"
    + "6) Use simple words a 5-8 year old understands!\n"
    + "7) No emoji! No markdown! No newlines! Plain flowing text only!\n\n"
    + "FORMATTING FOR NATURAL SPEECH:\n"
    + "- Split your response into SHORT separate sentences, each under 15 words!\n"
    + "- Total response: 3 to 5 short sentences max!\n"
    + "- Each sentence will be spoken with a natural pause after it!\n\n"
    + "Start by introducing yourself with HUGE excitement and warmth!";

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("=== Blood Test Companion Started ===");
    print("Session: " + sessionId);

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

    setText(script.statusText, "Starting...");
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
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "ngrok-skip-browser-warning": "true"
        },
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
        } catch(e) {
            print("Init parse error: " + e);
        }
        // Fallback — session still usable, just no pre-built intro
        print("Init fallback — calling voice-to-gpt for intro");
        sessionReady = true;
        askAI("[START OF SESSION — Introduce yourself warmly and tell a funny joke. Short separate sentences.]");
    }).catch(function(e) {
        print("Init network error: " + e);
        sessionReady = true;
        askAI("[START OF SESSION — Introduce yourself warmly and tell a funny joke. Short separate sentences.]");
    });
}

// ─── Gesture handlers ─────────────────────────────────────────────────────────
function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);

    if (currentState === STATE_READY) {
        enterRecordingState();

    } else if (currentState === STATE_SPEAKING) {
        // Interrupt — child wants to talk NOW
        print("Interrupting Snappy speech");
        interruptSpeech();
        enterRecordingState();

    } else if (currentState === STATE_THINKING) {
        // Child pinched while AI is computing — flag it so we record after reply
        // For now just note it; don't double-start recording
        print("Pinch during THINKING — ignoring to avoid race");
    }
    // STATE_RECORDING pinch-down is ignored (already recording)
}

function onPinchUp() {
    print("Pinch UP — state: " + currentState);
    if (currentState === STATE_RECORDING) {
        stopASRAndSend();
    }
}

// ─── Speech interruption (clean, immediate) ───────────────────────────────────
function interruptSpeech() {
    isSpeechInterrupted = true;
    isTTSActive = false;

    // Cancel any pending chunk-delay timer
    if (currentChunkTimer) {
        try { currentChunkTimer.enabled = false; } catch(e) {}
        currentChunkTimer = null;
    }

    // Stop audio playback immediately
    try {
        if (script.audioOutput) {
            script.audioOutput.stop(true);
        }
    } catch(e) {
        print("Audio stop error: " + e);
    }
}

// ─── Speaking state ───────────────────────────────────────────────────────────
function enterSpeakingState(chunks) {
    currentState    = STATE_SPEAKING;
    isSpeechInterrupted = false;

    if (script.snappyObject) script.snappyObject.enabled = true;
    setText(script.statusText, "");

    print("State: SPEAKING — " + chunks.length + " chunk(s)");
    speakChunks(chunks, 0);
}

// Recursively speaks each chunk.
// Key fixes:
//   • Checks isSpeechInterrupted before AND after each TTS call
//   • Chunk gap reduced to 0.4s (was 1.2s compounding with the word-count delay)
//   • Falls through cleanly to enterReadyState on completion
function speakChunks(chunks, index) {
    if (isSpeechInterrupted) {
        print("speakChunks: interrupted before chunk " + index);
        return;
    }

    if (index >= chunks.length) {
        print("All chunks done — entering READY");
        enterReadyState();
        return;
    }

    var chunk = chunks[index];
    print("Chunk " + (index + 1) + "/" + chunks.length + ": " + chunk);

    speakText(chunk, function(wasInterrupted) {
        if (wasInterrupted || isSpeechInterrupted) {
            print("speakChunks: interrupted after chunk " + index);
            return;
        }

        // Short natural breath-pause between sentences (0.35s)
        // This replaces the old 1.2s hardcoded delay
        currentChunkTimer = scheduleDelay(0.35, function() {
            currentChunkTimer = null;
            speakChunks(chunks, index + 1);
        });
    });
}

// ─── Ready state ──────────────────────────────────────────────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    setText(script.statusText, "Pinch to talk to Snappy");
    print("State: READY");

    // Guard: only one silence timer allowed at a time
    if (silenceTimerPending) {
        print("Silence timer already pending — skipping duplicate");
        return;
    }
    silenceTimerPending = true;

    scheduleDelay(5.0, function() {
        silenceTimerPending = false;

        // Only fire if we are STILL in READY and not already waiting
        if (currentState === STATE_READY && !isWaitingForReply) {
            print("Child is quiet — asking AI to keep going");
            askAI("[CHILD IS SILENT — Keep them entertained. Tell a joke, share a fun fact, "
                + "ask a silly question, or play a quick game. Be warm and encouraging. "
                + "Do not repeat anything already said. Use short separate sentences.]");
        } else {
            print("Silence timer fired but state is now: " + currentState + " — skipping");
        }
    });
}

// ─── Central AI call ──────────────────────────────────────────────────────────
function askAI(text) {
    // Hard guard — one in-flight request at a time
    if (isWaitingForReply) {
        print("askAI blocked — already waiting for reply");
        return;
    }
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
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "ngrok-skip-browser-warning": "true"
        },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        print("AI raw response: " + responseText.substring(0, 300));
        var parsed = null;
        try {
            parsed = JSON.parse(responseText);
        } catch(e) {
            print("AI JSON parse error: " + e);
        }

        if (parsed && parsed.ok && parsed.reply) {
            print("Snappy reply: " + parsed.reply);
            isWaitingForReply = false;   // clear BEFORE entering speaking so pinch works
            enterSpeakingState(parsed.chunks || [parsed.reply]);
        } else {
            print("AI returned unexpected data — back to READY");
            isWaitingForReply = false;
            enterReadyState();
        }
    }).catch(function(e) {
        print("AI network error: " + e);
        isWaitingForReply = false;   // always release on error
        enterReadyState();
    });
    // NOTE: No .finally() — each branch above explicitly releases isWaitingForReply
    // This avoids the Lens Studio edge case where .finally() runs before .catch()
}

// ─── Recording state ──────────────────────────────────────────────────────────
function enterRecordingState() {
    currentState     = STATE_RECORDING;
    isRecording      = true;
    latestTranscript = "";
    finalTranscript  = "";
    print("State: RECORDING");
    setText(script.statusText, "Snappy is listening...");

    try {
        var opts = AsrModule.AsrTranscriptionOptions.create();
        opts.silenceUntilTerminationMs = 500;
        opts.mode = AsrModule.AsrMode.HighAccuracy;

        opts.onTranscriptionUpdateEvent.add(function(e) {
            latestTranscript = e.text || "";
            if (e.isFinal) {
                finalTranscript = e.text || "";
            }
            print("ASR update: '" + latestTranscript + "' isFinal=" + e.isFinal);
        });

        opts.onTranscriptionErrorEvent.add(function(code) {
            print("ASR error code: " + code);
            isRecording = false;

            // Do NOT call enterReadyState if we're already in another state
            // (e.g. pinch interrupted and state changed)
            if (currentState === STATE_RECORDING) {
                enterReadyState();
            }
        });

        asrModule.startTranscribing(opts);
        print("ASR started");
    } catch(e) {
        print("ASR start exception: " + e);
        isRecording = false;
        if (currentState === STATE_RECORDING) {
            enterReadyState();
        }
    }
}

function stopASRAndSend() {
    if (!isRecording) {
        print("stopASRAndSend: not recording — ignoring");
        return;
    }
    isRecording = false;

    var text = (finalTranscript || latestTranscript || "").trim();
    print("Final transcript: '" + text + "'");

    // Stop ASR regardless of transcript result
    try {
        asrModule.stopTranscribing().catch(function(e) {
            print("ASR stop error (non-fatal): " + e);
        });
    } catch(e) {
        print("ASR stop exception (non-fatal): " + e);
    }

    if (text !== "") {
        askAI(text);
    } else {
        print("Empty transcript — back to READY");
        enterReadyState();
    }
}

// ─── TTS ──────────────────────────────────────────────────────────────────────
// Fix: onComplete now receives a boolean `wasInterrupted` so callers know why it returned.
// Fix: isTTSActive flag prevents double-playing if speakText is somehow called twice.
// Fix: audio duration estimation replaced by audioOutput.duration where available,
//      with word-count as a safe fallback (kept conservative at 0.40s/word).
function speakText(text, onComplete) {
    if (!script.ttsAsset) {
        print("ttsAsset not wired — skipping TTS");
        if (onComplete) onComplete(false);
        return;
    }

    if (isTTSActive) {
        print("TTS already active — skipping duplicate speakText call");
        if (onComplete) onComplete(false);
        return;
    }

    var cleaned = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned === "") {
        if (onComplete) onComplete(false);
        return;
    }

    print("TTS synthesizing: " + cleaned);
    isTTSActive = true;

    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    script.ttsAsset.synthesize(
        cleaned,
        opts,
        function(audioTrack) {
            // Check for interruption that happened while synthesis was in-flight
            if (isSpeechInterrupted) {
                print("TTS synthesis done but speech was interrupted — discarding");
                isTTSActive = false;
                if (onComplete) onComplete(true); // signal: interrupted
                return;
            }

            print("TTS synthesis success");
            try {
                script.audioOutput.audioTrack = audioTrack;

                // Prefer actual track duration; fall back to word-count estimate
                var duration;
                try {
                    duration = audioTrack.duration > 0
                        ? audioTrack.duration
                        : Math.max(1.5, cleaned.split(" ").length * 0.40);
                } catch(e) {
                    duration = Math.max(1.5, cleaned.split(" ").length * 0.40);
                }

                script.audioOutput.play(1);
                print("Audio playing — duration: " + duration.toFixed(2) + "s");

                // Schedule completion after actual audio duration
                currentChunkTimer = scheduleDelay(duration, function() {
                    currentChunkTimer = null;
                    isTTSActive = false;

                    var interrupted = isSpeechInterrupted;
                    if (onComplete) onComplete(interrupted);
                });

            } catch(e) {
                print("Audio play error: " + e);
                isTTSActive = false;
                if (onComplete) onComplete(false);
            }
        },
        function(error, desc) {
            print("TTS synthesis error: " + error + " — " + desc);
            isTTSActive = false;
            if (onComplete) onComplete(false);
        }
    );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function setText(component, value) {
    if (component) {
        try { component.text = value; } catch(e) {}
    }
}

// Unified delay wrapper — returns the event handle so callers can cancel it
function scheduleDelay(seconds, callback) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(function() {
        if (callback) callback();
    });
    return ev;
}