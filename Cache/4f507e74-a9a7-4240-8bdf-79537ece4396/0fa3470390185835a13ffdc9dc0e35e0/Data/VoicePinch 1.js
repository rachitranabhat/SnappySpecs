// VoicePinchController2.js
// Blood Test Emotional Support Companion
// Built from working VoicePinchController — same pinch logic, no QR, proactive talking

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
var proactiveIndex    = 0;

// ─── Fallback content — Snappy cycles through these when no backend ──────────
var FALLBACK_LINES = [
    "Hey hey! What do you call a sleeping dinosaur? A dino-snore! Ha!",
    "Okay okay, here's one. What do you call a bear with no teeth? A gummy bear!",
    "Did you know that a group of flamingos is called a flamboyance? How fancy is that!",
    "Here's a tricky one. What has hands but can't clap? A clock! Did you get it?",
    "Guess what? Cows have best friends! And they get stressed when they're apart. Aww!",
    "What do you call a fish without eyes? A fsh! Get it? No eyes, no I!",
    "You're doing amazing by the way! You're like a superhero right now. Seriously!",
    "Okay ready? What's a cat's favorite color? Purr-ple! Meow!",
    "Fun fact! Octopuses have three hearts AND blue blood. They're basically aliens!",
    "What do you call a dog magician? A Labracadabrador! That's a good one right?",
    "Hey, what's your favorite animal? I bet it's something super cool!",
    "Let's play a game! I'm thinking of a number between one and ten. Can you guess?",
    "Did you know butterflies taste with their feet? Imagine tasting pizza with your toes!",
    "What did the ocean say to the beach? Nothing, it just waved! Get it? Waved!",
    "You know what's awesome? YOU are awesome. Just wanted to make sure you knew that!"
];

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("=== Blood Test Companion Started ===");
    print("Session: " + sessionId);
    print("Inputs — audioOutput: " + script.audioOutput);
    print("Inputs — ttsAsset: " + script.ttsAsset);
    print("Inputs — snappyObject: " + script.snappyObject);

    // Show Snappy immediately
    if (script.snappyObject) {
        script.snappyObject.enabled = true;
    }

    // Set up pinch — same as original, just registers callbacks, no polling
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

    // Start talking immediately — opening lines
    enterSpeakingState([
        "Hey there! I'm Snappy, your buddy!",
        "Wanna hear something super funny? What do you call a dinosaur that crashes their car? Tyrannosaurus Wrecks!",
        "Ha! Okay okay, I've got tons more. Pinch your fingers together anytime you wanna tell me something!"
    ]);
});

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

// ─── Ready state — waits briefly then Snappy talks again ──────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");
    setText(script.statusText, "Pinch to talk to Snappy");

    // After a pause, Snappy keeps going on its own
    // If child pinches during this pause, the pinch handler fires naturally
    retryAfterDelay(8.0, function() {
        // Only speak proactively if still in READY (child hasn't pinched)
        if (currentState === STATE_READY) {
            print("Child is quiet — Snappy keeps talking");
            speakNextProactive();
        }
    });
}

// ─── Proactive talking ───────────────────────────────────────────────────────
function speakNextProactive() {
    // Try backend first
    var payload = JSON.stringify({
        sessionId: sessionId,
        transcript: "[CHILD IS SILENT - say something fun, a joke or encouraging]"
    });

    script.internetModule.fetch(script.backendUrl + "/voice-to-gpt", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                enterSpeakingState(parsed.chunks || [parsed.reply]);
                return;
            }
        } catch(e) {}
        // Backend not available — use fallback
        speakFallback();
    }).catch(function(e) {
        speakFallback();
    });
}

function speakFallback() {
    var line = FALLBACK_LINES[proactiveIndex % FALLBACK_LINES.length];
    proactiveIndex++;
    print("Fallback line: " + line);
    enterSpeakingState([line]);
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
        currentState = STATE_THINKING;
        setText(script.statusText, "");
        sendToBackend(text);
    } else {
        print("Empty transcript — back to ready");
        enterReadyState();
    }
}

// ─── Backend voice call (identical to original) ──────────────────────────────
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
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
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
                // Backend returned bad data — keep Snappy going
                enterSpeakingState(["Hmm, let me think... Oh! Did you know that sea otters hold hands when they sleep so they don't drift apart?"]);
            }
        } catch(e) {
            print("voice-to-gpt parse error: " + e);
            enterSpeakingState(["Oops, I got distracted! Hey, wanna hear another joke?"]);
        }
    }).catch(function(e) {
        print("voice-to-gpt network error: " + e);
        enterSpeakingState(["My brain went fuzzy for a second! Anyway, did I tell you about the time I tried to ride a penguin?"]);
    }).finally(function() {
        isWaitingForReply = false;
    });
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