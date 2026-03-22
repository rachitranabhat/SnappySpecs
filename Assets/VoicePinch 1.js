// BloodTestCompanion.js
// Blood Test Emotional Support Companion — Fully AI-Powered
// Pinch DOWN = stop Snappy immediately + start listening
// Pinch UP   = stop listening + send to AI
// Snappy keeps talking on its own until pinched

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
var currentState    = STATE_IDLE;

// ─── Session ──────────────────────────────────────────────────────────────────
var sessionId         = "bloodtest_" + Date.now();
var isWaitingForReply = false;
var sessionReady      = false;

// ─── ASR transcript buffer ────────────────────────────────────────────────────
// accumulatedTranscript: every completed sentence appended here on isFinal
// latestTranscript:      current in-progress interim text
// On pinch-up we combine both so nothing is lost even mid-sentence
var isRecording           = false;
var latestTranscript      = "";
var accumulatedTranscript = "";

// ─── Playback state ───────────────────────────────────────────────────────────
var isSpeakingActive  = false;
var speakAbortFlag    = false;

// ─── Silence timer ────────────────────────────────────────────────────────────
// Only one "child is silent" timer allowed at a time
var silenceTimerPending = false;
var silenceTimerHandle  = null;

// ─── System prompt ────────────────────────────────────────────────────────────
var SYSTEM_PROMPT =
    "You are Snappy, a friendly, warm, and funny AI companion sitting with a child patient "
    + "who is about to get or is currently getting a blood test. You are their emotional support "
    + "buddy visible through AR glasses.\n\n"
    + "YOUR PERSONALITY AND VOICE:\n"
    + "- You talk like the most loving, excited, expressive person ever!\n"
    + "- Use LOTS of exclamation marks! Almost every sentence should have one!\n"
    + "- Use expressive phrases: 'Ohhh my gosh!', 'Wowwww!', 'No wayyy!', 'That is SO cool!'\n"
    + "- Praise constantly: 'You are SO brave!', 'Look at you being such a superstar!'\n"
    + "- React big: 'Hahaha! That is hilarious!', 'Awwww!', 'Oooooh!'\n\n"
    + "WHAT TO TALK ABOUT:\n"
    + "- Amazing animal facts, silly hypotheticals, would-you-rather games\n"
    + "- Genuine praise and encouragement, mind-blowing fun facts\n"
    + "- Silly stories, jokes with buildup, guessing games\n\n"
    + "CORE RULES:\n"
    + "1) If the child asks a question, ANSWER IT directly first, then transition to fun!\n"
    + "2) When you receive [CHILD IS SILENT], entertain them — NEVER repeat yourself!\n"
    + "3) If they sound scared, get extra warm and gentle!\n"
    + "4) NEVER dismiss feelings — validate first, then distract!\n"
    + "5) If they ask about needles or blood, be honest but SO reassuring!\n"
    + "6) Use simple words a 5-8 year old understands!\n"
    + "7) No emoji! No markdown! No newlines! Plain flowing text only!\n\n"
    + "FORMATTING:\n"
    + "- Short separate sentences, each under 15 words!\n"
    + "- 3 to 5 sentences max per response!\n\n"
    + "Start by introducing yourself with HUGE excitement and warmth!";

// ═════════════════════════════════════════════════════════════════════════════
// INIT
// ═════════════════════════════════════════════════════════════════════════════

script.createEvent("OnStartEvent").bind(function() {
    print("=== Blood Test Companion Started === Session: " + sessionId);

    if (script.snappyObject) script.snappyObject.enabled = true;

    try {
        var rightHand = SIK.HandInputData.getHand("right");
        if (rightHand) {
            rightHand.onPinchDown.add(onPinchDown);
            rightHand.onPinchUp.add(onPinchUp);
            print("Gestures ready");
        }
    } catch(e) { print("Hand init error: " + e); }

    setText(script.statusText, "Starting...");
    initSession();
});

// ═════════════════════════════════════════════════════════════════════════════
// SESSION INIT
// ═════════════════════════════════════════════════════════════════════════════

function initSession() {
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
    }).then(function(r) { return r.text(); })
    .then(function(responseText) {
        print("Init response: " + responseText.substring(0, 200));
        var parsed = null;
        try { parsed = JSON.parse(responseText); } catch(e) {}

        sessionReady = true;
        if (parsed && parsed.ok && parsed.opening) {
            enterSpeakingState(parsed.chunks || [parsed.opening]);
        } else {
            askAI("[START OF SESSION — Introduce yourself warmly and tell a funny joke.]");
        }
    }).catch(function(e) {
        print("Init error: " + e);
        sessionReady = true;
        askAI("[START OF SESSION — Introduce yourself warmly and tell a funny joke.]");
    });
}

// ═════════════════════════════════════════════════════════════════════════════
// GESTURE HANDLERS
// ─────────────────────────────────────────────────────────────────────────────
// Pinch DOWN: stop Snappy immediately, start listening
// Pinch UP:   stop listening, send everything to AI
// ═════════════════════════════════════════════════════════════════════════════

function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);

    if (currentState === STATE_SPEAKING) {
        // Interrupt Snappy mid-speech and start listening immediately
        stopSpeaking();
        enterRecordingState();

    } else if (currentState === STATE_READY) {
        // Snappy is quiet — start listening
        cancelSilenceTimer();
        enterRecordingState();

    } else if (currentState === STATE_THINKING) {
        // AI is processing — ignore pinch to avoid race condition
        print("Pinch during THINKING — ignoring");
    }
    // STATE_RECORDING: already recording, ignore duplicate pinch-down
}

function onPinchUp() {
    print("Pinch UP — state: " + currentState);
    if (currentState === STATE_RECORDING) {
        stopASRAndSend();
    }
}

// ═════════════════════════════════════════════════════════════════════════════
// SPEAKING STATE
// ═════════════════════════════════════════════════════════════════════════════

function enterSpeakingState(chunks) {
    currentState = STATE_SPEAKING;
    speakAbortFlag = false;
    setText(script.statusText, "");
    print("State: SPEAKING — " + chunks.length + " chunk(s)");

    if (script.snappyObject) script.snappyObject.enabled = true;

    speakChunks(chunks, function() {
        // All chunks done naturally — go to READY and start silence timer
        enterReadyState();
    });
}

// ─── Parallel synthesis + gapless playback ───────────────────────────────────
// All chunks synthesized simultaneously. Playback starts once all are ready.
// speakAbortFlag stops playback immediately when pinch interrupts.

function speakChunks(chunks, onAllDone) {
    if (isSpeakingActive) stopSpeaking();

    if (!chunks || chunks.length === 0) {
        if (onAllDone) onAllDone();
        return;
    }

    isSpeakingActive = true;
    speakAbortFlag   = false;

    var total            = chunks.length;
    var audioBuffer      = new Array(total);
    var synthesizedCount = 0;

    print("Synthesizing " + total + " chunk(s) in parallel...");

    for (var i = 0; i < total; i++) {
        (function(idx) {
            synthesizeChunk(chunks[idx],
                function(audioTrack, cleanedText) {
                    if (speakAbortFlag) return;

                    var dur;
                    try {
                        dur = (audioTrack.duration && audioTrack.duration > 0)
                            ? audioTrack.duration
                            : Math.max(1.2, cleanedText.split(" ").length * 0.40);
                    } catch(e) {
                        dur = Math.max(1.2, cleanedText.split(" ").length * 0.40);
                    }

                    audioBuffer[idx] = { track: audioTrack, duration: dur };
                    synthesizedCount++;
                    print("Chunk " + (idx+1) + "/" + total + " ready — " + dur.toFixed(2) + "s");

                    if (synthesizedCount === total) {
                        print("All synthesized — starting playback");
                        playFromBuffer(audioBuffer, 0, onAllDone);
                    }
                },
                function(err) {
                    print("Synthesis error chunk " + (idx+1) + ": " + err);
                    audioBuffer[idx] = null;
                    synthesizedCount++;
                    if (synthesizedCount === total) {
                        playFromBuffer(audioBuffer, 0, onAllDone);
                    }
                }
            );
        })(i);
    }
}

function playFromBuffer(buffer, index, onAllDone) {
    // Check abort flag FIRST — set by stopSpeaking() on pinch
    if (speakAbortFlag) {
        print("Playback aborted at chunk " + index);
        isSpeakingActive = false;
        return;
    }

    if (index >= buffer.length) {
        isSpeakingActive = false;
        if (onAllDone) onAllDone();
        return;
    }

    var entry = buffer[index];
    if (!entry) {
        playFromBuffer(buffer, index + 1, onAllDone);
        return;
    }

    print("Playing chunk " + (index+1) + "/" + buffer.length + " — " + entry.duration.toFixed(2) + "s");

    try {
        script.audioOutput.audioTrack = entry.track;
        script.audioOutput.play(1);
    } catch(e) {
        print("Audio play error: " + e);
        playFromBuffer(buffer, index + 1, onAllDone);
        return;
    }

    // Gap trim: shave up to 0.5s of tail silence.
    // Hard floor: 85% of duration — can never fire while chunk is still speaking.
    var gapTrim   = 0.5;
    var playDelay = Math.max(entry.duration * 0.85, entry.duration - gapTrim);

    scheduleDelay(playDelay, function() {
        if (speakAbortFlag) {
            print("Playback aborted mid-chain at chunk " + index);
            isSpeakingActive = false;
            return;
        }
        playFromBuffer(buffer, index + 1, onAllDone);
    });
}

// Immediately stops all audio and playback — called on pinch-down
function stopSpeaking() {
    speakAbortFlag   = true;
    isSpeakingActive = false;
    try { if (script.audioOutput) script.audioOutput.stop(true); } catch(e) {}
    print("Speech stopped");
}

// ═════════════════════════════════════════════════════════════════════════════
// READY STATE
// ─────────────────────────────────────────────────────────────────────────────
// Snappy is quiet. Start a 5s silence timer — if child doesn't speak,
// Snappy proactively says something.
// ═════════════════════════════════════════════════════════════════════════════

function enterReadyState() {
    currentState = STATE_READY;
    setText(script.statusText, "Pinch to talk to Snappy");
    print("State: READY");

    // Always clear and restart the silence timer on each READY entry
    // (fixes the bug where silenceTimerPending stays true across interrupts)
    cancelSilenceTimer();
    startSilenceTimer();
}

function startSilenceTimer() {
    if (silenceTimerPending) return;
    silenceTimerPending = true;

    silenceTimerHandle = scheduleDelay(5.0, function() {
        silenceTimerPending = false;
        silenceTimerHandle  = null;

        if (currentState === STATE_READY && !isWaitingForReply) {
            print("Child is quiet — Snappy speaking up");
            askAI("[CHILD IS SILENT — Keep them entertained. Tell a joke, share a fun fact, "
                + "ask a silly question, or play a quick game. Be warm and encouraging. "
                + "Do not repeat anything already said. Short separate sentences.]");
        } else {
            print("Silence timer fired but state is " + currentState + " — skipping");
        }
    });
}

function cancelSilenceTimer() {
    silenceTimerPending = false;
    if (silenceTimerHandle) {
        try { silenceTimerHandle.enabled = false; } catch(e) {}
        silenceTimerHandle = null;
    }
}

// ═════════════════════════════════════════════════════════════════════════════
// AI CALL
// ═════════════════════════════════════════════════════════════════════════════

function askAI(text) {
    if (isWaitingForReply) {
        print("askAI blocked — already waiting");
        return;
    }
    isWaitingForReply = true;
    currentState = STATE_THINKING;
    setText(script.statusText, "");
    print("Asking AI: " + text);

    var payload = JSON.stringify({ sessionId: sessionId, transcript: text });

    script.internetModule.fetch(script.backendUrl + "/voice-to-gpt", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "ngrok-skip-browser-warning": "true"
        },
        body: payload
    }).then(function(r) { return r.text(); })
    .then(function(responseText) {
        print("AI response: " + responseText.substring(0, 200));
        var parsed = null;
        try { parsed = JSON.parse(responseText); } catch(e) { print("Parse error: " + e); }

        isWaitingForReply = false;
        if (parsed && parsed.ok && parsed.reply) {
            enterSpeakingState(parsed.chunks || [parsed.reply]);
        } else {
            enterReadyState();
        }
    }).catch(function(e) {
        print("AI network error: " + e);
        isWaitingForReply = false;
        enterReadyState();
    });
}

// ═════════════════════════════════════════════════════════════════════════════
// RECORDING STATE
// ─────────────────────────────────────────────────────────────────────────────
// Records until pinch-up. NO silenceUntilTerminationMs — ASR never auto-cuts.
// accumulatedTranscript collects every completed sentence (isFinal=true).
// latestTranscript holds the current in-progress interim text.
// On pinch-up both are combined so nothing is missed.
// ═════════════════════════════════════════════════════════════════════════════

function enterRecordingState() {
    currentState          = STATE_RECORDING;
    isRecording           = true;
    latestTranscript      = "";
    accumulatedTranscript = "";
    setText(script.statusText, "Snappy is listening...");
    print("State: RECORDING");

    try {
        var opts = AsrModule.AsrTranscriptionOptions.create();
        // No silenceUntilTerminationMs — recording runs until pinch-up only
        opts.mode = AsrModule.AsrMode.HighAccuracy;

        opts.onTranscriptionUpdateEvent.add(function(e) {
            var incoming = (e.text || "").trim();
            if (e.isFinal) {
                // Completed sentence — append to accumulated buffer
                if (incoming !== "") {
                    accumulatedTranscript = (accumulatedTranscript + " " + incoming).trim();
                }
                latestTranscript = "";
                print("isFinal — accumulated: '" + accumulatedTranscript + "'");
            } else {
                // In-progress text — keep updating
                latestTranscript = incoming;
            }
        });

        opts.onTranscriptionErrorEvent.add(function(code) {
            print("ASR error: " + code);
            isRecording = false;
            if (currentState === STATE_RECORDING) enterReadyState();
        });

        asrModule.startTranscribing(opts);
        print("ASR started");
    } catch(e) {
        print("ASR start error: " + e);
        isRecording = false;
        if (currentState === STATE_RECORDING) enterReadyState();
    }
}

function stopASRAndSend() {
    if (!isRecording) { print("Not recording — ignoring"); return; }
    isRecording = false;

    try {
        asrModule.stopTranscribing().catch(function(e) { print("ASR stop error: " + e); });
    } catch(e) { print("ASR stop exception: " + e); }

    // Combine completed sentences + any in-progress interim text at moment of pinch-up
    var pending = latestTranscript.trim();
    var full    = accumulatedTranscript.trim();
    if (pending !== "" && full.indexOf(pending) === -1) {
        full = (full + " " + pending).trim();
    }

    print("Full transcript: '" + full + "'");

    if (full !== "") {
        askAI(full);
    } else {
        print("Empty transcript — back to READY");
        enterReadyState();
    }
}

// ═════════════════════════════════════════════════════════════════════════════
// TTS SYNTHESIS
// ═════════════════════════════════════════════════════════════════════════════

function synthesizeChunk(text, onSuccess, onFail) {
    if (!script.ttsAsset) { onFail("no ttsAsset"); return; }

    var cleaned = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned === "") { onFail("empty text"); return; }

    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    script.ttsAsset.synthesize(cleaned, opts,
        function(audioTrack) { onSuccess(audioTrack, cleaned); },
        function(err, desc)  { onFail(err + " " + desc); }
    );
}

// ═════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function setText(component, value) {
    if (component) { try { component.text = value; } catch(e) {} }
}

function scheduleDelay(seconds, callback) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(function() { if (callback) callback(); });
    return ev;
}