// VoicePinchController2.js
// Report scene — voice pinch + badge earned animation on report finish.
// Badge pops up after the full opening report is spoken.
// Snappy hides while badge is visible, comes back when badge is gone.

//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject kittyObject       // Snappy — hidden while badge shows
//@input SceneObject badgeObject       // badge image SceneObject (hidden at start)
//@input Component.Text scanText
//@input Component.Text statusText
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset
//@input float badgeScale = 1.0

var SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
var asrModule = require("LensStudio:AsrModule");

var HARDCODED_REPORT = '{"report":{"metadata":{"date_reported":"2026-03-20","ordering_provider":"Dr. Jane Smith, MD","patient":{"name":"John Doe","age":40,"sex":"Male","blood_type":"O+"}},"panels":[{"panel_name":"Complete Blood Count (CBC)","tests":[{"name":"White Blood Cells","value":6.8,"unit":"10u/uL","status":"Normal"},{"name":"Red Blood Cells","value":4.9,"unit":"10u/uL","status":"Normal"},{"name":"Hemoglobin","value":14.8,"unit":"g/dL","status":"Normal"},{"name":"Platelets","value":220,"unit":"10u/uL","status":"Normal"}]},{"panel_name":"Lipid Panel","tests":[{"name":"Total Cholesterol","value":185,"unit":"mg/dL","status":"Normal"},{"name":"HDL Cholesterol","value":55,"unit":"mg/dL","status":"Normal"},{"name":"LDL Cholesterol","value":110,"unit":"mg/dL","status":"Normal"},{"name":"Triglycerides","value":130,"unit":"mg/dL","status":"Normal"}]}],"overall_interpretation":"All results fall within normal ranges."}}';

// ─── States ───────────────────────────────────────────────────────────────────
var STATE_IDLE      = "idle";
var STATE_LOADING   = "loading";
var STATE_SPEAKING  = "speaking";
var STATE_READY     = "ready";
var STATE_RECORDING = "recording";
var STATE_THINKING  = "thinking";
var currentState    = STATE_IDLE;

// ─── Session variables ────────────────────────────────────────────────────────
var sessionId         = "session_" + Date.now();
var isWaitingForReply = false;
var isRecording       = false;
var latestTranscript  = "";
var finalTranscript   = "";
var reportLoaded      = false;

// ─── Badge state ──────────────────────────────────────────────────────────────
var badgeHandles = [];   // active animation handles — for cancellation

// ─── Badge easing ─────────────────────────────────────────────────────────────
function easeOut(t) {
    return 1 - Math.pow(1 - t, 3);
}

// Spring: zooms past 1 then bounces back — classic game badge feel
function easeSpring(t) {
    if (t >= 1) return 1;
    return 1 - Math.exp(-5.5 * t) * Math.cos(7 * Math.PI * t);
}

function lerpVal(a, b, t) { return a + (b - a) * t; }
function clamp01(v)        { return Math.max(0, Math.min(1, v)); }

// ─── Badge transform helpers ──────────────────────────────────────────────────
function badgeSetScale(s) {
    if (!script.badgeObject) return;
    script.badgeObject.getTransform().setLocalScale(new vec3(s, s, s));
}

function badgeSetRotateZ(degrees) {
    if (!script.badgeObject) return;
    var rad = degrees * (Math.PI / 180);
    script.badgeObject.getTransform().setLocalRotation(
        quat.fromEulerAngles(0, 0, rad)
    );
}

function badgeSetOpacity(alpha) {
    if (!script.badgeObject) return;
    var a = clamp01(alpha);

    var img = script.badgeObject.getComponent("Component.Image");
    if (img && img.mainMaterial) {
        var c = img.mainMaterial.mainPass.baseColor;
        img.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
        return;
    }
    var mesh = script.badgeObject.getComponent("Component.RenderMeshVisual");
    if (mesh && mesh.mainMaterial) {
        var c2 = mesh.mainMaterial.mainPass.baseColor;
        mesh.mainMaterial.mainPass.baseColor = new vec4(c2.r, c2.g, c2.b, a);
    }
}

// ─── Badge animation runner ───────────────────────────────────────────────────
// Drives onFrame(t) every UpdateEvent for `duration` seconds.
// Returns a handle with cancel() so we can stop it mid-flight.
function badgeAnimate(duration, onFrame, onDone) {
    var elapsed  = 0;
    var finished = false;

    var ev = script.createEvent("UpdateEvent");
    ev.bind(function() {
        if (finished) return;
        elapsed += getDeltaTime();
        var t = elapsed / duration;
        if (t >= 1) { t = 1; finished = true; }
        onFrame(t);
        if (finished) {
            ev.enabled = false;
            if (onDone) onDone();
        }
    });

    return { cancel: function() { finished = true; ev.enabled = false; } };
}

function badgeCancelAll() {
    for (var i = 0; i < badgeHandles.length; i++) badgeHandles[i].cancel();
    badgeHandles = [];
}

// ─── Badge: reset to hidden ───────────────────────────────────────────────────
function badgeReset() {
    badgeCancelAll();
    badgeSetScale(0);
    badgeSetRotateZ(-540);
    badgeSetOpacity(0);
}

// ─── Badge: full pop-in sequence ─────────────────────────────────────────────
// Sequence:
//   1. Hide Snappy
//   2. Badge zooms + spins in (spring easing, 0.75s)
//   3. Micro-bounce settle (0.35s)
//   4. Hold visible (2.5s)
//   5. Badge shrinks away (0.4s)
//   6. Snappy comes back
//   7. onComplete fires → enterReadyState
function badgePopIn(onComplete) {
    badgeReset();

    // Hide Snappy immediately
    if (script.kittyObject) script.kittyObject.enabled = false;

    // One-frame settle before starting
    var startDelay = script.createEvent("DelayedCallbackEvent");
    startDelay.reset(0.05);
    startDelay.bind(function() {

        // ── Phase 1: Zoom + spin in ───────────────────────────────────────
        var h1 = badgeAnimate(0.75,
            function(t) {
                badgeSetScale(Math.max(0, easeSpring(t)));
                badgeSetRotateZ(lerpVal(-540, 0, easeOut(t)));
                badgeSetOpacity(clamp01(t * 6));
            },
            function() {
                // Snap exact — no floating point drift
                badgeSetScale(1);
                badgeSetRotateZ(0);
                badgeSetOpacity(1);

                // ── Phase 2: Micro-bounce ─────────────────────────────────
                var h2 = badgeAnimate(0.35,
                    function(t) {
                        badgeSetScale(1 + Math.sin(t * Math.PI) * 0.07);
                    },
                    function() {
                        badgeSetScale(1);

                        // ── Phase 3: Hold 2.5 seconds ─────────────────────
                        var holdEv = script.createEvent("DelayedCallbackEvent");
                        holdEv.reset(2.5);
                        holdEv.bind(function() {

                            // ── Phase 4: Shrink away ──────────────────────
                            var h3 = badgeAnimate(0.4,
                                function(t) {
                                    var progress = easeOut(t);
                                    badgeSetScale(lerpVal(1, 0, progress));
                                    badgeSetOpacity(lerpVal(1, 0, progress));
                                },
                                function() {
                                    badgeReset();

                                    // ── Phase 5: Snappy back ──────────────
                                    if (script.kittyObject) {
                                        script.kittyObject.enabled = true;
                                    }

                                    if (onComplete) onComplete();
                                }
                            );
                            badgeHandles.push(h3);
                        });
                    }
                );
                badgeHandles.push(h2);
            }
        );
        badgeHandles.push(h1);
    });
}

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("App started. Session: " + sessionId);
    print("Inputs — audioOutput: "  + script.audioOutput);
    print("Inputs — ttsAsset: "     + script.ttsAsset);
    print("Inputs — kittyObject: "  + script.kittyObject);
    print("Inputs — badgeObject: "  + script.badgeObject);

    // Both Snappy and badge hidden at start
    if (script.kittyObject) script.kittyObject.enabled = false;
    badgeReset();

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

    currentState = STATE_IDLE;
    setText(script.scanText, "");
    setText(script.statusText, "Point at your report");
    print("State: IDLE — waiting for marker");

    global.markerFound = false;
    var markerCheckEvent = script.createEvent("UpdateEvent");
    markerCheckEvent.bind(function() {
        if (global.markerFound && currentState === STATE_IDLE) {
            markerCheckEvent.enabled = false;
            print("Marker detected — loading report");
            currentState = STATE_LOADING;
            setText(script.statusText, "Report found! Loading...");
            loadReport(HARDCODED_REPORT);
        }
    });
});

// ─── Gesture handlers ─────────────────────────────────────────────────────────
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

// ─── Load report ──────────────────────────────────────────────────────────────
function loadReport(qrData) {
    print("Calling /load-report...");

    var payload = JSON.stringify({
        sessionId: sessionId,
        reportData: qrData
    });

    script.internetModule.fetch(script.backendUrl + "/load-report", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: payload
    }).then(function(response) {
        print("load-report status: " + response.status);
        return response.text();
    }).then(function(responseText) {
        print("load-report response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.opening) {
                reportLoaded = true;
                // isOpeningReport = true → badge fires after all chunks finish
                enterSpeakingState(parsed.chunks || [parsed.opening], true);
            } else {
                print("load-report failed: " + responseText);
                setText(script.statusText, "Error loading report. Pinch to retry.");
                currentState = STATE_IDLE;
            }
        } catch(e) {
            print("load-report parse error: " + e);
            setText(script.statusText, "Error. Pinch to retry.");
            currentState = STATE_IDLE;
        }
    }).catch(function(e) {
        print("load-report network error: " + e);
        setText(script.statusText, "Network error. Pinch to retry.");
        currentState = STATE_IDLE;
    });
}

// ─── Speaking state ───────────────────────────────────────────────────────────
// isOpeningReport — pass true only for the very first report read-out.
// When true, badge fires once all chunks finish instead of going straight to READY.
function enterSpeakingState(chunks, isOpeningReport) {
    currentState = STATE_SPEAKING;
    print("State: SPEAKING — " + chunks.length + " chunks | opening=" + !!isOpeningReport);

    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.scanText, "");
    setText(script.statusText, "");

    speakChunks(chunks, 0, function() {
        if (isOpeningReport) {
            // Report fully read — badge sequence then READY
            print("Opening report done — triggering badge");
            badgePopIn(function() {
                enterReadyState();
            });
        } else {
            // Follow-up Q&A answer — no badge, straight to READY
            enterReadyState();
        }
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

// ─── Ready state ──────────────────────────────────────────────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");
    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.statusText, "Pinch to ask a question");
}

// ─── Recording state ──────────────────────────────────────────────────────────
function enterRecordingState() {
    currentState = STATE_RECORDING;
    isRecording  = true;
    latestTranscript = "";
    finalTranscript  = "";
    print("State: RECORDING");
    setText(script.statusText, "Listening...");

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
    if (!isRecording) return;
    isRecording = false;

    var text = (finalTranscript || latestTranscript || "").trim();
    print("Transcript: " + text);

    try {
        asrModule.stopTranscribing().catch(function(e) {
            print("ASR stop error: " + e);
        });
    } catch(e) {
        print("ASR stop exception: " + e);
    }

    if (text !== "") {
        currentState = STATE_THINKING;
        setText(script.statusText, "Thinking...");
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
        var parsed = null;
        try { parsed = JSON.parse(responseText); } catch(e) {
            print("voice-to-gpt parse error: " + e);
        }

        if (parsed && parsed.ok && parsed.reply) {
            print("GPT reply: " + parsed.reply);
            isWaitingForReply = false;
            // Follow-up answers never trigger the badge
            enterSpeakingState(parsed.chunks || [parsed.reply], false);
        } else {
            isWaitingForReply = false;
            enterReadyState();
        }
    }).catch(function(e) {
        print("voice-to-gpt network error: " + e);
        isWaitingForReply = false;
        enterReadyState();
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
                var duration  = Math.max(1.5, wordCount * 0.38);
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