// VoicePinchController2.js
// Report scene — voice pinch + badge earned animation + Snappy idle antics.
// Snappy does random circle orbits + quick jumps while visible and speaking.
// Badge pops up after the full opening report is spoken.

//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject kittyObject       // Snappy — hidden while badge shows
//@input SceneObject badgeObject       // badge image SceneObject (hidden at start)
//@input float badgeScale = 1.0        // final display size of badge (0.5=small, 2.0=big)
//@input Component.Text scanText
//@input Component.Text statusText
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset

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
var badgeHandles = [];

// ─── Snappy idle antics state ─────────────────────────────────────────────────
var snappyIdleActive  = false;   // true while the idle loop is running
var snappyIdleHandle  = null;    // current animation handle
var snappyIdleTimerEv = null;    // the scheduled next-trick timer event
var snappyBasePos     = null;    // local position Snappy returns to after each trick

// ═════════════════════════════════════════════════════════════════════════════
// EASING / MATH HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function easeOut(t)    { return 1 - Math.pow(1 - t, 3); }
function easeInOut(t)  { return t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t+2,3)/2; }
function easeSpring(t) {
    if (t >= 1) return 1;
    return 1 - Math.exp(-5.5 * t) * Math.cos(7 * Math.PI * t);
}
function lerpVal(a, b, t)   { return a + (b - a) * t; }
function lerpVec3(a, b, t)  {
    return new vec3(
        lerpVal(a.x, b.x, t),
        lerpVal(a.y, b.y, t),
        lerpVal(a.z, b.z, t)
    );
}
function clamp01(v) { return Math.max(0, Math.min(1, v)); }

// Random float between min and max
function randRange(min, max) { return min + Math.random() * (max - min); }

// ═════════════════════════════════════════════════════════════════════════════
// GENERIC ANIMATION RUNNER
// ═════════════════════════════════════════════════════════════════════════════

function runAnim(duration, onFrame, onDone) {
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

function scheduleDelay(seconds, cb) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(cb);
    return ev;
}

// ═════════════════════════════════════════════════════════════════════════════
// SNAPPY IDLE ANTICS
// Two tricks chosen at random:
//   "circle" — Snappy orbits a small circle around his base position
//   "jump"   — quick vertical pop up then back down with a little squash
// After each trick, wait 3–6 seconds then pick another one.
// Stops cleanly the moment snappyIdleActive = false.
// ═════════════════════════════════════════════════════════════════════════════

function snappyStartIdle() {
    if (!script.kittyObject) return;
    snappyIdleActive = true;
    // Capture current local position as the "home" position
    snappyBasePos = script.kittyObject.getTransform().getLocalPosition();
    snappyScheduleNextTrick();
}

function snappyStopIdle() {
    snappyIdleActive = false;

    // Cancel any running animation
    if (snappyIdleHandle) {
        snappyIdleHandle.cancel();
        snappyIdleHandle = null;
    }

    // Cancel pending timer
    if (snappyIdleTimerEv) {
        snappyIdleTimerEv.enabled = false;
        snappyIdleTimerEv = null;
    }

    // Snap Snappy back to base position so he doesn't freeze mid-orbit
    if (script.kittyObject && snappyBasePos) {
        script.kittyObject.getTransform().setLocalPosition(snappyBasePos);
    }
}

function snappyScheduleNextTrick() {
    if (!snappyIdleActive) return;

    var wait = randRange(3.0, 6.0);
    snappyIdleTimerEv = scheduleDelay(wait, function() {
        snappyIdleTimerEv = null;
        if (!snappyIdleActive) return;
        snappyDoTrick();
    });
}

function snappyDoTrick() {
    if (!snappyIdleActive || !script.kittyObject) return;

    // Refresh base position in case the SceneObject moved since we started
    snappyBasePos = script.kittyObject.getTransform().getLocalPosition();

    // Pick circle or jump randomly
    var trick = Math.random() < 0.5 ? "circle" : "jump";
    print("Snappy trick: " + trick);

    if (trick === "circle") {
        snappyDoCircle();
    } else {
        snappyDoJump();
    }
}

// ── Circle trick ──────────────────────────────────────────────────────────────
// Snappy traces one full orbit around his base position.
// Radius: ~4–7 units (tune if needed for your world scale).
// Duration: 0.9s — fast enough to look playful.
function snappyDoCircle() {
    var base   = snappyBasePos;
    var radius = randRange(4.0, 7.0);
    // Randomly orbit clockwise or counter-clockwise
    var dir    = Math.random() < 0.5 ? 1 : -1;
    var duration = 0.9;

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;
            // easeInOut so it accelerates out and decelerates back to start
            var smoothT  = easeInOut(t);
            var angle    = dir * smoothT * Math.PI * 2; // full circle
            var offsetX  = Math.cos(angle) * radius;
            var offsetY  = Math.sin(angle) * radius * 0.5; // flatten to ellipse
            script.kittyObject.getTransform().setLocalPosition(
                new vec3(base.x + offsetX, base.y + offsetY, base.z)
            );
        },
        function() {
            // Snap back precisely to base
            if (script.kittyObject && snappyBasePos) {
                script.kittyObject.getTransform().setLocalPosition(snappyBasePos);
            }
            snappyIdleHandle = null;
            snappyScheduleNextTrick();
        }
    );
}

// ── Jump trick ────────────────────────────────────────────────────────────────
// Snappy pops up quickly, hangs for a moment, then drops back with a squash.
// Duration: 0.55s — snappy (pun intended).
function snappyDoJump() {
    var base      = snappyBasePos;
    var jumpHeight = randRange(5.0, 10.0);
    var duration   = 0.55;

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;

            var offsetY;
            if (t < 0.45) {
                // Rise: ease out upward
                offsetY = easeOut(t / 0.45) * jumpHeight;
            } else {
                // Fall: ease in back down
                offsetY = lerpVal(jumpHeight, 0, easeOut((t - 0.45) / 0.55));
            }

            // Tiny squash on landing (last 10% of animation)
            var squash = 1.0;
            if (t > 0.9) {
                var landT  = (t - 0.9) / 0.1;
                squash = lerpVal(1.0, 0.85, Math.sin(landT * Math.PI));
            }
            script.kittyObject.getTransform().setLocalPosition(
                new vec3(base.x, base.y + offsetY, base.z)
            );
            // Apply squash via scale — briefly wide and short on landing
            var sx = lerpVal(1.0, 1.2, 1.0 - squash);
            var sy = squash;
            script.kittyObject.getTransform().setLocalScale(new vec3(sx, sy, 1.0));
        },
        function() {
            // Snap back to base position and restore scale
            if (script.kittyObject && snappyBasePos) {
                script.kittyObject.getTransform().setLocalPosition(snappyBasePos);
                script.kittyObject.getTransform().setLocalScale(new vec3(1, 1, 1));
            }
            snappyIdleHandle = null;
            snappyScheduleNextTrick();
        }
    );
}

// ═════════════════════════════════════════════════════════════════════════════
// BADGE HELPERS
// ═════════════════════════════════════════════════════════════════════════════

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

function badgeCancelAll() {
    for (var i = 0; i < badgeHandles.length; i++) badgeHandles[i].cancel();
    badgeHandles = [];
}

function badgeReset() {
    badgeCancelAll();
    badgeSetScale(0);
    badgeSetRotateZ(-540);
    badgeSetOpacity(0);
}

// ─── Badge pop-in sequence ────────────────────────────────────────────────────
function badgePopIn(onComplete) {
    badgeReset();

    var targetScale = script.badgeScale || 1.0;

    // Stop Snappy antics and hide him
    snappyStopIdle();
    if (script.kittyObject) script.kittyObject.enabled = false;

    scheduleDelay(0.05, function() {

        // Phase 1: zoom + spin in
        var h1 = runAnim(0.75,
            function(t) {
                badgeSetScale(Math.max(0, easeSpring(t)) * targetScale);
                badgeSetRotateZ(lerpVal(-540, 0, easeOut(t)));
                badgeSetOpacity(clamp01(t * 6));
            },
            function() {
                badgeSetScale(targetScale);
                badgeSetRotateZ(0);
                badgeSetOpacity(1);

                // Phase 2: micro-bounce
                var h2 = runAnim(0.35,
                    function(t) {
                        badgeSetScale(targetScale * (1 + Math.sin(t * Math.PI) * 0.07));
                    },
                    function() {
                        badgeSetScale(targetScale);

                        // Phase 3: hold 2.5s
                        scheduleDelay(2.5, function() {

                            // Phase 4: shrink away
                            var h3 = runAnim(0.4,
                                function(t) {
                                    var p = easeOut(t);
                                    badgeSetScale(lerpVal(targetScale, 0, p));
                                    badgeSetOpacity(lerpVal(1, 0, p));
                                },
                                function() {
                                    badgeReset();

                                    // Phase 5: Snappy comes back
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

// ═════════════════════════════════════════════════════════════════════════════
// INIT
// ═════════════════════════════════════════════════════════════════════════════

script.createEvent("OnStartEvent").bind(function() {
    print("App started. Session: " + sessionId);
    print("Inputs — audioOutput: "  + script.audioOutput);
    print("Inputs — ttsAsset: "     + script.ttsAsset);
    print("Inputs — kittyObject: "  + script.kittyObject);
    print("Inputs — badgeObject: "  + script.badgeObject);
    print("Inputs — badgeScale: "   + script.badgeScale);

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

// ═════════════════════════════════════════════════════════════════════════════
// GESTURE HANDLERS
// ═════════════════════════════════════════════════════════════════════════════

function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);
    if (currentState === STATE_READY) enterRecordingState();
}

function onPinchUp() {
    print("Pinch UP — state: " + currentState);
    if (currentState === STATE_RECORDING) stopASRAndSend();
}

// ═════════════════════════════════════════════════════════════════════════════
// LOAD REPORT
// ═════════════════════════════════════════════════════════════════════════════

function loadReport(qrData) {
    print("Calling /load-report...");

    var payload = JSON.stringify({ sessionId: sessionId, reportData: qrData });

    script.internetModule.fetch(script.backendUrl + "/load-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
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

// ═════════════════════════════════════════════════════════════════════════════
// SPEAKING STATE
// ═════════════════════════════════════════════════════════════════════════════

// isOpeningReport = true  → badge fires when all chunks finish
// isOpeningReport = false → straight to READY (follow-up Q&A)
function enterSpeakingState(chunks, isOpeningReport) {
    currentState = STATE_SPEAKING;
    print("State: SPEAKING — " + chunks.length + " chunks | opening=" + !!isOpeningReport);

    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.scanText, "");
    setText(script.statusText, "");

    // Start Snappy idle antics now that he is visible and speaking
    snappyStartIdle();

    speakChunks(chunks, 0, function() {
        if (isOpeningReport) {
            print("Opening report done — triggering badge");
            badgePopIn(function() {
                enterReadyState();
            });
        } else {
            enterReadyState();
        }
    });
}

function speakChunks(chunks, index, onAllDone) {
    if (index >= chunks.length) {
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

// ═════════════════════════════════════════════════════════════════════════════
// READY STATE
// ═════════════════════════════════════════════════════════════════════════════

function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");

    // Stop antics when done speaking — Snappy just sits still at READY
    snappyStopIdle();

    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.statusText, "Pinch to ask a question");
}

// ═════════════════════════════════════════════════════════════════════════════
// RECORDING STATE
// ═════════════════════════════════════════════════════════════════════════════

function enterRecordingState() {
    currentState     = STATE_RECORDING;
    isRecording      = true;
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
        asrModule.stopTranscribing().catch(function(e) { print("ASR stop error: " + e); });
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

// ═════════════════════════════════════════════════════════════════════════════
// BACKEND VOICE CALL
// ═════════════════════════════════════════════════════════════════════════════

function sendToBackend(text) {
    if (isWaitingForReply) return;
    isWaitingForReply = true;
    print("Sending to backend: " + text);

    var payload = JSON.stringify({ sessionId: sessionId, transcript: text });

    script.internetModule.fetch(script.backendUrl + "/voice-to-gpt", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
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

// ═════════════════════════════════════════════════════════════════════════════
// TTS
// ═════════════════════════════════════════════════════════════════════════════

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

// ═════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═════════════════════════════════════════════════════════════════════════════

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