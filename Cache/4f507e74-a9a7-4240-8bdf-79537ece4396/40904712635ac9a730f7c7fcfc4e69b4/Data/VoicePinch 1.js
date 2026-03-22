// VoicePinchController2.js
// Blood Test Emotional Support Companion
// Uses the same backend URL but different session + proactive behavior

//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject snappyObject
//@input Component.Text statusText
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset
//@input float silenceTimeout = 10.0 {"hint":"Seconds of silence before Snappy talks again"}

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
var sessionId           = "bloodtest_" + Date.now();
var isWaitingForReply   = false;
var isRecording         = false;
var latestTranscript    = "";
var finalTranscript     = "";
var isSpeechInterrupted = false;
var silenceTimerActive  = false;
var silenceTimerStart   = 0;
var proactiveCount      = 0;

// ─── Fallback jokes/content for when backend is down ─────────────────────────
var FALLBACK_CONTENT = [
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

    if (script.snappyObject) {
        script.snappyObject.enabled = true;
    }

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

    setText(script.statusText, "");
    startOpening();
});

// ─── Opening ──────────────────────────────────────────────────────────────────
function startOpening() {
    var payload = JSON.stringify({
        sessionId: sessionId,
        reportData: JSON.stringify({
            mode: "blood_test_companion",
            system_prompt: "You are Snappy, a friendly, warm, and funny AI companion helping a child through a blood test. Your ONLY job is to distract, comfort, and make the child laugh. RULES: 1) NEVER mention the needle, blood, or the medical procedure. 2) Keep responses short (2-3 sentences max). 3) Tell jokes, funny stories, ask silly questions, play guessing games. 4) Be warm, encouraging, and celebrate how brave the child is. 5) Use simple language a 5-8 year old would understand. 6) If the child sounds scared or quiet, ramp up the humor and energy. 7) Always sound excited and happy. Start by introducing yourself warmly and telling a funny joke."
        })
    });

    script.internetModule.fetch(script.backendUrl + "/load-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.opening) {
                enterSpeakingState(parsed.chunks || [parsed.opening]);
                return;
            }
        } catch(e) {}
        useFallbackOpening();
    }).catch(function(e) {
        useFallbackOpening();
    });
}

function useFallbackOpening() {
    enterSpeakingState([
        "Hey there! I'm Snappy, your buddy!",
        "Wanna hear something super funny? What do you call a dinosaur that crashes their car? Tyrannosaurus Wrecks!",
        "Ha! Okay okay, I've got tons more. Pinch your fingers together anytime you wanna tell me something!"
    ]);
}

// ─── Gesture handlers ─────────────────────────────────────────────────────────
function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);

    if (currentState === STATE_READY) {
        stopSilenceTimer();
        enterRecordingState();
    } else if (currentState === STATE_SPEAKING) {
        print("Interrupting Snappy — child wants to speak");
        isSpeechInterrupted = true;
        try {
            if (script.audioOutput) script.audioOutput.stop(true);
        } catch(e) {}
        stopSilenceTimer();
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
    stopSilenceTimer();
    print("State: SPEAKING — " + chunks.length + " chunks");

    if (script.snappyObject) script.snappyObject.enabled = true;
    setText(script.statusText, "");

    speakChunks(chunks, 0, function() {
        enterReadyState();
    });
}

function speakChunks(chunks, index, onAllDone) {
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
        retryAfterDelay(0.05, function() {
            speakChunks(chunks, index + 1, onAllDone);
        });
    });
}

// ─── Ready state ──────────────────────────────────────────────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY — silence timer starting (" + script.silenceTimeout + "s)");
    setText(script.statusText, "Pinch to talk to Snappy");
    startSilenceTimer();
}

// ─── Silence timer (UpdateEvent polling — clean and cancellable) ─────────────
function startSilenceTimer() {
    silenceTimerActive = true;
    silenceTimerStart = getTime();
    print("Silence timer ON");
}

function stopSilenceTimer() {
    if (silenceTimerActive) {
        print("Silence timer OFF");
    }
    silenceTimerActive = false;
}

script.createEvent("UpdateEvent").bind(function() {
    if (!silenceTimerActive) return;

    // STRICT CHECK: only fire if still in READY state
    if (currentState !== STATE_READY) {
        silenceTimerActive = false;
        return;
    }

    var elapsed = getTime() - silenceTimerStart;
    if (elapsed >= script.silenceTimeout) {
        silenceTimerActive = false;
        print("Silence timeout — Snappy speaks proactively");
        triggerProactiveResponse();
    }
});

// ─── Proactive response ──────────────────────────────────────────────────────
function triggerProactiveResponse() {
    if (currentState !== STATE_READY) return;

    var promptIndex = proactiveCount % FALLBACK_CONTENT.length;
    proactiveCount++;

    currentState = STATE_THINKING;
    setText(script.statusText, "");

    var payload = JSON.stringify({
        sessionId: sessionId,
        transcript: "[CHILD IS SILENT - say something fun and different from before]"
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
        // Backend down — use fallback TTS directly
        useFallbackProactive(promptIndex);
    }).catch(function(e) {
        useFallbackProactive(promptIndex);
    });
}

function useFallbackProactive(index) {
    print("Using fallback content #" + index);
    enterSpeakingState([FALLBACK_CONTENT[index]]);
}

// ─── Recording state ──────────────────────────────────────────────────────────
function enterRecordingState() {
    currentState = STATE_RECORDING;
    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";
    stopSilenceTimer();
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
                return;
            }
        } catch(e) {
            print("voice-to-gpt parse error: " + e);
        }
        enterSpeakingState(["Hmm, I got a little distracted! Hey, wanna hear another joke?"]);
    }).catch(function(e) {
        print("voice-to-gpt network error: " + e);
        enterSpeakingState(["Oops! My brain went fuzzy for a second. Anyway, did I tell you about the time I tried to ride a penguin?"]);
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